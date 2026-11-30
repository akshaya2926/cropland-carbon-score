# SoilGrids processing service

FastAPI + Rasterio service used by Cropland Carbon Score. It receives the active GeoJSON boundary from the Next.js app, requests SoilGrids WCS subsets, clips each raster to the boundary, and calculates mean, median, minimum, maximum and valid pixel count for five properties and six standard depths.

## Run locally (Windows PowerShell)

Use a Python environment with Rasterio/GDAL wheels available:

```powershell
cd soil-service
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000
```

Health check: http://127.0.0.1:8000/health

## Connect Vercel

Set the Vercel environment variable `SOIL_PROCESSOR_URL` to the deployed service base URL (no trailing slash), then redeploy the Next.js app.

## Notes

- The service uses the official ISRIC SoilGrids WCS subset service (not the paused REST point-query API).
- It caches each downloaded GeoTIFF by geometry hash, property, depth and quantile.
- WCS requests can fail intermittently; failed layers are returned under `unavailable_layers` and are not replaced with fabricated values.
- SoilGrids scaling factors are applied before returning units: SOC/clay/sand ÷10, BDOD ÷100, pH ÷10.
- This is an initial on-demand service. Large AOIs and first-time 30-layer processing may take several minutes; production deployment should use a background job queue and persistent cache volume.
