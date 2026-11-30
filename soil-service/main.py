from __future__ import annotations

import hashlib
import json
import os
import tempfile
import time
import uuid
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
import requests
from fastapi import BackgroundTasks, FastAPI, HTTPException
from rasterio.io import MemoryFile
from rasterio.mask import mask
from rasterio.warp import transform_geom
from shapely.geometry import shape, mapping

app = FastAPI(title="Cropland Carbon Score SoilGrids Service", version="0.1.0")
JOBS: dict[str, dict[str, Any]] = {}

CACHE_DIR = Path(os.getenv("SOIL_CACHE_DIR", "./soil-cache"))
CACHE_DIR.mkdir(parents=True, exist_ok=True)
WCS_ENDPOINT = "https://maps.isric.org/mapserv"
WCS_CRS = "http://www.opengis.net/def/crs/EPSG/0/4326"
DEPTHS = ["0-5cm", "5-15cm", "15-30cm", "30-60cm", "60-100cm", "100-200cm"]
PROPERTIES = {
    "soc": {"label": "Soil Organic Carbon", "unit": "g/kg", "scale": 10.0},
    "bdod": {"label": "Bulk Density", "unit": "kg/dm³", "scale": 100.0},
    "phh2o": {"label": "Soil pH", "unit": "pH", "scale": 10.0},
    "clay": {"label": "Clay Content", "unit": "g/kg", "scale": 10.0},
    "sand": {"label": "Sand Content", "unit": "g/kg", "scale": 10.0},
}
QUANTILE = "Q0.5"
USER_AGENT = "CroplandCarbonScore/0.1 (SoilGrids WCS client)"


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "soilgrids"}


def _cache_path(key: str) -> Path:
    return CACHE_DIR / (key + ".tif")


def _download_layer(prop: str, depth: str, bounds: tuple[float, float, float, float], key: str) -> Path:
    cached = _cache_path(key)
    if cached.exists() and cached.stat().st_size > 100:
        return cached

    west, south, east, north = bounds
    params = [
        ("SERVICE", "WCS"),
        ("VERSION", "2.0.1"),
        ("REQUEST", "GetCoverage"),
        ("COVERAGEID", f"{prop}_{depth}_{QUANTILE}"),
        ("FORMAT", "GEOTIFF_INT16"),
        ("SUBSETTINGCRS", WCS_CRS),
        ("OUTPUTCRS", WCS_CRS),
        ("SUBSET", f"Lat({south},{north})"),
        ("SUBSET", f"Long({west},{east})"),
    ]
    last_error = "Unknown WCS error"
    for attempt in range(3):
        try:
            response = requests.get(
                WCS_ENDPOINT,
                params={"map": f"/map/{prop}.map"},
                headers={"User-Agent": USER_AGENT},
                timeout=(20, 180),
                stream=False,
            ) if False else requests.get(
                WCS_ENDPOINT,
                params=[("map", f"/map/{prop}.map"), *params],
                headers={"User-Agent": USER_AGENT},
                timeout=(20, 180),
            )
            if response.status_code != 200:
                last_error = f"HTTP {response.status_code}: {response.text[:300]}"
                raise RuntimeError(last_error)
            content = response.content
            if len(content) < 100 or not content.startswith((b"II*\x00", b"MM\x00*")):
                last_error = content[:500].decode("utf-8", errors="replace")
                raise RuntimeError(f"WCS did not return a GeoTIFF: {last_error}")
            with tempfile.NamedTemporaryFile(dir=CACHE_DIR, suffix=".tif", delete=False) as tmp:
                tmp.write(content)
                temp_path = Path(tmp.name)
            temp_path.replace(cached)
            return cached
        except Exception as exc:
            last_error = str(exc)
            if attempt < 2:
                time.sleep(2 ** attempt)
    raise RuntimeError(last_error)


def _stats_for_layer(prop: str, depth: str, geometry: dict[str, Any], bounds: tuple[float, float, float, float], geometry_hash: str) -> tuple[str, str, dict[str, Any] | None, str | None]:
    key = hashlib.sha256(f"soilgrids-v2:{geometry_hash}:{prop}:{depth}:{QUANTILE}".encode()).hexdigest()
    try:
        path = _download_layer(prop, depth, bounds, key)
        with rasterio.open(path) as src:
            geom = geometry
            if src.crs and src.crs.to_epsg() != 4326:
                geom = transform_geom("EPSG:4326", src.crs, geometry)
            data, _ = mask(src, [geom], crop=True, filled=False)
            values = np.asarray(data[0].compressed(), dtype="float64")
            values = values[np.isfinite(values)]
            if src.nodata is not None:
                values = values[values != src.nodata]
            if values.size == 0:
                return prop, depth, None, "No valid SoilGrids pixels intersect the selected boundary."
            values = values / PROPERTIES[prop]["scale"]
            return prop, depth, {
                "depth": depth,
                "pixel_count": int(values.size),
                "mean": float(np.mean(values)),
                "median": float(np.median(values)),
                "minimum": float(np.min(values)),
                "maximum": float(np.max(values)),
            }, None
    except Exception as exc:
        return prop, depth, None, str(exc)


def _process_payload(payload: dict[str, Any]) -> dict[str, Any]:
    raw_geometry = payload.get("geometry")
    if not isinstance(raw_geometry, dict):
        raise HTTPException(status_code=400, detail="GeoJSON geometry or FeatureCollection is required.")

    try:
        if raw_geometry.get("type") == "FeatureCollection":
            features = raw_geometry.get("features") or []
            if not features:
                raise ValueError("FeatureCollection is empty.")
            from shapely.ops import unary_union
            geom_obj = unary_union([shape(feature["geometry"]) for feature in features if feature.get("geometry")])
        elif raw_geometry.get("type") == "Feature":
            geom_obj = shape(raw_geometry["geometry"])
        else:
            geom_obj = shape(raw_geometry)
        if geom_obj.is_empty or not geom_obj.is_valid:
            raise ValueError("Geometry is empty or invalid.")
        if geom_obj.geom_type not in ("Polygon", "MultiPolygon"):
            raise ValueError("Only Polygon and MultiPolygon AOIs are supported.")
        geometry = mapping(geom_obj)
        west, south, east, north = geom_obj.bounds
        if east - west > 5 or north - south > 5:
            raise ValueError("Selected AOI is too large for a single on-demand request (maximum 5 degrees in either direction).")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    geometry_hash = hashlib.sha256(json.dumps(geometry, sort_keys=True).encode()).hexdigest()
    bounds = (west, south, east, north)
    results: dict[str, list[dict[str, Any]]] = {name: [] for name in PROPERTIES}
    unavailable: list[dict[str, str]] = []

    # Keep concurrency low to avoid overwhelming the public ISRIC WCS service.
    with ThreadPoolExecutor(max_workers=3) as pool:
        futures = [
            pool.submit(_stats_for_layer, prop, depth, geometry, bounds, geometry_hash)
            for prop in PROPERTIES for depth in DEPTHS
        ]
        for future in as_completed(futures):
            prop, depth, stat, error = future.result()
            if stat is not None:
                results[prop].append(stat)
            else:
                unavailable.append({"property": prop, "depth": depth, "reason": error or "Unavailable"})

    properties: dict[str, Any] = {}
    for prop, config in PROPERTIES.items():
        ordered = {item["depth"]: item for item in results[prop]}
        properties[prop] = {
            "label": config["label"],
            "unit": config["unit"],
            "depths": [ordered[depth] for depth in DEPTHS if depth in ordered],
        }

    return {
        "state": payload.get("state", ""),
        "district": payload.get("district", ""),
        "field_name": payload.get("fieldName", ""),
        "country": "India",
        "source": "ISRIC SoilGrids",
        "quantile": QUANTILE,
        "depth_intervals": DEPTHS,
        "properties": properties,
        "unavailable_layers": unavailable,
        "analysis_boundary": "active GeoJSON boundary",
        "cache": "geometry/property/depth keyed GeoTIFF cache",
    }


def _run_job(job_id: str, payload: dict[str, Any]) -> None:
    JOBS[job_id]["status"] = "processing"
    try:
        result = _process_payload(payload)
        JOBS[job_id] = {"job_id": job_id, "status": "completed", "result": result}
    except Exception as exc:
        JOBS[job_id] = {"job_id": job_id, "status": "failed", "error": str(exc)}


@app.post("/api/soilgrids/analyze", status_code=202)
def start_analysis(payload: dict[str, Any], background_tasks: BackgroundTasks) -> dict[str, str]:
    if not isinstance(payload.get("geometry"), dict):
        raise HTTPException(status_code=400, detail="A valid GeoJSON geometry is required.")
    job_id = str(uuid.uuid4())
    JOBS[job_id] = {"job_id": job_id, "status": "queued"}
    background_tasks.add_task(_run_job, job_id, payload)
    return {"job_id": job_id, "status": "queued"}


@app.get("/api/soilgrids/jobs/{job_id}")
def get_job(job_id: str) -> dict[str, Any]:
    job = JOBS.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Soil-processing job was not found or the service restarted.")
    return job
