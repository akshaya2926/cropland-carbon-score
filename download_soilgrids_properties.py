"""
download_soilgrids_properties.py

Download and summarize all five SoilGrids properties for ANY district
present in All_India_Distwise_UID.zip.

Run from the project root:
    python .\download_soilgrids_properties.py --state Haryana --district Karnal

Use the exact state and district names from the app dropdown.
The Python script is independent of the browser: the selected dropdown values
must be passed as --state and --district (or supplied by a Next.js API route).

Outputs are written to:
    <PROJECT_DIR>/<STATE>_<DISTRICT>_SoilGrids_Results/
    public/data/soilgrids/<state>_<district>_soilgrids_summary.json

All five properties (SOC, BDOD, PHH2O, CLAY, SAND) are downloaded for
six standard depth intervals. This version does not reuse Karnal-only SOC
rasters, so it can process other districts too.
"""

from __future__ import annotations

import argparse
import json
import re
import time
import zipfile
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import rasterio
import requests
from rasterio.mask import mask
from shapely.geometry import mapping


# ---------------------------------------------------------------------
# 1. PROJECT PATHS
# ---------------------------------------------------------------------

PROJECT_DIR = Path(__file__).resolve().parent
DISTRICT_ZIP = PROJECT_DIR / "public" / "data" / "All_India_Distwise_UID.zip"
PUBLIC_OUTPUT_DIR = PROJECT_DIR / "public" / "data" / "soilgrids"

DEPTHS = [
    "0-5cm",
    "5-15cm",
    "15-30cm",
    "30-60cm",
    "60-100cm",
    "100-200cm",
]

# SoilGrids stored-value conversion factors.
PROPERTIES = {
    "soc": {"label": "Soil Organic Carbon", "unit": "g/kg", "factor": 10},
    "bdod": {"label": "Bulk Density", "unit": "g/cm³", "factor": 100},
    "phh2o": {"label": "Soil pH", "unit": "pH", "factor": 10},
    "clay": {"label": "Clay Content", "unit": "%", "factor": 10},
    "sand": {"label": "Sand Content", "unit": "%", "factor": 10},
}

QUANTILE = "Q0.5"
WCS_BASE = "https://maps.isric.org/mapserv"
SUBSETTING_CRS = "http://www.opengis.net/def/crs/EPSG/0/4326"
OUTPUT_CRS = "http://www.opengis.net/def/crs/EPSG/0/4326"
NODATA_VALUE = -32768


def safe_name(value: str) -> str:
    """Create a filesystem/JSON-safe name while retaining readability."""
    value = re.sub(r"[^A-Za-z0-9_-]+", "_", value.strip())
    return value.strip("_") or "district"


def parse_args():
    parser = argparse.ArgumentParser(
        description="Download SoilGrids data for the selected state and district."
    )
    parser.add_argument("--state", required=True, help="State name from the dropdown")
    parser.add_argument("--district", required=True, help="District name from the dropdown")
    parser.add_argument(
        "--overwrite",
        action="store_true",
        help="Download again even when raw raster files already exist.",
    )
    return parser.parse_args()


def load_selected_district(state_name: str, district_name: str):
    print("\n========== DISTRICT SETUP ==========")
    if not DISTRICT_ZIP.exists():
        raise FileNotFoundError(f"District ZIP not found: {DISTRICT_ZIP}")

    extract_dir = PROJECT_DIR / "data_temp" / "All_India_Distwise_UID"
    extract_dir.mkdir(parents=True, exist_ok=True)

    # Extract only when no shapefile has already been extracted.
    if not list(extract_dir.rglob("*.shp")):
        with zipfile.ZipFile(DISTRICT_ZIP, "r") as zf:
            zf.extractall(extract_dir)

    shapefiles = list(extract_dir.rglob("*.shp"))
    if not shapefiles:
        raise FileNotFoundError("No .shp file found inside the district ZIP.")

    districts = gpd.read_file(shapefiles[0])
    if districts.empty:
        raise ValueError("The district shapefile contains no features.")

    # Preserve the active geometry column before normalizing attribute names.
    active_geometry_name = districts.geometry.name
    rename_map = {
        col: str(col).upper().strip()
        for col in districts.columns
        if col != active_geometry_name
    }
    districts = districts.rename(columns=rename_map)
    districts = districts.set_geometry(active_geometry_name)

    for required in ("STATE", "DISTRICT"):
        if required not in districts.columns:
            raise ValueError(
                f"Required field {required!r} not found. "
                f"Available fields: {districts.columns.tolist()}"
            )

    state_match = districts["STATE"].astype(str).str.strip().str.casefold() == state_name.strip().casefold()
    district_match = districts["DISTRICT"].astype(str).str.strip().str.casefold() == district_name.strip().casefold()
    selected = districts.loc[state_match & district_match].copy()

    if selected.empty:
        available = (
            districts.loc[
                districts["STATE"].astype(str).str.strip().str.casefold()
                == state_name.strip().casefold(),
                "DISTRICT",
            ]
            .dropna()
            .astype(str)
            .sort_values()
            .unique()
            .tolist()
        )
        raise ValueError(
            f"District '{district_name}' was not found in state '{state_name}'. "
            f"Districts listed for this state include: {available[:40]}"
        )

    if selected.crs is None:
        raise ValueError(
            "The district shapefile has no CRS. Check that its .prj file "
            "is included in the ZIP."
        )

    selected = selected.to_crs("EPSG:4326")
    geom = selected.geometry.union_all()
    if geom is None or geom.is_empty:
        raise ValueError("Selected district has an empty geometry.")
    if not geom.is_valid:
        geom = geom.buffer(0)
    if geom.is_empty:
        raise ValueError("Selected district geometry is invalid after repair.")

    district_wgs84 = gpd.GeoDataFrame(
        {"state": [state_name], "district": [district_name]},
        geometry=[geom],
        crs="EPSG:4326",
    )

    west, south, east, north = district_wgs84.total_bounds
    print(f"Selected: {district_name}, {state_name}")
    print(f"Source CRS: {districts.crs}")
    print("Working CRS: EPSG:4326")
    print("Geometry:", geom.geom_type)
    print("Bounds:", (west, south, east, north))
    return district_wgs84, (west, south, east, north)


def download_coverage(session, property_code, depth, bounds, results_dir, overwrite=False):
    west, south, east, north = bounds
    coverage_id = f"{property_code}_{depth}_{QUANTILE}"
    output_path = results_dir / f"{property_code.upper()}_{depth}_Raw.tif"

    if output_path.exists() and not overwrite:
        try:
            with rasterio.open(output_path) as src:
                if src.width > 0 and src.height > 0:
                    print(f"Using existing raster: {output_path.name}")
                    return output_path
        except Exception:
            output_path.unlink(missing_ok=True)

    endpoint = f"{WCS_BASE}?map=/map/{property_code}.map"
    padding = 0.05
    params = [
        ("SERVICE", "WCS"),
        ("VERSION", "2.0.1"),
        ("REQUEST", "GetCoverage"),
        ("COVERAGEID", coverage_id),
        ("FORMAT", "GEOTIFF_INT16"),
        ("SUBSETTINGCRS", SUBSETTING_CRS),
        ("OUTPUTCRS", OUTPUT_CRS),
        ("SUBSET", f"X({west-padding},{east+padding})"),
        ("SUBSET", f"Y({south-padding},{north+padding})"),
    ]

    print(f"\nDownloading: {coverage_id}")
    for attempt in range(1, 4):
        try:
            response = session.get(endpoint, params=params, timeout=300)
            response.raise_for_status()
            content = response.content

            signatures = (b"II*\x00", b"MM\x00*", b"II+\x00", b"MM\x00+")
            if not content.startswith(signatures):
                raise RuntimeError(
                    "SoilGrids WCS did not return a GeoTIFF. "
                    f"Response begins: {content[:600]!r}"
                )

            temp_path = output_path.with_suffix(".download")
            temp_path.write_bytes(content)
            try:
                with rasterio.open(temp_path) as src:
                    print(f"Downloaded {src.width} x {src.height}; CRS={src.crs}")
                    if src.crs is None:
                        raise RuntimeError("Downloaded raster has no CRS.")
                temp_path.replace(output_path)
            except Exception:
                temp_path.unlink(missing_ok=True)
                raise
            return output_path

        except Exception as exc:
            print(f"Attempt {attempt}/3 failed for {coverage_id}: {exc}")
            if attempt == 3:
                raise
            time.sleep(5)


def clip_and_calculate(raw_path, property_code, depth, district_gdf, results_dir):
    masked_path = results_dir / f"{property_code.upper()}_{depth}_Masked.tif"

    with rasterio.open(raw_path) as src:
        if src.crs is None:
            raise ValueError(f"Raster CRS is missing: {raw_path}")
        district_in_raster_crs = district_gdf.to_crs(src.crs)
        shapes = [
            mapping(geom)
            for geom in district_in_raster_crs.geometry
            if geom is not None and not geom.is_empty
        ]
        if not shapes:
            raise ValueError("No valid district geometry available for raster clipping.")

        clipped, clipped_transform = mask(
            src, shapes, crop=True, filled=False, all_touched=False
        )
        band = clipped[0]
        valid = band.compressed().astype("float64")
        valid = valid[np.isfinite(valid)]

        profile = src.profile.copy()
        profile.update(
            driver="GTiff",
            height=clipped.shape[1],
            width=clipped.shape[2],
            transform=clipped_transform,
            count=1,
            dtype="int16",
            nodata=NODATA_VALUE,
            compress="deflate",
        )
        output = band.filled(NODATA_VALUE).astype("int16")
        with rasterio.open(masked_path, "w", **profile) as dst:
            dst.write(output, 1)

    if valid.size == 0:
        raise ValueError(
            f"No valid pixels inside {district_gdf.iloc[0]['district']} "
            f"for {property_code} {depth}."
        )

    factor = PROPERTIES[property_code]["factor"]
    valid /= factor
    info = PROPERTIES[property_code]
    stats = {
        "state": district_gdf.iloc[0]["state"],
        "district": district_gdf.iloc[0]["district"],
        "property": property_code,
        "property_name": info["label"],
        "depth": depth,
        "unit": info["unit"],
        "pixel_count": int(valid.size),
        "mean": float(np.mean(valid)),
        "median": float(np.median(valid)),
        "minimum": float(np.min(valid)),
        "maximum": float(np.max(valid)),
    }
    print(
        f"{property_code.upper()} | {depth} | "
        f"Mean: {stats['mean']:.3f} {info['unit']} | "
        f"Pixels: {stats['pixel_count']:,}"
    )
    return stats


def main():
    args = parse_args()
    state_name = args.state.strip()
    district_name = args.district.strip()
    state_key = safe_name(state_name)
    district_key = safe_name(district_name)

    results_dir = PROJECT_DIR / f"{state_key}_{district_key}_SoilGrids_Results"
    results_dir.mkdir(parents=True, exist_ok=True)
    PUBLIC_OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    district_gdf, bounds = load_selected_district(state_name, district_name)

    print("\n========== SOILGRIDS DOWNLOAD AND PROCESSING ==========")
    session = requests.Session()
    session.headers.update({"User-Agent": "CroplandCarbonScore/1.0"})
    all_statistics = []
    total = len(PROPERTIES) * len(DEPTHS)
    completed = 0

    for property_code in PROPERTIES:
        for depth in DEPTHS:
            completed += 1
            print(f"\n[{completed}/{total}] {property_code.upper()} - {depth}")
            raw_path = download_coverage(
                session,
                property_code,
                depth,
                bounds,
                results_dir,
                overwrite=args.overwrite,
            )
            stats = clip_and_calculate(
                raw_path, property_code, depth, district_gdf, results_dir
            )
            all_statistics.append(stats)

    df = pd.DataFrame(all_statistics)
    csv_path = results_dir / f"{state_key}_{district_key}_SoilGrids_Statistics.csv"
    df.to_csv(csv_path, index=False)

    dashboard_data = {
        "state": state_name,
        "district": district_name,
        "country": "India",
        "source": "ISRIC SoilGrids",
        "quantile": QUANTILE,
        "depth_intervals": DEPTHS,
        "properties": {},
    }

    for code, info in PROPERTIES.items():
        rows = df[df["property"] == code]
        dashboard_data["properties"][code] = {
            "label": info["label"],
            "unit": info["unit"],
            "depths": [
                {
                    "depth": row["depth"],
                    "pixel_count": int(row["pixel_count"]),
                    "mean": round(float(row["mean"]), 4),
                    "median": round(float(row["median"]), 4),
                    "minimum": round(float(row["minimum"]), 4),
                    "maximum": round(float(row["maximum"]), 4),
                }
                for _, row in rows.iterrows()
            ],
        }

    json_path = PUBLIC_OUTPUT_DIR / f"{state_key}_{district_key}_soilgrids_summary.json"
    with json_path.open("w", encoding="utf-8") as f:
        json.dump(dashboard_data, f, indent=2, ensure_ascii=False)

    print("\n==============================================")
    print("SOILGRIDS PROCESSING COMPLETED")
    print("==============================================")
    print(f"State: {state_name}")
    print(f"District: {district_name}")
    print(f"Properties: {len(PROPERTIES)}")
    print(f"Depth intervals: {len(DEPTHS)}")
    print(f"Property-depth combinations: {len(df)}")
    print(f"Statistics CSV: {csv_path}")
    print(f"Dashboard JSON: {json_path}")
    print(f"Raster output directory: {results_dir}")


if __name__ == "__main__":
    main()
