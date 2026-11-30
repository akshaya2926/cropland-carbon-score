# SoilGrids processing service

FastAPI + Rasterio service used by Cropland Carbon Score. It receives the active GeoJSON boundary from the Next.js app, requests SoilGrids WCS subsets, clips each raster to the boundary, and calculates mean, median, minimum, maximum and valid pixel count for five properties and six standard depths.

## Run locally (Windows PowerShell)

Use Python 3.12 for this geospatial service (Rasterio/GDAL wheels may not yet be available for Python 3.15):

```powershell
cd soil-service
py -3.12 -m venv .venv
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
- The API starts work as a background job and exposes a job-status endpoint. The current job registry is in memory, so run a single service worker and do not restart it while jobs are running. For production, move jobs/status to Redis or a database and use a persistent cache volume.
