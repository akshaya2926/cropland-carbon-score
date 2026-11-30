import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const serviceUrl = process.env.SOIL_PROCESSOR_URL;
  if (!serviceUrl) {
    return NextResponse.json(
      { message: "Soil-processing service is not connected yet. Configure SOIL_PROCESSOR_URL after deploying the Python service." },
      { status: 503 }
    );
  }
  try {
    const body = await request.json();
    if (!body?.geometry || !body.geometry.type) {
      return NextResponse.json({ message: "A valid active monitoring geometry is required." }, { status: 400 });
    }
    const baseUrl = serviceUrl.replace(/\/$/, "");
    const response = await fetch(baseUrl + "/api/soilgrids/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(55000),
    });
    const payload = await response.json().catch(() => ({ message: "The soil-processing service returned an invalid response." }));
    return NextResponse.json(payload, { status: response.status });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Soil service request failed.";
    return NextResponse.json({ message }, { status: 502 });
  }
}

export async function GET(request: NextRequest) {
  const serviceUrl = process.env.SOIL_PROCESSOR_URL;
  if (!serviceUrl) return NextResponse.json({ message: "Soil-processing service is not connected." }, { status: 503 });
  const jobId = request.nextUrl.searchParams.get("jobId");
  if (!jobId || !/^[0-9a-f-]{36}$/i.test(jobId)) return NextResponse.json({ message: "A valid jobId is required." }, { status: 400 });
  try {
    const baseUrl = serviceUrl.replace(/\\/$/, "");
    const response = await fetch(baseUrl + "/api/soilgrids/jobs/" + jobId, { cache: "no-store", signal: AbortSignal.timeout(10000) });
    const payload = await response.json().catch(() => ({ message: "Invalid soil-service response." }));
    return NextResponse.json(payload, { status: response.status });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to check soil job status.";
    return NextResponse.json({ message }, { status: 502 });
  }
}
