
import os
import zipfile
import tempfile

import geopandas as gpd
import rasterio
import numpy as np

from rasterio.mask import mask

# --------------------------------------------------
# INPUT FILES
# --------------------------------------------------

SHAPEFILE_ZIP = r"public\data\All_India_Distwise_UID.zip"
SOC_RASTER = r"Karnal_SOC_0-5cm.tif"

# OUTPUT FILES
OUTPUT_RASTER = r"Karnal_SOC_0-5cm_Masked.tif"
OUTPUT_CSV = r"Karnal_SOC_Statistics.csv"

DISTRICT_NAME = "Karnal"

# --------------------------------------------------
# STEP 1: EXTRACT DISTRICT SHAPEFILE
# --------------------------------------------------

print("=" * 60)
print("KARNAL SOIL ORGANIC CARBON ANALYSIS")
print("=" * 60)

if not os.path.exists(SHAPEFILE_ZIP):
    raise FileNotFoundError(SHAPEFILE_ZIP)

if not os.path.exists(SOC_RASTER):
    raise FileNotFoundError(SOC_RASTER)

temp_dir = tempfile.mkdtemp(prefix="karnal_shapefile_")

with zipfile.ZipFile(SHAPEFILE_ZIP, "r") as zip_ref:
    zip_ref.extractall(temp_dir)

shp_files = []

for root, dirs, files in os.walk(temp_dir):
    for file in files:
        if file.lower().endswith(".shp"):
            shp_files.append(os.path.join(root, file))

if not shp_files:
    raise FileNotFoundError("No .shp file found inside ZIP")

print("\nShapefile:", shp_files[0])

# --------------------------------------------------
# STEP 2: LOAD AND IDENTIFY KARNAL
# --------------------------------------------------

gdf = gpd.read_file(shp_files[0])

print("\nAvailable attribute columns:")
print(list(gdf.columns))

# Search all text columns for Karnal
text_columns = gdf.select_dtypes(
    include=["object", "string"]
).columns

matches = []

for column in text_columns:
    found = gdf[
        gdf[column].astype(str).str.strip().str.lower()
        == DISTRICT_NAME.lower()
    ]

    if not found.empty:
        matches.append((column, found))

if not matches:
    raise ValueError(
        "Karnal was not found. Check the district name and attributes."
    )

# Use the first matching attribute column
district_column, district_gdf = matches[0]

print("\nDistrict field:", district_column)
print("Matching features:", len(district_gdf))

# --------------------------------------------------
# STEP 3: PREPARE DISTRICT GEOMETRY
# --------------------------------------------------

if gdf.crs is None:
    raise ValueError("Shapefile CRS is missing")

district_gdf = district_gdf.copy()

district_gdf = district_gdf[
    district_gdf.geometry.notnull()
].copy()

district_gdf["geometry"] = district_gdf.geometry.make_valid()

# Merge multiple matching features if necessary
karnal_geometry = district_gdf.geometry.union_all()

print("\nDistrict CRS:", district_gdf.crs)
print("District geometry:", karnal_geometry.geom_type)
print("Geometry valid:", karnal_geometry.is_valid)

# --------------------------------------------------
# STEP 4: MASK SOC RASTER
# --------------------------------------------------

with rasterio.open(SOC_RASTER) as src:

    print("\nInput raster CRS:", src.crs)
    print("Input raster dimensions:", src.width, src.height)
    print("Input raster NoData:", src.nodata)

    # Convert district geometry to raster CRS
    district_raster_crs = gpd.GeoSeries(
        [karnal_geometry],
        crs=district_gdf.crs
    ).to_crs(src.crs).iloc[0]

    # Mask raster using actual district polygon
    masked_data, masked_transform = mask(
        src,
        [district_raster_crs],
        crop=True,
        all_touched=False,
        filled=False
    )

    data = masked_data[0]

    inside_mask = ~np.ma.getmaskarray(data)
    raw_values = data.data[inside_mask]

    if raw_values.size == 0:
        raise ValueError("No raster pixels intersect the district")

    # Preserve zero values; report them separately
    valid_values = raw_values.astype(np.float64)

    # SoilGrids SOC scaling: dg/kg to g/kg
    soc_values = valid_values / 10.0

    # --------------------------------------------------
    # STEP 5: SAVE MASKED RASTER
    # --------------------------------------------------

    output_data = np.where(
        inside_mask,
        data.data,
        -9999
    ).astype(np.int16)

    profile = src.profile.copy()

    profile.update(
        driver="GTiff",
        height=output_data.shape[0],
        width=output_data.shape[1],
        transform=masked_transform,
        count=1,
        dtype="int16",
        nodata=-9999,
        compress="lzw"
    )

    with rasterio.open(OUTPUT_RASTER, "w", **profile) as dst:
        dst.write(output_data, 1)

# --------------------------------------------------
# STEP 6: CALCULATE STATISTICS
# --------------------------------------------------

statistics = {
    "District": DISTRICT_NAME,
    "Depth": "0-5 cm",
    "Coverage": "soc_0-5cm_Q0.5",
    "Valid_Pixels": int(soc_values.size),
    "Zero_Pixels": int(np.count_nonzero(valid_values == 0)),
    "Min_SOC_g_kg": float(np.min(soc_values)),
    "Max_SOC_g_kg": float(np.max(soc_values)),
    "Mean_SOC_g_kg": float(np.mean(soc_values)),
    "Median_SOC_g_kg": float(np.median(soc_values)),
    "Std_SOC_g_kg": float(np.std(soc_values)),
}

import pandas as pd

pd.DataFrame([statistics]).to_csv(
    OUTPUT_CSV,
    index=False
)

# --------------------------------------------------
# STEP 7: PRINT RESULTS
# --------------------------------------------------

print("\n" + "=" * 60)
print("KARNAL DISTRICT SOC RESULTS")
print("=" * 60)

for key, value in statistics.items():
    print(f"{key}: {value}")

print("\nOutput files:")
print("Masked raster:", OUTPUT_RASTER)
print("Statistics CSV:", OUTPUT_CSV)

print("\nANALYSIS COMPLETED SUCCESSFULLY")
