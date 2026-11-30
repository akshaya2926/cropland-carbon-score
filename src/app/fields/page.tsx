
"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import Sidebar from "../components/Sidebar";
import shp from "shpjs";

import {
  MapPinned,
  Eye,
  Layers,
  CheckCircle,
  AlertCircle,
  Map,
  Pencil,
  RefreshCw,
} from "lucide-react";

type Geometry = {
  type: string;
  coordinates: any;
};

type DistrictFeature = {
  type: "Feature";
  properties: {
    STATE: string;
    DISTRICT: string;
    STATE_ID?: string | number;
    DIST_ID?: string | number;
    UNQ?: string;
  };
  geometry: Geometry;
};

type DistrictCollection = {
  type: "FeatureCollection";
  features: DistrictFeature[];
};

type FieldData = {
  id: string;
  name: string;
  file: string;
  format: string;
  features: number;
  geometry: string;
  state?: string;
  district?: string;
};

const STORAGE_KEY = "carbon-score-fields";
const DATA_URL = "/data/All_India_Distwise_UID.zip";

export default function FieldsPage() {
  const [districtData, setDistrictData] =
    useState<DistrictCollection | null>(null);

  const [states, setStates] = useState<string[]>([]);
  const [selectedState, setSelectedState] = useState("");
  const [selectedDistrict, setSelectedDistrict] = useState("");

  const [fields, setFields] = useState<FieldData[]>([]);

  const [fieldName, setFieldName] = useState("");

  const [loading, setLoading] = useState(true);
  const [registering, setRegistering] = useState(false);

  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);

  // Load registered fields
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(STORAGE_KEY);

      if (saved) {
        setFields(JSON.parse(saved));
      }
    } catch {
      console.error("Unable to load registered fields.");
    }
  }, []);

  // Load All India district shapefile
  useEffect(() => {
    let cancelled = false;

    async function loadDistricts() {
      try {
        setLoading(true);
        setMessage("");

        const response = await fetch(DATA_URL);

        if (!response.ok) {
          throw new Error(
            "All India district shapefile not found. Place All_India_Distwise_UID.zip inside public/data/."
          );
        }

        const buffer = await response.arrayBuffer();

        const result: any = await shp(buffer);

        let collection: any;

        if (Array.isArray(result)) {
          collection = {
            type: "FeatureCollection",
            features: result.flatMap(
              (item: any) => item.features || []
            ),
          };
        } else if (result.type === "FeatureCollection") {
          collection = result;
        } else if (result.type === "Feature") {
          collection = {
            type: "FeatureCollection",
            features: [result],
          };
        } else {
          throw new Error("Invalid district shapefile format.");
        }

        const validFeatures = collection.features.filter(
          (feature: any) =>
            feature.geometry &&
            feature.properties?.STATE &&
            feature.properties?.DISTRICT
        );

        if (validFeatures.length === 0) {
          throw new Error(
            "No valid STATE and DISTRICT attributes found."
          );
        }

        if (cancelled) return;

        const normalized: DistrictCollection = {
          type: "FeatureCollection",
          features: validFeatures,
        };

        setDistrictData(normalized);

        const stateNames = [
          ...new Set<string>(
            validFeatures.map(
              (feature: DistrictFeature) =>
                String(feature.properties.STATE).trim()
            )
          ),
        ].sort((a, b) => a.localeCompare(b));

        setStates(stateNames);

      } catch (err) {
        if (!cancelled) {
          setError(true);

          setMessage(
            err instanceof Error
              ? err.message
              : "Unable to load India district boundaries."
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadDistricts();

    return () => {
      cancelled = true;
    };
  }, []);

  // Filter districts according to selected state
  const districts = useMemo(() => {
    if (!districtData || !selectedState) return [];

    return [
      ...new Set(
        districtData.features
          .filter(
            (feature) =>
              String(feature.properties.STATE).trim() ===
              selectedState
          )
          .map((feature) =>
            String(feature.properties.DISTRICT).trim()
          )
      ),
    ].sort((a, b) => a.localeCompare(b));
  }, [districtData, selectedState]);

  // Selected district feature
  const selectedFeature = useMemo(() => {
    if (!districtData || !selectedState || !selectedDistrict) {
      return null;
    }

    return (
      districtData.features.find(
        (feature) =>
          String(feature.properties.STATE).trim() ===
            selectedState &&
          String(feature.properties.DISTRICT).trim() ===
            selectedDistrict
      ) || null
    );
  }, [districtData, selectedState, selectedDistrict]);

  // Handle state change
  function handleStateChange(value: string) {
    setSelectedState(value);
    setSelectedDistrict("");
    setFieldName("");
    setMessage("");
    setError(false);
  }

  // Activate selected district
  function activateDistrict() {
    if (!selectedFeature) {
      setError(true);
      setMessage("Please select a valid district.");
      return;
    }

    try {
      const geojson = {
        type: "FeatureCollection",
        features: [selectedFeature],
      };

      const name = `${selectedDistrict}, ${selectedState}`;

      sessionStorage.setItem(
        "uploadedBoundary",
        JSON.stringify(geojson)
      );

      sessionStorage.setItem(
        "uploadedFieldName",
        name
      );

      sessionStorage.setItem(
        "monitoringState",
        selectedState
      );

      sessionStorage.setItem(
        "monitoringDistrict",
        selectedDistrict
      );

      window.dispatchEvent(new Event("soil-area-changed"));

      setError(false);
      setMessage(
        `Successfully selected ${name}. You can now register this monitoring area or open satellite monitoring.`
      );

    } catch {
      setError(true);
      setMessage("Unable to activate the selected district.");
    }
  }

  // Register district
  function registerDistrict() {
    if (!selectedFeature) {
      setError(true);
      setMessage("Please select a state and district first.");
      return;
    }

    setRegistering(true);

    try {
      const geojson = {
        type: "FeatureCollection",
        features: [selectedFeature],
      };

      const name =
        fieldName.trim() ||
        `${selectedDistrict}, ${selectedState}`;

      const id = crypto.randomUUID();

      const newField: FieldData = {
        id,
        name,
        file: "All_India_Distwise_UID",
        format: "Shapefile",
        features: 1,
        geometry: selectedFeature.geometry.type,
        state: selectedState,
        district: selectedDistrict,
      };

      const updatedFields = [...fields, newField];

      sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(updatedFields)
      );

      sessionStorage.setItem(
        `carbon-score-geometry-${id}`,
        JSON.stringify(geojson)
      );

      // Make the newly registered district active
      sessionStorage.setItem(
        "uploadedBoundary",
        JSON.stringify(geojson)
      );

      sessionStorage.setItem(
        "uploadedFieldName",
        name
      );

      sessionStorage.setItem(
        "uploadedFieldId",
        id
      );

      sessionStorage.setItem(
        "monitoringState",
        selectedState
      );

      sessionStorage.setItem(
        "monitoringDistrict",
        selectedDistrict
      );

      window.dispatchEvent(new Event("soil-area-changed"));

      setFields(updatedFields);
      setFieldName("");

      setError(false);
      setMessage(
        `${name} has been successfully registered as a monitoring area.`
      );

    } catch {
      setError(true);
      setMessage("Unable to register this district.");
    } finally {
      setRegistering(false);
    }
  }

  // Open a previously registered field
  function openField(field: FieldData) {
    const savedGeometry = sessionStorage.getItem(
      `carbon-score-geometry-${field.id}`
    );

    if (!savedGeometry) {
      setError(true);
      setMessage("Registered field geometry was not found.");
      return;
    }

    sessionStorage.setItem(
      "uploadedBoundary",
      savedGeometry
    );

    sessionStorage.setItem(
      "uploadedFieldName",
      field.name
    );

    sessionStorage.setItem(
      "uploadedFieldId",
      field.id
    );

    if (field.state) {
      sessionStorage.setItem(
        "monitoringState",
        field.state
      );
    }

    if (field.district) {
      sessionStorage.setItem(
        "monitoringDistrict",
        field.district
      );
    }

    window.dispatchEvent(new Event("soil-area-changed"));
    window.location.href = "/satellite";
  }

  return (
    <div className="flex min-h-screen bg-[#F4F7F4]">

      <Sidebar />

      <main className="min-w-0 flex-1 p-5 md:p-8">

        {/* Page heading */}

        <div className="mb-6">

          <p className="text-sm font-semibold text-gray-600">
            Research Platform / Field Management
          </p>

          <h1 className="mt-2 text-3xl font-bold text-[#173D32]">
            Field Management
          </h1>

          <p className="mt-2 text-sm text-gray-700">
            Select and manage agricultural monitoring areas
            across India.
          </p>

        </div>

        {/* Satellite monitoring shortcut */}

        <div className="mb-6 flex flex-wrap gap-3">

          <Link
            href="/satellite"
            className="inline-flex items-center gap-3 rounded-xl bg-green-800 px-6 py-3 font-bold text-white shadow-md hover:bg-green-900"
          >
            <Eye size={20} />
            Open Satellite Monitoring
          </Link>

          <Link
            href="/satellite"
            className="inline-flex items-center gap-3 rounded-xl border border-green-700 bg-white px-6 py-3 font-bold text-green-900 hover:bg-green-50"
          >
            <Pencil size={20} />
            Draw Custom AOI
          </Link>

        </div>

        {/* All India selector */}

        <section className="mb-6 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">

          <div className="mb-6 flex items-center gap-3">

            <MapPinned size={28} className="text-green-700" />

            <div>
              <h2 className="text-xl font-bold text-[#173D32]">
                All India Monitoring Area Selection
              </h2>

              <p className="mt-1 text-sm font-medium text-gray-600">
                Choose a state and district from the national
                administrative boundary dataset.
              </p>
            </div>

          </div>

          {loading ? (

            <div className="flex items-center gap-3 rounded-lg bg-green-50 p-5 text-green-900">
              <RefreshCw className="animate-spin" size={20} />
              <span className="font-semibold">
                Loading All India district boundaries...
              </span>
            </div>

          ) : (

            <>
              {/* Dataset information */}

              <div className="mb-5 flex flex-wrap gap-3">

                <div className="rounded-lg bg-green-50 px-4 py-3">
                  <p className="text-xs font-semibold text-gray-600">
                    States / UTs
                  </p>

                  <p className="text-xl font-bold text-green-900">
                    {states.length}
                  </p>
                </div>

                <div className="rounded-lg bg-green-50 px-4 py-3">
                  <p className="text-xs font-semibold text-gray-600">
                    District Features
                  </p>

                  <p className="text-xl font-bold text-green-900">
                    {districtData?.features.length || 0}
                  </p>
                </div>

                <div className="rounded-lg bg-green-50 px-4 py-3">
                  <p className="text-xs font-semibold text-gray-600">
                    Coordinate System
                  </p>

                  <p className="text-xl font-bold text-green-900">
                    EPSG:4326
                  </p>
                </div>

              </div>

              {/* State and district dropdowns */}

              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">

                <div>
                  <label
                    htmlFor="state"
                    className="mb-2 block text-sm font-bold text-black"
                  >
                    Select State / Union Territory
                  </label>

                  <select
                    id="state"
                    value={selectedState}
                    onChange={(e) =>
                      handleStateChange(e.target.value)
                    }
                    className="w-full rounded-lg border border-gray-300 bg-white px-4 py-3 text-sm font-semibold text-black focus:outline-none focus:ring-2 focus:ring-green-600"
                  >
                    <option value="">
                      -- Select State / UT --
                    </option>

                    {states.map((state) => (
                      <option key={state} value={state}>
                        {state}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="district"
                    className="mb-2 block text-sm font-bold text-black"
                  >
                    Select District
                  </label>

                  <select
                    id="district"
                    value={selectedDistrict}
                    onChange={(e) => {
                      setSelectedDistrict(e.target.value);
                      setMessage("");
                      setError(false);
                    }}
                    disabled={!selectedState}
                    className="w-full rounded-lg border border-gray-300 bg-white px-4 py-3 text-sm font-semibold text-black focus:outline-none focus:ring-2 focus:ring-green-600 disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-500"
                  >
                    <option value="">
                      {selectedState
                        ? "-- Select District --"
                        : "-- Select State First --"}
                    </option>

                    {districts.map((district) => (
                      <option
                        key={district}
                        value={district}
                      >
                        {district}
                      </option>
                    ))}
                  </select>
                </div>

              </div>

              {/* Selected district information */}

              {selectedFeature && (
                <div className="mt-5 rounded-xl border border-green-200 bg-green-50 p-5">

                  <div className="mb-3 flex items-center gap-2">

                    <CheckCircle
                      className="text-green-700"
                      size={21}
                    />

                    <h3 className="font-bold text-green-900">
                      District Selected
                    </h3>

                  </div>

                  <div className="grid grid-cols-1 gap-3 text-sm md:grid-cols-3">

                    <div>
                      <p className="font-semibold text-gray-600">
                        State
                      </p>

                      <p className="font-bold text-black">
                        {selectedState}
                      </p>
                    </div>

                    <div>
                      <p className="font-semibold text-gray-600">
                        District
                      </p>

                      <p className="font-bold text-black">
                        {selectedDistrict}
                      </p>
                    </div>

                    <div>
                      <p className="font-semibold text-gray-600">
                        Geometry
                      </p>

                      <p className="font-bold text-black">
                        {selectedFeature.geometry.type}
                      </p>
                    </div>

                  </div>

                  <div className="mt-4 flex flex-wrap gap-3">

                    <button
                      type="button"
                      onClick={activateDistrict}
                      className="rounded-lg border border-green-800 bg-white px-5 py-2.5 text-sm font-bold text-green-900 hover:bg-green-100"
                    >
                      <Map size={17} className="mr-2 inline" />
                      Activate District
                    </button>

                    <Link
                      href="/satellite"
                      onClick={activateDistrict}
                      className="rounded-lg bg-green-800 px-5 py-2.5 text-sm font-bold text-white hover:bg-green-900"
                    >
                      <Eye size={17} className="mr-2 inline" />
                      Monitor on Map
                    </Link>

                  </div>

                </div>
              )}

              {/* Registration */}

              <div className="mt-6 border-t border-gray-200 pt-5">

                <h3 className="mb-4 font-bold text-[#173D32]">
                  Register Monitoring Area
                </h3>

                <label
                  htmlFor="fieldName"
                  className="mb-2 block text-sm font-bold text-black"
                >
                  Monitoring Area Name
                </label>

                <input
                  id="fieldName"
                  type="text"
                  value={fieldName}
                  onChange={(e) =>
                    setFieldName(e.target.value)
                  }
                  placeholder={
                    selectedDistrict
                      ? `Example: ${selectedDistrict} Agricultural Area`
                      : "Select a district first"
                  }
                  className="mb-5 w-full rounded-lg border border-gray-300 bg-white px-4 py-3 text-sm font-semibold text-black placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-green-600"
                />

                <button
                  type="button"
                  onClick={registerDistrict}
                  disabled={!selectedFeature || registering}
                  className="rounded-lg bg-green-800 px-6 py-3 text-sm font-bold text-white hover:bg-green-900 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {registering
                    ? "Registering..."
                    : "Register Selected District"}
                </button>

              </div>

            </>
          )}

          {/* Status message */}

          {message && (
            <div
              className={`mt-5 flex items-start gap-3 rounded-lg border p-4 ${
                error
                  ? "border-red-200 bg-red-50 text-red-800"
                  : "border-green-200 bg-green-50 text-green-900"
              }`}
            >
              {error ? (
                <AlertCircle size={20} />
              ) : (
                <CheckCircle size={20} />
              )}

              <p className="text-sm font-semibold">
                {message}
              </p>
            </div>
          )}

        </section>

        {/* Custom AOI section */}

        <section className="mb-6 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">

          <div className="flex items-start gap-4">

            <div className="rounded-lg bg-green-100 p-3">
              <Pencil size={25} className="text-green-800" />
            </div>

            <div className="flex-1">

              <h2 className="text-lg font-bold text-[#173D32]">
                Draw Custom Area of Interest
              </h2>

              <p className="mt-2 text-sm font-medium text-gray-700">
                Need to monitor only a portion of a district?
                Open the satellite map and use the polygon
                drawing tool to create, edit or delete a custom AOI.
              </p>

              <Link
                href="/satellite"
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-green-800 px-5 py-3 text-sm font-bold text-white hover:bg-green-900"
              >
                <Pencil size={18} />
                Open Map and Draw AOI
              </Link>

            </div>

          </div>

        </section>

        {/* Registered fields */}

        <section className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">

          <div className="mb-5 flex items-center gap-3">

            <Layers className="text-green-700" size={24} />

            <div>
              <h2 className="text-xl font-bold text-[#173D32]">
                Registered Monitoring Areas
              </h2>

              <p className="mt-1 text-sm text-gray-600">
                Your saved district monitoring areas.
              </p>
            </div>

          </div>

          {fields.length === 0 ? (

            <div className="rounded-lg bg-gray-50 p-8 text-center">

              <MapPinned
                size={35}
                className="mx-auto mb-3 text-gray-400"
              />

              <p className="font-semibold text-gray-700">
                No monitoring areas registered yet.
              </p>

              <p className="mt-1 text-sm text-gray-500">
                Select a state and district above to get started.
              </p>

            </div>

          ) : (

            <div className="overflow-x-auto">

              <table className="w-full border-collapse text-left text-sm">

                <thead className="bg-green-50 text-green-950">

                  <tr>
                    <th className="p-3 font-bold">Area Name</th>
                    <th className="p-3 font-bold">State</th>
                    <th className="p-3 font-bold">District</th>
                    <th className="p-3 font-bold">Source</th>
                    <th className="p-3 font-bold">Geometry</th>
                    <th className="p-3 font-bold">Action</th>
                  </tr>

                </thead>

                <tbody>

                  {fields.map((field) => (

                    <tr
                      key={field.id}
                      className="border-t border-gray-200 hover:bg-gray-50"
                    >

                      <td className="p-3 font-semibold text-gray-900">
                        {field.name}
                      </td>

                      <td className="p-3 font-medium text-gray-800">
                        {field.state || "-"}
                      </td>

                      <td className="p-3 font-medium text-gray-800">
                        {field.district || "-"}
                      </td>

                      <td className="p-3 text-gray-800">
                        {field.file}
                      </td>

                      <td className="p-3 text-gray-800">
                        {field.geometry}
                      </td>

                      <td className="p-3">

                        <button
                          type="button"
                          onClick={() => openField(field)}
                          className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-green-800 px-4 py-2 font-bold text-white hover:bg-green-900"
                        >
                          <Eye size={16} />
                          Monitor
                        </button>

                      </td>

                    </tr>

                  ))}

                </tbody>

              </table>

            </div>

          )}

        </section>

        {/* Footer information */}

        <div className="mt-5 text-xs font-medium text-gray-600">
          Boundary source: All_India_Distwise_UID | 
          Coordinate reference system: EPSG:4326
        </div>

      </main>

    </div>
  );
}
