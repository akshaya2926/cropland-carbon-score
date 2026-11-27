
"use client";

import dynamic from "next/dynamic";
import Sidebar from "../components/Sidebar";

const MapView = dynamic(
  () =>
    import("../components/MapView").then(
      (module) => module.default
    ),
  {
    ssr: false,
    loading: () => <p>Loading map...</p>,
  }
);

export default function MapPage() {
  return (
    <div className="flex min-h-screen bg-[#F4F7F4]">
      <Sidebar />

      <main className="flex-1 p-8">

        <p className="text-sm text-gray-500">
          Research Platform / Satellite Monitoring
        </p>

        <h1 className="text-3xl font-bold text-[#173D32] mt-2">
          Satellite Monitoring
        </h1>

        <p className="text-gray-500 mt-2 mb-6">
          Automatically loaded PDPL district boundary.
        </p>

        <div className="bg-white p-5 rounded-xl shadow-sm border">

          <h2 className="text-xl font-semibold text-[#173D32] mb-4">
            PDPL District Satellite Map
          </h2>

          <MapView />

        </div>

      </main>
    </div>
  );
}
