
import { NextResponse } from "next/server";

// Do not add runtime or dynamic route configuration here.
// Your Next.js project has Cache Components enabled.

type Geometry = {
  type: "Polygon" | "MultiPolygon";
  coordinates: number[][][] | number[][][][];
};

type Satellite = "SENTINEL-1" | "SENTINEL-2";

type Layer =
  | "TRUE_COLOR"
  | "NDVI"
  | "VV"
  | "VH"
  | "VV_VH_RATIO";

type RequestBody = {
  action: "search" | "process";
  geometry: Geometry;
  satellite: Satellite;
  startDate: string;
  endDate: string;
  layer: Layer;
  maxCloudCoverage?: number;
  acquisitionDate?: string;
};

const TOKEN_URL =
  "https://identity.dataspace.copernicus.eu/auth/realms/CDSE/protocol/openid-connect/token";

const PROCESS_URL =
  "https://sh.dataspace.copernicus.eu/process/v1";

// Official Copernicus STAC catalogue
const STAC_URL =
  "https://stac.dataspace.copernicus.eu/v1/search";

let cachedToken: string | null = null;
let tokenExpiresAt = 0;

// --------------------------------------------------
// Authentication
// --------------------------------------------------

async function getAccessToken(): Promise<string> {
  if (cachedToken && Date.now() < tokenExpiresAt - 60000) {
    return cachedToken;
  }

  const clientId = process.env.SENTINELHUB_CLIENT_ID;
  const clientSecret = process.env.SENTINELHUB_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new Error(
      "Sentinel Hub credentials are missing. Check your existing environment variables."
    );
  }

  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: clientId,
      client_secret: clientSecret,
    }),
    cache: "no-store",
  });

  const responseText = await response.text();

  if (!response.ok) {
    throw new Error(
      `Copernicus authentication failed (${response.status}): ${responseText.slice(0, 1000)}`
    );
  }

  let data: any;

  try {
    data = JSON.parse(responseText);
  } catch {
    throw new Error(
      `Copernicus authentication returned invalid JSON: ${responseText.slice(0, 300)}`
    );
  }

  if (typeof data.access_token !== "string" || !data.access_token) {
    throw new Error("Access token was not returned by Copernicus.");
  }

  const accessToken: string = data.access_token;

  cachedToken = accessToken;

  tokenExpiresAt =
    Date.now() + Number(data.expires_in || 1800) * 1000;

  return accessToken;
}

// --------------------------------------------------
// Geometry validation
// --------------------------------------------------

function validateGeometry(geometry: Geometry): number[] {
  if (
    !geometry ||
    !["Polygon", "MultiPolygon"].includes(geometry.type)
  ) {
    throw new Error(
      "Invalid geometry. Please provide a Polygon or MultiPolygon."
    );
  }

  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  let coordinateCount = 0;

  function walk(value: unknown): void {
    if (!Array.isArray(value)) return;

    if (
      value.length >= 2 &&
      typeof value[0] === "number" &&
      typeof value[1] === "number"
    ) {
      const lon = value[0];
      const lat = value[1];

      if (
        !Number.isFinite(lon) ||
        !Number.isFinite(lat) ||
        lon < -180 ||
        lon > 180 ||
        lat < -90 ||
        lat > 90
      ) {
        throw new Error("Invalid geographic coordinates.");
      }

      minLon = Math.min(minLon, lon);
      minLat = Math.min(minLat, lat);
      maxLon = Math.max(maxLon, lon);
      maxLat = Math.max(maxLat, lat);

      coordinateCount++;
      return;
    }

    value.forEach(walk);
  }

  walk(geometry.coordinates);

  if (coordinateCount < 4) {
    throw new Error("Polygon has insufficient coordinates.");
  }

  const bbox = [minLon, minLat, maxLon, maxLat];

  if (
    minLon >= maxLon ||
    minLat >= maxLat ||
    maxLon - minLon > 10 ||
    maxLat - minLat > 10
  ) {
    throw new Error(
      "Invalid or excessively large monitoring area."
    );
  }

  return bbox;
}

// --------------------------------------------------
// Date validation
// --------------------------------------------------

function validDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return false;
  }

  const parsed = new Date(`${date}T00:00:00Z`);

  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === date
  );
}

function validateDates(startDate: string, endDate: string) {
  const today = new Date().toISOString().slice(0, 10);

  if (
    !validDate(startDate) ||
    !validDate(endDate) ||
    startDate > endDate ||
    endDate > today
  ) {
    throw new Error(
      `Invalid date range. Use valid dates between historical dates and ${today}.`
    );
  }
}

// --------------------------------------------------
// Search satellite acquisitions using STAC GET
// --------------------------------------------------

async function searchAcquisitions(
  body: RequestBody,
  bbox: number[]
) {
  const collection =
    body.satellite === "SENTINEL-1"
      ? "sentinel-1-grd"
      : "sentinel-2-l2a";

  // GET request parameters
  const params = new URLSearchParams({
    collections: collection,
    bbox: bbox.join(","),
    datetime: `${body.startDate}T00:00:00Z/${body.endDate}T23:59:59Z`,
    limit: "100",
  });

  const searchUrl = `${STAC_URL}?${params.toString()}`;

  console.log("Copernicus STAC GET search:", searchUrl);

  const response = await fetch(searchUrl, {
    method: "GET",
    headers: {
      Accept: "application/geo+json, application/json",
    },
    cache: "no-store",
  });

  const responseText = await response.text();

  let result: any;

  try {
    result = JSON.parse(responseText);
  } catch {
    throw new Error(
      `Copernicus catalogue returned a non-JSON response. ` +
      `HTTP ${response.status}. ` +
      `Content-Type: ${response.headers.get("content-type") || "unknown"}. ` +
      `Response: ${responseText.slice(0, 500)}`
    );
  }

  if (!response.ok) {
    throw new Error(
      `Satellite catalogue search failed (${response.status}): ` +
      `${JSON.stringify(result).slice(0, 1000)}`
    );
  }

  const features = Array.isArray(result.features)
    ? result.features
    : [];

  const acquisitions = features
    .map((item: any) => {
      const properties = item.properties || {};

      const dateTime =
        properties.datetime ||
        properties.start_datetime ||
        null;

      if (!dateTime) return null;

      return {
        id: item.id,
        date: dateTime.slice(0, 10),
        datetime: dateTime,
        satellite: body.satellite,

        cloudCoverage:
          body.satellite === "SENTINEL-2"
            ? properties["eo:cloud_cover"] ?? null
            : null,

        platform: properties.platform || null,

        orbitDirection:
          properties["sat:orbit_state"] || null,

        collection,
      };
    })
    .filter(Boolean);

  return NextResponse.json({
    success: true,
    satellite: body.satellite,
    total: acquisitions.length,
    acquisitions,
    limit: 100,
    message:
      acquisitions.length === 0
        ? "No satellite acquisitions found for this area and date range."
        : "Satellite acquisitions retrieved successfully.",
  });
}

// --------------------------------------------------
// Sentinel-2 evalscript
// --------------------------------------------------

function sentinel2Evalscript(layer: Layer): string {
  if (layer === "NDVI") {
    return `//VERSION=3

function setup() {
  return {
    input: ["B04", "B08", "dataMask"],
    output: {
      bands: 4,
      sampleType: "UINT8"
    }
  };
}

function evaluatePixel(sample) {
  if (sample.dataMask === 0) {
    return [0, 0, 0, 0];
  }

  let ndvi =
    (sample.B08 - sample.B04) /
    (sample.B08 + sample.B04 + 0.000001);

  ndvi = Math.max(-1, Math.min(1, ndvi));

  if (ndvi < 0) return [120, 80, 160, 255];
  if (ndvi < 0.2) return [190, 170, 110, 255];
  if (ndvi < 0.4) return [220, 210, 90, 255];
  if (ndvi < 0.6) return [130, 190, 70, 255];

  return [20, 120, 35, 255];
}`;
  }

  return `//VERSION=3

function setup() {
  return {
    input: ["B02", "B03", "B04", "dataMask"],
    output: {
      bands: 4,
      sampleType: "UINT8"
    }
  };
}

function evaluatePixel(sample) {
  if (sample.dataMask === 0) {
    return [0, 0, 0, 0];
  }

  return [
    Math.min(255, sample.B04 * 2.5 * 255),
    Math.min(255, sample.B03 * 2.5 * 255),
    Math.min(255, sample.B02 * 2.5 * 255),
    255
  ];
}`;
}

// --------------------------------------------------
// Sentinel-1 evalscript
// --------------------------------------------------

function sentinel1Evalscript(layer: Layer): string {
  const band = layer === "VV" ? "VV" : "VH";

  if (layer === "VV" || layer === "VH") {
    return `//VERSION=3

function setup() {
  return {
    input: ["${band}", "dataMask"],
    output: {
      bands: 4,
      sampleType: "UINT8"
    }
  };
}

function evaluatePixel(sample) {
  if (sample.dataMask === 0) {
    return [0, 0, 0, 0];
  }

  let db = 10 * Math.log10(
    Math.max(sample.${band}, 0.000001)
  );

  let value = Math.max(
    0,
    Math.min(255, (db + 25) * 10.2)
  );

  return [value, value, value, 255];
}`;
  }

  return `//VERSION=3

function setup() {
  return {
    input: ["VV", "VH", "dataMask"],
    output: {
      bands: 4,
      sampleType: "UINT8"
    }
  };
}

function evaluatePixel(sample) {
  if (sample.dataMask === 0) {
    return [0, 0, 0, 0];
  }

  let vv = 10 * Math.log10(
    Math.max(sample.VV, 0.000001)
  );

  let vh = 10 * Math.log10(
    Math.max(sample.VH, 0.000001)
  );

  let ratio = vv - vh;

  let value = Math.max(
    0,
    Math.min(255, (ratio - 2) * 12)
  );

  return [value, 255 - value, 40, 255];
}`;
}

// --------------------------------------------------
// Process selected satellite acquisition
// --------------------------------------------------

async function processImagery(
  body: RequestBody,
  bbox: number[]
) {
  const token = await getAccessToken();

  const acquisitionDate =
    body.acquisitionDate || body.startDate;

  if (!validDate(acquisitionDate)) {
    throw new Error("Invalid acquisition date.");
  }

  if (
    acquisitionDate < body.startDate ||
    acquisitionDate > body.endDate
  ) {
    throw new Error(
      "Selected acquisition is outside the selected date range."
    );
  }

  const isSentinel1 =
    body.satellite === "SENTINEL-1";

  const dataSource = isSentinel1
    ? {
        type: "sentinel-1-grd",
        dataFilter: {
          timeRange: {
            from: `${acquisitionDate}T00:00:00Z`,
            to: `${acquisitionDate}T23:59:59Z`,
          },
          acquisitionMode: "IW",
          polarization: "DV",
          mosaickingOrder: "mostRecent",
        },
        processing: {
          orthorectify: true,
          backCoeff: "GAMMA0_ELLIPSOID",
        },
      }
    : {
        type: "sentinel-2-l2a",
        dataFilter: {
          timeRange: {
            from: `${acquisitionDate}T00:00:00Z`,
            to: `${acquisitionDate}T23:59:59Z`,
          },
          maxCloudCoverage: body.maxCloudCoverage ?? 100,
          mosaickingOrder: "leastCC",
        },
      };

  const evalscript = isSentinel1
    ? sentinel1Evalscript(body.layer)
    : sentinel2Evalscript(body.layer);

  const processPayload = {
    input: {
      bounds: {
        bbox,
        geometry: body.geometry,
        properties: {
          crs: "http://www.opengis.net/def/crs/OGC/1.3/CRS84",
        },
      },
      data: [dataSource],
    },
    output: {
      width: 1024,
      height: 1024,
      responses: [
        {
          identifier: "default",
          format: {
            type: "image/png",
          },
        },
      ],
    },
    evalscript,
  };

  const response = await fetch(PROCESS_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "image/png",
    },
    body: JSON.stringify(processPayload),
    cache: "no-store",
  });

  if (!response.ok) {
    const details = await response.text();

    throw new Error(
      `Satellite image processing failed (${response.status}): ` +
      details.slice(0, 1200)
    );
  }

  const image = await response.arrayBuffer();

  if (image.byteLength === 0) {
    throw new Error("The satellite image returned is empty.");
  }

  return new Response(image, {
    status: 200,
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "no-store",
      "X-Image-Bounds": JSON.stringify(bbox),
      "X-Image-Layer": body.layer,
      "X-Acquisition-Date": acquisitionDate,
      "X-Satellite": body.satellite,
    },
  });
}

// --------------------------------------------------
// Main POST API handler
// --------------------------------------------------

export async function POST(request: Request) {
  try {
    let body: RequestBody;

    try {
      body = (await request.json()) as RequestBody;
    } catch {
      return NextResponse.json(
        {
          success: false,
          message: "Request body is not valid JSON.",
        },
        { status: 400 }
      );
    }

    if (!body || !["search", "process"].includes(body.action)) {
      return NextResponse.json(
        {
          success: false,
          message: "Invalid action. Use search or process.",
        },
        { status: 400 }
      );
    }

    if (
      !["SENTINEL-1", "SENTINEL-2"].includes(body.satellite)
    ) {
      return NextResponse.json(
        {
          success: false,
          message: "Invalid satellite selection.",
        },
        { status: 400 }
      );
    }

    const validLayers: Record<Satellite, Layer[]> = {
      "SENTINEL-1": ["VV", "VH", "VV_VH_RATIO"],
      "SENTINEL-2": ["TRUE_COLOR", "NDVI"],
    };

    if (!validLayers[body.satellite].includes(body.layer)) {
      return NextResponse.json(
        {
          success: false,
          message: "Selected layer is not available for this satellite.",
        },
        { status: 400 }
      );
    }

    const bbox = validateGeometry(body.geometry);

    validateDates(body.startDate, body.endDate);

    if (body.action === "search") {
      return await searchAcquisitions(body, bbox);
    }

    return await processImagery(body, bbox);

  } catch (error) {
    console.error("Satellite imagery API error:", error);

    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Unknown satellite processing error.",
      },
      { status: 500 }
    );
  }
}
