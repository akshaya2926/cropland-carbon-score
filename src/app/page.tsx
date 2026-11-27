
"use client";

import Sidebar from "./components/Sidebar";
import {
  MapPinned,
  Sprout,
  Leaf,
  FlaskConical,
  Satellite,
  TrendingUp,
} from "lucide-react";

const statistics = [
  {
    title: "Total Field Area",
    value: "--",
    unit: "Hectares",
    icon: MapPinned,
  },
  {
    title: "Fields Monitored",
    value: "0",
    unit: "Registered fields",
    icon: Sprout,
  },
  {
    title: "Soil Carbon Stock",
    value: "--",
    unit: "Tonnes of carbon",
    icon: Leaf,
  },
  {
    title: "Carbon Benefit",
    value: "--",
    unit: "Tonnes CO2 equivalent",
    icon: FlaskConical,
  },
];

export default function Home() {
  return (
    <div className="flex min-h-screen bg-[#F4F7F4]">

      {/* Navigation sidebar */}
      <Sidebar />

      {/* Main dashboard */}
      <main className="flex-1 p-8 overflow-x-hidden">

        <header className="mb-8">
          <p className="text-sm text-gray-500">
            Research Platform / Overview
          </p>

          <h1 className="text-3xl font-bold text-[#173D32] mt-2">
            Cropland Carbon Dashboard
          </h1>

          <p className="text-gray-500 mt-2">
            Satellite-based agricultural carbon monitoring
          </p>
        </header>

        {/* Statistics */}
        <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">

          {statistics.map((stat) => {
            const Icon = stat.icon;

            return (
              <div
                key={stat.title}
                className="bg-white p-6 rounded-xl border border-gray-200 shadow-sm"
              >
                <div className="flex justify-between items-center">
                  <p className="text-sm text-gray-500">
                    {stat.title}
                  </p>

                  <Icon size={24} className="text-green-700" />
                </div>

                <h2 className="text-3xl font-bold text-[#173D32] mt-5">
                  {stat.value}
                </h2>

                <p className="text-xs text-gray-400 mt-2">
                  {stat.unit}
                </p>
              </div>
            );
          })}

        </section>

        {/* Main panels */}
        <section className="grid grid-cols-1 xl:grid-cols-2 gap-6 mt-8">

          <div className="bg-white rounded-xl border p-6 shadow-sm">

            <div className="flex items-center gap-2">
              <MapPinned className="text-green-700" />
              <h2 className="font-semibold text-lg text-[#173D32]">
                Field Monitoring
              </h2>
            </div>

            <div className="h-72 flex flex-col items-center justify-center bg-gray-50 rounded-lg mt-5">

              <Satellite size={40} className="text-green-700 mb-3" />

              <p className="text-gray-500 font-medium">
                Interactive Field Map
              </p>

              <p className="text-gray-400 text-sm mt-2">
                Satellite imagery will appear here
              </p>

            </div>
          </div>

          <div className="bg-white rounded-xl border p-6 shadow-sm">

            <div className="flex items-center gap-2">
              <TrendingUp className="text-green-700" />
              <h2 className="font-semibold text-lg text-[#173D32]">
                Carbon Assessment
              </h2>
            </div>

            <div className="h-72 flex flex-col items-center justify-center bg-gray-50 rounded-lg mt-5">

              <Leaf size={40} className="text-green-700 mb-3" />

              <p className="text-gray-500 font-medium">
                Soil Carbon Analysis
              </p>

              <p className="text-gray-400 text-sm mt-2">
                Carbon assessment charts will appear here
              </p>

            </div>
          </div>

        </section>

        {/* Satellite monitoring */}
        <section className="bg-white rounded-xl border p-6 mt-6 shadow-sm">

          <div className="flex items-center gap-2">
            <Satellite className="text-green-700" />

            <h2 className="font-semibold text-lg text-[#173D32]">
              Satellite Data Monitoring
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mt-5">

            <div className="bg-green-50 rounded-lg p-5">
              <h3 className="font-semibold text-green-900">
                Sentinel-1 SAR
              </h3>

              <p className="text-sm text-gray-600 mt-2">
                VH and VV backscatter monitoring
              </p>
            </div>

            <div className="bg-green-50 rounded-lg p-5">
              <h3 className="font-semibold text-green-900">
                Sentinel-2 Optical
              </h3>

              <p className="text-sm text-gray-600 mt-2">
                NDVI, EVI and vegetation monitoring
              </p>
            </div>

          </div>

        </section>

        <footer className="mt-8 text-xs text-gray-400">
          Cropland Carbon Score | Research Edition
        </footer>

      </main>
    </div>
  );
}
