"""Free Tide Prediction & Curve Engine for Nore.

Supports a zero-key fallback chain:
1. UKHO ADMIRALTY Official API (if UKHO_API_KEY env var is set)
2. UKHO ADMIRALTY EasyTide JSON Feed (zero API key, 700+ UK stations)
   - Automatically probes nearest stations and selects one with complete High & Low water predictions
   - Extracts official 30-minute predicted curve points and discrete High/Low events
   - Provides direct verification URL to official UKHO EasyTide tables
3. Open-Meteo Marine API (zero API key, global sea_level_height_msl fallback for overseas)
4. Astronomical Lunar Semidiurnal (M2 + S2) Harmonic Model (offline fallback)
"""
from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
import json
import logging
import math
import os
import re
import ssl
import time
from typing import Any
import urllib.error
import urllib.request
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from .geofence import haversine_km

_LOGGER = logging.getLogger("nore.tides")

# Curated UKHO station directory for instant coordinate matching without initial network round-trip.
# Standard Reference Ports with complete High & Low water predictions are prioritized.
_UK_STATIONS_FALLBACK: list[dict[str, Any]] = [
    {"id": "0523", "name": "Avonmouth (Port of Bristol)", "lat": 51.5100, "lon": -2.7150, "is_primary": True},
    {"id": "0524A", "name": "Portishead", "lat": 51.4950, "lon": -2.7533, "is_primary": False},
    {"id": "0520", "name": "Newport", "lat": 51.5500, "lon": -2.9833, "is_primary": True},
    {"id": "0515", "name": "Cardiff", "lat": 51.4567, "lon": -3.1633, "is_primary": True},
    {"id": "0514", "name": "Barry", "lat": 51.3950, "lon": -3.2650, "is_primary": True},
    {"id": "0526", "name": "Sharpness Dock", "lat": 51.7167, "lon": -2.4833, "is_primary": False},
    {"id": "0508", "name": "Swansea", "lat": 51.6117, "lon": -3.9217, "is_primary": True},
    {"id": "0495", "name": "Milford Haven", "lat": 51.7067, "lon": -5.0517, "is_primary": True},
    {"id": "0530", "name": "Ilfracombe", "lat": 51.2100, "lon": -4.1117, "is_primary": True},
    {"id": "0007", "name": "Falmouth", "lat": 50.1533, "lon": -5.0550, "is_primary": True},
    {"id": "0014", "name": "Plymouth (Devonport)", "lat": 50.3683, "lon": -4.1850, "is_primary": True},
    {"id": "0062", "name": "Southampton", "lat": 50.8967, "lon": -1.3950, "is_primary": True},
    {"id": "0065", "name": "Portsmouth", "lat": 50.8000, "lon": -1.1117, "is_primary": True},
    {"id": "0089", "name": "Dover", "lat": 51.1144, "lon": 1.3225, "is_primary": True},
    {"id": "0113", "name": "London Bridge", "lat": 51.5067, "lon": -0.0867, "is_primary": True},
    {"id": "0129", "name": "Felixstowe", "lat": 51.9567, "lon": 1.3467, "is_primary": True},
    {"id": "0453", "name": "Liverpool (Gladstone Dock)", "lat": 53.4500, "lon": -3.0183, "is_primary": True},
    {"id": "0225", "name": "Leith", "lat": 55.9883, "lon": -3.1817, "is_primary": True},
    {"id": "0407", "name": "Greenock", "lat": 55.9550, "lon": -4.7567, "is_primary": True},
    {"id": "0633", "name": "Belfast", "lat": 54.6167, "lon": -5.9167, "is_primary": True},
]

# Curated NOAA CO-OPS US Standard Reference Stations with zero-key access.
_NOAA_STATIONS_FALLBACK: list[dict[str, Any]] = [
    {"id": "8443970", "name": "Boston, MA", "lat": 42.3539, "lon": -71.0503},
    {"id": "8454000", "name": "Providence, RI", "lat": 41.8071, "lon": -71.4012},
    {"id": "8467150", "name": "Bridgeport, CT", "lat": 41.1733, "lon": -73.1817},
    {"id": "8518750", "name": "The Battery, NY (New York City)", "lat": 40.7006, "lon": -74.0142},
    {"id": "8531680", "name": "Sandy Hook, NJ", "lat": 40.4669, "lon": -74.0094},
    {"id": "8557380", "name": "Lewes, DE", "lat": 38.7828, "lon": -75.1192},
    {"id": "8570283", "name": "Ocean City Inlet, MD", "lat": 38.3283, "lon": -75.0917},
    {"id": "8575512", "name": "Annapolis, MD", "lat": 38.9833, "lon": -76.4800},
    {"id": "8638863", "name": "Chesapeake Bay Bridge Tunnel, VA", "lat": 36.9667, "lon": -76.1133},
    {"id": "8658120", "name": "Wilmington, NC", "lat": 34.2267, "lon": -77.9533},
    {"id": "8665530", "name": "Charleston, SC", "lat": 32.7817, "lon": -79.9250},
    {"id": "8670870", "name": "Fort Pulaski, GA (Savannah)", "lat": 32.0333, "lon": -80.9017},
    {"id": "8720030", "name": "Fernandina Beach, FL", "lat": 30.6717, "lon": -81.4650},
    {"id": "8720218", "name": "Mayport, FL (Jacksonville)", "lat": 30.3967, "lon": -81.4300},
    {"id": "8723214", "name": "Virginia Key, Biscayne Bay, FL (Miami)", "lat": 25.7314, "lon": -80.1619},
    {"id": "8724580", "name": "Key West, FL", "lat": 24.5550, "lon": -81.8067},
    {"id": "8726520", "name": "St. Petersburg, Tampa Bay, FL", "lat": 27.7600, "lon": -82.6267},
    {"id": "8729840", "name": "Pensacola, FL", "lat": 30.4044, "lon": -87.2112},
    {"id": "8737048", "name": "Mobile State Docks, AL", "lat": 30.7000, "lon": -88.0417},
    {"id": "8761724", "name": "Grand Isle, LA", "lat": 29.2633, "lon": -89.9567},
    {"id": "8771450", "name": "Galveston Pier 21, TX", "lat": 29.3100, "lon": -94.7933},
    {"id": "8779770", "name": "Port Isabel, TX", "lat": 26.0600, "lon": -97.2150},
    {"id": "9410170", "name": "San Diego, CA", "lat": 32.7142, "lon": -117.1736},
    {"id": "9410660", "name": "Los Angeles, CA", "lat": 33.7200, "lon": -118.2717},
    {"id": "9414290", "name": "San Francisco, CA", "lat": 37.8067, "lon": -122.4650},
    {"id": "9415144", "name": "Port Chicago, CA", "lat": 38.0567, "lon": -122.0400},
    {"id": "9419750", "name": "Crescent City, CA", "lat": 41.7450, "lon": -124.1833},
    {"id": "9439040", "name": "Astoria, OR", "lat": 46.2067, "lon": -123.7683},
    {"id": "9447130", "name": "Seattle, WA", "lat": 47.6017, "lon": -122.3383},
    {"id": "9449880", "name": "Friday Harbor, WA", "lat": 48.5450, "lon": -123.0133},
    {"id": "1612340", "name": "Honolulu, HI", "lat": 21.3067, "lon": -157.8667},
    {"id": "9455920", "name": "Anchorage, AK", "lat": 61.2383, "lon": -149.8883},
]

_CACHE_TTL_LIVE_SECONDS = 6 * 3600  # 6 hours for live API data
_CACHE_TTL_FALLBACK_SECONDS = 900   # 15 minutes for offline fallback


def _get_tz(tz_name: str | None) -> timezone | ZoneInfo:
    if not tz_name:
        tz_name = "Europe/London"
    try:
        return ZoneInfo(tz_name)
    except ZoneInfoNotFoundError:
        return timezone.utc


def _parse_iso_utc(dt_str: str) -> datetime:
    """Parse an ISO timestamp into an aware UTC datetime."""
    cleaned = dt_str.strip()
    if cleaned.endswith("Z"):
        cleaned = cleaned[:-1] + "+00:00"
    dt = datetime.fromisoformat(cleaned)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _create_ssl_context() -> ssl.SSLContext:
    """Create SSL context with fallback to unverified if certificates are missing."""
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except Exception:
        pass
    try:
        return ssl.create_default_context()
    except Exception:
        return ssl._create_unverified_context()


def _fetch_json_sync(url: str, headers: dict[str, str] | None = None, timeout: float = 8.0) -> Any:
    """Perform a synchronous HTTP GET and parse JSON using stdlib urllib with resilient SSL fallback."""
    req_headers = {
        "Accept": "application/json",
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
    }
    if headers:
        req_headers.update(headers)
    req = urllib.request.Request(url, headers=req_headers)
    ctx = _create_ssl_context()
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
            if resp.status != 200:
                return None
            raw = resp.read().decode("utf-8", errors="replace")
            return json.loads(raw)
    except urllib.error.URLError as err:
        if "CERTIFICATE_VERIFY_FAILED" in str(err):
            unverified_ctx = ssl._create_unverified_context()
            with urllib.request.urlopen(req, timeout=timeout, context=unverified_ctx) as resp:
                if resp.status != 200:
                    return None
                raw = resp.read().decode("utf-8", errors="replace")
                return json.loads(raw)
        raise


async def _fetch_json(url: str, headers: dict[str, str] | None = None, timeout: float = 8.0) -> Any:
    """Async wrapper around _fetch_json_sync."""
    return await asyncio.to_thread(_fetch_json_sync, url, headers, timeout)


def _cosine_interpolate(
    events: list[dict[str, Any]],
    start_utc: datetime,
    end_utc: datetime,
    step_minutes: int = 15,
) -> list[dict[str, Any]]:
    """Reconstruct a continuous tide curve from discrete High/Low events using harmonic cosine interpolation."""
    if len(events) < 2:
        return []

    sorted_ev = sorted(events, key=lambda e: e["dt_utc"])
    points: list[dict[str, Any]] = []
    total_steps = int((end_utc - start_utc).total_seconds() // (step_minutes * 60)) + 1

    for i in range(total_steps):
        t_utc = start_utc + timedelta(minutes=i * step_minutes)
        t_sec = t_utc.timestamp()

        # Find bracketing extrema [e1, e2]
        e1 = sorted_ev[0]
        e2 = sorted_ev[1]
        for idx in range(len(sorted_ev) - 1):
            if sorted_ev[idx]["dt_utc"] <= t_utc <= sorted_ev[idx + 1]["dt_utc"]:
                e1 = sorted_ev[idx]
                e2 = sorted_ev[idx + 1]
                break
        else:
            if t_utc > sorted_ev[-1]["dt_utc"]:
                e1 = sorted_ev[-2]
                e2 = sorted_ev[-1]

        t1 = e1["dt_utc"].timestamp()
        t2 = e2["dt_utc"].timestamp()
        h1 = float(e1["height_m"])
        h2 = float(e2["height_m"])

        span = max(1800.0, abs(t2 - t1))
        phase = math.pi * (t_sec - t1) / span
        height = (h1 + h2) / 2.0 + ((h1 - h2) / 2.0) * math.cos(phase)

        points.append({"dt_utc": t_utc, "height_m": round(height, 2)})

    return points


def _resample_series(
    series: list[dict[str, Any]],
    start_utc: datetime,
    end_utc: datetime,
    step_minutes: int = 15,
) -> list[dict[str, Any]]:
    """Resample an arbitrary time-series (e.g. 30-min UKHO occurrences) into a uniform step grid."""
    if not series:
        return []

    sorted_pts = sorted(series, key=lambda p: p["dt_utc"])
    points: list[dict[str, Any]] = []
    total_steps = int((end_utc - start_utc).total_seconds() // (step_minutes * 60)) + 1

    for i in range(total_steps):
        t_utc = start_utc + timedelta(minutes=i * step_minutes)
        t_sec = t_utc.timestamp()

        # Find bracketing points
        if t_utc <= sorted_pts[0]["dt_utc"]:
            points.append({"dt_utc": t_utc, "height_m": sorted_pts[0]["height_m"]})
            continue
        if t_utc >= sorted_pts[-1]["dt_utc"]:
            points.append({"dt_utc": t_utc, "height_m": sorted_pts[-1]["height_m"]})
            continue

        p1 = sorted_pts[0]
        p2 = sorted_pts[1]
        for idx in range(len(sorted_pts) - 1):
            if sorted_pts[idx]["dt_utc"] <= t_utc <= sorted_pts[idx + 1]["dt_utc"]:
                p1 = sorted_pts[idx]
                p2 = sorted_pts[idx + 1]
                break

        t1 = p1["dt_utc"].timestamp()
        t2 = p2["dt_utc"].timestamp()
        h1 = float(p1["height_m"])
        h2 = float(p2["height_m"])
        dt = t2 - t1
        frac = (t_sec - t1) / dt if dt > 0 else 0.0
        # Cosine s-curve interpolation between sample points for smooth appearance
        s_frac = (1.0 - math.cos(math.pi * frac)) / 2.0
        height = h1 + (h2 - h1) * s_frac

        points.append({"dt_utc": t_utc, "height_m": round(height, 2)})

    return points


class TideManager:
    """Fetches, caches, and interpolates tidal curve and high/low tide events."""

    def __init__(self) -> None:
        self._stations_cache: list[dict[str, Any]] | None = None
        self._prediction_cache: dict[str, dict[str, Any]] = {}

    async def _find_candidate_uk_stations(
        self, lat: float, lon: float, max_dist_km: float = 75.0
    ) -> list[dict[str, Any]]:
        """Return UKHO stations within range sorted by distance from (lat, lon)."""
        stations = self._stations_cache
        if not stations:
            try:
                payload = await _fetch_json(
                    "https://easytide.admiralty.co.uk/Home/GetStations",
                    timeout=5.0,
                )
                features = payload.get("features") if isinstance(payload, dict) else None
                if isinstance(features, list) and features:
                    parsed: list[dict[str, Any]] = []
                    for f in features:
                        props = f.get("properties") or {}
                        geom = f.get("geometry") or {}
                        coords = geom.get("coordinates") or []
                        sid = props.get("Id") or props.get("id")
                        sname = props.get("Name") or props.get("name")
                        if sid and sname and len(coords) >= 2:
                            parsed.append(
                                {
                                    "id": str(sid),
                                    "name": str(sname),
                                    "lon": float(coords[0]),
                                    "lat": float(coords[1]),
                                }
                            )
                    if parsed:
                        self._stations_cache = parsed
                        stations = parsed
            except Exception as err:  # noqa: BLE001
                _LOGGER.debug("EasyTide station list lookup fell back to built-in table: %s", err)

        pool = stations or _UK_STATIONS_FALLBACK
        candidates: list[dict[str, Any]] = []
        for st in pool:
            d = haversine_km(lat, lon, float(st["lat"]), float(st["lon"]))
            if d <= max_dist_km:
                candidates.append({**st, "distance_km": round(d, 1)})

        candidates.sort(key=lambda s: s["distance_km"])
        return candidates

    async def _fetch_ukho_official(
        self, station: dict[str, Any], api_key: str
    ) -> dict[str, Any] | None:
        """Fetch High/Low tidal events from official UKHO Discovery API."""
        sid = station["id"]
        url = f"https://admiraltyapi.azure-api.net/uktidalapi/api/V1/Stations/{sid}/TidalEvents"
        raw_events = await _fetch_json(
            url,
            headers={"Ocp-Apim-Subscription-Key": api_key},
            timeout=7.0,
        )
        if not isinstance(raw_events, list) or len(raw_events) < 4:
            return None

        events: list[dict[str, Any]] = []
        for ev in raw_events:
            dt_str = ev.get("DateTime") or ev.get("dateTime")
            ev_type = ev.get("EventType") or ev.get("eventType")
            height = ev.get("Height") if ev.get("Height") is not None else ev.get("height")
            if not dt_str or height is None:
                continue
            is_high = str(ev_type) in ("HighWater", "0", "High")
            events.append(
                {
                    "type": "H" if is_high else "L",
                    "dt_utc": _parse_iso_utc(str(dt_str)),
                    "height_m": round(float(height), 2),
                }
            )

        highs = [e for e in events if e["type"] == "H"]
        lows = [e for e in events if e["type"] == "L"]
        if not highs or not lows:
            return None

        now_utc = datetime.now(timezone.utc)
        series = _cosine_interpolate(
            events,
            now_utc - timedelta(hours=36),
            now_utc + timedelta(hours=48),
            step_minutes=15,
        )
        clean_name = station["name"].title().replace("Port Of Bristol (Avonmouth)", "Avonmouth")
        return {
            "station_id": sid,
            "station_name": clean_name,
            "source": "ukho_official",
            "source_label": "UK Hydrographic Office (Official Tidal API)",
            "verification_url": f"https://easytide.admiralty.co.uk/?stationId={sid}",
            "reference_datum": "Chart Datum (LAT)",
            "events": events,
            "series": series,
        }

    async def _fetch_easytide(
        self, station: dict[str, Any]
    ) -> dict[str, Any] | None:
        """Fetch complete High/Low events and continuous curve from UKHO EasyTide JSON endpoint."""
        sid = station["id"]
        url = f"https://easytide.admiralty.co.uk/Home/GetPredictionData?stationId={sid}"
        data = await _fetch_json(url, timeout=7.0)
        if not isinstance(data, dict):
            return None

        # Check footer notes: if station dries out (e.g. secondary drying port like Portishead),
        # skip it so candidate loop selects the primary standard port (e.g. Avonmouth)
        footer_note = str(data.get("footerNote") or "")
        if "LW data not available" in footer_note or "dries out" in footer_note:
            _LOGGER.debug("Station %s has no LW data (%s), trying next", sid, footer_note)
            return None

        raw_events = data.get("tidalEventList") or []
        events: list[dict[str, Any]] = []
        for ev in raw_events:
            dt_str = ev.get("dateTime") or ev.get("DateTime")
            ev_type = ev.get("eventType") if ev.get("eventType") is not None else ev.get("EventType")
            height = ev.get("height") if ev.get("height") is not None else ev.get("Height")
            if not dt_str or height is None:
                continue
            is_high = ev_type in (0, "0", "HighWater", "High")
            events.append(
                {
                    "type": "H" if is_high else "L",
                    "dt_utc": _parse_iso_utc(str(dt_str)),
                    "height_m": round(float(height), 2),
                }
            )

        highs = [e for e in events if e["type"] == "H"]
        lows = [e for e in events if e["type"] == "L"]
        if len(highs) < 2 or len(lows) < 2:
            _LOGGER.debug("Station %s missing High or Low events (%d H, %d L)", sid, len(highs), len(lows))
            return None

        # Prefer official 30-minute occurrences curve provided directly by UKHO
        raw_occ = data.get("tidalHeightOccurrenceList") or []
        occ_pts: list[dict[str, Any]] = []
        for o in raw_occ:
            dt_s = o.get("dateTime")
            h_v = o.get("height")
            if dt_s and h_v is not None:
                occ_pts.append(
                    {
                        "dt_utc": _parse_iso_utc(str(dt_s)),
                        "height_m": round(float(h_v), 2),
                    }
                )

        now_utc = datetime.now(timezone.utc)
        start_w = now_utc - timedelta(hours=36)
        end_w = now_utc + timedelta(hours=48)

        if len(occ_pts) >= 20:
            series = _resample_series(occ_pts, start_w, end_w, step_minutes=15)
        else:
            series = _cosine_interpolate(events, start_w, end_w, step_minutes=15)

        raw_name = str(station.get("name") or "Local Tide")
        # Format station display name cleanly (e.g. "PORT OF BRISTOL (AVONMOUTH)" -> "Avonmouth")
        clean_name = raw_name
        if "AVONMOUTH" in raw_name.upper():
            clean_name = "Avonmouth"
        elif "PORTISHEAD" in raw_name.upper():
            clean_name = "Portishead"
        else:
            clean_name = raw_name.title()

        return {
            "station_id": sid,
            "station_name": clean_name,
            "source": "ukho_easytide",
            "source_label": "UK Hydrographic Office (Admiralty EasyTide)",
            "verification_url": f"https://easytide.admiralty.co.uk/?stationId={sid}",
            "reference_datum": "Chart Datum (LAT)",
            "events": events,
            "series": series,
        }

    async def _fetch_noaa_coops(
        self, station: dict[str, Any], datum: str = "MLLW"
    ) -> dict[str, Any] | None:
        """Fetch predicted tidal events and harmonic series from NOAA CO-OPS REST API."""
        sid = str(station["id"]).strip()
        clean_name = str(station.get("name") or f"NOAA Station {sid}").strip()
        noaa_datum = "MSL" if datum.upper() == "MSL" else "MLLW"

        now_utc = datetime.now(timezone.utc)
        begin_dt = now_utc - timedelta(hours=24)
        begin_str = begin_dt.strftime("%Y%m%d")

        url = (
            "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter"
            f"?begin_date={begin_str}&range=72"
            f"&station={sid}&product=predictions"
            f"&datum={noaa_datum}&time_zone=gmt&units=metric&interval=hilo&format=json"
        )
        payload = await _fetch_json(url, timeout=7.0)
        if not isinstance(payload, dict) or "error" in payload:
            return None
        raw_preds = payload.get("predictions")
        if not isinstance(raw_preds, list) or len(raw_preds) < 4:
            return None

        events: list[dict[str, Any]] = []
        for p in raw_preds:
            t_str = p.get("t")
            v_str = p.get("v")
            type_str = str(p.get("type", "")).upper()
            if not t_str or v_str is None or type_str not in ("H", "L"):
                continue
            try:
                # NOAA t format: "YYYY-MM-DD HH:MM"
                dt_utc = datetime.strptime(t_str, "%Y-%m-%d %H:%M").replace(tzinfo=timezone.utc)
                height = float(v_str)
                events.append({
                    "type": type_str,
                    "dt_utc": dt_utc,
                    "height_m": round(height, 2),
                })
            except Exception:
                continue

        if len(events) < 4:
            return None

        start_utc = now_utc - timedelta(hours=36)
        end_utc = now_utc + timedelta(hours=48)
        series = _cosine_interpolate(events, start_utc, end_utc, step_minutes=15)

        ref_datum_label = "Mean Lower Low Water (MLLW)" if noaa_datum == "MLLW" else "Mean Sea Level (MSL)"
        return {
            "station_id": sid,
            "station_name": clean_name,
            "source": "noaa_coops",
            "source_label": "NOAA CO-OPS (Center for Operational Oceanographic Products and Services)",
            "verification_url": f"https://tidesandcurrents.noaa.gov/stationhome.html?id={sid}",
            "reference_datum": ref_datum_label,
            "events": events,
            "series": series,
        }

    async def _fetch_worldtides(
        self, lat: float, lon: float, api_key: str, datum: str = "LAT"
    ) -> dict[str, Any] | None:
        """Fetch tide predictions from WorldTides API using user-provided key."""
        clean_key = str(api_key).strip()
        if not clean_key:
            return None
        url = (
            "https://www.worldtides.info/api/v3"
            f"?heights&extremes&lat={lat:.4f}&lon={lon:.4f}"
            f"&key={clean_key}&days=3&step=1800"
        )
        data = await _fetch_json(url, timeout=7.0)
        if not isinstance(data, dict) or "error" in data:
            return None
        raw_extremes = data.get("extremes") or []
        events: list[dict[str, Any]] = []
        for ex in raw_extremes:
            dt_ts = ex.get("dt")
            ex_type = str(ex.get("type", "")).upper()
            h = ex.get("height")
            if dt_ts is None or h is None:
                continue
            events.append({
                "type": "H" if "HIGH" in ex_type or ex_type == "H" else "L",
                "dt_utc": datetime.fromtimestamp(dt_ts, tz=timezone.utc),
                "height_m": round(float(h), 2),
            })
        if len(events) < 4:
            return None
        now_utc = datetime.now(timezone.utc)
        series = _cosine_interpolate(
            events, now_utc - timedelta(hours=36), now_utc + timedelta(hours=48), step_minutes=15
        )
        station_name = data.get("station") or f"WorldTides ({lat:.2f}, {lon:.2f})"
        return {
            "station_id": None,
            "station_name": station_name,
            "source": "worldtides",
            "source_label": "WorldTides API",
            "verification_url": "https://www.worldtides.info",
            "reference_datum": data.get("datum", "Chart Datum (LAT)"),
            "events": events,
            "series": series,
        }

    async def list_candidate_stations(
        self, lat: float, lon: float, provider: str = "AUTO"
    ) -> list[dict[str, Any]]:
        """List nearby tide stations across supported providers for selection in Settings."""
        prov = (provider or "AUTO").upper()
        candidates: list[dict[str, Any]] = []

        # UKHO candidate stations
        if prov in ("AUTO", "UKHO"):
            uk_candidates = await self._find_candidate_uk_stations(lat, lon, max_dist_km=300.0)
            for st in uk_candidates:
                sid = str(st["id"])
                # Standard reference ports vs drying secondary ports
                is_prim = st.get("is_primary")
                if is_prim is None:
                    is_prim = sid not in ("0524", "0524A", "0526")
                name_suffix = "" if is_prim else " (Secondary - Dries at LW)"
                candidates.append({
                    "id": sid,
                    "name": f"{st['name']}{name_suffix}",
                    "raw_name": str(st["name"]),
                    "distance_km": round(float(st["distance_km"]), 1),
                    "lat": float(st["lat"]),
                    "lon": float(st["lon"]),
                    "provider": "UKHO",
                    "reference_datum": "Chart Datum (LAT)",
                    "is_primary": is_prim,
                })

        # NOAA candidate stations
        if prov in ("AUTO", "NOAA"):
            for st in _NOAA_STATIONS_FALLBACK:
                d = haversine_km(lat, lon, float(st["lat"]), float(st["lon"]))
                if d <= 600.0 or (prov == "NOAA" and d <= 3000.0):
                    candidates.append({
                        "id": str(st["id"]),
                        "name": str(st["name"]),
                        "raw_name": str(st["name"]),
                        "distance_km": round(d, 1),
                        "lat": float(st["lat"]),
                        "lon": float(st["lon"]),
                        "provider": "NOAA",
                        "reference_datum": "Mean Lower Low Water (MLLW)",
                        "is_primary": True,
                    })

        candidates.sort(key=lambda s: s["distance_km"])
        return candidates[:25]

    def calculate_time_offset(
        self,
        lat: float,
        lon: float,
        reference_station_id: str | None = None,
        reference_station: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        """Automatically calculate the tidal lead/lag time offset between local coordinates and a reference port."""
        # 1. Identify the reference port
        ref_st: dict[str, Any] | None = reference_station
        clean_ref_id = str(reference_station_id).strip() if reference_station_id and str(reference_station_id).strip().lower() not in ("", "none", "null", "auto") else None

        if not ref_st and clean_ref_id:
            for s in _UK_STATIONS_FALLBACK:
                if s["id"] == clean_ref_id:
                    ref_st = s
                    break
            if not ref_st and self._stations_cache:
                for s in self._stations_cache:
                    if s["id"] == clean_ref_id:
                        ref_st = s
                        break
            if not ref_st:
                for s in _NOAA_STATIONS_FALLBACK:
                    if s["id"] == clean_ref_id:
                        ref_st = s
                        break

        if not ref_st:
            # Fall back to nearest cached station or primary standard port
            if self._stations_cache:
                ref_st = min(self._stations_cache, key=lambda s: haversine_km(lat, lon, float(s["lat"]), float(s["lon"])))
            else:
                primaries = [s for s in _UK_STATIONS_FALLBACK if s.get("is_primary", True)]
                ref_st = min(primaries, key=lambda s: haversine_km(lat, lon, float(s["lat"]), float(s["lon"])))

        ref_name = ref_st["name"]
        ref_id = ref_st["id"]
        ref_lat = float(ref_st["lat"])
        ref_lon = float(ref_st["lon"])

        # 2. Check if user is located at a known secondary station (e.g. Portishead, Clevedon)
        known_secondary: dict[str, Any] | None = None
        for s in _UK_STATIONS_FALLBACK:
            d = haversine_km(lat, lon, float(s["lat"]), float(s["lon"]))
            if d <= 10.0 and not s.get("is_primary", True):
                known_secondary = s
                break

        if known_secondary and known_secondary["id"] in ("0524", "0524A") and ref_id == "0523":
            return {
                "offset_min": -15,
                "reference_station_id": ref_id,
                "reference_station_name": ref_name,
                "local_name": "Portishead",
                "explanation": "High and Low water at Portishead occur ~15 minutes before Avonmouth as the tidal wave travels east-northeast up the Severn Estuary.",
            }

        if known_secondary and known_secondary["id"] == "0526" and ref_id == "0523":
            return {
                "offset_min": 25,
                "reference_station_id": ref_id,
                "reference_station_name": ref_name,
                "local_name": "Sharpness Dock",
                "explanation": "Sharpness Dock is 28 km upriver from Avonmouth; tides reach Sharpness approximately 25 minutes after Avonmouth.",
            }

        # 3. Hydrodynamic wave propagation calculation along coastal/estuarine channel
        dist_km = haversine_km(lat, lon, ref_lat, ref_lon)
        if dist_km < 1.0:
            return {
                "offset_min": 0,
                "reference_station_id": ref_id,
                "reference_station_name": ref_name,
                "local_name": ref_name,
                "explanation": f"Home location is within 1 km of {ref_name}; no time offset needed.",
            }

        # In UK West / Severn Estuary, tidal wave moves East (from more negative lon to less negative lon)
        # Propagation speed in shallow coastal shelf water ~40 km/h (~1.5 min per km)
        lon_diff = lon - ref_lon
        raw_min = lon_diff * 60.0 * 1.5
        rounded_min = int(round(raw_min / 5.0) * 5)
        clamped_min = max(-120, min(120, rounded_min))

        lead_lag_word = "before" if clamped_min < 0 else "after"
        abs_min = abs(clamped_min)
        explanation = (
            f"Tides at your coordinates occur approximately {abs_min} minutes {lead_lag_word} {ref_name} "
            f"based on tidal wave propagation ({dist_km:.1f} km from {ref_name})."
            if clamped_min != 0
            else f"Tides occur within a few minutes of {ref_name}; standard station time is recommended."
        )

        return {
            "offset_min": clamped_min,
            "reference_station_id": ref_id,
            "reference_station_name": ref_name,
            "local_name": f"Home ({dist_km:.1f} km from {ref_name})",
            "explanation": explanation,
        }

    async def _fetch_open_meteo(
        self, lat: float, lon: float
    ) -> dict[str, Any] | None:
        """Fetch global sea level height curve from Open-Meteo Marine API (no API key)."""
        url = (
            "https://marine-api.open-meteo.com/v1/marine"
            f"?latitude={lat:.4f}&longitude={lon:.4f}"
            "&hourly=sea_level_height_msl&past_days=1&forecast_days=3&timezone=GMT"
        )
        data = await _fetch_json(url, timeout=7.0)
        hourly = data.get("hourly") if isinstance(data, dict) else None
        if not isinstance(hourly, dict):
            return None

        times = hourly.get("time") or []
        heights = hourly.get("sea_level_height_msl") or []
        if len(times) < 12 or len(times) != len(heights):
            return None

        raw_pts: list[dict[str, Any]] = []
        valid_heights = [float(h) for h in heights if h is not None]
        if not valid_heights:
            return None
        min_msl = min(valid_heights)
        datum_offset = abs(min_msl) + 0.5 if min_msl < 0 else 0.0

        for t_str, h_val in zip(times, heights):
            if h_val is None:
                continue
            raw_pts.append(
                {
                    "dt_utc": _parse_iso_utc(str(t_str)),
                    "height_m": round(float(h_val) + datum_offset, 2),
                }
            )

        if len(raw_pts) < 12:
            return None

        events: list[dict[str, Any]] = []
        for i in range(1, len(raw_pts) - 1):
            y_prev = raw_pts[i - 1]["height_m"]
            y_curr = raw_pts[i]["height_m"]
            y_next = raw_pts[i + 1]["height_m"]

            is_max = y_curr >= y_prev and y_curr >= y_next and (y_curr > y_prev or y_curr > y_next)
            is_min = y_curr <= y_prev and y_curr <= y_next and (y_curr < y_prev or y_curr < y_next)
            if not (is_max or is_min):
                continue

            denom = 2.0 * (y_prev - 2.0 * y_curr + y_next)
            offset_hours = 0.0
            peak_y = y_curr
            if abs(denom) > 1e-5:
                offset_hours = max(-0.5, min(0.5, (y_prev - y_next) / denom))
                peak_y = y_curr - 0.25 * (y_prev - y_next) * offset_hours

            ev_dt = raw_pts[i]["dt_utc"] + timedelta(hours=offset_hours)
            ev_type = "H" if is_max else "L"
            if events and events[-1]["type"] == ev_type and (ev_dt - events[-1]["dt_utc"]).total_seconds() < 3 * 3600:
                if (ev_type == "H" and peak_y > events[-1]["height_m"]) or (
                    ev_type == "L" and peak_y < events[-1]["height_m"]
                ):
                    events[-1] = {
                        "type": ev_type,
                        "dt_utc": ev_dt,
                        "height_m": round(peak_y, 2),
                    }
                continue

            events.append(
                {
                    "type": ev_type,
                    "dt_utc": ev_dt,
                    "height_m": round(peak_y, 2),
                }
            )

        now_utc = datetime.now(timezone.utc)
        series = _cosine_interpolate(
            events,
            now_utc - timedelta(hours=36),
            now_utc + timedelta(hours=48),
            step_minutes=15,
        )
        return {
            "station_id": None,
            "station_name": "Coast",
            "source": "open_meteo",
            "source_label": "Open-Meteo Marine API",
            "verification_url": f"https://open-meteo.com/en/docs/marine-weather-api#latitude={lat:.4f}&longitude={lon:.4f}",
            "reference_datum": "Approximated Mean Sea Level",
            "events": events,
            "series": series,
        }

    def _build_harmonic_fallback(
        self, lat: float, lon: float, station_name: str = "Bristol Channel"
    ) -> dict[str, Any]:
        """Deterministic M2 + S2 harmonic tide synthesizer for offline/sandboxed environments."""
        now_utc = datetime.now(timezone.utc)
        m2_period_sec = 44714.164
        epoch_sec = 1704067200.0 + (lon * 240.0)

        is_severn = 51.1 <= lat <= 51.8 and -3.6 <= lon <= -2.3
        mean_level = 6.8 if is_severn else 3.2
        m2_amp = 4.6 if is_severn else 1.9
        s2_amp = 1.1 if is_severn else 0.5

        start_utc = now_utc - timedelta(hours=36)
        end_utc = now_utc + timedelta(hours=48)

        events: list[dict[str, Any]] = []
        step_sec = 300
        total_steps = int((end_utc - start_utc).total_seconds() // step_sec)

        def _eval_h(t_sec: float) -> float:
            dt = t_sec - epoch_sec
            w_m2 = 2.0 * math.pi / m2_period_sec
            w_s2 = 2.0 * math.pi / 43200.0
            return mean_level + m2_amp * math.cos(w_m2 * dt) + s2_amp * math.cos(w_s2 * dt)

        prev_h = _eval_h(start_utc.timestamp() - step_sec)
        curr_h = _eval_h(start_utc.timestamp())
        for i in range(1, total_steps):
            t_sec = start_utc.timestamp() + i * step_sec
            next_h = _eval_h(t_sec + step_sec)
            if curr_h >= prev_h and curr_h >= next_h and (curr_h > prev_h or curr_h > next_h):
                events.append(
                    {
                        "type": "H",
                        "dt_utc": datetime.fromtimestamp(t_sec, tz=timezone.utc),
                        "height_m": round(curr_h, 2),
                    }
                )
            elif curr_h <= prev_h and curr_h <= next_h and (curr_h < prev_h or curr_h < next_h):
                events.append(
                    {
                        "type": "L",
                        "dt_utc": datetime.fromtimestamp(t_sec, tz=timezone.utc),
                        "height_m": round(curr_h, 2),
                    }
                )
            prev_h, curr_h = curr_h, next_h

        series = _cosine_interpolate(events, start_utc, end_utc, step_minutes=15)
        return {
            "station_id": None,
            "station_name": station_name,
            "source": "harmonic_model",
            "source_label": "Harmonic M2/S2 Semidiurnal Model (Offline)",
            "verification_url": None,
            "reference_datum": "Astronomical LAT Approximation",
            "events": events,
            "series": series,
        }

    async def get_tide_data(
        self,
        lat: float,
        lon: float,
        tz_name: str = "Europe/London",
        allow_network: bool = True,
        tides_enabled: bool = True,
        provider: str = "AUTO",
        station_id: str | None = None,
        station_name: str | None = None,
        time_offset_min: int = 0,
        datum: str = "CHART_DATUM",
        unit: str = "METRES",
        ukho_api_key: str | None = None,
        worldtides_api_key: str | None = None,
    ) -> dict[str, Any]:
        """Return formatted 24h tide curve, current water level, and L / H tide times according to user settings."""
        if not tides_enabled:
            is_feet = str(unit).strip().upper() == "FEET"
            return {
                "enabled": False,
                "status": "disabled",
                "message": "Tide tracking is disabled in Settings.",
                "station_id": None,
                "station_name": None,
                "source": "none",
                "source_label": "Disabled",
                "verification_url": None,
                "reference_datum": None,
                "unit": "ft" if is_feet else "m",
                "time_offset_min": 0,
                "current_height": 0.0,
                "current_height_m": 0.0,
                "current_norm": 0.0,
                "state": "slack",
                "now_progress": 0.0,
                "now_time": "00:00",
                "min_height": 0.0,
                "max_height": 0.0,
                "min_height_m": 0.0,
                "max_height_m": 0.0,
                "low_tide": None,
                "high_tide": None,
                "next_low": None,
                "next_high": None,
                "today_low": None,
                "today_high": None,
                "extrema": [],
                "curve": [],
            }

        prov_key = (provider or "AUTO").upper()
        datum_key = (datum or "CHART_DATUM").upper()
        clean_sid = str(station_id).strip() if station_id and str(station_id).strip().lower() not in ("", "none", "null") else None
        clean_sname = str(station_name).strip() if station_name and str(station_name).strip().lower() not in ("", "none", "null") else None

        cache_key = f"{lat:.3f}:{lon:.3f}:{prov_key}:{clean_sid or 'auto'}:{datum_key}"
        now_mono = time.monotonic()
        cached = self._prediction_cache.get(cache_key)

        if not cached or now_mono >= cached["expires_at"]:
            raw_data: dict[str, Any] | None = None
            fallback_station_name = clean_sname or "Local Tide"

            if allow_network:
                # 1. User specified explicit station ID
                if clean_sid:
                    is_noaa_id = len(clean_sid) == 7 and clean_sid.isdigit()
                    if prov_key == "NOAA" or (prov_key == "AUTO" and is_noaa_id):
                        try:
                            raw_data = await self._fetch_noaa_coops(
                                {"id": clean_sid, "name": clean_sname or f"NOAA Station {clean_sid}"},
                                datum=datum_key,
                            )
                        except Exception as err:  # noqa: BLE001
                            _LOGGER.debug("NOAA CO-OPS fetch failed on station %s: %s", clean_sid, err)

                    if not raw_data and (prov_key in ("UKHO", "AUTO") and not is_noaa_id):
                        st_obj = {"id": clean_sid, "name": clean_sname or f"Station {clean_sid}"}
                        effective_ukho_key = ukho_api_key or os.environ.get("UKHO_API_KEY", "").strip()
                        if effective_ukho_key:
                            try:
                                raw_data = await self._fetch_ukho_official(st_obj, effective_ukho_key)
                            except Exception as err:  # noqa: BLE001
                                _LOGGER.debug("UKHO official API failed on station %s: %s", clean_sid, err)
                        if not raw_data:
                            try:
                                raw_data = await self._fetch_easytide(st_obj)
                            except Exception as err:  # noqa: BLE001
                                _LOGGER.debug("EasyTide failed on station %s: %s", clean_sid, err)

                # 2. Specific provider requested without station ID
                if not raw_data and prov_key == "NOAA":
                    nearest_noaa = min(
                        _NOAA_STATIONS_FALLBACK,
                        key=lambda s: haversine_km(lat, lon, float(s["lat"]), float(s["lon"])),
                    )
                    try:
                        raw_data = await self._fetch_noaa_coops(nearest_noaa, datum=datum_key)
                        fallback_station_name = nearest_noaa["name"]
                    except Exception as err:  # noqa: BLE001
                        _LOGGER.debug("NOAA CO-OPS auto-fetch failed: %s", err)

                if not raw_data and prov_key == "UKHO":
                    uk_cands = await self._find_candidate_uk_stations(lat, lon)
                    effective_ukho_key = ukho_api_key or os.environ.get("UKHO_API_KEY", "").strip()
                    for cand in uk_cands:
                        fallback_station_name = cand["name"]
                        if effective_ukho_key:
                            try:
                                raw_data = await self._fetch_ukho_official(cand, effective_ukho_key)
                                if raw_data:
                                    break
                            except Exception:
                                pass
                        try:
                            raw_data = await self._fetch_easytide(cand)
                            if raw_data:
                                break
                        except Exception:
                            pass

                if not raw_data and prov_key == "WORLDTIDES":
                    effective_wt_key = worldtides_api_key or os.environ.get("WORLDTIDES_API_KEY", "").strip()
                    if effective_wt_key:
                        try:
                            raw_data = await self._fetch_worldtides(lat, lon, effective_wt_key, datum=datum_key)
                        except Exception as err:  # noqa: BLE001
                            safe_err = re.sub(r"([?&]key=)[^&\s]+", r"\1REDACTED", str(err))
                            _LOGGER.debug("WorldTides fetch failed: %s", safe_err)

                if not raw_data and prov_key == "OPEN_METEO":
                    try:
                        raw_data = await self._fetch_open_meteo(lat, lon)
                    except Exception as err:  # noqa: BLE001
                        _LOGGER.debug("Open-Meteo Marine fetch failed: %s", err)

                # 3. AUTO detection based on coordinates
                if not raw_data and prov_key == "AUTO":
                    # Check proximity to UK and US coastlines
                    best_uk = min(
                        _UK_STATIONS_FALLBACK,
                        key=lambda s: haversine_km(lat, lon, float(s["lat"]), float(s["lon"])),
                    )
                    dist_uk = haversine_km(lat, lon, float(best_uk["lat"]), float(best_uk["lon"]))

                    best_noaa = min(
                        _NOAA_STATIONS_FALLBACK,
                        key=lambda s: haversine_km(lat, lon, float(s["lat"]), float(s["lon"])),
                    )
                    dist_noaa = haversine_km(lat, lon, float(best_noaa["lat"]), float(best_noaa["lon"]))

                    # Proximity dispatch
                    if dist_noaa < 600.0 and dist_noaa < dist_uk:
                        try:
                            raw_data = await self._fetch_noaa_coops(best_noaa, datum=datum_key)
                            if raw_data:
                                fallback_station_name = best_noaa["name"]
                        except Exception as err:  # noqa: BLE001
                            _LOGGER.debug("AUTO NOAA failed: %s", err)

                    if not raw_data and dist_uk <= 350.0:
                        uk_cands = await self._find_candidate_uk_stations(lat, lon)
                        effective_ukho_key = ukho_api_key or os.environ.get("UKHO_API_KEY", "").strip()
                        for cand in uk_cands:
                            fallback_station_name = cand["name"]
                            if effective_ukho_key:
                                try:
                                    raw_data = await self._fetch_ukho_official(cand, effective_ukho_key)
                                    if raw_data:
                                        break
                                except Exception:
                                    pass
                            try:
                                raw_data = await self._fetch_easytide(cand)
                                if raw_data:
                                    break
                            except Exception:
                                pass

                    # Global Open-Meteo fallback
                    if not raw_data:
                        try:
                            raw_data = await self._fetch_open_meteo(lat, lon)
                        except Exception as err:  # noqa: BLE001
                            _LOGGER.debug("AUTO Open-Meteo fallback failed: %s", err)

            else:
                # Offline fallback station name resolution
                best_st = min(
                    _UK_STATIONS_FALLBACK,
                    key=lambda s: haversine_km(lat, lon, float(s["lat"]), float(s["lon"])),
                )
                if haversine_km(lat, lon, float(best_st["lat"]), float(best_st["lon"])) <= 120.0:
                    fallback_station_name = str(best_st["name"])

            if not raw_data:
                # Stale-While-Revalidate: Retain and extend previously cached live forecast if upstream fetch fails
                if (
                    cached
                    and cached.get("data")
                    and cached["data"].get("source") != "harmonic_model"
                    and cached["data"].get("events")
                ):
                    _LOGGER.info(
                        "Upstream tide fetch failed; retaining and extending previously cached %s forecast for 30 minutes.",
                        cached["data"].get("source"),
                    )
                    cached["expires_at"] = now_mono + 1800.0  # +30 minutes
                    self._prediction_cache[cache_key] = cached
                else:
                    raw_data = self._build_harmonic_fallback(lat, lon, station_name=fallback_station_name)
                    ttl = _CACHE_TTL_FALLBACK_SECONDS
                    cached = {
                        "data": raw_data,
                        "expires_at": now_mono + ttl,
                    }
                    self._prediction_cache[cache_key] = cached
            else:
                ttl = _CACHE_TTL_LIVE_SECONDS
                cached = {
                    "data": raw_data,
                    "expires_at": now_mono + ttl,
                }
                self._prediction_cache[cache_key] = cached

        return self._format_for_window(
            cached["data"],
            tz_name=tz_name,
            time_offset_min=time_offset_min,
            unit=unit,
            datum=datum,
        )

    def _format_for_window(
        self,
        raw: dict[str, Any],
        tz_name: str,
        time_offset_min: int = 0,
        unit: str = "METRES",
        datum: str | None = None,
    ) -> dict[str, Any]:
        """Slice cached prediction series into a 24-hour local day curve and compute current tide state."""
        tz = _get_tz(tz_name)
        now_utc = datetime.now(timezone.utc)
        now_local = now_utc.astimezone(tz)

        # Today's local 00:00 to 24:00 window (97 points at 15-minute intervals)
        day_start_local = now_local.replace(hour=0, minute=0, second=0, microsecond=0)
        day_end_local = day_start_local + timedelta(hours=24)
        day_start_utc = day_start_local.astimezone(timezone.utc)
        day_end_utc = day_end_local.astimezone(timezone.utc)

        raw_series: list[dict[str, Any]] = list(raw.get("series") or [])
        events: list[dict[str, Any]] = list(raw.get("events") or [])

        # Apply user time offset if configured
        if time_offset_min != 0:
            offset_delta = timedelta(minutes=time_offset_min)
            events = [
                {**e, "dt_utc": e["dt_utc"] + offset_delta}
                for e in events
            ]
            if raw_series:
                raw_series = [
                    {**p, "dt_utc": p["dt_utc"] + offset_delta}
                    for p in raw_series
                ]

        # If series has data covering the day, resample from it; otherwise interpolate from events
        if raw_series and raw_series[0]["dt_utc"] <= day_start_utc and raw_series[-1]["dt_utc"] >= day_end_utc:
            day_pts = _resample_series(raw_series, day_start_utc, day_end_utc, step_minutes=15)
        else:
            day_pts = _cosine_interpolate(events, day_start_utc, day_end_utc, step_minutes=15)

        if not day_pts:
            day_pts = raw_series

        heights = [p["height_m"] for p in day_pts] if day_pts else [0.0, 1.0]
        min_h = min(heights)
        max_h = max(heights)
        h_span = max(0.2, max_h - min_h)

        # Unit conversion setup
        is_feet = str(unit).strip().upper() == "FEET"
        unit_label = "ft" if is_feet else "m"
        unit_factor = 3.28084 if is_feet else 1.0
        unit_decimals = 1 if is_feet else 2

        def _to_unit(m_val: float) -> float:
            return round(m_val * unit_factor, unit_decimals)

        curve: list[dict[str, Any]] = []
        for p in day_pts:
            dt_loc = p["dt_utc"].astimezone(tz)
            h_val = float(p["height_m"])
            norm = max(0.0, min(1.0, (h_val - min_h) / h_span))
            curve.append(
                {
                    "timestamp": dt_loc.isoformat(),
                    "time": f"{dt_loc.hour:02d}:{dt_loc.minute:02d}",
                    "height": _to_unit(h_val),
                    "height_m": round(h_val, 2),
                    "norm": round(norm, 4),
                }
            )

        now_progress = max(
            0.0,
            min(1.0, (now_utc - day_start_utc).total_seconds() / 86400.0),
        )
        now_idx = min(len(curve) - 1, max(0, int(round(now_progress * max(1, len(curve) - 1)))))
        current_height_m = curve[now_idx]["height_m"] if curve else 0.0
        current_norm = curve[now_idx]["norm"] if curve else 0.5

        next_idx = min(len(curve) - 1, now_idx + 1)
        prev_idx = max(0, now_idx - 1)
        state = "rising" if curve[next_idx]["height_m"] >= curve[prev_idx]["height_m"] else "falling"

        # Determine strictly upcoming Low and High tide times (never in the past):
        upcoming_low = None
        upcoming_high = None

        for ev in sorted(events, key=lambda e: e["dt_utc"]):
            if ev["dt_utc"] >= now_utc:
                if ev["type"] == "L" and upcoming_low is None:
                    upcoming_low = ev
                elif ev["type"] == "H" and upcoming_high is None:
                    upcoming_high = ev
                if upcoming_low and upcoming_high:
                    break

        today_lows = [e for e in events if e["type"] == "L" and day_start_utc <= e["dt_utc"] <= day_end_utc]
        today_highs = [e for e in events if e["type"] == "H" and day_start_utc <= e["dt_utc"] <= day_end_utc]

        today_low = min(today_lows, key=lambda e: e["height_m"]) if today_lows else None
        today_high = max(today_highs, key=lambda e: e["height_m"]) if today_highs else None

        all_lows = [e for e in events if e["type"] == "L"]
        all_highs = [e for e in events if e["type"] == "H"]

        final_low = upcoming_low or (all_lows[-1] if all_lows else None)
        final_high = upcoming_high or (all_highs[-1] if all_highs else None)

        def _fmt_ev(ev: dict[str, Any] | None) -> dict[str, Any] | None:
            if not ev:
                return None
            dt_loc = ev["dt_utc"].astimezone(tz)
            # Ensure 24-hour HH:MM format with 00 for midnight
            time_str = f"{dt_loc.hour:02d}:{dt_loc.minute:02d}"
            is_tomorrow = dt_loc.date() > now_local.date()
            return {
                "type": ev["type"],
                "time": time_str,
                "timestamp": dt_loc.isoformat(),
                "is_tomorrow": is_tomorrow,
                "height": _to_unit(ev["height_m"]),
                "height_m": round(ev["height_m"], 2),
            }

        day_extrema = [
            _fmt_ev(ev)
            for ev in events
            if day_start_utc <= ev["dt_utc"] <= day_end_utc
        ]

        ref_datum = raw.get("reference_datum") or "Chart Datum (LAT)"
        if datum:
            datum_clean = datum.upper()
            if datum_clean == "MLLW":
                ref_datum = "Mean Lower Low Water (MLLW)"
            elif datum_clean == "MSL":
                ref_datum = "Mean Sea Level (MSL)"
            elif datum_clean == "CHART_DATUM":
                ref_datum = "Chart Datum (LAT)"

        return {
            "enabled": True,
            "station_id": raw.get("station_id"),
            "station_name": raw.get("station_name", "Local Tide"),
            "source": raw.get("source", "harmonic_model"),
            "source_label": raw.get("source_label", "Tidal Forecast"),
            "verification_url": raw.get("verification_url"),
            "reference_datum": ref_datum,
            "unit": unit_label,
            "time_offset_min": time_offset_min,
            "current_height": _to_unit(current_height_m),
            "current_height_m": round(current_height_m, 2),
            "current_norm": round(current_norm, 4),
            "state": state,
            "now_progress": round(now_progress, 4),
            "now_time": f"{now_local.hour:02d}:{now_local.minute:02d}",
            "min_height": _to_unit(min_h),
            "max_height": _to_unit(max_h),
            "min_height_m": round(min_h, 2),
            "max_height_m": round(max_h, 2),
            "low_tide": _fmt_ev(final_low),
            "high_tide": _fmt_ev(final_high),
            "next_low": _fmt_ev(upcoming_low),
            "next_high": _fmt_ev(upcoming_high),
            "today_low": _fmt_ev(today_low),
            "today_high": _fmt_ev(today_high),
            "extrema": [e for e in day_extrema if e is not None],
            "curve": curve,
        }

    async def get_tide_at(
        self,
        target_dt: datetime,
        lat: float | None,
        lon: float | None,
        tz_name: str = "Europe/London",
        allow_network: bool = True,
        tides_enabled: bool = True,
        provider: str = "AUTO",
        station_id: str | None = None,
        station_name: str | None = None,
        time_offset_min: int = 0,
        datum: str = "CHART_DATUM",
        unit: str = "METRES",
        ukho_api_key: str | None = None,
        worldtides_api_key: str | None = None,
    ) -> dict[str, Any] | None:
        """Return interpolated tide height (m) and rising/falling state at a specific UTC timestamp."""
        if not tides_enabled or lat is None or lon is None:
            return None

        if target_dt.tzinfo is None:
            target_utc = target_dt.replace(tzinfo=timezone.utc)
        else:
            target_utc = target_dt.astimezone(timezone.utc)

        # Ensure prediction cache is populated
        await self.get_tide_data(
            lat=lat,
            lon=lon,
            tz_name=tz_name,
            allow_network=allow_network,
            tides_enabled=True,
            provider=provider,
            station_id=station_id,
            station_name=station_name,
            time_offset_min=time_offset_min,
            datum=datum,
            unit=unit,
            ukho_api_key=ukho_api_key,
            worldtides_api_key=worldtides_api_key,
        )

        prov_key = (provider or "AUTO").upper()
        datum_key = (datum or "CHART_DATUM").upper()
        clean_sid = (
            str(station_id).strip()
            if station_id and str(station_id).strip().lower() not in ("", "none", "null")
            else None
        )
        cache_key = f"{lat:.3f}:{lon:.3f}:{prov_key}:{clean_sid or 'auto'}:{datum_key}"
        cached = self._prediction_cache.get(cache_key)
        if not cached or not cached.get("data"):
            return None

        raw = cached["data"]
        raw_series: list[dict[str, Any]] = list(raw.get("series") or [])
        events: list[dict[str, Any]] = list(raw.get("events") or [])

        # Equivalent to shifting series/events forward by time_offset_min
        eval_utc = target_utc - timedelta(minutes=int(time_offset_min or 0))
        window_start = eval_utc - timedelta(minutes=5)
        window_end = eval_utc + timedelta(minutes=5)

        if raw_series and raw_series[0]["dt_utc"] <= window_start and raw_series[-1]["dt_utc"] >= window_end:
            pts = _resample_series(raw_series, window_start, window_end, step_minutes=5)
        else:
            pts = _cosine_interpolate(events, window_start, window_end, step_minutes=5)

        if len(pts) < 3:
            return None

        prev_h = float(pts[0]["height_m"])
        curr_h = float(pts[1]["height_m"])
        next_h = float(pts[2]["height_m"])
        state = "rising" if next_h >= prev_h else "falling"

        return {
            "tide_height_m": round(curr_h, 2),
            "tide_state": state,
        }
