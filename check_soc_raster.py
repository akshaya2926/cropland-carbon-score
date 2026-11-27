import rasterio
import numpy as np

RASTER = "Karnal_SOC_0-5cm.tif"

print("=" * 55)
print("SOILGRIDS SOC RASTER INSPECTION")
print("=" * 55)

with rasterio.open(RASTER) as src:

    print("\nRaster information")
    print("CRS:", src.crs)
    print("Width:", src.width)
    print("Height:", src.height)
    print("Bands:", src.count)
    print("Data type:", src.dtypes)
    print("NoData:", src.nodata)
    print("Bounds:", src.bounds)
    print("Resolution:", src.res)

    data = src.read(1)

    valid = data != src.nodata if src.nodata is not None else np.isfinite(data)

    values = data[valid]

    print("\nPixel statistics")

    if values.size > 0:
        print("Valid pixels:", values.size)
        print("Minimum:", np.min(values))
        print("Maximum:", np.max(values))
        print("Mean:", np.mean(values))
        print("Median:", np.median(values))
        print("Standard deviation:", np.std(values))
    else:
        print("No valid pixels found!")

print("\nInspection completed.")