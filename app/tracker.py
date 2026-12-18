"""Stateful in-memory vessel transit tracker for Nore."""
from __future__ import annotations

import asyncio
from collections import OrderedDict
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
import json
import logging
import math
import re
from typing import Any

from .ais_constants import normalize_vessel_type
from .config import Settings
from .database import Database
from .geofence import Geofence, haversine_km

_LOGGER = logging.getLogger("nore.tracker")

MAX_STATIC_CACHE_SIZE = 5000
MAX_TRACK_POINTS = 150


def _is_vessel_moored(
    sog: float | None,
    nav_status_string: str | None,
    moored_threshold: float,
) -> bool:
    """Return True if a vessel is physically moored or stationary.

    Speed Over Ground (SOG) takes precedence over AIS navigational status so a
    moving vessel with a stale "Moored" AIS status does not accrue moored time.
    """
    if sog is not None:
        return sog < moored_threshold
    return nav_status_string == "Moored"


@dataclass
class TransitSession:
    """In-memory representation of an active vessel transit inside the geofence."""

    mmsi: int
    vessel_name: str | None
    vessel_type: str | None
    vessel_class: str
    first_seen: datetime
    last_seen: datetime
    latitude: float
    longitude: float
    sog: float | None
    cog: float | None
    heading: float | None
    nav_status_string: str
    icon: str
    max_sog: float
    min_distance_km: float
    current_distance_km: float
    moored_seconds: float = 0.0
    was_moored: bool = False
    ping_count: int = 1
    destination: str | None = None
    eta: str | None = None
    call_sign: str | None = None
    imo_number: str | None = None
    ship_length: int | None = None
    ship_width: int | None = None
    draught: float | None = None
    sog_sum: float = 0.0
    sog_count: int = 0
    min_underway_sog: float | None = None
    distance_travelled_km: float = 0.0
    cpa_time: datetime | None = None
    cpa_lat: float | None = None
    cpa_lon: float | None = None
    cpa_sog: float | None = None
    entry_cog: float | None = None
    exit_cog: float | None = None
    tide_height_m: float | None = None
    tide_state: str | None = None
    total_transits: int = 1
    track: list[list[float]] = field(default_factory=list)
    db_id: int | None = None
    _last_db_save: datetime | None = None

    def current_duration_seconds(self, ref_time: datetime | None = None) -> int:
        """Return the transit duration in seconds up to last_seen (or ref_time if live)."""
        end_ref = ref_time if ref_time and ref_time > self.last_seen else self.last_seen
        return max(0, int(round((end_ref - self.first_seen).total_seconds())))

    def to_live_dict(self, now: datetime | None = None) -> dict[str, Any]:
        """Serialize active session for /api/live and the web dashboard."""
        ref = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
        live_duration = max(0, int(round((ref - self.first_seen).total_seconds())))
        idle_seconds = max(0, int(round((ref - self.last_seen).total_seconds())))

        # Include ongoing moored time since last ping if currently below threshold
        live_moored = self.moored_seconds
        if self.sog is not None and self.sog < 0.5:
            live_moored += max(0.0, (ref - self.last_seen).total_seconds())

        avg_sog = (
            round(self.sog_sum / self.sog_count, 1)
            if self.sog_count > 0
            else (round(self.max_sog, 1) if self.max_sog else None)
        )
        cpa_iso = self.cpa_time.strftime("%Y-%m-%dT%H:%M:%SZ") if self.cpa_time else None

        return {
            "mmsi": self.mmsi,
            "vessel_name": self.vessel_name or "Unknown Vessel",
            "vessel_type": self.vessel_type or "Unknown",
            "vessel_class": self.vessel_class,
            "latitude": round(self.latitude, 6),
            "longitude": round(self.longitude, 6),
            "sog": round(self.sog, 1) if self.sog is not None else None,
            "cog": round(self.cog, 1) if self.cog is not None else None,
            "heading": self.heading,
            "nav_status_string": self.nav_status_string,
            "icon": self.icon,
            "first_seen": self.first_seen.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "last_seen": self.last_seen.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "spotted_time": self.last_seen.strftime("%Y-%m-%d %H:%M:%S"),
            "duration_seconds": live_duration,
            "idle_seconds": idle_seconds,
            "max_sog_knots": round(self.max_sog, 1),
            "avg_sog_knots": avg_sog,
            "min_underway_sog_knots": self.min_underway_sog,
            "min_distance_km": round(self.min_distance_km, 2),
            "current_distance_km": round(self.current_distance_km, 2),
            "distance_travelled_km": round(self.distance_travelled_km, 2),
            "cpa_time": cpa_iso,
            "cpa_lat": self.cpa_lat,
            "cpa_lon": self.cpa_lon,
            "cpa_sog": self.cpa_sog,
            "entry_cog": self.entry_cog,
            "exit_cog": self.exit_cog,
            "tide_height_m": self.tide_height_m,
            "tide_state": self.tide_state,
            "was_moored": self.was_moored,
            "moored_seconds": int(round(live_moored)),
            "ping_count": self.ping_count,
            "destination": self.destination,
            "eta": self.eta,
            "call_sign": self.call_sign,
            "imo_number": self.imo_number,
            "ship_length": self.ship_length,
            "ship_width": self.ship_width,
            "draught": round(self.draught, 1) if self.draught is not None else None,
            "total_transits": max(1, int(self.total_transits)),
            "is_live": True,
            "photo_urls": [],
            "track": [list(pt) for pt in self.track] if self.track else [[round(self.latitude, 6), round(self.longitude, 6)]],
        }

    def to_ha_vessel_dict(self) -> dict[str, Any]:
        """Serialize active session into the exact format used by HA ais_ship_tracker."""
        payload: dict[str, Any] = {
            "name": self.vessel_name or "Unknown Ship Name",
            "ship_name": self.vessel_name or "Unknown Ship Name",
            "mmsi": self.mmsi,
            "spotted_time": self.last_seen.strftime("%Y-%m-%d %H:%M:%S"),
            "latitude": round(self.latitude, 6),
            "longitude": round(self.longitude, 6),
            "sog": round(self.sog, 1) if self.sog is not None else None,
            "speed_knots": round(self.sog, 1) if self.sog is not None else None,
            "cog": round(self.cog, 1) if self.cog is not None else None,
            "course": round(self.cog, 1) if self.cog is not None else None,
            "heading": self.heading,
            "nav_status_string": self.nav_status_string,
            "navigational_status": self.nav_status_string,
            "vessel_class": self.vessel_class,
            "icon": self.icon,
            "min_distance_km": round(self.min_distance_km, 2),
            "max_sog_knots": round(self.max_sog, 1),
            "moored_seconds": int(round(self.moored_seconds)),
        }
        for key in (
            "destination",
            "eta",
            "ship_length",
            "ship_width",
            "draught",
            "imo_number",
            "call_sign",
            "vessel_type",
            "distance_travelled_km",
        ):
            val = getattr(self, key, None)
            if val not in (None, ""):
                payload[key] = val
        if self.sog_count > 0:
            payload["avg_sog_knots"] = round(self.sog_sum / self.sog_count, 1)
        return payload

    def to_db_row(self, is_active: int = 1) -> dict[str, Any]:
        """Convert session into a completed transit dictionary for SQLite insertion."""
        duration_sec = max(
            0, int(round((self.last_seen - self.first_seen).total_seconds()))
        )
        track_payload = json.dumps(self.track[-100:]) if self.track else "[]"
        avg_sog = (
            round(self.sog_sum / self.sog_count, 1)
            if self.sog_count > 0
            else (round(self.max_sog, 1) if self.max_sog else None)
        )
        cpa_iso = self.cpa_time.strftime("%Y-%m-%dT%H:%M:%SZ") if self.cpa_time else None
        return {
            "mmsi": self.mmsi,
            "vessel_name": self.vessel_name,
            "vessel_type": self.vessel_type,
            "vessel_class": self.vessel_class,
            "call_sign": self.call_sign,
            "imo_number": self.imo_number,
            "ship_length": self.ship_length,
            "ship_width": self.ship_width,
            "draught": round(self.draught, 1) if self.draught is not None else None,
            "destination": self.destination,
            "eta": self.eta,
            "nav_status_string": self.nav_status_string,
            "start_time": self.first_seen.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "end_time": self.last_seen.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "duration_seconds": duration_sec,
            "max_sog_knots": round(self.max_sog, 2),
            "avg_sog_knots": avg_sog,
            "min_underway_sog_knots": self.min_underway_sog,
            "min_distance_km": round(self.min_distance_km, 3),
            "distance_travelled_km": round(self.distance_travelled_km, 2),
            "cpa_time": cpa_iso,
            "cpa_lat": self.cpa_lat,
            "cpa_lon": self.cpa_lon,
            "cpa_sog": self.cpa_sog,
            "entry_cog": self.entry_cog,
            "exit_cog": self.exit_cog,
            "tide_height_m": self.tide_height_m,
            "tide_state": self.tide_state,
            "was_moored": self.was_moored,
            "moored_duration_seconds": int(round(self.moored_seconds)),
            "ping_count": self.ping_count,
            "is_active": int(is_active),
            "track_json": track_payload,
            "heading": self.heading,
            "cog": round(self.cog, 1) if self.cog is not None else None,
            "tide_height_m": self.tide_height_m,
            "tide_state": self.tide_state,
        }


class TransitTracker:
    """Manages active transit sessions in memory and commits completed transits to SQLite."""

    def __init__(
        self,
        settings: Settings,
        database: Database,
        geofence: Geofence,
        photo_manager: Any = None,
        tide_manager: Any = None,
    ) -> None:
        """Initialize the stateful transit tracker."""
        self.settings = settings
        self.db = database
        self.geofence = geofence
        self.photo_manager = photo_manager
        self.tide_manager = tide_manager
        if self.photo_manager is not None and hasattr(self.photo_manager, "register_on_photos_resolved"):
            self.photo_manager.register_on_photos_resolved(self._on_photos_resolved)

        self.active_transits: dict[int, TransitSession] = {}
        self.static_cache: OrderedDict[int, dict[str, Any]] = OrderedDict()
        self.last_passing_ship: dict[str, Any] | None = None

        self.peak_concurrent: int = 0
        self.peak_concurrent_timestamp: datetime | None = None
        self._current_hour_bucket: str = ""
        self._current_hour_peak: int = 0

        # Diagnostic metrics
        self.total_messages_received: int = 0
        self.position_messages_processed: int = 0
        self.outside_geofence_dropped: int = 0
        self.completed_transits_flushed: int = 0
        self.last_message_time: datetime | None = None
        self.ingestor_status: str = "Starting"
        self.ingestor_details: str = ""

        # Live WebSocket subscribers
        self._ws_subscribers: set[asyncio.Queue[dict[str, Any]]] = set()
        self._lock = asyncio.Lock()

    def subscribe_ws(self) -> asyncio.Queue[dict[str, Any]]:
        """Register a WebSocket client queue for real-time updates."""
        q: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=100)
        self._ws_subscribers.add(q)
        return q

    def unsubscribe_ws(self, q: asyncio.Queue[dict[str, Any]]) -> None:
        """Unregister a WebSocket client queue."""
        self._ws_subscribers.discard(q)

    def _broadcast_ws(self, event_type: str, data: dict[str, Any]) -> None:
        """Push a non-blocking event to all connected WebSocket clients."""
        if not self._ws_subscribers:
            return
        payload = {
            "event": event_type,
            "timestamp": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "data": data,
        }
        for q in list(self._ws_subscribers):
            if q.full():
                try:
                    q.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            try:
                q.put_nowait(payload)
            except asyncio.QueueFull:
                pass

    def get_live_dict_for_session(
        self, session: TransitSession, now: datetime | None = None
    ) -> dict[str, Any]:
        """Serialize an active session including its current photo URLs."""
        live_dict = session.to_live_dict(now)
        if self.photo_manager is not None:
            live_dict["photo_urls"] = self.photo_manager.get_photo_urls(session.mmsi)
        return live_dict

    def _on_photos_resolved(self, mmsi: int, photo_urls: list[str]) -> None:
        """Called when photos for a vessel have finished resolving."""
        mmsi_int = int(mmsi)
        if mmsi_int in self.active_transits:
            session = self.active_transits[mmsi_int]
            self._broadcast_ws(
                "vessel_updated",
                self.get_live_dict_for_session(session),
            )
        self._broadcast_ws(
            "photos_ready",
            {"mmsi": mmsi_int, "photo_urls": photo_urls},
        )

    def merge_static_metadata(self, mmsi: int, updates: dict[str, Any]) -> dict[str, Any]:
        """Update bounded static metadata cache and enrich any active transit in place."""
        clean_updates = {
            k: v
            for k, v in updates.items()
            if v not in (None, "", "Unknown", "Unknown Ship Name", "Unknown Vessel")
        }
        if "vessel_name" in clean_updates and isinstance(clean_updates["vessel_name"], str):
            clean_name = re.sub(r"^[@\s\u00A0\u200B]+|[@\s\u00A0\u200B]+$", "", clean_updates["vessel_name"]).strip()
            if clean_name and clean_name.lower() not in ("unknown", "unknown ship", "unknown ship name", "unknown vessel"):
                clean_updates["vessel_name"] = clean_name
            else:
                clean_updates.pop("vessel_name", None)
        if "vessel_type" in clean_updates:
            norm_type = normalize_vessel_type(clean_updates["vessel_type"])
            if norm_type:
                clean_updates["vessel_type"] = norm_type
            else:
                clean_updates.pop("vessel_type", None)
        existing = self.static_cache.get(mmsi, {})
        if clean_updates:
            existing.update(clean_updates)
            self.static_cache[mmsi] = existing
            self.static_cache.move_to_end(mmsi)
            while len(self.static_cache) > MAX_STATIC_CACHE_SIZE:
                self.static_cache.popitem(last=False)

        if mmsi in self.active_transits and clean_updates:
            session = self.active_transits[mmsi]
            if clean_updates.get("vessel_name"):
                session.vessel_name = clean_updates["vessel_name"]
            if clean_updates.get("vessel_type"):
                session.vessel_type = clean_updates["vessel_type"]
            for field_name in (
                "vessel_class",
                "destination",
                "eta",
                "call_sign",
                "imo_number",
                "ship_length",
                "ship_width",
                "draught",
            ):
                if clean_updates.get(field_name) is not None:
                    setattr(session, field_name, clean_updates[field_name])

        return existing

    async def process_normalized_message(self, msg: dict[str, Any]) -> str:
        """Process a single normalized AIS message dictionary.

        Returns one of: 'static_only', 'filtered_out', 'dropped_outside',
        'exited_flushed', 'entered', 'updated'.
        """
        async with self._lock:
            self.total_messages_received += 1
            now_utc = msg.get("timestamp")
            if not isinstance(now_utc, datetime):
                now_utc = datetime.now(timezone.utc)
            else:
                now_utc = now_utc.astimezone(timezone.utc)
            self.last_message_time = now_utc

            mmsi = int(msg["mmsi"])
            str_mmsi = f"{mmsi:09d}"

            # 1. Blacklist filter (exclude explicitly blacklisted MMSIs)
            blacklist = self.settings.blacklist_mmsis
            if blacklist and (str_mmsi in blacklist or str(mmsi) in blacklist):
                return "filtered_out"

            # Note: vessel_watchlist is a non-exclusive VIP / favourites list used to
            # highlight vessels in the UI, promote them in Daily Reports, and feature
            # them in Nore Wrapped — it does not filter out other ships.

            # 2. Class B filter
            vessel_class = msg.get("vessel_class") or "Class A"
            if vessel_class == "Class B" and not self.settings.include_class_b:
                return "filtered_out"

            # 3. Merge any static metadata present on the message
            static_fields = {
                "vessel_name": msg.get("vessel_name"),
                "vessel_type": msg.get("vessel_type"),
                "vessel_class": vessel_class,
                "destination": msg.get("destination"),
                "eta": msg.get("eta"),
                "call_sign": msg.get("call_sign"),
                "imo_number": msg.get("imo_number"),
                "ship_length": msg.get("ship_length"),
                "ship_width": msg.get("ship_width"),
                "draught": msg.get("draught"),
            }
            known_static = self.merge_static_metadata(mmsi, static_fields)

            lat = msg.get("latitude")
            lon = msg.get("longitude")
            if lat is None or lon is None:
                save_static: tuple[int, dict[str, Any]] | None = None
                if mmsi in self.active_transits:
                    session = self.active_transits[mmsi]
                    if session.db_id is not None:
                        save_static = (session.db_id, session.to_db_row())
                # Release tracker lock before static metadata DB commit
                if save_static is not None:
                    try:
                        await self.db.update_transit(save_static[0], save_static[1])
                    except Exception as err:
                        _LOGGER.debug("Error updating static metadata for transit #%s: %s", save_static[0], err)
                return "static_only"

            lat_f = float(lat)
            lon_f = float(lon)
            if not (-90.0 <= lat_f <= 90.0 and -180.0 <= lon_f <= 180.0):
                return "filtered_out"

            # 4. Evaluate Geofence
            is_inside, is_clearly_outside, distance_km = self.geofence.evaluate(
                lat_f, lon_f
            )

            if not is_inside:
                # If this vessel is currently in an active session and has clearly exited the zone, flush it!
                if mmsi in self.active_transits and is_clearly_outside:
                    session = self.active_transits[mmsi]
                    await self._flush_session(session, reason="exited_geofence")
                    return "exited_flushed"

                self.outside_geofence_dropped += 1
                return "dropped_outside"

            # 5. Inside Geofence -> Create or Update TransitSession
            self.position_messages_processed += 1
            sog_val = msg.get("sog")
            sog = float(sog_val) if sog_val is not None else None
            cog_val = msg.get("cog")
            cog = float(cog_val) if cog_val is not None else None
            heading_val = msg.get("heading")
            heading = float(heading_val) if heading_val is not None else None
            nav_status_string = msg.get("nav_status_string") or "Not defined"
            icon = msg.get("icon") or "mdi:ferry"
            moored_threshold = float(self.settings.moored_sog_threshold_knots)

            if mmsi not in self.active_transits:
                # Anti-split protection: Check if this vessel has an open or recent transit in SQLite
                timeout_sec = max(60.0, float(self.settings.session_timeout_minutes) * 60.0)
                resumable = await self.db.find_resumable_transit(mmsi, max_gap_seconds=timeout_sec, now=now_utc)
                if resumable is not None:
                    try:
                        start_iso = str(resumable["start_time"]).replace("Z", "+00:00")
                        start_dt = datetime.fromisoformat(start_iso).astimezone(timezone.utc)
                    except Exception:
                        start_dt = now_utc

                    track_pts = []
                    if resumable.get("track_json"):
                        try:
                            track_pts = json.loads(resumable["track_json"])
                        except Exception:
                            track_pts = []
                    track_pts.append([round(lat_f, 6), round(lon_f, 6)])
                    if len(track_pts) > MAX_TRACK_POINTS:
                        track_pts = track_pts[-MAX_TRACK_POINTS:]

                    cur_sog = sog if sog is not None else 0.0
                    prev_max_sog = float(resumable.get("max_sog_knots") or 0.0)
                    new_max_sog = max(prev_max_sog, cur_sog)

                    prev_min_dist = (
                        float(resumable["min_distance_km"])
                        if resumable.get("min_distance_km") is not None
                        else distance_km
                    )
                    new_min_dist = min(prev_min_dist, distance_km)

                    was_moored = bool(resumable.get("was_moored"))
                    moored_sec = float(resumable.get("moored_duration_seconds") or 0.0)
                    moored_time_thresh_sec = max(
                        0.0, float(getattr(self.settings, "moored_time_threshold_minutes", 5.0)) * 60.0
                    )
                    if _is_vessel_moored(sog, nav_status_string, moored_threshold):
                        if moored_time_thresh_sec == 0.0:
                            was_moored = True

                    res_cpa_time = None
                    if resumable.get("cpa_time"):
                        try:
                            res_cpa_time = datetime.fromisoformat(str(resumable["cpa_time"]).replace("Z", "+00:00")).astimezone(timezone.utc)
                        except Exception:
                            res_cpa_time = None

                    cpa_time_val = now_utc if distance_km < prev_min_dist else (res_cpa_time or now_utc)
                    cpa_lat_val = round(lat_f, 6) if distance_km < prev_min_dist else (resumable.get("cpa_lat") or round(lat_f, 6))
                    cpa_lon_val = round(lon_f, 6) if distance_km < prev_min_dist else (resumable.get("cpa_lon") or round(lon_f, 6))
                    cpa_sog_val = (round(sog, 1) if sog is not None else None) if distance_km < prev_min_dist else resumable.get("cpa_sog")

                    prev_pings = int(resumable.get("ping_count") or len(track_pts) or 1)
                    prev_avg_sog = float(resumable.get("avg_sog_knots") or resumable.get("max_sog_knots") or 0.0)
                    sog_sum_val = (prev_avg_sog * prev_pings) + (sog if sog is not None else 0.0)
                    sog_count_val = prev_pings + (1 if sog is not None else 0)

                    min_u_sog = (
                        float(resumable["min_underway_sog_knots"])
                        if resumable.get("min_underway_sog_knots") is not None
                        else None
                    )
                    if sog is not None and sog >= moored_threshold:
                        if min_u_sog is None or sog < min_u_sog:
                            min_u_sog = round(sog, 1)

                    prev_dist = float(resumable.get("distance_travelled_km") or 0.0)
                    if len(track_pts) >= 2:
                        prev_dist += haversine_km(track_pts[-2][0], track_pts[-2][1], lat_f, lon_f)

                    session = TransitSession(
                        mmsi=mmsi,
                        vessel_name=known_static.get("vessel_name") or resumable.get("vessel_name"),
                        vessel_type=known_static.get("vessel_type") or resumable.get("vessel_type"),
                        vessel_class=known_static.get("vessel_class") or resumable.get("vessel_class") or vessel_class,
                        first_seen=start_dt,
                        last_seen=now_utc,
                        latitude=lat_f,
                        longitude=lon_f,
                        sog=sog,
                        cog=cog,
                        heading=heading,
                        nav_status_string=nav_status_string,
                        icon=icon,
                        max_sog=new_max_sog,
                        min_distance_km=new_min_dist,
                        current_distance_km=distance_km,
                        moored_seconds=moored_sec,
                        was_moored=was_moored,
                        ping_count=prev_pings + 1,
                        destination=known_static.get("destination") or resumable.get("destination"),
                        eta=known_static.get("eta") or resumable.get("eta"),
                        call_sign=known_static.get("call_sign") or resumable.get("call_sign"),
                        imo_number=known_static.get("imo_number") or resumable.get("imo_number"),
                        ship_length=known_static.get("ship_length") or resumable.get("ship_length"),
                        ship_width=known_static.get("ship_width") or resumable.get("ship_width"),
                        draught=known_static.get("draught") or (float(resumable["draught"]) if resumable.get("draught") is not None else None),
                        sog_sum=sog_sum_val,
                        sog_count=sog_count_val,
                        min_underway_sog=min_u_sog,
                        distance_travelled_km=round(prev_dist, 2),
                        cpa_time=cpa_time_val,
                        cpa_lat=cpa_lat_val,
                        cpa_lon=cpa_lon_val,
                        cpa_sog=cpa_sog_val,
                        entry_cog=resumable.get("entry_cog") or (round(cog, 1) if cog is not None else None),
                        exit_cog=round(cog, 1) if cog is not None else resumable.get("exit_cog"),
                        track=track_pts,
                        db_id=int(resumable["id"]),
                        _last_db_save=now_utc,
                    )
                    self.active_transits[mmsi] = session
                    self.last_passing_ship = session.to_ha_vessel_dict()
                    try:
                        await self.db.update_transit(session.db_id, session.to_db_row(is_active=1))
                        session.total_transits = await self.db.get_mmsi_transit_count(mmsi)
                    except Exception as err:
                        _LOGGER.error("Error updating resumed transit #%s: %s", session.db_id, err)

                    if self.photo_manager is not None:
                        is_dbg = self.photo_manager.is_debug_vessel(mmsi, session.vessel_name)
                        self.photo_manager.schedule_ensure_photos(
                            mmsi=mmsi,
                            imo_number=session.imo_number,
                            vessel_name=session.vessel_name,
                            vessel_type=session.vessel_type,
                            ship_length=session.ship_length,
                            is_debug=is_dbg,
                        )

                    await self._update_concurrency(now_utc)
                    _LOGGER.info(
                        "🔗 Resumed active transit #%d for %s (MMSI: %s | Reconnected after restart/dropout)",
                        session.db_id,
                        session.vessel_name or "Unknown",
                        mmsi,
                    )
                    self._broadcast_ws("vessel_updated", self.get_live_dict_for_session(session, now_utc))
                    return "resumed"

                # Check database history if static cache doesn't have name or type yet
                if not known_static.get("vessel_name") or not known_static.get(
                    "vessel_type"
                ):
                    db_meta = await self.db.lookup_vessel_metadata(mmsi)
                    if db_meta:
                        known_static = self.merge_static_metadata(mmsi, db_meta)

                moored_time_thresh_sec = max(
                    0.0, float(getattr(self.settings, "moored_time_threshold_minutes", 5.0)) * 60.0
                )
                is_currently_moored = _is_vessel_moored(
                    sog, nav_status_string, moored_threshold
                )

                session = TransitSession(
                    mmsi=mmsi,
                    vessel_name=known_static.get("vessel_name"),
                    vessel_type=known_static.get("vessel_type"),
                    vessel_class=known_static.get("vessel_class") or vessel_class,
                    first_seen=now_utc,
                    last_seen=now_utc,
                    latitude=lat_f,
                    longitude=lon_f,
                    sog=sog,
                    cog=cog,
                    heading=heading,
                    nav_status_string=nav_status_string,
                    icon=icon,
                    max_sog=sog if sog is not None else 0.0,
                    min_distance_km=distance_km,
                    current_distance_km=distance_km,
                    moored_seconds=0.0,
                    was_moored=bool(is_currently_moored and moored_time_thresh_sec == 0.0),
                    ping_count=1,
                    destination=known_static.get("destination"),
                    eta=known_static.get("eta"),
                    call_sign=known_static.get("call_sign"),
                    imo_number=known_static.get("imo_number"),
                    ship_length=known_static.get("ship_length"),
                    ship_width=known_static.get("ship_width"),
                    draught=known_static.get("draught"),
                    sog_sum=sog if sog is not None else 0.0,
                    sog_count=1 if sog is not None else 0,
                    min_underway_sog=round(sog, 1) if (sog is not None and sog >= moored_threshold) else None,
                    distance_travelled_km=0.0,
                    cpa_time=now_utc,
                    cpa_lat=round(lat_f, 6),
                    cpa_lon=round(lon_f, 6),
                    cpa_sog=round(sog, 1) if sog is not None else None,
                    entry_cog=round(cog, 1) if cog is not None else None,
                    exit_cog=round(cog, 1) if cog is not None else None,
                    track=[[round(lat_f, 6), round(lon_f, 6)]],
                )
                try:
                    session.db_id = await self.db.insert_transit(session.to_db_row(is_active=1))
                    session._last_db_save = now_utc
                    session.total_transits = await self.db.get_mmsi_transit_count(mmsi)
                except Exception as err:
                    _LOGGER.error("Error inserting initial transit for MMSI %s: %s", mmsi, err)

                self.active_transits[mmsi] = session
                self.last_passing_ship = session.to_ha_vessel_dict()

                if self.photo_manager is not None:
                    is_dbg = self.photo_manager.is_debug_vessel(mmsi, session.vessel_name)
                    self.photo_manager.schedule_ensure_photos(
                        mmsi=mmsi,
                        imo_number=session.imo_number,
                        vessel_name=session.vessel_name,
                        vessel_type=session.vessel_type,
                        ship_length=session.ship_length,
                        is_debug=is_dbg,
                    )

                await self._update_concurrency(now_utc)
                _LOGGER.info(
                    "🚢 Vessel entered zone: %s (MMSI: %s | Type: %s | Dist: %.2f km | SOG: %s kn)",
                    session.vessel_name or "Unknown",
                    mmsi,
                    session.vessel_type or "Unknown",
                    distance_km,
                    sog if sog is not None else "N/A",
                )
                self._broadcast_ws("vessel_entered", self.get_live_dict_for_session(session, now_utc))
                return "entered"

            # Existing active transit session update
            session = self.active_transits[mmsi]
            prev_max_sog = session.max_sog
            prev_min_dist = session.min_distance_km
            prev_name = session.vessel_name
            delta_sec = max(0.0, (now_utc - session.last_seen).total_seconds())

            # Accumulate moored_seconds if vessel speed is below threshold
            effective_sog = sog if sog is not None else session.sog
            moored_time_thresh_sec = max(
                0.0, float(getattr(self.settings, "moored_time_threshold_minutes", 5.0)) * 60.0
            )
            if _is_vessel_moored(effective_sog, nav_status_string, moored_threshold):
                session.moored_seconds += delta_sec
                if session.moored_seconds >= moored_time_thresh_sec:
                    session.was_moored = True

            if now_utc > session.last_seen:
                session.last_seen = now_utc

            session.latitude = lat_f
            session.longitude = lon_f
            if not session.track:
                session.track.append([round(lat_f, 6), round(lon_f, 6)])
            else:
                last_pt = session.track[-1]
                delta_d = haversine_km(last_pt[0], last_pt[1], lat_f, lon_f)
                session.distance_travelled_km += delta_d
                if delta_d >= 0.005:
                    session.track.append([round(lat_f, 6), round(lon_f, 6)])
                    if len(session.track) > MAX_TRACK_POINTS:
                        session.track = session.track[-MAX_TRACK_POINTS:]
            if sog is not None:
                session.sog = sog
                session.sog_sum += sog
                session.sog_count += 1
                if sog > session.max_sog:
                    session.max_sog = sog
                if sog >= moored_threshold:
                    if session.min_underway_sog is None or sog < session.min_underway_sog:
                        session.min_underway_sog = round(sog, 1)
            if cog is not None:
                session.cog = cog
                session.exit_cog = round(cog, 1)
                if session.entry_cog is None:
                    session.entry_cog = round(cog, 1)
            if heading is not None:
                session.heading = heading
            if nav_status_string and nav_status_string != "Not defined":
                session.nav_status_string = nav_status_string
                session.icon = icon

            session.current_distance_km = distance_km
            if distance_km < session.min_distance_km:
                session.min_distance_km = distance_km
                session.cpa_time = now_utc
                session.cpa_lat = round(lat_f, 6)
                session.cpa_lon = round(lon_f, 6)
                session.cpa_sog = round(sog, 1) if sog is not None else None

            session.ping_count += 1

            # Ensure latest static data is reflected
            if known_static.get("vessel_name"):
                session.vessel_name = known_static["vessel_name"]
            if known_static.get("vessel_type"):
                session.vessel_type = known_static["vessel_type"]
            for field_name in (
                "destination",
                "eta",
                "call_sign",
                "imo_number",
                "ship_length",
                "ship_width",
                "draught",
            ):
                if known_static.get(field_name) is not None:
                    setattr(session, field_name, known_static[field_name])

            if self.photo_manager is not None:
                is_dbg = self.photo_manager.is_debug_vessel(mmsi, session.vessel_name)
                self.photo_manager.schedule_ensure_photos(
                    mmsi=mmsi,
                    imo_number=session.imo_number,
                    vessel_name=session.vessel_name,
                    vessel_type=session.vessel_type,
                    ship_length=session.ship_length,
                    is_debug=is_dbg,
                )

            if (
                self.last_passing_ship
                and self.last_passing_ship.get("mmsi") == mmsi
            ):
                self.last_passing_ship = session.to_ha_vessel_dict()

            # Determine if a database write is needed.
            # Initial detection (session.db_id is None) saves immediately so the vessel is recorded in active transits.
            # Ongoing live updates are throttled to at most once every 10-15s per vessel, or on meaningful name updates.
            time_since_last_save = (
                (now_utc - session._last_db_save).total_seconds()
                if session._last_db_save is not None
                else 999.0
            )
            db_needs_update = (
                session.db_id is None
                or time_since_last_save >= 10.0
                or (time_since_last_save >= 5.0 and session.vessel_name != prev_name)
            )

            pending_db_save: tuple[int | None, dict[str, Any], int] | None = None
            if db_needs_update:
                session._last_db_save = now_utc
                pending_db_save = (session.db_id, session.to_db_row(is_active=1), mmsi)

            self._broadcast_ws("vessel_updated", self.get_live_dict_for_session(session, now_utc))

        # Perform database write OUTSIDE the tracker mutex to prevent locking concurrent reads/WebSockets
        if pending_db_save is not None:
            db_id, db_row, mmsi = pending_db_save
            try:
                if db_id is not None:
                    await self.db.update_transit(db_id, db_row)
                else:
                    new_id = await self.db.insert_transit(db_row)
                    async with self._lock:
                        if mmsi in self.active_transits:
                            self.active_transits[mmsi].db_id = new_id
            except Exception as err:
                _LOGGER.error("Error updating transit for MMSI %s: %s", mmsi, err)

        return "updated"

    async def _update_concurrency(self, now_utc: datetime) -> None:
        """Track peak concurrent ships in memory and persist new hourly highs to SQLite."""
        current_count = len(self.active_transits)
        if current_count > self.peak_concurrent:
            self.peak_concurrent = current_count
            self.peak_concurrent_timestamp = now_utc

        hour_bucket = now_utc.strftime("%Y-%m-%dT%H:00:00Z")
        if hour_bucket != self._current_hour_bucket:
            self._current_hour_bucket = hour_bucket
            self._current_hour_peak = current_count
            await self.db.record_concurrency_peak(current_count, now_utc)
        elif current_count > self._current_hour_peak:
            self._current_hour_peak = current_count
            await self.db.record_concurrency_peak(current_count, now_utc)

    async def _resolve_tide_for_session(self, session: TransitSession) -> None:
        """Populate tide_height_m and tide_state on the session when tides are enabled."""
        if (
            not self.settings.tides_enabled
            or self.tide_manager is None
            or not self.settings.has_home_location
        ):
            session.tide_height_m = None
            session.tide_state = None
            return

        target_dt = session.cpa_time or session.last_seen
        home_lat, home_lon = self.settings.effective_home_coords
        try:
            tide_info = await self.tide_manager.get_tide_at(
                target_dt=target_dt,
                lat=home_lat,
                lon=home_lon,
                tz_name=self.settings.timezone or "Europe/London",
                tides_enabled=self.settings.tides_enabled,
                provider=self.settings.tide_provider,
                station_id=self.settings.tide_station_id,
                station_name=self.settings.tide_station_name,
                time_offset_min=self.settings.tide_time_offset_min,
                datum=self.settings.tide_datum,
                unit=self.settings.tide_unit,
                ukho_api_key=self.settings.ukho_api_key,
                worldtides_api_key=self.settings.worldtides_api_key,
            )
            if tide_info:
                session.tide_height_m = tide_info.get("tide_height_m")
                session.tide_state = tide_info.get("tide_state")
        except Exception as err:  # noqa: BLE001
            _LOGGER.debug("Tide lookup skipped for MMSI %s: %s", session.mmsi, err)

    async def _flush_session(self, session: TransitSession, reason: str) -> int:
        """Persist a completed transit session to SQLite."""
        await self._resolve_tide_for_session(session)
        is_active = 1 if reason == "shutdown" else 0
        row = session.to_db_row(is_active=is_active)
        if session.db_id is not None:
            await self.db.update_transit(session.db_id, row)
            row_id = session.db_id
        else:
            row_id = await self.db.insert_transit(row)
            session.db_id = row_id
        self.active_transits.pop(session.mmsi, None)
        self.completed_transits_flushed += 1
        _LOGGER.info(
            "✅ Flushed transit #%d (%s): %s (MMSI: %s | Duration: %ds | Max SOG: %.1f kn | Distance: %.2f km | Moored: %ds | Active: %d)",
            row_id,
            reason,
            session.vessel_name or "Unknown",
            session.mmsi,
            row["duration_seconds"],
            row["max_sog_knots"],
            row["min_distance_km"],
            row["moored_duration_seconds"],
            is_active,
        )
        self._broadcast_ws(
            "transit_completed",
            {**row, "id": row_id, "reason": reason},
        )
        return row_id

    async def sweep_expired_sessions(
        self, now: datetime | None = None
    ) -> list[dict[str, Any]]:
        """Flush and remove any active transit sessions that have timed out."""
        async with self._lock:
            ref = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
            timeout_delta = timedelta(
                minutes=float(self.settings.session_timeout_minutes)
            )
            expired_mmsis = [
                mmsi
                for mmsi, session in self.active_transits.items()
                if (ref - session.last_seen) >= timeout_delta
            ]

            flushed: list[dict[str, Any]] = []
            for mmsi in expired_mmsis:
                session = self.active_transits.get(mmsi)
                if session is None:
                    continue
                row_id = await self._flush_session(session, reason="inactivity_timeout")
                flushed.append({**session.to_db_row(), "id": row_id})

            return flushed

    async def fast_forward_active(self, minutes: float = 5.0) -> int:
        """Fast-forward all active sessions in time by `minutes` (for debug simulation)."""
        async with self._lock:
            delta = timedelta(minutes=float(minutes))
            delta_sec = delta.total_seconds()
            moored_threshold = float(self.settings.moored_sog_threshold_knots)
            moored_time_thresh_sec = max(
                0.0, float(getattr(self.settings, "moored_time_threshold_minutes", 5.0)) * 60.0
            )
            now_utc = datetime.now(timezone.utc)

            for session in self.active_transits.values():
                session.first_seen = session.first_seen - delta
                session.last_seen = now_utc
                if _is_vessel_moored(session.sog, session.nav_status_string, moored_threshold):
                    session.moored_seconds += delta_sec
                    if session.moored_seconds >= moored_time_thresh_sec:
                        session.was_moored = True
                elif session.sog and session.sog > 0.5:
                    # Advance vessel slightly along its course while keeping it inside geofence
                    course_deg = float(session.cog or session.heading or 45.0)
                    step_km = min(0.8, max(0.15, float(session.sog) * (float(minutes) / 60.0) * 0.35))
                    rad = math.radians(course_deg)
                    d_lat = (step_km * math.cos(rad)) / 111.32
                    cos_lat = max(0.1, math.cos(math.radians(session.latitude)))
                    d_lon = (step_km * math.sin(rad)) / (111.32 * cos_lat)
                    cand_lat = round(session.latitude + d_lat, 6)
                    cand_lon = round(session.longitude + d_lon, 6)
                    is_in, _, dist_km = self.geofence.evaluate(cand_lat, cand_lon)
                    if not is_in:
                        # Bounce course back toward home center
                        session.cog = round((course_deg + 180.0) % 360.0, 1)
                        session.heading = int(session.cog)
                        rad = math.radians(session.cog)
                        cand_lat = round(session.latitude + (step_km * math.cos(rad)) / 111.32, 6)
                        cand_lon = round(session.longitude + (step_km * math.sin(rad)) / (111.32 * cos_lat), 6)
                        is_in, _, dist_km = self.geofence.evaluate(cand_lat, cand_lon)
                    if is_in:
                        session.latitude = cand_lat
                        session.longitude = cand_lon
                        session.current_distance_km = dist_km
                        if dist_km < session.min_distance_km:
                            session.min_distance_km = dist_km
                            session.cpa_time = now_utc
                            session.cpa_lat = cand_lat
                            session.cpa_lon = cand_lon
                            session.cpa_sog = session.sog
                        session.distance_travelled_km = round(session.distance_travelled_km + step_km, 2)
                        session.exit_cog = session.cog
                        session.track.append([cand_lat, cand_lon])
                        if len(session.track) > MAX_TRACK_POINTS:
                            session.track = session.track[-MAX_TRACK_POINTS:]
                if session.sog is not None:
                    session.sog_sum += session.sog
                    session.sog_count += 1
                    if session.sog >= moored_threshold:
                        if session.min_underway_sog is None or session.sog < session.min_underway_sog:
                            session.min_underway_sog = round(session.sog, 1)
                session.ping_count += 1
                if session.db_id is not None and self.db is not None:
                    await self.db.update_transit(session.db_id, session.to_db_row(is_active=1))
                self._broadcast_ws("vessel_updated", self.get_live_dict_for_session(session, now_utc))

            return len(self.active_transits)

    async def restore_active_sessions(
        self, now: datetime | None = None
    ) -> int:
        """Restore active transit sessions from SQLite on application startup."""
        async with self._lock:
            ref = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
            timeout_sec = max(60.0, float(self.settings.session_timeout_minutes) * 60.0)
            rows = await self.db.get_active_transits()
            restored = 0

            for r in rows:
                mmsi = int(r["mmsi"])
                try:
                    end_iso = str(r["end_time"]).replace("Z", "+00:00")
                    end_dt = datetime.fromisoformat(end_iso).astimezone(timezone.utc)
                    start_iso = str(r["start_time"]).replace("Z", "+00:00")
                    start_dt = datetime.fromisoformat(start_iso).astimezone(timezone.utc)
                except Exception as err:
                    _LOGGER.warning("Could not parse dates for transit #%s: %s", r.get("id"), err)
                    continue

                gap_seconds = (ref - end_dt).total_seconds()
                if gap_seconds > timeout_sec:
                    # Offline longer than timeout window, mark completed
                    await self.db.mark_transit_completed(int(r["id"]))
                    _LOGGER.info(
                        "Expired stale offline transit #%s for MMSI %d (offline %.0fs > timeout %.0fs)",
                        r["id"],
                        mmsi,
                        gap_seconds,
                        timeout_sec,
                    )
                    continue

                track_pts = []
                if r.get("track_json"):
                    try:
                        track_pts = json.loads(r["track_json"])
                    except Exception:
                        track_pts = []

                last_lat = track_pts[-1][0] if track_pts else self.geofence.home_lat
                last_lon = track_pts[-1][1] if track_pts else self.geofence.home_lon
                min_dist = float(r["min_distance_km"]) if r.get("min_distance_km") is not None else 0.0
                p_count = int(r.get("ping_count") or len(track_pts) or 1)
                avg_sog_val = float(r["avg_sog_knots"]) if r.get("avg_sog_knots") is not None else (
                    float(r["max_sog_knots"]) if r.get("max_sog_knots") is not None else 0.0
                )
                cpa_dt = None
                if r.get("cpa_time"):
                    try:
                        cpa_dt = datetime.fromisoformat(str(r["cpa_time"]).replace("Z", "+00:00")).astimezone(timezone.utc)
                    except Exception:
                        cpa_dt = None

                session = TransitSession(
                    mmsi=mmsi,
                    vessel_name=r.get("vessel_name"),
                    vessel_type=r.get("vessel_type"),
                    vessel_class=r.get("vessel_class") or "Class A",
                    first_seen=start_dt,
                    last_seen=end_dt,
                    latitude=last_lat,
                    longitude=last_lon,
                    sog=float(r["max_sog_knots"]) if r.get("max_sog_knots") is not None else 0.0,
                    cog=float(r["cog"]) if r.get("cog") is not None else 0.0,
                    heading=float(r["heading"]) if r.get("heading") is not None else 0.0,
                    nav_status_string=r.get("nav_status_string") or ("Moored" if r.get("was_moored") else "Under way"),
                    icon="mdi:ferry",
                    current_distance_km=min_dist,
                    min_distance_km=min_dist,
                    max_sog=float(r["max_sog_knots"]) if r.get("max_sog_knots") is not None else 0.0,
                    ping_count=p_count,
                    was_moored=bool(r.get("was_moored")),
                    moored_seconds=float(r.get("moored_duration_seconds") or 0.0),
                    destination=r.get("destination"),
                    eta=r.get("eta"),
                    call_sign=r.get("call_sign"),
                    imo_number=r.get("imo_number"),
                    ship_length=r.get("ship_length"),
                    ship_width=r.get("ship_width"),
                    draught=float(r["draught"]) if r.get("draught") is not None else None,
                    sog_sum=avg_sog_val * p_count,
                    sog_count=p_count,
                    min_underway_sog=float(r["min_underway_sog_knots"]) if r.get("min_underway_sog_knots") is not None else None,
                    distance_travelled_km=float(r.get("distance_travelled_km") or 0.0),
                    cpa_time=cpa_dt or start_dt,
                    cpa_lat=float(r["cpa_lat"]) if r.get("cpa_lat") is not None else last_lat,
                    cpa_lon=float(r["cpa_lon"]) if r.get("cpa_lon") is not None else last_lon,
                    cpa_sog=float(r["cpa_sog"]) if r.get("cpa_sog") is not None else None,
                    entry_cog=float(r["entry_cog"]) if r.get("entry_cog") is not None else None,
                    exit_cog=float(r["exit_cog"]) if r.get("exit_cog") is not None else None,
                    total_transits=max(1, int(r.get("total_transits") or 1)),
                    track=track_pts,
                    db_id=int(r["id"]),
                    _last_db_save=end_dt,
                )
                self.active_transits[mmsi] = session
                restored += 1
                _LOGGER.info(
                    "🔄 Restored active transit #%d for %s (MMSI: %d | Duration so far: %ds | SOG: %.1f kn)",
                    r["id"],
                    session.vessel_name or "Unknown",
                    mmsi,
                    int((end_dt - start_dt).total_seconds()),
                    session.max_sog,
                )

            if restored > 0:
                self.peak_concurrent = max(self.peak_concurrent, len(self.active_transits))
                self.peak_concurrent_timestamp = ref

            return restored

    async def purge_all_memory(self) -> None:
        """Clear all active sessions, caches, and counters in memory."""
        async with self._lock:
            self.active_transits.clear()
            self.static_cache.clear()
            self.last_passing_ship = None
            self.peak_concurrent = 0
            self.peak_concurrent_timestamp = None
            self._current_hour_bucket = ""
            self._current_hour_peak = 0
            self.total_messages_received = 0
            self.position_messages_processed = 0
            self.outside_geofence_dropped = 0
            self.completed_transits_flushed = 0
            self.last_message_time = None
            self._broadcast_ws("purged", {})

    async def flush_all_active(self, reason: str = "shutdown") -> int:
        """Flush all currently active sessions to SQLite (e.g. on container shutdown)."""
        async with self._lock:
            count = 0
            for mmsi in list(self.active_transits.keys()):
                session = self.active_transits.get(mmsi)
                if session is None:
                    continue
                await self._flush_session(session, reason=reason)
                count += 1
            return count

    def get_live_snapshot(self, now: datetime | None = None) -> dict[str, Any]:
        """Return a snapshot of all currently active vessels inside the geofence."""
        ref = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
        sessions_copy = list(self.active_transits.values())
        vessels = [
            self.get_live_dict_for_session(session, ref)
            for session in sorted(
                sessions_copy,
                key=lambda s: s.first_seen,
                reverse=True,
            )
        ]
        return {
            "count": len(vessels),
            "peak_concurrent_session": self.peak_concurrent,
            "vessels": vessels,
            "last_passing_ship": self.last_passing_ship,
            "geofence": self.geofence.describe(),
            "ingestion": {
                "mode": self.settings.ingest_mode.upper(),
                "source_preset": self.settings.effective_ingest_source_preset,
                "stale_feed_minutes": self.settings.stale_feed_minutes,
                "status": self.ingestor_status,
                "details": self.ingestor_details,
                "total_messages_received": self.total_messages_received,
                "position_messages_processed": self.position_messages_processed,
                "outside_geofence_dropped": self.outside_geofence_dropped,
                "completed_transits_flushed": self.completed_transits_flushed,
                "last_message_time": (
                    self.last_message_time.strftime("%Y-%m-%dT%H:%M:%SZ")
                    if self.last_message_time
                    else None
                ),
            },
        }

    async def get_live_snapshot_async(self, now: datetime | None = None) -> dict[str, Any]:
        """Return a lock-synchronized snapshot of all currently active vessels inside the geofence."""
        async with self._lock:
            return self.get_live_snapshot(now=now)
