
import Link from "next/link";
import {
  LayoutDashboard,
  Map,
  Satellite,
  Sprout,
  Calculator,
  FileBarChart,
  Leaf,
} from "lucide-react";

export default function Sidebar() {
  return (
    <aside className="w-64 min-h-screen bg-[#173D32] text-white p-5">

      {/* Logo */}
      <div className="flex items-center gap-3 mb-10">
        <Leaf size={30} className="text-green-300" />

        <div>
          <h1 className="font-bold text-lg">
            Carbon Score
          </h1>
          <p className="text-xs text-green-200">
            Research Platform
          </p>
        </div>
      </div>

      {/* Navigation */}
      <p className="text-xs uppercase tracking-wider text-green-300 mb-4">
        Main Menu
      </p>

      <nav className="space-y-2">

        <Link href="/" className="flex items-center gap-3 p-3 rounded-lg hover:bg-[#285C49]">
          <LayoutDashboard size={19} />
          Dashboard
        </Link>

        <Link href="/fields" className="flex items-center gap-3 p-3 rounded-lg hover:bg-[#285C49]">
          <Map size={19} />
          Field Management
        </Link>

        <Link href="/satellite" className="flex items-center gap-3 p-3 rounded-lg hover:bg-[#285C49]">
          <Satellite size={19} />
          Satellite Monitoring
        </Link>

        <Link href="/soil-carbon" className="flex items-center gap-3 p-3 rounded-lg hover:bg-[#285C49]">
          <Sprout size={19} />
          Soil Carbon
        </Link>

        <Link href="/carbon-assessment" className="flex items-center gap-3 p-3 rounded-lg hover:bg-[#285C49]">
          <Calculator size={19} />
          Carbon Assessment
        </Link>

        <Link href="/reports" className="flex items-center gap-3 p-3 rounded-lg hover:bg-[#285C49]">
          <FileBarChart size={19} />
          Research Reports
        </Link>

      </nav>

      {/* Footer */}
      <div className="mt-12 border-t border-green-800 pt-5">
        <p className="text-xs text-green-300">
          Cropland Carbon Monitoring
        </p>

        <p className="text-xs text-green-200 mt-2">
          Research Edition v1.0
        </p>
      </div>

    </aside>
  );
}
