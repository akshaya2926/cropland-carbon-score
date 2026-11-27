
"""
download_karnal_all_depths.py

Downloads all six SoilGrids SOC Q0.5 depth layers
for Karnal district, masks them using the actual
district boundary, and generates statistics and a chart.

SOC conversion:
    Raw SoilGrids SOC values / 10 = g/kg

Outputs:
    Karnal_SoilGrids_Results/
        SOC_0-5cm_Masked.tif
        SOC_5-15cm_Masked.tif
        SOC_15-30cm_Masked.tif
        SOC_30-60cm_Masked.tif
        SOC_60-100cm_Masked.tif
        SOC_100-200cm_Masked.tif
        Karnal_SOC_All_Depths.csv
        Karnal_SOC_Depth_Profile.png
"""

import os
import zipfile
import tempfile
import requests

import geopandas as gpd
import rasterio
import numpy as np
import pandas as pd
import matplotlib.pyplot as plt

from rasterio.mask import mask


# ==========================================================
# 1. CONFIGURATION
# ==========================================================

SHAPEFILE_ZIP = r"public\data\All_India_Distwise_UID.zip"

DISTRICT_NAME = "Karnal"
OUTPUT_DIR = "Karnal_SoilGrids_Results"

WCS_ENDPOINT = (
    "https://maps.isric.org/mapserv"
)

MAP_PARAMETER = "/map/soc.map"

SUBSETTING_CRS = (
    "http://www.opengis.net/def/crs/EPSG/0/4326"
)

OUTPUT_CRS = (
    "http://www.opengis.net/def/crs/EPSG/0/4326"
)

DEPTH_LAYERS = [
    ("0-5cm", "soc_0-5cm_Q0.5"),
    ("5-15cm", "soc_5-15cm_Q0.5"),
    ("15-30cm", "soc_15-30cm_Q0.5"),
    ("30-60cm", "soc_30-60cm_Q0.5"),
    ("60-100cm", "soc_60-100cm_Q0.5"),
    ("100-200cm", "soc_100-200cm_Q0.5"),
]

# Create output directory
os.makedirs(OUTPUT_DIR, exist_ok=True)


# ==========================================================
# 2. LOAD DISTRICT BOUNDARY
# ==========================================================

print("=" * 65)
print("KARNAL SOILGRIDS SIX-DEPTH SOC PROCESSING")
print("=" * 65)

if not os.path.exists(SHAPEFILE_ZIP):
    raise FileNotFoundError(
        f"Shapefile ZIP not found: {SHAPEFILE_ZIP}"
    )

print("\nSTEP 1: Extracting district shapefile")

temp_dir = tempfile.mkdtemp(prefix="soilgrids_district_")

with zipfile.ZipFile(SHAPEFILE_ZIP, "r") as zip_ref:
    zip_ref.extractall(temp_dir)

shp_files = []

for root, dirs, files in os.walk(temp_dir):
    for filename in files:
        if filename.lower().endswith(".shp"):
            shp_files.append(
                os.path.join(root, filename)
            )

if not shp_files:
    raise FileNotFoundError(
        "No shapefile found inside the ZIP"
    )

gdf = gpd.read_file(shp_files[0])

if gdf.crs is None:
    raise ValueError("District shapefile has no CRS")

if "DISTRICT" not in gdf.columns:
    raise ValueError(
        "DISTRICT column not found in shapefile"
    )

district_gdf = gdf[
    gdf["DISTRICT"].astype(str).str.strip().str.lower()
    == DISTRICT_NAME.lower()
].copy()

if district_gdf.empty:
    raise ValueError(
        f"{DISTRICT_NAME} not found in district shapefile"
    )

district_gdf = district_gdf[
    district_gdf.geometry.notnull()
].copy()

district_gdf["geometry"] = (
    district_gdf.geometry.make_valid()
)

district_geometry = district_gdf.geometry.union_all()

print("District:", DISTRICT_NAME)
print("Matching features:", len(district_gdf))
print("Source CRS:", district_gdf.crs)
print("Geometry valid:", district_geometry.is_valid)


# ==========================================================
# 3. PREPARE WGS84 BOUNDING BOX
# ==========================================================

print("\nSTEP 2: Preparing WCS bounding box")

district_wgs84 = gpd.GeoSeries(
    [district_geometry],
    crs=district_gdf.crs
).to_crs("EPSG:4326").iloc[0]

minx, miny, maxx, maxy = district_wgs84.bounds

print("West:", minx)
print("South:", miny)
print("East:", maxx)
print("North:", maxy)


# ==========================================================
# 4. DOWNLOAD AND PROCESS EACH SOC DEPTH
# ==========================================================

session = requests.Session()

session.headers.update({
    "User-Agent": "Carbon-Score-SoilGrids-Research/1.0"
})

all_statistics = []

for index, (depth, coverage_id) in enumerate(
    DEPTH_LAYERS, start=1
):

    print("\n" + "=" * 65)
    print(f"PROCESSING DEPTH {index}/6: {depth}")
    print("=" * 65)

    raw_path = os.path.join(
        OUTPUT_DIR,
        f"SOC_{depth}_Raw.tif"
    )

    masked_path = os.path.join(
        OUTPUT_DIR,
        f"SOC_{depth}_Masked.tif"
    )

    # ------------------------------------------------------
    # 4A. DOWNLOAD WCS COVERAGE
    # ------------------------------------------------------

    print("\nDownloading:", coverage_id)

    params = {
        "map": MAP_PARAMETER,
        "SERVICE": "WCS",
        "VERSION": "2.0.1",
        "REQUEST": "GetCoverage",
        "COVERAGEID": coverage_id,
        "FORMAT": "GEOTIFF_INT16",
        "SUBSETTINGCRS": SUBSETTING_CRS,
        "OUTPUTCRS": OUTPUT_CRS,
        "SUBSET": [
            f"long({minx},{maxx})",
            f"lat({miny},{maxy})"
        ],
    }

    response = session.get(
        WCS_ENDPOINT,
        params=params,
        timeout=240
    )

    response.raise_for_status()

    content = response.content

    # Verify TIFF signature before saving
    tiff_signatures = (
        b"II*\x00",
        b"MM\x00*",
        b"II+\x00",
        b"MM\x00+",
    )

    if not any(
        content.startswith(signature)
        for signature in tiff_signatures
    ):
        error_text = content[:1000].decode(
            "utf-8", errors="replace"
        )

        raise RuntimeError(
            f"WCS did not return a valid TIFF for "
            f"{coverage_id}.\nResponse:\n{error_text}"
        )

    with open(raw_path, "wb") as file:
        file.write(content)

    print("Raw TIFF saved:", raw_path)
    print("Downloaded bytes:", len(content))

    # ------------------------------------------------------
    # 4B. OPEN AND MASK RASTER
    # ------------------------------------------------------

    print("\nMasking raster to district boundary")

    with rasterio.open(raw_path) as src:

        print("Raster CRS:", src.crs)
        print("Raster dimensions:", src.width, src.height)
        print("Data type:", src.dtypes)
        print("Source NoData:", src.nodata)

        if src.count != 1:
            raise ValueError(
                f"Expected one band in {coverage_id}"
            )

        raster_geometry = gpd.GeoSeries(
            [district_geometry],
            crs=district_gdf.crs
        ).to_crs(src.crs).iloc[0]

        masked_data, masked_transform = mask(
            src,
            [raster_geometry],
            crop=True,
            all_touched=False,
            filled=False
        )

        data = masked_data[0]

        inside_mask = ~np.ma.getmaskarray(data)

        raw_values = data.data[inside_mask]

        if raw_values.size == 0:
            raise ValueError(
                f"No valid pixels found for {coverage_id}"
            )

        # Retain zero values. Do not assume zero is NoData.
        raw_values = raw_values.astype(np.float64)

        # SoilGrids SOC: dg/kg to g/kg
        soc_values = raw_values / 10.0

        # --------------------------------------------------
        # 4C. SAVE MASKED GEOTIFF
        # --------------------------------------------------

        output_array = np.where(
            inside_mask,
            data.data,
            -9999
        ).astype(np.int16)

        profile = src.profile.copy()

        profile.update(
            driver="GTiff",
            height=output_array.shape[0],
            width=output_array.shape[1],
            transform=masked_transform,
            count=1,
            dtype="int16",
            nodata=-9999,
            compress="lzw"
        )

        with rasterio.open(
            masked_path,
            "w",
            **profile
        ) as dst:

            dst.write(output_array, 1)

        # --------------------------------------------------
        # 4D. CALCULATE STATISTICS
        # --------------------------------------------------

        zero_count = int(
            np.count_nonzero(raw_values == 0)
        )

        statistics = {
            "District": DISTRICT_NAME,
            "Depth": depth,
            "Coverage_ID": coverage_id,
            "Valid_Pixels": int(soc_values.size),
            "Zero_Pixels": zero_count,
            "Min_SOC_g_kg": float(np.min(soc_values)),
            "Max_SOC_g_kg": float(np.max(soc_values)),
            "Mean_SOC_g_kg": float(np.mean(soc_values)),
            "Median_SOC_g_kg": float(np.median(soc_values)),
            "Std_SOC_g_kg": float(np.std(soc_values)),
            "Raster_File": os.path.basename(masked_path),
        }

        all_statistics.append(statistics)

    print("\nDepth statistics")

    print("Valid pixels:", statistics["Valid_Pixels"])
    print("Zero pixels:", statistics["Zero_Pixels"])
    print("Minimum SOC:", statistics["Min_SOC_g_kg"])
    print("Maximum SOC:", statistics["Max_SOC_g_kg"])
    print("Mean SOC:", statistics["Mean_SOC_g_kg"])
    print("Median SOC:", statistics["Median_SOC_g_kg"])

    print("\nMasked raster saved:", masked_path)


# ==========================================================
# 5. SAVE COMBINED CSV
# ==========================================================

print("\n" + "=" * 65)
print("SAVING COMBINED STATISTICS")
print("=" * 65)

results_df = pd.DataFrame(all_statistics)

csv_path = os.path.join(
    OUTPUT_DIR,
    "Karnal_SOC_All_Depths.csv"
)

results_df.to_csv(
    csv_path,
    index=False,
    float_format="%.4f"
)

print("CSV saved:", csv_path)


# ==========================================================
# 6. GENERATE DEPTH PROFILE CHART
# ==========================================================

print("\nGenerating SOC depth profile chart")

plt.figure(figsize=(11, 6))

depth_labels = results_df["Depth"].tolist()
mean_values = results_df["Mean_SOC_g_kg"].tolist()
median_values = results_df["Median_SOC_g_kg"].tolist()

x = np.arange(len(depth_labels))
width = 0.36

plt.bar(
    x - width / 2,
    mean_values,
    width,
    label="Mean SOC"
)

plt.bar(
    x + width / 2,
    median_values,
    width,
    label="Median SOC"
)

plt.xticks(
    x,
    depth_labels
)

plt.xlabel("Soil depth interval")
plt.ylabel("Soil Organic Carbon (g/kg)")

plt.title(
    "Karnal District - SoilGrids SOC Depth Profile"
)

plt.legend()
plt.grid(
    axis="y",
    linestyle="--",
    alpha=0.4
)

plt.tight_layout()

chart_path = os.path.join(
    OUTPUT_DIR,
    "Karnal_SOC_Depth_Profile.png"
)

plt.savefig(
    chart_path,
    dpi=300,
    bbox_inches="tight"
)

plt.close()

print("Chart saved:", chart_path)


# ==========================================================
# 7. FINAL SUMMARY
# ==========================================================

print("\n" + "=" * 65)
print("ALL SIX SOC DEPTHS PROCESSED SUCCESSFULLY")
print("=" * 65)

print("\nDistrict:", DISTRICT_NAME)

print("\nCombined statistics:")
print(
    results_df[
        [
            "Depth",
            "Valid_Pixels",
            "Mean_SOC_g_kg",
            "Median_SOC_g_kg"
        ]
    ].to_string(index=False)
)

print("\nOutput directory:", OUTPUT_DIR)

print("\nGenerated files:")

for filename in sorted(os.listdir(OUTPUT_DIR)):
    print(" -", filename)

print("\nPROCESSING COMPLETED")
