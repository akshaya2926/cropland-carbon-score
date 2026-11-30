"use client";

import { useCallback, useEffect, useState } from "react";
import Sidebar from "../components/Sidebar";
import { Sprout, FlaskConical, Layers, Droplets, Mountain, Database, Info, MapPin, RefreshCw } from "lucide-react";

type DepthStat = { depth: string; pixel_count: number; mean: number; median: number; minimum: number; maximum: number };
type PropertyData = { label: string; unit: string; depths: DepthStat[] };
type SoilGridsData = {
  state: string; district: string; country: string; source: string; quantile: string;
  depth_intervals: string[];
  properties: { soc?: PropertyData; bdod?: PropertyData; phh2o?: PropertyData; clay?: PropertyData; sand?: PropertyData };
  unavailable_layers?: { property: string; depth: string; reason: string }[];
};

const propertyConfig = [
  { key: "soc", name: "Soil Organic Carbon", abbreviation: "SOC", description: "Organic carbon concentration in soil", icon: Sprout },
  { key: "bdod", name: "Bulk Density", abbreviation: "BDOD", description: "Dry soil mass per unit volume", icon: Layers },
  { key: "phh2o", name: "Soil pH", abbreviation: "PHH2O", description: "Soil acidity or alkalinity", icon: FlaskConical },
  { key: "clay", name: "Clay Content", abbreviation: "CLAY", description: "Estimated clay fraction", icon: Mountain },
  { key: "sand", name: "Sand Content", abbreviation: "SAND", description: "Estimated sand fraction", icon: Droplets },
] as const;

function readSelectedArea() {
  if (typeof window === "undefined") return { state: "", district: "", fieldName: "", geometry: null as any };
  let geometry = null;
  try {
    const saved = sessionStorage.getItem("uploadedBoundary");
    if (saved) geometry = JSON.parse(saved);
  } catch { geometry = null; }
  return {
    state: sessionStorage.getItem("monitoringState") || "",
    district: sessionStorage.getItem("monitoringDistrict") || "",
    fieldName: sessionStorage.getItem("uploadedFieldName") || "",
    geometry,
  };
}

function formatDepth(depth: string) {
  return depth.replace("cm", " cm").replace("-", "–");
}

export default function SoilCarbonPage() {
  const [selectedArea, setSelectedArea] = useState(readSelectedArea);
  const [soilData, setSoilData] = useState<SoilGridsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadSoilData = useCallback(async () => {
    setLoading(true);
    setError("");
    setSoilData(null);
    if (!selectedArea.geometry) {
      setError("No active monitoring boundary was found. Open Field Management, select a district or registered field, and click Activate District or Monitor first.");
      setLoading(false);
      return;
    }
    try {
      const response = await fetch("/api/soilgrids", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ state: selectedArea.state, district: selectedArea.district, fieldName: selectedArea.fieldName, geometry: selectedArea.geometry }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || data.message || "Soil-processing service is unavailable.");

      let result = data;
      if (data.job_id) {
        let completed = false;
        for (let attempt = 0; attempt < 90; attempt += 1) {
          await new Promise((resolve) => setTimeout(resolve, 5000));
          const statusResponse = await fetch(
            "/api/soilgrids?jobId=" + encodeURIComponent(data.job_id),
            { cache: "no-store" }
          );
          const statusData = await statusResponse.json();
          if (!statusResponse.ok) throw new Error(statusData.detail || statusData.message || "Unable to check soil-processing status.");
          if (statusData.status === "completed") {
            result = statusData.result;
            completed = true;
            break;
          }
          if (statusData.status === "failed") throw new Error(statusData.error || "Soil processing failed.");
        }
        if (!completed) throw new Error("Soil processing is taking longer than expected. The first request may take several minutes; please refresh and check again.");
      }

      if (!result.properties) throw new Error("The soil service returned an unexpected response.");
      setSoilData(result as SoilGridsData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load soil data.");
    } finally { setLoading(false); }
  }, [selectedArea]);


  useEffect(() => { loadSoilData(); }, [loadSoilData]);

  useEffect(() => {
    const refreshSelection = () => setSelectedArea(readSelectedArea());
    window.addEventListener("focus", refreshSelection);
    window.addEventListener("storage", refreshSelection);
    window.addEventListener("soil-area-changed", refreshSelection);
    return () => {
      window.removeEventListener("focus", refreshSelection);
      window.removeEventListener("storage", refreshSelection);
      window.removeEventListener("soil-area-changed", refreshSelection);
    };
  }, []);

  const socData = soilData?.properties?.soc;
  const socDepths = socData?.depths ?? [];
  const topsoilSOC = socDepths.find((item) => item.depth === "0-5cm");

  return (
    <div className="flex min-h-screen bg-[#F4F7F4]">
      <Sidebar />
      <main className="flex-1 min-w-0 p-6 md:p-8">
        <header className="mb-8">
          <p className="text-sm text-gray-500">Research Platform / Soil Carbon</p>
          <h1 className="text-3xl font-bold text-[#173D32] mt-2">Soil Properties</h1>
          <p className="text-gray-500 mt-2">Explore SoilGrids soil characteristics for the active monitoring boundary and six soil depth intervals.</p>
        </header>

        <section className="bg-white border border-gray-200 rounded-xl p-6 mb-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2"><MapPin className="text-green-700" size={22} /><h2 className="font-semibold text-lg text-[#173D32]">Study Area</h2></div>
              <p className="text-2xl font-bold text-[#173D32] mt-3">{selectedArea.fieldName || selectedArea.district || "No active area"}</p>
              <p className="text-sm text-gray-500 mt-1">{selectedArea.district ? selectedArea.district + ", " + selectedArea.state + ", India" : "Activate an area in Field Management"}</p>
              <p className="text-xs text-gray-400 mt-1">Analysis boundary: active field / selected AOI</p>
            </div>
            <button type="button" onClick={() => { setSelectedArea(readSelectedArea()); loadSoilData(); }} className="inline-flex items-center gap-2 rounded-lg border border-gray-200 px-4 py-2 text-sm font-medium text-[#173D32] hover:bg-gray-50">
              <RefreshCw size={16} /> Refresh data
            </button>
          </div>
        </section>

        <section className="bg-white border border-gray-200 rounded-xl p-6 mb-6">
          <div className="flex items-center gap-3"><Database className="text-green-700" size={25} /><div><h2 className="font-semibold text-lg text-[#173D32]">Soil data source</h2><p className="text-sm text-gray-500">ISRIC SoilGrids · Global soil property predictions · Q0.5</p></div></div>
          {loading ? <p className="mt-5 rounded-lg bg-blue-50 p-4 text-sm text-blue-800">Loading SoilGrids data for {selectedArea.district}...</p> :
            error ? <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-4"><div className="flex gap-3"><Info className="shrink-0 text-amber-700" size={20} /><div><p className="font-medium text-amber-900">SoilGrids data not available</p><p className="mt-1 text-sm text-amber-800">{error}</p><p className="mt-2 text-xs text-amber-800">The selected boundary is sent to the soil-processing service. Check that the Python service is deployed and configured, then refresh.</p></div></div></div> :
            <div className="mt-5 rounded-lg border border-blue-200 bg-blue-50 p-4"><div className="flex gap-3"><Info className="shrink-0 text-blue-700" size={20} /><div><p className="font-medium text-blue-900">SoilGrids results loaded</p><p className="mt-1 text-sm text-blue-800">Values are calculated from SoilGrids raster layers clipped to the active monitoring boundary. They are model predictions, not field measurements.</p>
                {(soilData?.unavailable_layers?.length ?? 0) > 0 && <p className="mt-2 text-sm text-amber-800">{soilData?.unavailable_layers?.length} of 30 property/depth layers could not be retrieved. Missing layers are left blank; no values are estimated or fabricated.</p>}</div></div></div>}
        </section>

        <section className="mb-8">
          <h2 className="text-xl font-semibold text-[#173D32] mb-4">Soil property indicators</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {propertyConfig.map((config) => {
              const Icon = config.icon;
              const property = soilData?.properties?.[config.key];
              const topValue = property?.depths?.find((item) => item.depth === "0-5cm");
              return <div key={config.key} className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm">
                <div className="flex items-center justify-between"><div className="p-3 bg-green-50 rounded-lg"><Icon className="text-green-700" size={23} /></div><span className="text-xs text-gray-400">{config.abbreviation}</span></div>
                <h3 className="font-semibold text-[#173D32] mt-4">{config.name}</h3><p className="text-sm text-gray-500 mt-1">{config.description}</p>
                <div className="mt-5 border-t border-gray-100 pt-4"><p className={`text-2xl font-bold ${topValue ? "text-green-700" : "text-gray-400"}`}>{loading ? "..." : topValue ? topValue.mean.toFixed(2) : "--"}</p><p className="mt-1 text-xs text-gray-400">Unit: {property?.unit ?? "—"}</p><p className={`mt-2 text-xs ${topValue ? "text-green-700" : "text-amber-600"}`}>{topValue ? "Available · 0–5 cm mean" : "Not available"}</p></div>
              </div>;
            })}
          </div>
        </section>

        <section className="bg-white border border-gray-200 rounded-xl p-6 mb-6">
          <div className="mb-6"><h2 className="text-xl font-semibold text-[#173D32]">Soil property depth profiles</h2><p className="mt-2 text-sm text-gray-500">Mean and median values for each property across the six SoilGrids depth intervals.</p></div>
          {loading ? <p className="text-sm text-gray-500">Loading depth profiles...</p> : error ? <p className="text-sm text-gray-500">Depth profiles will appear when this district's JSON is available.</p> :
            <div className="space-y-8">
              {propertyConfig.map((config) => {
                const property = soilData?.properties?.[config.key];
                const depths = property?.depths ?? [];
                const maxValue = Math.max(1, ...depths.map((item) => item.mean));
                return <div key={config.key}>
                  <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2"><h3 className="font-semibold text-[#173D32]">{config.name} ({property?.unit ?? "unit unavailable"})</h3><span className="text-xs text-gray-400">{depths.length} of 6 depth intervals</span></div>
                  {depths.length === 0 ? <p className="text-sm text-gray-400">No depth statistics found for this property.</p> :
                    <div className="space-y-4">{depths.map((item) => <div key={item.depth}>
                      <div className="mb-1 flex justify-between gap-3 text-sm"><span className="font-medium text-gray-700">{formatDepth(item.depth)}</span><span className="font-semibold text-[#173D32]">{item.mean.toFixed(2)} {property?.unit}</span></div>
                      <div className="h-3 w-full rounded-full bg-gray-100"><div className="h-3 rounded-full bg-green-700" style={{ width: `${Math.max(0, Math.min(100, (item.mean / maxValue) * 100))}%` }} /></div>
                      <p className="mt-1 text-xs text-gray-400">Median: {item.median.toFixed(2)} · Range: {item.minimum.toFixed(2)}–{item.maximum.toFixed(2)} {property?.unit} · {item.pixel_count.toLocaleString()} pixels</p>
                    </div>)}</div>}
                </div>;
              })}
            </div>}
          <div className="mt-6 border-t border-gray-100 pt-4"><p className="text-xs text-gray-400">Source: ISRIC SoilGrids, median prediction (Q0.5). Values are raster-derived district summaries.</p></div>
        </section>

        <section className="bg-white border border-gray-200 rounded-xl p-6">
          <h2 className="text-xl font-semibold text-[#173D32]">Soil carbon assessment</h2>
          <p className="mt-2 text-sm text-gray-500">SOC concentration is shown below. SOC stock (Mg C/ha) is not calculated by simply summing concentration values; it requires depth-specific bulk density and coarse-fragment information.</p>
          <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-lg bg-green-50 p-4"><p className="text-sm text-gray-600">Topsoil SOC concentration</p><p className="mt-2 text-2xl font-semibold text-green-800">{topsoilSOC ? topsoilSOC.mean.toFixed(2) : "--"}</p><p className="text-xs text-gray-500">{socData?.unit ?? "g/kg"} · 0–5 cm</p></div>
            <div className="rounded-lg bg-gray-50 p-4"><p className="text-sm text-gray-500">Available SOC depths</p><p className="mt-2 text-2xl font-semibold text-[#173D32]">{socDepths.length}</p><p className="text-xs text-gray-500">Out of 6 intervals</p></div>
            <div className="rounded-lg bg-amber-50 p-4"><p className="text-sm text-gray-500">SOC stock</p><p className="mt-2 text-2xl font-semibold text-amber-700">Pending</p><p className="text-xs text-gray-500">Mg C/ha · Requires additional inputs</p></div>
          </div>
        </section>
        <footer className="mt-8 text-xs text-gray-400">Cropland Carbon Score | Soil Properties Module</footer>
      </main>
    </div>
  );
}
