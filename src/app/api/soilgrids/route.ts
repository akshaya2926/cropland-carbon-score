import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 30;

function getServiceConfig() {
  const serviceUrl = process.env.SOIL_PROCESSOR_URL?.replace(/\/+$/, "");
  const apiKey = process.env.SOIL_PROCESSOR_API_KEY;
  return serviceUrl && apiKey ? { serviceUrl, apiKey } : null;
}

async function proxyResponse(url: string, init: RequestInit) {
  try {
    const response = await fetch(url, {
      ...init,
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    });
    const payload = await response.json().catch(() => ({
      message: "The soil-processing service returned an invalid response.",
    }));
    return NextResponse.json(payload, { status: response.status });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Soil service request failed.";
    return NextResponse.json({ message }, { status: 502 });
  }
}

export async function POST(request: NextRequest) {
  const config = getServiceConfig();
  if (!config) {
    return NextResponse.json(
      { message: "Soil-processing service is not configured. Set SOIL_PROCESSOR_URL and SOIL_PROCESSOR_API_KEY in the deployment environment." },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "Request body must be valid JSON." }, { status: 400 });
  }

  if (!body || typeof body !== "object" || !("geometry" in body) ||
      !(body as { geometry?: { type?: unknown } }).geometry?.type) {
    return NextResponse.json(
      { message: "A valid active monitoring GeoJSON boundary is required." },
      { status: 400 }
    );
  }

  return proxyResponse(`${config.serviceUrl}/api/soilgrids/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-API-Key": config.apiKey },
    body: JSON.stringify(body),
  });
}

export async function GET(request: NextRequest) {
  const config = getServiceConfig();
  if (!config) {
    return NextResponse.json({ message: "Soil-processing service is not configured." }, { status: 503 });
  }

  const jobId = request.nextUrl.searchParams.get("jobId");
  if (!jobId || !/^[0-9a-f-]{36}$/i.test(jobId)) {
    return NextResponse.json({ message: "A valid jobId is required." }, { status: 400 });
  }

  return proxyResponse(
    `${config.serviceUrl}/api/soilgrids/jobs/${encodeURIComponent(jobId)}`,
    { method: "GET", headers: { "X-API-Key": config.apiKey } }
  );
}
