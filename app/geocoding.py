"""Geocoding utilities for Shipsy using OpenStreetMap Nominatim."""
from __future__ import annotations

import asyncio
import json
import logging
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from . import __version__

_LOGGER = logging.getLogger("shipsy.geocoding")

_NOMINATIM_BASE_URL = "https://nominatim.openstreetmap.org/search"
_USER_AGENT = f"Shipsy-AIS-Tracker/{__version__} (https://github.com/jakesamuelblack/shipsy)"

# In-memory query cache: { query_lower: (expire_timestamp, results) }
_GEOCODE_CACHE: dict[str, tuple[float, list[dict[str, Any]]]] = {}
_CACHE_TTL_SECONDS = 3600.0  # 1 hour cache
_NEGATIVE_CACHE_TTL_SECONDS = 10.0  # 10 second backoff for empty/failed lookups
_MAX_CACHE_ENTRIES = 500
_NOMINATIM_LOCK = asyncio.Lock()
_LAST_NOMINATIM_REQUEST_TIME: float = 0.0


def _create_ssl_context() -> ssl.SSLContext:
    try:
        import certifi

        return ssl.create_default_context(cafile=certifi.where())
    except Exception:
        return ssl.create_default_context()


def _nominatim_search_sync(query: str, limit: int = 5, timeout: float = 6.0) -> list[dict[str, Any]]:
    """Synchronous OpenStreetMap Nominatim geocoding lookup."""
    params = {
        "q": query,
        "format": "jsonv2",
        "limit": str(limit),
        "addressdetails": "1",
    }
    url = f"{_NOMINATIM_BASE_URL}?{urllib.parse.urlencode(params)}"
    headers = {
        "Accept": "application/json",
        "User-Agent": _USER_AGENT,
    }

    req = urllib.request.Request(url, headers=headers)
    ctx = _create_ssl_context()

    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
            if resp.status != 200:
                _LOGGER.warning("Nominatim geocode returned HTTP %s for query '%s'", resp.status, query)
                return []
            raw_data = resp.read().decode("utf-8", errors="replace")
            parsed = json.loads(raw_data)
    except urllib.error.URLError as err:
        if "CERTIFICATE_VERIFY_FAILED" in str(err):
            try:
                unverified_ctx = ssl._create_unverified_context()
                with urllib.request.urlopen(req, timeout=timeout, context=unverified_ctx) as resp:
                    if resp.status != 200:
                        return []
                    raw_data = resp.read().decode("utf-8", errors="replace")
                    parsed = json.loads(raw_data)
            except Exception as unv_err:
                _LOGGER.warning("Unverified SSL Nominatim request failed: %s", unv_err)
                return []
        else:
            _LOGGER.warning("Nominatim request error for '%s': %s", query, err)
            return []
    except Exception as exc:
        _LOGGER.warning("Unexpected error during geocoding lookup for '%s': %s", query, exc)
        return []

    if not isinstance(parsed, list):
        return []

    results: list[dict[str, Any]] = []
    for item in parsed:
        if not isinstance(item, dict):
            continue
        try:
            lat = round(float(item["lat"]), 6)
            lon = round(float(item["lon"]), 6)
            disp_name = str(item.get("display_name", "")).strip()
            name = str(item.get("name") or (disp_name.split(",")[0] if disp_name else "")).strip()
            results.append({
                "display_name": disp_name,
                "name": name,
                "lat": lat,
                "lon": lon,
                "type": item.get("type"),
                "category": item.get("category"),
                "importance": float(item.get("importance", 0.0)),
            })
        except (ValueError, KeyError, TypeError):
            continue

    return results


async def geocode_address(query: str, limit: int = 5) -> list[dict[str, Any]]:
    """Lookup latitude and longitude coordinates for an address or place name."""
    clean_query = query.strip()
    if len(clean_query) < 2:
        return []

    cache_key = clean_query.lower()
    now = time.monotonic()
    if cache_key in _GEOCODE_CACHE:
        expire_at, cached_res = _GEOCODE_CACHE[cache_key]
        if now < expire_at:
            return cached_res

    global _LAST_NOMINATIM_REQUEST_TIME
    try:
        async with _NOMINATIM_LOCK:
            elapsed = time.monotonic() - _LAST_NOMINATIM_REQUEST_TIME
            if elapsed < 1.0:
                await asyncio.sleep(1.0 - elapsed)
            _LAST_NOMINATIM_REQUEST_TIME = time.monotonic()
            results = await asyncio.to_thread(_nominatim_search_sync, clean_query, limit)
    except Exception as err:
        _LOGGER.warning("Async geocoding error: %s", err)
        return []

    if len(_GEOCODE_CACHE) >= _MAX_CACHE_ENTRIES:
        _GEOCODE_CACHE.pop(next(iter(_GEOCODE_CACHE)), None)
    ttl = _CACHE_TTL_SECONDS if results else _NEGATIVE_CACHE_TTL_SECONDS
    _GEOCODE_CACHE[cache_key] = (now + ttl, results)
    return results
