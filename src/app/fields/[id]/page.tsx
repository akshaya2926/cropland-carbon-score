
"use client";
import { Suspense } from "react";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Sidebar from "../../components/Sidebar";
import {
  MapPinned,
  ArrowLeft,
  Leaf,
  Sprout,
  Layers,
  FileText,
} from "lucide-react";

type FieldData = {
  id: string;
  name: string;
  file: string;
  format: string;
  features: number;
  geometry: string;
};

type GeoJSONData = {
  type: string;
  features: {
    geometry: {
      type: string;
      coordinates: any;
    } | null;
  }[];
};

const STORAGE_KEY = "carbon-score-fields";
const EARTH_RADIUS = 6371008.8;

// Calculate area of one polygon ring in square metres
function ringArea(ring: number[][]): number {
  let area = 0;

  for (let i = 0; i < ring.length; i++) {
    const current = ring[i];
    const next = ring[(i + 1) % ring.length];

    const lon1 = current[0] * Math.PI / 180;
    const lon2 = next[0] * Math.PI / 180;
    const lat1 = current[1] * Math.PI / 180;
    const lat2 = next[1] * Math.PI / 180;

    area += (lon2 - lon1) *
      (2 + Math.sin(lat1) + Math.sin(lat2));
  }

  return Math.abs(area * EARTH_RADIUS * EARTH_RADIUS / 2);
}

// Calculate polygon area, subtracting interior holes
function polygonArea(rings: number[][][]): number {
  if (!rings.length) return 0;

  let area = ringArea(rings[0]);

  for (let i = 1; i < rings.length; i++) {
    area -= ringArea(rings[i]);
  }

  return Math.max(0, area);
}

function calculateFieldArea(data: GeoJSONData): number {
  let totalArea = 0;

  for (const feature of data.features) {
    const geometry = feature.geometry;

    if (!geometry) continue;

    if (geometry.type === "Polygon") {
      totalArea += polygonArea(geometry.coordinates);
    }

    if (geometry.type === "MultiPolygon") {
      for (const polygon of geometry.coordinates) {
        totalArea += polygonArea(polygon);
      }
    }
  }

  return totalArea / 10000;
}

export function FieldDetailsContent() {
  const params = useParams();
  const router = useRouter();

  const fieldId = params.id as string;

  const [field, setField] = useState<FieldData | null>(null);
  const [area, setArea] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");

  useEffect(() => {
    try {
      const savedFields = sessionStorage.getItem(STORAGE_KEY);

      if (!savedFields) {
        setMessage("No registered field information found.");
        return;
      }

      const fields: FieldData[] = JSON.parse(savedFields);

      const selectedField = fields.find(
        (item) => item.id === fieldId
      );

      if (!selectedField) {
        setMessage("Field not found. Please register the field again.");
        return;
      }

      setField(selectedField);

      const savedGeometry = sessionStorage.getItem(
        `carbon-score-geometry-${fieldId}`
      );

      if (!savedGeometry) {
        setMessage("Field information found, but its boundary is missing.");
        return;
      }

      const geojson: GeoJSONData = JSON.parse(savedGeometry);

      const calculatedArea = calculateFieldArea(geojson);

      setArea(calculatedArea);

    } catch (error) {
      console.error("Field details error:", error);
      setMessage("Unable to load field information.");
    } finally {
      setLoading(false);
    }
  }, [fieldId]);

  return (
    <div className="flex min-h-screen bg-[#F4F7F4]">
      <Sidebar />

      <main className="flex-1 p-8">

        <button
          onClick={() => router.push("/fields")}
          className="flex items-center gap-2 text-green-700 mb-6"
        >
          <ArrowLeft size={20} />
          Back to Field Management
        </button>

        <p className="text-sm text-gray-500">
          Research Platform / Field Management / Details
        </p>

        <h1 className="text-3xl font-bold text-[#173D32] mt-3">
          Field Details
        </h1>

        {loading ? (
          <p className="mt-8 text-gray-500">
            Loading field information...
          </p>
        ) : message && !field ? (
          <div className="bg-red-50 text-red-700 rounded-lg p-5 mt-8">
            {message}
          </div>
        ) : field ? (

          <>
            {/* Field information */}

            <div className="bg-white rounded-xl shadow-sm border p-6 mt-8">

              <div className="flex items-center gap-3 mb-6">
                <MapPinned className="text-green-700" size={28} />

                <h2 className="text-xl font-semibold text-[#173D32]">
                  {field.name}
                </h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">

                <div>
                  <p className="text-sm text-gray-500">Field ID</p>
                  <p className="font-mono text-sm mt-2 break-all">
                    {field.id}
                  </p>
                </div>

                <div>
                  <p className="text-sm text-gray-500">Uploaded File</p>
                  <p className="mt-2">{field.file}</p>
                </div>

                <div>
                  <p className="text-sm text-gray-500">File Format</p>
                  <p className="mt-2">{field.format}</p>
                </div>

                <div>
                  <p className="text-sm text-gray-500">Geometry</p>
                  <p className="mt-2">{field.geometry}</p>
                </div>

                <div>
                  <p className="text-sm text-gray-500">Features</p>
                  <p className="mt-2">{field.features}</p>
                </div>

              </div>
            </div>

            {/* Area statistics */}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mt-6">

              <div className="bg-white rounded-xl border shadow-sm p-6">
                <div className="flex justify-between">
                  <p className="text-gray-500">Total Field Area</p>
                  <MapPinned className="text-green-700" />
                </div>

                <h2 className="text-3xl font-bold text-[#173D32] mt-5">
                  {area !== null ? area.toFixed(3) : "--"}
                </h2>

                <p className="text-sm text-gray-500 mt-2">
                  Hectares
                </p>
              </div>

              <div className="bg-white rounded-xl border shadow-sm p-6">
                <div className="flex justify-between">
                  <p className="text-gray-500">Registered Features</p>
                  <Layers className="text-green-700" />
                </div>

                <h2 className="text-3xl font-bold text-[#173D32] mt-5">
                  {field.features}
                </h2>

                <p className="text-sm text-gray-500 mt-2">
                  Geographic features
                </p>
              </div>

            </div>

            {/* Carbon assessment */}

            <div className="bg-white rounded-xl border shadow-sm p-6 mt-6">

              <div className="flex items-center gap-3">
                <Leaf className="text-green-700" size={28} />

                <h2 className="text-xl font-semibold text-[#173D32]">
                  Carbon Assessment
                </h2>
              </div>

              <p className="text-gray-500 mt-4">
                Satellite-based cropland carbon monitoring
                will be integrated in this section.
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mt-6">

                <div className="bg-green-50 rounded-lg p-5">
                  <Sprout className="text-green-700" />
                  <p className="text-gray-600 mt-3">
                    Soil Organic Carbon
                  </p>
                  <p className="text-xl font-semibold mt-2">
                    Pending assessment
                  </p>
                </div>

                <div className="bg-green-50 rounded-lg p-5">
                  <FileText className="text-green-700" />
                  <p className="text-gray-600 mt-3">
                    Carbon Credits
                  </p>
                  <p className="text-xl font-semibold mt-2">
                    Not calculated
                  </p>
                </div>

              </div>

            </div>

          </>
        ) : null}

      </main>
    </div>
  );
}

export default function FieldDetailsPage() {
  return (
    <Suspense fallback={<div>Loading field details...</div>}>
      <FieldDetailsContent />
    </Suspense>
  );
}