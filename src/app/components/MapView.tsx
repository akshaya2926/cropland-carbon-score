
"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import {
  MapContainer,
  TileLayer,
  GeoJSON,
  ImageOverlay,
  useMap,
  LayersControl,
  ScaleControl,
} from "react-leaflet";

import "leaflet/dist/leaflet.css";
import "leaflet-draw/dist/leaflet.draw.css";
import * as L from "leaflet";
import "leaflet-draw";

const { BaseLayer, Overlay } = LayersControl;

type Geometry = {
  type: "Polygon" | "MultiPolygon";
  coordinates: any;
};

type Satellite = "SENTINEL-1" | "SENTINEL-2";

type Layer =
  | "TRUE_COLOR"
  | "NDVI"
  | "VV"
  | "VH"
  | "VV_VH_RATIO";

type Acquisition = {
  id: string;
  date: string;
  datetime: string;
  satellite: Satellite;
  cloudCoverage: number | null;
  platform: string | null;
  orbitDirection: string | null;
  collection: string;
};

type ImageryResult = {
  url: string;
  bounds: L.LatLngBounds;
  layer: Layer;
  satellite: Satellite;
  date: string;
};

type DrawControlProps = {
  onGeometryChange: (geometry: Geometry | null) => void;
};

// Map fitting

function FitBoundary({ data }: { data: any }) {
  const map = useMap();

  useEffect(() => {
    if (!data) return;

    const bounds = L.geoJSON(data).getBounds();

    if (bounds.isValid()) {
      map.fitBounds(bounds, {
        padding: [30, 30],
        maxZoom: 13,
      });
    }
  }, [data, map]);

  return null;
}

// Polygon drawing, editing and deletion


function DrawControl({ onGeometryChange }: DrawControlProps) {
  const map = useMap();
  const callbackRef = useRef(onGeometryChange);

  useEffect(() => {
    callbackRef.current = onGeometryChange;
  }, [onGeometryChange]);

  useEffect(() => {
    let drawnItems: L.FeatureGroup | null = null;
    let drawControl: any = null;
    let active = true;

    const DrawControlClass = (L as any).Control?.Draw;

    if (!DrawControlClass) {
      console.error("Leaflet Draw plugin is not available.");
      return;
    }

    try {
      drawnItems = new L.FeatureGroup();
      map.addLayer(drawnItems);

      drawControl = new DrawControlClass({
        position: "topleft",
        draw: {
          polygon: {
            allowIntersection: false,
            showArea: true,
          },
          rectangle: false,
          circle: false,
          circlemarker: false,
          marker: false,
          polyline: false,
        },
        edit: {
          featureGroup: drawnItems,
          edit: true,
          remove: true,
        },
      });

      map.addControl(drawControl);
    } catch (error) {
      console.error("Unable to initialize drawing controls:", error);
    }

    const handleCreated = (event: any) => {
      if (!active || !drawnItems) return;

      drawnItems.clearLayers();
      drawnItems.addLayer(event.layer);

      callbackRef.current(
        event.layer.toGeoJSON().geometry as Geometry
      );
    };

    const handleEdited = () => {
      if (!active || !drawnItems) return;

      const layers = drawnItems.getLayers();

      if (layers.length > 0) {
        callbackRef.current(
          (layers[0] as any).toGeoJSON().geometry as Geometry
        );
      }
    };

    const handleDeleted = () => {
      if (active) {
        callbackRef.current(null);
      }
    };

    map.on("draw:created", handleCreated);
    map.on("draw:edited", handleEdited);
    map.on("draw:deleted", handleDeleted);

    return () => {
      active = false;

      map.off("draw:created", handleCreated);
      map.off("draw:edited", handleEdited);
      map.off("draw:deleted", handleDeleted);

      // Safely remove the drawing control and feature group.
      try {
        if (drawControl && map.hasLayer(drawControl)) {
          map.removeControl(drawControl);
        }
      } catch (error) {
        console.warn("Drawing control cleanup:", error);
      }

      try {
        if (drawnItems && map.hasLayer(drawnItems)) {
          map.removeLayer(drawnItems);
        }
      } catch (error) {
        console.warn("Drawing layer cleanup:", error);
      }
    };
  }, [map]);

  return null;
}

// Convert GeoJSON to Polygon / MultiPolygon

function extractGeometry(data: any): Geometry | null {
  if (!data) return null;

  if (data.type === "Feature") {
    return data.geometry;
  }

  if (
    data.type === "Polygon" ||
    data.type === "MultiPolygon"
  ) {
    return data;
  }

  if (data.type === "FeatureCollection") {
    const features = data.features || [];

    if (features.length === 0) return null;

    if (features.length === 1) {
      return features[0].geometry;
    }

    const polygons: any[] = [];

    for (const feature of features) {
      const geometry = feature.geometry;

      if (geometry?.type === "Polygon") {
        polygons.push(geometry.coordinates);
      }

      if (geometry?.type === "MultiPolygon") {
        polygons.push(...geometry.coordinates);
      }
    }

    if (polygons.length === 0) return null;

    return {
      type: "MultiPolygon",
      coordinates: polygons,
    };
  }

  return null;
}

// Format dates

function formatDate(date: string) {
  return new Date(date + "T00:00:00").toLocaleDateString(
    "en-IN",
    {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }
  );
}

export default function MapView() {
  const today = new Date().toISOString().slice(0, 10);

  // Boundary

  const [boundary, setBoundary] = useState<any>(null);
  const [boundaryName, setBoundaryName] =
    useState("PDPL District");
  const [error, setError] = useState("");

  // Monitoring area

  const [selectionMode, setSelectionMode] =
    useState<"boundary" | "draw">("boundary");

  const [drawnGeometry, setDrawnGeometry] =
    useState<Geometry | null>(null);

  // Satellite selection

  const [satellite, setSatellite] =
    useState<Satellite>("SENTINEL-2");

  const [layer, setLayer] = useState<Layer>("TRUE_COLOR");

  // Date controls

  const [startDate, setStartDate] =
    useState("2025-10-01");

  const [endDate, setEndDate] = useState(today);

  // Cloud filter

  const [cloudCoverage, setCloudCoverage] = useState(30);

  // Acquisition search

  const [acquisitions, setAcquisitions] =
    useState<Acquisition[]>([]);

  const [selectedAcquisition, setSelectedAcquisition] =
    useState<Acquisition | null>(null);

  const [searching, setSearching] = useState(false);

  const [searched, setSearched] = useState(false);

  const [searchError, setSearchError] = useState("");

  // Imagery

  const [imagery, setImagery] =
    useState<ImageryResult | null>(null);

  const [loading, setLoading] = useState(false);

  const [imageryError, setImageryError] = useState("");

  const imageUrlRef = useRef<string | null>(null);

  // Load boundary

  useEffect(() => {
    async function loadBoundary() {
      try {
        const uploaded = sessionStorage.getItem(
          "uploadedBoundary"
        );

        const uploadedName = sessionStorage.getItem(
          "uploadedFieldName"
        );

        if (uploaded) {
          setBoundary(JSON.parse(uploaded));

          setBoundaryName(
            uploadedName || "Uploaded Boundary"
          );

          return;
        }

        const response = await fetch("/data/PDPL.geojson");

        if (!response.ok) {
          throw new Error("PDPL district GeoJSON not found.");
        }

        setBoundary(await response.json());
        setBoundaryName("PDPL District");

      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load boundary."
        );
      }
    }

    loadBoundary();
  }, []);

  // Clean up image URL on unmount

  useEffect(() => {
    return () => {
      if (imageUrlRef.current) {
        URL.revokeObjectURL(imageUrlRef.current);
      }
    };
  }, []);

  // Clear previous imagery

  const clearImagery = useCallback(() => {
    if (imageUrlRef.current) {
      URL.revokeObjectURL(imageUrlRef.current);
      imageUrlRef.current = null;
    }

    setImagery(null);
  }, []);

  // Handle polygon drawing

  const handleGeometryChange = useCallback(
    (geometry: Geometry | null) => {
      setDrawnGeometry(geometry);

      // Keep the active AOI available to Soil Carbon as the same monitoring area.
      if (geometry) {
        sessionStorage.setItem(
          "uploadedBoundary",
          JSON.stringify({
            type: "FeatureCollection",
            features: [{ type: "Feature", properties: {}, geometry }],
          })
        );
        sessionStorage.setItem("uploadedFieldName", "Custom AOI");
      } else if (boundary) {
        sessionStorage.setItem("uploadedBoundary", JSON.stringify(boundary));
        sessionStorage.setItem("uploadedFieldName", boundaryName);
      }
      window.dispatchEvent(new Event("soil-area-changed"));

      setAcquisitions([]);
      setSelectedAcquisition(null);
      setSearched(false);

      setSearchError("");
      setImageryError("");

      clearImagery();
    },
    [clearImagery, boundary, boundaryName]
  );

  // Get selected geometry

  function getSelectedGeometry(): Geometry | null {
    return selectionMode === "draw"
      ? drawnGeometry
      : extractGeometry(boundary);
  }

  // Reset search when satellite or layer changes

  function resetResults() {
    setAcquisitions([]);
    setSelectedAcquisition(null);
    setSearched(false);
    setSearchError("");
    setImageryError("");
    clearImagery();
  }

  // Search acquisitions

  async function searchAcquisitions() {
    setSearchError("");
    setImageryError("");

    if (startDate > endDate) {
      setSearchError("Start date cannot be after end date.");
      return;
    }

    if (endDate > today) {
      setSearchError("Future dates cannot be searched.");
      return;
    }

    const geometry = getSelectedGeometry();

    if (!geometry) {
      setSearchError(
        selectionMode === "draw"
          ? "Please draw a polygon on the map first."
          : "No valid boundary available."
      );
      return;
    }

    setSearching(true);
    setSearched(false);
    setAcquisitions([]);
    setSelectedAcquisition(null);
    clearImagery();

    try {
      const response = await fetch(
        "/api/sentinelhub/imagery",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            action: "search",
            geometry,
            satellite,
            startDate,
            endDate,
            layer,
            maxCloudCoverage: cloudCoverage,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.message || "Acquisition search failed."
        );
      }

      setAcquisitions(data.acquisitions || []);
      setSearched(true);

    } catch (err) {
      setSearchError(
        err instanceof Error
          ? err.message
          : "Unable to search acquisitions."
      );
    } finally {
      setSearching(false);
    }
  }

  // Process selected acquisition

  async function previewAcquisition(acquisition: Acquisition) {
    const geometry = getSelectedGeometry();

    if (!geometry) {
      setImageryError("Monitoring geometry is unavailable.");
      return;
    }

    setSelectedAcquisition(acquisition);
    setImageryError("");
    setLoading(true);

    try {
      const response = await fetch(
        "/api/sentinelhub/imagery",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            action: "process",
            geometry,
            satellite,
            startDate,
            endDate,
            acquisitionDate: acquisition.date,
            layer,
            maxCloudCoverage: cloudCoverage,
          }),
        }
      );

      if (!response.ok) {
        const data = await response.json();

        throw new Error(
          data.message || "Satellite processing failed."
        );
      }

      const bboxHeader =
        response.headers.get("X-Image-Bounds");

      if (!bboxHeader) {
        throw new Error("Image bounds were not returned.");
      }

      const bbox = JSON.parse(bboxHeader);

      if (
        !Array.isArray(bbox) ||
        bbox.length !== 4 ||
        !bbox.every(Number.isFinite)
      ) {
        throw new Error("Invalid image bounds.");
      }

      const [west, south, east, north] = bbox;

      const bounds = L.latLngBounds(
        [south, west],
        [north, east]
      );

      const blob = await response.blob();

      if (!blob.size) {
        throw new Error("Satellite image is empty.");
      }

      const imageUrl = URL.createObjectURL(blob);

      if (imageUrlRef.current) {
        URL.revokeObjectURL(imageUrlRef.current);
      }

      imageUrlRef.current = imageUrl;

      setImagery({
        url: imageUrl,
        bounds,
        layer,
        satellite,
        date: acquisition.date,
      });

    } catch (err) {
      setImageryError(
        err instanceof Error
          ? err.message
          : "Satellite preview failed."
      );
    } finally {
      setLoading(false);
    }
  }

  // Change monitoring area

  function selectMode(mode: "boundary" | "draw") {
    setSelectionMode(mode);
    setDrawnGeometry(null);
    resetResults();
  }

  // Satellite-specific layers

  const availableLayers: {
    value: Layer;
    label: string;
  }[] =
    satellite === "SENTINEL-1"
      ? [
          { value: "VV", label: "VV Polarization" },
          { value: "VH", label: "VH Polarization" },
          {
            value: "VV_VH_RATIO",
            label: "VV / VH Ratio",
          },
        ]
      : [
          {
            value: "TRUE_COLOR",
            label: "True Colour (RGB)",
          },
          {
            value: "NDVI",
            label: "NDVI Vegetation Index",
          },
        ];

  // Statistics

  const cloudFree = acquisitions.filter(
    (item) =>
      item.cloudCoverage !== null &&
      item.cloudCoverage <= 10
  );

  const lowCloud = acquisitions.filter(
    (item) =>
      item.cloudCoverage !== null &&
      item.cloudCoverage <= 30
  );

  const cloudy = acquisitions.filter(
    (item) =>
      item.cloudCoverage !== null &&
      item.cloudCoverage > 30
  );

  if (error) {
    return (
      <div className="p-5 rounded-lg bg-red-50 text-red-800 font-semibold">
        {error}
      </div>
    );
  }

  if (!boundary) {
    return (
      <div className="p-8 text-green-800 font-semibold">
        Loading satellite monitoring map...
      </div>
    );
  }

  return (
    <div className="w-full text-gray-900">

      {/* Heading */}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">

        <div>
          <h3 className="text-lg font-bold text-[#173D32]">
            Satellite and GIS Map
          </h3>

          <p className="text-sm text-gray-600 mt-1">
            Active boundary: {boundaryName}
          </p>
        </div>

        <span className="text-sm bg-green-50 text-green-800 px-3 py-2 rounded-lg font-semibold">
          Boundary Loaded
        </span>

      </div>

      {/* Satellite control panel */}

      <div className="mb-5 p-5 border border-gray-200 rounded-xl bg-white space-y-5">

        <div>
          <h3 className="font-bold text-lg text-[#173D32]">
            Satellite Imagery Monitoring
          </h3>

          <p className="text-sm text-gray-600 mt-1">
            Search, inspect and preview satellite acquisitions.
          </p>
        </div>

        {/* Satellite selection */}

        <div>
          <label className="block text-sm font-bold text-gray-900 mb-2">
            Select Satellite
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">

            <button
              type="button"
              onClick={() => {
                setSatellite("SENTINEL-2");
                setLayer("TRUE_COLOR");
                resetResults();
              }}
              className={`rounded-lg border-2 p-4 text-left transition ${
                satellite === "SENTINEL-2"
                  ? "border-green-700 bg-green-50"
                  : "border-gray-200 bg-white hover:bg-gray-50"
              }`}
            >
              <span className="block font-bold text-gray-900">
                Sentinel-2
              </span>

              <span className="block text-sm text-gray-600 mt-1">
                Optical imagery and vegetation indices
              </span>

              <span className="block text-xs text-green-800 font-semibold mt-2">
                RGB · NDVI · Cloud monitoring
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSatellite("SENTINEL-1");
                setLayer("VV");
                resetResults();
              }}
              className={`rounded-lg border-2 p-4 text-left transition ${
                satellite === "SENTINEL-1"
                  ? "border-green-700 bg-green-50"
                  : "border-gray-200 bg-white hover:bg-gray-50"
              }`}
            >
              <span className="block font-bold text-gray-900">
                Sentinel-1
              </span>

              <span className="block text-sm text-gray-600 mt-1">
                All-weather radar imagery
              </span>

              <span className="block text-xs text-green-800 font-semibold mt-2">
                VV · VH · VV/VH
              </span>
            </button>

          </div>
        </div>

        {/* Area selection */}

        <div>
          <label className="block text-sm font-bold text-gray-900 mb-2">
            Monitoring Area
          </label>

          <div className="flex flex-wrap gap-2">

            <button
              type="button"
              onClick={() => selectMode("boundary")}
              className={`px-4 py-2 rounded-lg border text-sm font-semibold ${
                selectionMode === "boundary"
                  ? "bg-green-800 text-white border-green-800"
                  : "bg-white text-gray-900 border-gray-300"
              }`}
            >
              Existing Boundary
            </button>

            <button
              type="button"
              onClick={() => selectMode("draw")}
              className={`px-4 py-2 rounded-lg border text-sm font-semibold ${
                selectionMode === "draw"
                  ? "bg-green-800 text-white border-green-800"
                  : "bg-white text-gray-900 border-gray-300"
              }`}
            >
              Draw Custom Area
            </button>

          </div>

          <p className="text-sm text-gray-600 mt-2">
            {selectionMode === "boundary"
              ? `Using ${boundaryName}`
              : "Draw a polygon using the map drawing toolbar."}
          </p>
        </div>

        {/* Layer */}

        <div>
          <label className="block text-sm font-bold text-gray-900 mb-2">
            Satellite Layer
          </label>

          <select
            value={layer}
            onChange={(e) => {
              setLayer(e.target.value as Layer);
              resetResults();
            }}
            className="w-full md:w-80 border border-gray-300 rounded-lg px-3 py-2 bg-white text-gray-900 font-semibold text-sm"
          >
            {availableLayers.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </div>

        {/* Dates */}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

          <div>
            <label className="block text-sm font-bold text-gray-900 mb-2">
              Start Date
            </label>

            <input
              type="date"
              value={startDate}
              max={endDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                resetResults();
              }}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 bg-white text-gray-900 font-semibold text-sm"
            />
          </div>

          <div>
            <label className="block text-sm font-bold text-gray-900 mb-2">
              End Date
            </label>

            <input
              type="date"
              value={endDate}
              min={startDate}
              max={today}
              onChange={(e) => {
                setEndDate(e.target.value);
                resetResults();
              }}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 bg-white text-gray-900 font-semibold text-sm"
            />
          </div>

        </div>

        {/* Cloud filter - Sentinel-2 only */}

        {satellite === "SENTINEL-2" && (
          <div>

            <div className="flex justify-between mb-2">

              <label className="text-sm font-bold text-gray-900">
                Maximum Cloud Coverage Filter
              </label>

              <span className="text-sm font-bold text-green-800">
                {cloudCoverage}%
              </span>

            </div>

            <input
              type="range"
              min="0"
              max="100"
              step="5"
              value={cloudCoverage}
              onChange={(e) => {
                setCloudCoverage(Number(e.target.value));
                resetResults();
              }}
              className="w-full accent-green-700"
            />

            <div className="flex justify-between text-xs text-gray-600">
              <span>0% - Clear</span>
              <span>100% - Any cloud cover</span>
            </div>

            <p className="text-xs text-gray-500 mt-2">
              This filter is applied to the acquisition list after searching.
            </p>

          </div>
        )}

        {/* Search button */}

        <button
          type="button"
          onClick={searchAcquisitions}
          disabled={searching}
          className="w-full sm:w-auto px-6 py-3 rounded-lg bg-green-800 text-white font-bold text-sm hover:bg-green-900 disabled:opacity-50"
        >
          {searching
            ? "Searching Satellite Catalogue..."
            : "Search Available Acquisitions"}
        </button>

        {searchError && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm font-medium break-words">
            {searchError}
          </div>
        )}

        {/* Acquisition results */}

        {searched && (
          <div className="border-t border-gray-200 pt-5 space-y-4">

            <div className="flex flex-wrap justify-between items-center gap-2">

              <div>
                <h4 className="font-bold text-gray-900">
                  Available Acquisitions
                </h4>

                <p className="text-sm text-gray-600">
                  {satellite} · {formatDate(startDate)} – {formatDate(endDate)}
                </p>
              </div>

              <span className="px-3 py-1 rounded-full bg-green-50 text-green-800 text-sm font-bold">
                {acquisitions.length} scenes
              </span>

            </div>

            {/* Summary statistics */}

            {satellite === "SENTINEL-2" && (
              <>
                <div className="grid grid-cols-3 gap-2">

                  <div className="rounded-lg bg-green-50 p-3">
                    <p className="text-xs text-gray-600">
                      Cloud-free
                    </p>
                    <p className="text-xl font-bold text-green-800">
                      {cloudFree.length}
                    </p>
                    <p className="text-xs text-gray-600">
                      ≤ 10%
                    </p>
                  </div>

                  <div className="rounded-lg bg-yellow-50 p-3">
                    <p className="text-xs text-gray-600">
                      Low cloud
                    </p>
                    <p className="text-xl font-bold text-yellow-800">
                      {lowCloud.length}
                    </p>
                    <p className="text-xs text-gray-600">
                      ≤ 30%
                    </p>
                  </div>

                  <div className="rounded-lg bg-red-50 p-3">
                    <p className="text-xs text-gray-600">
                      High cloud
                    </p>
                    <p className="text-xl font-bold text-red-800">
                      {cloudy.length}
                    </p>
                    <p className="text-xs text-gray-600">
                      &gt; 30%
                    </p>
                  </div>

                </div>

                {/* Cloud coverage legend */}

                <div>
                  <p className="text-sm font-bold text-gray-900 mb-2">
                    Scene Cloud Coverage
                  </p>

                  <div className="flex h-3 overflow-hidden rounded-full bg-gray-100">
                    <div
                      className="bg-green-600"
                      style={{
                        width: `${
                          acquisitions.length
                            ? (cloudFree.length / acquisitions.length) * 100
                            : 0
                        }%`,
                      }}
                    />

                    <div
                      className="bg-yellow-400"
                      style={{
                        width: `${
                          acquisitions.length
                            ? ((lowCloud.length - cloudFree.length) / acquisitions.length) * 100
                            : 0
                        }%`,
                      }}
                    />

                    <div
                      className="bg-red-500"
                      style={{
                        width: `${
                          acquisitions.length
                            ? (cloudy.length / acquisitions.length) * 100
                            : 0
                        }%`,
                      }}
                    />

                  </div>

                  <div className="flex flex-wrap gap-4 mt-2 text-xs text-gray-600">
                    <span>🟢 0–10%</span>
                    <span>🟡 11–30%</span>
                    <span>🔴 Above 30%</span>
                  </div>
                </div>
              </>
            )}

            {satellite === "SENTINEL-1" && (
              <div className="p-3 rounded-lg bg-blue-50 text-blue-900 text-sm">
                <strong>Radar acquisitions:</strong> Cloud coverage is not applicable to Sentinel-1 SAR data.
                Select an acquisition date to preview VV or VH backscatter.
              </div>
            )}

            {/* Scene list */}

            {acquisitions.length === 0 ? (
              <div className="p-5 text-center rounded-lg bg-gray-50 text-gray-600 text-sm">
                No acquisitions found for this area and date range.
              </div>
            ) : (
              <div className="space-y-3 max-h-[440px] overflow-y-auto pr-1">

                {acquisitions
                  .filter((item) =>
                    satellite === "SENTINEL-1" ||
                    item.cloudCoverage === null ||
                    item.cloudCoverage <= cloudCoverage
                  )
                  .map((item) => {
                    const cloud = item.cloudCoverage;

                    const isSelected =
                      selectedAcquisition?.id === item.id;

                    return (
                      <div
                        key={item.id}
                        className={`p-3 rounded-lg border ${
                          isSelected
                            ? "border-green-700 bg-green-50"
                            : "border-gray-200 bg-white"
                        }`}
                      >

                        <div className="flex flex-wrap justify-between gap-2 items-center">

                          <div>
                            <p className="font-bold text-gray-900 text-sm">
                              {formatDate(item.date)}
                            </p>

                            <p className="text-xs text-gray-500 mt-1">
                              {item.platform || satellite}
                              {item.orbitDirection
                                ? ` · ${item.orbitDirection}`
                                : ""}
                            </p>
                          </div>

                          <div className="text-right">

                            {satellite === "SENTINEL-2" ? (
                              <span
                                className={`text-sm font-bold ${
                                  cloud !== null && cloud <= 10
                                    ? "text-green-700"
                                    : cloud !== null && cloud <= 30
                                      ? "text-yellow-700"
                                      : "text-red-700"
                                }`}
                              >
                                {cloud === null
                                  ? "Cloud N/A"
                                  : `${cloud.toFixed(1)}% cloud`}
                              </span>
                            ) : (
                              <span className="text-sm font-bold text-blue-800">
                                SAR Available
                              </span>
                            )}

                          </div>

                        </div>

                        {/* Individual cloud bar */}

                        {satellite === "SENTINEL-2" && cloud !== null && (
                          <div className="mt-3">

                            <div className="h-2 bg-gray-200 rounded-full overflow-hidden">

                              <div
                                className={`h-full rounded-full ${
                                  cloud <= 10
                                    ? "bg-green-600"
                                    : cloud <= 30
                                      ? "bg-yellow-500"
                                      : "bg-red-500"
                                }`}
                                style={{
                                  width: `${Math.min(100, Math.max(0, cloud))}%`,
                                }}
                              />

                            </div>

                          </div>
                        )}

                        <div className="flex justify-between items-center mt-3">

                          <span className="text-xs text-gray-500">
                            {satellite === "SENTINEL-2" &&
                            cloud !== null &&
                            cloud <= 10
                              ? "Cloud-free candidate"
                              : satellite === "SENTINEL-1"
                                ? "Radar scene"
                                : "Optical scene"}
                          </span>

                          <button
                            type="button"
                            onClick={() => previewAcquisition(item)}
                            disabled={loading}
                            className="px-3 py-2 rounded-md bg-green-800 text-white text-xs font-bold hover:bg-green-900 disabled:opacity-50"
                          >
                            {loading && isSelected
                              ? "Processing..."
                              : "Preview Image"}
                          </button>

                        </div>

                      </div>
                    );
                  })}

              </div>
            )}

            <p className="text-xs text-gray-500">
              Catalogue search is limited to the first 100 returned scenes.
              Cloud percentages are scene-level catalogue metadata, not
              exact cloud measurements within your polygon.
            </p>

          </div>
        )}

        {/* Imagery errors */}

        {imageryError && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm font-medium break-words">
            {imageryError}
          </div>
        )}

        {/* Preview status */}

        {imagery && (
          <div className="p-3 rounded-lg bg-green-50 border border-green-200 text-green-900 text-sm font-semibold">
            Preview loaded: {imagery.satellite} · {imagery.layer} · {formatDate(imagery.date)}
          </div>
        )}

      </div>

      {/* Leaflet map */}

      <MapContainer
        center={[20, 78]}
        zoom={5}
        scrollWheelZoom={true}
        zoomControl={true}
        style={{
          height: "650px",
          width: "100%",
          borderRadius: "12px",
          zIndex: 0,
        }}
      >

        <LayersControl position="topright">

          <BaseLayer checked name="Satellite Imagery">
            <TileLayer
              attribution="Tiles © Esri"
              url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
              maxZoom={19}
            />
          </BaseLayer>

          <BaseLayer name="OpenStreetMap">
            <TileLayer
              attribution="© OpenStreetMap contributors"
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              maxZoom={19}
            />
          </BaseLayer>

          <BaseLayer name="Esri World Street Map">
            <TileLayer
              attribution="Tiles © Esri"
              url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}"
              maxZoom={19}
            />
          </BaseLayer>

          <Overlay checked name="District Boundary">
            <GeoJSON
              data={boundary}
              style={{
                color: "#FACC15",
                weight: 3,
                fillColor: "#22C55E",
                fillOpacity: 0.12,
              }}
            />
          </Overlay>

        </LayersControl>

        {/* Selected satellite image */}

        {imagery && (
          <ImageOverlay
            url={imagery.url}
            bounds={imagery.bounds}
            opacity={0.9}
            zIndex={500}
          />
        )}

        {/* Drawing controls */}

        <DrawControl
          onGeometryChange={handleGeometryChange}
        />

        <ScaleControl position="bottomleft" />

        <FitBoundary data={boundary} />

      </MapContainer>

      {/* Map legend */}

      <div className="mt-4 flex flex-wrap gap-4 text-sm text-gray-700 font-medium">

        <div className="flex items-center gap-2">
          <span className="w-4 h-1 bg-yellow-400 inline-block" />
          District Boundary
        </div>

        <span>Map source: Esri / OpenStreetMap</span>

        {imagery && (
          <span className="text-green-800 font-bold">
            {imagery.satellite}: {imagery.layer}
          </span>
        )}

      </div>

    </div>
  );
}
