
"use client";

import dynamic from "next/dynamic";
import Link from "next/link";

import Sidebar from "../components/Sidebar";

const MapView = dynamic(
  () => import("../components/MapView"),
  {
    ssr: false,
    loading: () => (
      <div className="p-8 text-green-700">
        Loading map...
      </div>
    ),
  }
);

export default function SatellitePage() {
  return (
    <div className="flex min-h-screen bg-[#F4F7F4]">

      <Sidebar />

      <main className="flex-1 p-8">

        <p className="text-sm text-gray-500">
          Research Platform / Satellite Monitoring
        </p>

        <div className="flex flex-wrap items-center justify-between gap-4 mt-2 mb-6">

          <div>
            <h1 className="text-3xl font-bold text-[#173D32]">
              Satellite Monitoring
            </h1>

            <p className="text-gray-500 mt-2">
              Satellite imagery and district boundary visualization.
            </p>
          </div>

          <div className="flex flex-wrap gap-3">

            <Link
              href="/soil-carbon"
              className="px-4 py-3 rounded-lg bg-green-800 text-white font-semibold hover:bg-green-900 transition"
            >
              Soil Carbon Dashboard
            </Link>

            <Link
              href="/fields"
              className="px-4 py-3 rounded-lg border bg-white text-green-800 hover:bg-green-50 transition"
            >
              Back to Field Management
            </Link>

          </div>

        </div>

        <div className="bg-white rounded-xl border shadow-sm p-5">

          <MapView key= "satellite-monitoring-map" />

        </div>

      </main>

    </div>
  );
}
