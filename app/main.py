"""FastAPI application and HTTP/WebSocket routes for Nore."""
from __future__ import annotations

import asyncio
import base64
from contextlib import AsyncExitStack, asynccontextmanager
import copy
from datetime import datetime, timedelta, timezone
import hmac
import json
import logging
import math
import os
from pathlib import Path
import random
import secrets
import shutil
import signal
import sys
import tempfile
from typing import Any
import urllib.parse

from fastapi import Depends, FastAPI, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, PlainTextResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from starlette.background import BackgroundTask

from . import __version__
from .config import Settings
from .database import Database
from .geocoding import geocode_address
from .geofence import Geofence, haversine_km
from .ingestor import (
    IngestionManager,
    discover_aiscatcher_sources,
    discover_ha_mqtt_broker,
    get_local_lan_ip,
    test_aiscatcher_connection,
    test_mqtt_connection,
)
from .photos import PhotoManager
from .insights import InsightError, InsightManager
from .mcp_server import (
    McpActivityTracker,
    create_mcp_http_app,
    create_mcp_server,
    query_period_summary_sync,
    query_recent_activity_sync,
)
from .tides import TideManager
from .tracker import TransitTracker

_LOGGER = logging.getLogger("nore.main")

TEMPLATES_DIR = Path(__file__).resolve().parent / "templates"
FRONTEND_DIST_DIR = Path(__file__).resolve().parent.parent / "frontend" / "dist"
templates = Jinja2Templates(directory=str(TEMPLATES_DIR))


def _get_build_metadata(build_info_paths: list[Path] | None = None) -> tuple[str, str]:
    """Return (build_channel, commit_sha) from image-baked build_info.json, falling back to env vars.

    Reading build_info.json first prevents container managers like Portainer (which copy old image
    ENV variables into container-level overrides on Duplicate/Edit) from pinning stale build metadata.
    """
    candidates = build_info_paths or [
        Path(__file__).resolve().parent.parent / "build_info.json",
        Path("/app/build_info.json"),
    ]
    for path in candidates:
        if path.is_file():
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
                if isinstance(data, dict):
                    channel = str(data.get("build_channel") or "").strip()
                    sha = str(data.get("commit_sha") or "").strip()[:7]
                    if channel or sha:
                        return channel, sha
            except Exception:
                pass
    build_channel = (
        os.environ.get("NORE_BUILD_CHANNEL") or os.environ.get("SHIPSY_BUILD_CHANNEL") or ""
    ).strip()
    commit_sha = (
        os.environ.get("NORE_COMMIT_SHA") or os.environ.get("SHIPSY_COMMIT_SHA") or ""
    ).strip()[:7]
    return build_channel, commit_sha

# Curated realistic vessel fleet for the Debug Simulator (with varied lengths & IMOs for Daily Report testing)
_SAMPLE_FLEET: list[dict[str, Any]] = [
    {"mmsi": 235081100, "imo": "9460887", "name": "SEVERN SPIRIT", "shiptype": 60, "type": "Passenger Ship", "length": 213, "width": 30, "draught": 7.2, "callsign": "2HSS4", "dest": "BRISTOL", "sog": 14.2},
    {"mmsi": 235092211, "imo": "9811012", "name": "AVONMOUTH TRADER", "shiptype": 70, "type": "Cargo Ship", "length": 294, "width": 44, "draught": 13.5, "callsign": "2ATB8", "dest": "AVONMOUTH", "sog": 11.8},
    {"mmsi": 235014455, "imo": "9324510", "name": "SVITZER BRISTOL", "shiptype": 52, "type": "Tug", "length": 32, "width": 11, "draught": 4.8, "callsign": "MGBR2", "dest": "PORTBURY", "sog": 8.5},
    {"mmsi": 235067788, "imo": "9743108", "name": "CELTIC PIONEER", "shiptype": 80, "type": "Tanker", "length": 336, "width": 60, "draught": 16.2, "callsign": "2CPI6", "dest": "MILFORD HAVEN", "sog": 12.6},
    {"mmsi": 235033399, "imo": "9102245", "name": "BRISTOL PILOT", "shiptype": 50, "type": "Pilot Vessel", "length": 19, "width": 5, "draught": 1.8, "callsign": "2BPL9", "dest": "CHANNEL OPS", "sog": 21.4},
    {"mmsi": 235055512, "imo": "9650014", "name": "ATLANTIC EXPRESS", "shiptype": 40, "type": "High-Speed Craft", "length": 118, "width": 26, "draught": 3.8, "callsign": "2AEX1", "dest": "CARDIFF", "sog": 32.5},
    {"mmsi": 235044401, "imo": "9214802", "name": "WESTERN STAR", "shiptype": 30, "type": "Fishing", "length": 44, "width": 9, "draught": 3.5, "callsign": "MWST3", "dest": "FISHING GROUNDS", "sog": 6.4},
    {"mmsi": 235078890, "imo": "9001123", "name": "BLUE HORIZON", "shiptype": 37, "type": "Pleasure Craft", "length": 26, "width": 6, "draught": 2.1, "callsign": "2BLH7", "dest": "PORTISHEAD", "sog": 7.2},
    {"mmsi": 211456780, "imo": "9892341", "name": "NORDIC CARRIER", "shiptype": 70, "type": "Cargo Ship", "length": 366, "width": 51, "draught": 15.4, "callsign": "DJNC5", "dest": "ANTWERP", "sog": 15.1},
    {"mmsi": 244890123, "imo": "9518204", "name": "DUTCH DREDGER", "shiptype": 33, "type": "Dredging", "length": 148, "width": 28, "draught": 8.2, "callsign": "PBDD8", "dest": "ESTUARY OPS", "sog": 4.8},
    {"mmsi": 257610000, "imo": "9784522", "name": "SCANDIC VOYAGER", "shiptype": 70, "type": "Cargo Ship", "length": 245, "width": 36, "draught": 11.6, "callsign": "LCSV4", "dest": "ROTTERDAM", "sog": 16.4},
    {"mmsi": 228394000, "imo": "9612098", "name": "ARMORIQUE EXPRESS", "shiptype": 60, "type": "Passenger Ship", "length": 185, "width": 27, "draught": 6.5, "callsign": "FNAR7", "dest": "ROSSLARE", "sog": 19.2},
]


def create_app(custom_settings: Settings | None = None, photos_dir: str = "/data/photos") -> FastAPI:
    """Create and configure the Nore FastAPI application."""
    settings = custom_settings or Settings()
    base_settings = copy.deepcopy(custom_settings) if custom_settings is not None else None
    logging.basicConfig(
        level=getattr(logging, settings.log_level.upper(), logging.INFO),
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )

    database = Database(settings.db_path)
    geofence = Geofence(settings)
    photo_manager = PhotoManager(database, photos_dir=photos_dir)
    tide_manager = TideManager()
    insight_manager = InsightManager()
    tracker = TransitTracker(
        settings,
        database,
        geofence,
        photo_manager=photo_manager,
        tide_manager=tide_manager,
    )
    ingestor = IngestionManager(settings, tracker)
    mcp_activity = McpActivityTracker()
    mcp_server = create_mcp_server(database.db_path, activity=mcp_activity)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        """Manage startup and graceful shutdown of DB, ingestor, and session sweeper."""
        await database.connect()

        # Load and apply persistent system overrides saved via Web UI
        db_settings = await database.get_system_settings()
        if db_settings:
            settings.apply_overrides(db_settings)
            geofence.reload(settings)
            tracker.geofence = geofence

        # Restore active transits from SQLite before starting AIS ingestor
        restored = await tracker.restore_active_sessions()
        if restored:
            _LOGGER.info("Restored %d active transit session(s) from database.", restored)

        # Self-heal any split duplicates from previous restarts
        timeout_sec = max(60.0, float(settings.session_timeout_minutes) * 60.0)
        auto_healed = await database.cull_and_merge_duplicates(
            max_gap_seconds=timeout_sec,
            dry_run=False,
        )
        if auto_healed.get("duplicates_found", 0) > 0:
            _LOGGER.info(
                "Auto-healed %d split transit duplicate(s) on startup.",
                auto_healed["duplicates_found"],
            )

        await ingestor.start()

        stop_sweeper = asyncio.Event()

        async def _sweeper_loop() -> None:
            while not stop_sweeper.is_set():
                try:
                    await asyncio.wait_for(stop_sweeper.wait(), timeout=30.0)
                except asyncio.TimeoutError:
                    try:
                        await tracker.sweep_expired_sessions()
                    except Exception as err:  # noqa: BLE001
                        _LOGGER.error("Error sweeping expired sessions: %s", err)

        sweeper_task = asyncio.create_task(_sweeper_loop(), name="nore_session_sweeper")
        _LOGGER.info(
            "🚀 Nore v%s started (Mode: %s | Geofence: %s | Timeout: %sm | Debug: %s)",
            __version__,
            settings.ingest_mode,
            geofence.describe()["label"],
            settings.session_timeout_minutes,
            "ENABLED" if settings.enable_debug else "DISABLED",
        )

        try:
            async with AsyncExitStack() as stack:
                if mcp_server is not None:
                    await stack.enter_async_context(mcp_server.session_manager.run())
                yield
        finally:
            stop_sweeper.set()
            sweeper_task.cancel()
            await asyncio.gather(sweeper_task, return_exceptions=True)
            await ingestor.stop()
            await photo_manager.stop()
            flushed = await tracker.flush_all_active(reason="shutdown")
            if flushed:
                _LOGGER.info("Flushed %d active transit session(s) on shutdown.", flushed)
            await database.close()

    app = FastAPI(
        title="Nore",
        description="Lightweight AIS Vessel Transit Tracker & Analytics Engine",
        version=__version__,
        lifespan=lifespan,
    )

    # Expose components on app.state for routes and tests
    app.state.settings = settings
    app.state.db = database
    app.state.geofence = geofence
    app.state.photos = photo_manager
    app.state.tides = tide_manager
    app.state.insights = insight_manager
    app.state.tracker = tracker
    app.state.ingestor = ingestor

    if settings.cors_origins:
        allowed_origins = [
            o.strip() for o in settings.cors_origins.split(",") if o.strip()
        ]
        if allowed_origins:
            app.add_middleware(
                CORSMiddleware,
                allow_origins=allowed_origins,
                allow_credentials=False,
                allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
                allow_headers=["Authorization", "Content-Type", "X-Admin-Token", "X-Ingest-Token", "X-Filename"],
            )

    def _extract_token(request: Request, header_name: str, allow_query: bool = False) -> str | None:
        auth_header = request.headers.get("authorization", "")
        if auth_header.lower().startswith("bearer "):
            token = auth_header[7:].strip()
            if token:
                return token
        custom_header = request.headers.get(header_name, "").strip()
        if custom_header:
            return custom_header
        if allow_query:
            q_token = request.query_params.get("token", "").strip()
            if q_token:
                return q_token
        return None

    def _is_admin_authenticated(request: Request) -> bool:
        expected = settings.admin_token
        if not expected:
            return True
        provided = _extract_token(request, "x-admin-token")
        if not provided:
            return False
        return hmac.compare_digest(provided.encode("utf-8"), expected.encode("utf-8"))

    def _require_admin(request: Request) -> None:
        if not _is_admin_authenticated(request):
            raise HTTPException(
                status_code=401,
                detail="Admin authentication required.",
                headers={"WWW-Authenticate": "Bearer"},
            )

    def _require_ingest(request: Request) -> None:
        expected = settings.ingest_token
        if not expected:
            return
        provided = _extract_token(request, "x-ingest-token", allow_query=True)
        if not provided or not hmac.compare_digest(provided.encode("utf-8"), expected.encode("utf-8")):
            raise HTTPException(
                status_code=401,
                detail="Ingest authentication required.",
                headers={"WWW-Authenticate": "Bearer"},
            )

    def _require_debug() -> None:
        if not settings.enable_debug:
            raise HTTPException(
                status_code=404,
                detail="Debug mode is disabled. Set ENABLE_DEBUG=true in .env to enable.",
            )

    if (FRONTEND_DIST_DIR / "assets").is_dir():
        app.mount(
            "/assets",
            StaticFiles(directory=str(FRONTEND_DIST_DIR / "assets")),
            name="frontend_assets",
        )

    @app.get("/", response_class=HTMLResponse)
    async def index(request: Request) -> Response:
        """Render the dark-mode single-page maritime dashboard (React SPA or Jinja fallback)."""
        spa_index = FRONTEND_DIST_DIR / "index.html"
        if spa_index.is_file() and request.query_params.get("legacy") != "1":
            return FileResponse(path=str(spa_index), media_type="text/html")

        ui_settings = await database.get_ui_settings()
        return templates.TemplateResponse(
            request=request,
            name="index.html",
            context={
                "version": __version__,
                "geofence": geofence.describe(),
                "session_timeout_minutes": settings.session_timeout_minutes,
                "enable_debug": settings.enable_debug,
                "ui_settings": ui_settings,
            },
        )

    @app.get("/settings", response_class=HTMLResponse)
    async def settings_page(request: Request) -> Response:
        """Render the combined Settings, Image Library, System Info, and Debug Simulator page."""
        spa_index = FRONTEND_DIST_DIR / "index.html"
        if spa_index.is_file() and request.query_params.get("legacy") != "1":
            return FileResponse(path=str(spa_index), media_type="text/html")

        inside_lat, inside_lon = geofence.sample_point(inside=True)
        ui_settings = await database.get_ui_settings()
        photo_stats = photo_manager.get_library_stats()
        return templates.TemplateResponse(
            request=request,
            name="settings.html",
            context={
                "version": __version__,
                "geofence": geofence.describe(),
                "settings": settings,
                "session_timeout_minutes": settings.session_timeout_minutes,
                "moored_sog_threshold_knots": settings.moored_sog_threshold_knots,
                "include_class_b": settings.include_class_b,
                "ingest_mode": settings.ingest_mode.upper(),
                "enable_debug": settings.enable_debug,
                "default_lat": inside_lat,
                "default_lon": inside_lon,
                "ui_settings": ui_settings,
                "photo_stats": photo_stats,
            },
        )

    @app.get("/debug")
    async def debug_redirect() -> RedirectResponse:
        """Redirect legacy /debug route to the combined /settings page."""
        return RedirectResponse(url="/settings#debug-simulator", status_code=302)

    @app.get("/api/live")
    async def get_live() -> dict[str, Any]:
        """Return vessels currently inside the geofence and live session metrics."""
        snapshot = await tracker.get_live_snapshot_async()
        for v in snapshot.get("vessels", []):
            v["photo_urls"] = photo_manager.get_photo_urls(int(v["mmsi"]))
        return snapshot

    @app.get("/api/stats/counts")
    async def get_stats_counts() -> dict[str, Any]:
        """Return transit counts for today, rolling 7 days, this month, all time, and 24h story preview."""
        counts = await database.get_counts()
        active_sessions = list(tracker.active_transits.values())
        has_live = len(active_sessions) > 0
        counts["currently_in_view"] = len(active_sessions)

        preview_mmsi = None
        if has_live:
            first_active = active_sessions[0]
            preview_mmsi = int(first_active.mmsi)
        elif counts.get("story_preview", {}).get("preview_mmsi"):
            preview_mmsi = counts["story_preview"]["preview_mmsi"]

        preview_photo_url = None
        if preview_mmsi:
            p_urls = photo_manager.get_photo_urls(preview_mmsi)
            preview_photo_url = p_urls[0] if p_urls else None

        if "story_preview" not in counts:
            counts["story_preview"] = {}
        counts["story_preview"]["has_live"] = has_live
        counts["story_preview"]["preview_photo_url"] = preview_photo_url
        counts["story_preview_photo"] = preview_photo_url
        if not settings.enable_wrapped and "wrapped_preview" in counts:
            counts["wrapped_preview"]["available"] = False
            counts["wrapped_preview"]["enabled"] = False
        counts["watchlist_mmsis"] = [int(m) for m in settings.watchlist_mmsis]
        return counts

    @app.get("/api/stats/leaderboards")
    async def get_stats_leaderboards(
        limit: int = Query(default=10, ge=1, le=50),
    ) -> dict[str, Any]:
        """Return leaderboards for most frequent, fastest, longest moored, longest/widest/deepest draught ships, closest distance, time in zone, and peak concurrency."""
        return await database.get_leaderboards(
            limit=limit, current_live_count=len(tracker.active_transits)
        )

    @app.get("/api/transits/recent")
    async def get_recent_transits(
        limit: int = Query(default=20, ge=1, le=100),
    ) -> dict[str, Any]:
        """Return the most recently recorded transits from SQLite."""
        rows = await database.get_recent_transits(limit=limit)
        active_mmsis = set(tracker.active_transits.keys())
        for r in rows:
            r["is_live"] = int(r["mmsi"]) in active_mmsis
            r["photo_urls"] = photo_manager.get_photo_urls(int(r["mmsi"]))
        return {"count": len(rows), "transits": rows}

    @app.get("/api/transits/deduplicate/preview", dependencies=[Depends(_require_admin)])
    async def preview_duplicate_transits(
        max_gap_minutes: float = Query(default=15.0, ge=1.0, le=120.0),
    ) -> dict[str, Any]:
        """Scan and preview split / duplicate transits in SQLite without modifying records."""
        max_gap_seconds = max(60.0, max_gap_minutes * 60.0)
        return await database.cull_and_merge_duplicates(
            max_gap_seconds=max_gap_seconds, dry_run=True
        )

    @app.post("/api/transits/deduplicate", dependencies=[Depends(_require_admin)])
    async def cull_duplicate_transits(
        request: Request,
    ) -> dict[str, Any]:
        """Cull and merge split / duplicate transits in SQLite."""
        try:
            payload = await request.json()
        except Exception:
            payload = {}
        max_gap_minutes = float(payload.get("max_gap_minutes", 15.0))
        max_gap_seconds = max(60.0, max_gap_minutes * 60.0)
        result = await database.cull_and_merge_duplicates(
            max_gap_seconds=max_gap_seconds, dry_run=False
        )
        return result

    @app.get("/api/tides")
    async def get_tides() -> dict[str, Any]:
        """Return 24-hour tidal curve and Low/High tide times for the active home coordinates."""
        if not settings.has_home_location:
            return {
                "enabled": settings.tides_enabled,
                "location_configured": False,
                "station_name": None,
                "unit": "ft" if (settings.tide_unit or "").upper() == "FEET" else "m",
            }
        home_lat, home_lon = settings.effective_home_coords
        data = await tide_manager.get_tide_data(
            lat=home_lat,
            lon=home_lon,
            tz_name=settings.timezone or "Europe/London",
            tides_enabled=settings.tides_enabled,
            provider=settings.tide_provider,
            station_id=settings.tide_station_id,
            station_name=settings.tide_station_name,
            time_offset_min=settings.tide_time_offset_min,
            datum=settings.tide_datum,
            unit=settings.tide_unit,
            ukho_api_key=settings.ukho_api_key,
            worldtides_api_key=settings.worldtides_api_key,
        )
        if isinstance(data, dict):
            data["location_configured"] = True
        return data

    @app.get("/api/tides/stations")
    async def get_tide_stations(
        lat: float | None = Query(default=None, description="Center latitude"),
        lon: float | None = Query(default=None, description="Center longitude"),
        provider: str = Query(default="AUTO", description="Provider filter (AUTO, UKHO, NOAA)"),
    ) -> dict[str, Any]:
        """List nearby candidate tide stations for selection in Settings."""
        home_lat, home_lon = settings.effective_home_coords
        target_lat = lat if lat is not None else home_lat
        target_lon = lon if lon is not None else home_lon
        stations = await tide_manager.list_candidate_stations(
            lat=target_lat,
            lon=target_lon,
            provider=provider or settings.tide_provider,
        )
        return {"count": len(stations), "stations": stations}

    @app.get("/api/tides/auto-offset")
    async def get_tide_auto_offset(
        station_id: str | None = Query(default=None, description="Selected reference station ID"),
        lat: float | None = Query(default=None, description="Local home latitude"),
        lon: float | None = Query(default=None, description="Local home longitude"),
    ) -> dict[str, Any]:
        """Automatically calculate the tide lead/lag time offset between local coordinates and a reference port."""
        home_lat, home_lon = settings.effective_home_coords
        target_lat = lat if lat is not None else home_lat
        target_lon = lon if lon is not None else home_lon
        target_station_id = station_id or settings.tide_station_id

        matched_station: dict[str, Any] | None = None
        try:
            candidates = await tide_manager.list_candidate_stations(
                lat=target_lat,
                lon=target_lon,
                provider=settings.tide_provider,
            )
            clean_id = (
                str(target_station_id).strip()
                if target_station_id and str(target_station_id).strip().lower() not in ("", "none", "null", "auto")
                else None
            )
            if clean_id:
                for c in candidates:
                    if str(c.get("id")) == clean_id:
                        matched_station = {
                            "id": str(c["id"]),
                            "name": str(c.get("raw_name") or c["name"]),
                            "lat": float(c["lat"]),
                            "lon": float(c["lon"]),
                            "is_primary": bool(c.get("is_primary", True)),
                        }
                        break
            elif candidates:
                c = candidates[0]
                matched_station = {
                    "id": str(c["id"]),
                    "name": str(c.get("raw_name") or c["name"]),
                    "lat": float(c["lat"]),
                    "lon": float(c["lon"]),
                    "is_primary": bool(c.get("is_primary", True)),
                }
        except Exception:  # noqa: BLE001
            matched_station = None

        return tide_manager.calculate_time_offset(
            lat=target_lat,
            lon=target_lon,
            reference_station_id=target_station_id,
            reference_station=matched_station,
        )

    # -------------------------------------------------------------------------
    # Daily Ship Report ("Wrapped" Style) & Photo Library Routes
    # -------------------------------------------------------------------------

    @app.get("/api/report/daily")
    async def get_daily_ship_report(
        date: str | None = Query(default=None, description="Target UTC date YYYY-MM-DD"),
        limit: int | None = Query(default=None, ge=1, le=50, description="Override number of ships included"),
    ) -> dict[str, Any]:
        """Return the Daily Ship Report: top N ships from the 7 largest vessels of the day, ordered chronologically."""
        active_list = [
            s.to_live_dict() for s in list(tracker.active_transits.values())
        ]
        report = await database.get_daily_report(
            active_sessions=active_list,
            ship_count=limit,
            target_date=date,
            watchlist_mmsis=settings.watchlist_mmsis,
        )

        # Schedule or resolve photos for featured vessels in the daily report without blocking the request
        for ship in report.get("ships", []):
            mmsi = int(ship["mmsi"])
            is_dbg = photo_manager.is_debug_vessel(mmsi, ship.get("vessel_name"))
            if not photo_manager.has_resolved_photos(mmsi, is_debug=is_dbg):
                if is_dbg:
                    # Debug vector SVGs are generated locally in milliseconds
                    await photo_manager.ensure_photos_for_vessel(
                        mmsi=mmsi,
                        imo_number=ship.get("imo_number"),
                        vessel_name=ship.get("vessel_name"),
                        vessel_type=ship.get("vessel_type"),
                        ship_length=ship.get("ship_length"),
                        is_debug=True,
                    )
                else:
                    # Genuine vessels are scheduled in the background to prevent hanging the HTTP response
                    photo_manager.schedule_ensure_photos(
                        mmsi=mmsi,
                        imo_number=ship.get("imo_number"),
                        vessel_name=ship.get("vessel_name"),
                        vessel_type=ship.get("vessel_type"),
                        ship_length=ship.get("ship_length"),
                        is_debug=False,
                    )
            ship["photo_urls"] = photo_manager.get_photo_urls(mmsi)

        return report

    @app.get("/api/report/wrapped")
    @app.get("/api/wrapped")
    async def get_wrapped_ship_report(
        year: int | None = Query(default=None, description="Target calendar year (e.g. 2026)"),
        month: int | None = Query(default=None, ge=1, le=12, description="Optional target month (1-12) for monthly review"),
        simulate: bool = Query(default=False, description="Generate spoiler-free simulated Wrapped using DB ships"),
    ) -> dict[str, Any]:
        """Return Nore Wrapped (Year or Month in Review) with funny awards, inferred facts, and quiz pool."""
        if not settings.enable_wrapped:
            raise HTTPException(
                status_code=403,
                detail="Nore Wrapped is disabled. Set ENABLE_WRAPPED=true in environment variables.",
            )
        active_list = [
            s.to_live_dict() for s in list(tracker.active_transits.values())
        ]
        ui_cfg = await database.get_ui_settings()
        from .wrapped import check_wrapped_availability

        avail = check_wrapped_availability(ui_cfg)
        effective_year = year if year is not None else int(avail.get("year") or datetime.now(timezone.utc).year)

        report = await database.get_wrapped_report(
            active_sessions=active_list,
            year=effective_year,
            month=month,
            simulate=simulate,
            watchlist_mmsis={int(m) for m in settings.watchlist_mmsis},
        )

        # Ensure photos exist on disk for every ship referenced in awards, VIP sightings, or quizzes
        referenced_ships: dict[int, dict[str, Any]] = {}
        awards_dict = report.get("awards") or {}
        for aw_val in awards_dict.values():
            if not isinstance(aw_val, dict):
                continue
            for k in ("ship", "shortest_ship", "largest_ship"):
                s_obj = aw_val.get(k)
                if isinstance(s_obj, dict) and s_obj.get("mmsi"):
                    referenced_ships[int(s_obj["mmsi"])] = s_obj
        vip_sightings = report.get("vip_sightings")
        if isinstance(vip_sightings, dict):
            for s_obj in vip_sightings.get("ships") or []:
                if isinstance(s_obj, dict) and s_obj.get("mmsi"):
                    referenced_ships[int(s_obj["mmsi"])] = s_obj

        for q in report.get("quiz_pool") or []:
            hs = q.get("hero_ship")
            if isinstance(hs, dict) and hs.get("mmsi"):
                referenced_ships[int(hs["mmsi"])] = hs
            for opt in q.get("options") or []:
                if q.get("type") == "ship_options" and opt.get("id"):
                    try:
                        m_id = int(opt["id"])
                        referenced_ships.setdefault(
                            m_id,
                            {
                                "mmsi": m_id,
                                "vessel_name": opt.get("label"),
                                "vessel_type": opt.get("sublabel"),
                            },
                        )
                    except (ValueError, TypeError):
                        pass

        for mmsi, s_meta in referenced_ships.items():
            if simulate:
                photo_manager.mark_debug_vessel(mmsi)
            is_dbg = simulate or photo_manager.is_debug_vessel(mmsi, s_meta.get("vessel_name"))
            if not photo_manager.has_resolved_photos(mmsi, is_debug=is_dbg):
                if is_dbg or simulate:
                    await photo_manager.ensure_photos_for_vessel(
                        mmsi=mmsi,
                        imo_number=s_meta.get("imo_number"),
                        vessel_name=s_meta.get("vessel_name"),
                        vessel_type=s_meta.get("vessel_type"),
                        ship_length=s_meta.get("ship_length"),
                        allow_network=False,
                        is_debug=True,
                    )
                else:
                    photo_manager.schedule_ensure_photos(
                        mmsi=mmsi,
                        imo_number=s_meta.get("imo_number"),
                        vessel_name=s_meta.get("vessel_name"),
                        vessel_type=s_meta.get("vessel_type"),
                        ship_length=s_meta.get("ship_length"),
                        is_debug=False,
                    )

        report["availability"] = avail
        return report

    @app.get("/api/vessels/{mmsi}")
    async def get_vessel_by_mmsi(mmsi: int) -> dict[str, Any]:
        """Look up details for an MMSI from active in-memory sessions or historical SQLite transits."""
        # 1. If currently in view / active transit
        if mmsi in tracker.active_transits:
            session = tracker.active_transits[mmsi]
            vessel_data = session.to_live_dict()
            vessel_data["photo_urls"] = photo_manager.get_photo_urls(int(mmsi))
            vessel_data["is_live"] = True
            return vessel_data

        # 2. Check historical SQLite records
        transit = await database.get_latest_transit_by_mmsi(mmsi)
        if transit is None:
            raise HTTPException(status_code=404, detail=f"Vessel with MMSI {mmsi} not found")

        # Format historical record as LiveVessel-compatible dict
        return {
            "mmsi": transit["mmsi"],
            "vessel_name": transit["vessel_name"],
            "vessel_type": transit["vessel_type"],
            "vessel_class": transit.get("vessel_class") or "Class A",
            "call_sign": transit.get("call_sign"),
            "imo_number": transit.get("imo_number"),
            "ship_length": transit.get("ship_length"),
            "ship_width": transit.get("ship_width"),
            "draught": transit.get("draught"),
            "destination": transit.get("destination"),
            "latitude": 0.0,
            "longitude": 0.0,
            "sog": transit.get("max_sog_knots"),
            "cog": transit.get("cog"),
            "heading": transit.get("heading"),
            "nav_status_string": transit.get("nav_status_string") or ("Moored during transit" if transit.get("was_moored") else "Under way"),
            "icon": "mdi:ferry",
            "first_seen": transit["start_time"],
            "last_seen": transit["end_time"],
            "spotted_time": transit["end_time"],
            "duration_seconds": transit["duration_seconds"],
            "idle_seconds": 0,
            "max_sog_knots": transit.get("max_sog_knots") or 0.0,
            "min_distance_km": transit.get("min_distance_km") or 0.0,
            "current_distance_km": transit.get("min_distance_km") or 0.0,
            "was_moored": bool(transit.get("was_moored")),
            "moored_seconds": transit.get("moored_duration_seconds", 0),
            "ping_count": 1,
            "total_transits": max(1, int(transit.get("total_transits") or 1)),
            "is_live": False,
            "photo_urls": photo_manager.get_photo_urls(int(mmsi)),
        }

    @app.get("/api/vessels/{mmsi}/insights")
    async def get_vessel_insights_cached(mmsi: int) -> dict[str, Any]:
        """Check whether Gemini insights are available and return any cached insight (never calls Gemini)."""
        available = bool(settings.gemini_insights_enabled and settings.gemini_api_key)
        if not available:
            return {"available": False, "cached": False, "insight": None}
        cached = await database.get_vessel_insight(mmsi)
        return {
            "available": True,
            "cached": cached is not None,
            "insight": cached,
        }

    @app.post("/api/vessels/{mmsi}/insights")
    async def fetch_or_refresh_vessel_insights(
        mmsi: int,
        request: Request,
        force: bool = Query(default=False),
    ) -> dict[str, Any]:
        """Return cached vessel insight (recording a cache hit) or fetch on-demand from Gemini."""
        if not settings.gemini_insights_enabled or not settings.gemini_api_key:
            raise HTTPException(
                status_code=400,
                detail="Gemini vessel insights are disabled or no API key is configured.",
            )

        if not force:
            cached = await database.get_vessel_insight(mmsi)
            if cached is not None:
                await database.record_insight_usage(
                    mmsi=mmsi,
                    event_type="cache_hit",
                    model=cached.get("model"),
                )
                return {"available": True, "cached": True, "insight": cached}

        if settings.admin_token and not _is_admin_authenticated(request):
            raise HTTPException(
                status_code=401,
                detail="Admin authentication required to generate new vessel insights.",
            )

        vessel_info: dict[str, Any] | None = None
        if mmsi in tracker.active_transits:
            vessel_info = tracker.active_transits[mmsi].to_live_dict()
        else:
            transit = await database.get_latest_transit_by_mmsi(mmsi)
            if transit is not None:
                vessel_info = transit

        if vessel_info is None:
            raise HTTPException(status_code=404, detail=f"Vessel with MMSI {mmsi} not found")

        try:
            result = await insight_manager.fetch_vessel_insight(
                vessel=vessel_info,
                api_key=settings.gemini_api_key,
                model=settings.gemini_model,
            )
        except InsightError as err:
            raise HTTPException(status_code=err.status_code, detail=err.message) from err

        saved = await database.save_vessel_insight(
            mmsi=mmsi,
            vessel_name=vessel_info.get("vessel_name"),
            imo_number=vessel_info.get("imo_number"),
            insights=result,
            model=result.get("model") or settings.gemini_model,
        )
        usage = result.get("usage") or {}
        await database.record_insight_usage(
            mmsi=mmsi,
            event_type="api_call",
            model=result.get("model") or settings.gemini_model,
            prompt_tokens=int(usage.get("prompt_tokens") or 0),
            output_tokens=int(usage.get("output_tokens") or 0),
            total_tokens=int(usage.get("total_tokens") or 0),
            grounded=bool(usage.get("grounded", False)),
        )
        return {"available": True, "cached": False, "insight": saved}

    async def _lookup_vessel_meta(mmsi: int) -> dict[str, Any]:
        """Look up metadata for an MMSI from active sessions or SQLite history."""
        if mmsi in tracker.active_transits:
            s = tracker.active_transits[mmsi]
            return {
                "imo_number": s.imo_number,
                "vessel_name": s.vessel_name,
                "vessel_type": s.vessel_type,
                "ship_length": s.ship_length,
            }
        return await database.lookup_vessel_metadata(mmsi)

    @app.get("/api/photos/{mmsi}/{index}")
    async def get_vessel_photo(mmsi: int, index: int = 1) -> FileResponse:
        """Serve locally cached image for a vessel (/data/photos/<mmsi>/<index>)."""
        idx = max(1, int(index))
        is_dbg = photo_manager.is_debug_vessel(mmsi)
        file_path = photo_manager.find_photo_file(mmsi, idx, is_debug=is_dbg)
        if file_path is None and idx != 1:
            file_path = photo_manager.find_photo_file(mmsi, 1, is_debug=is_dbg)

        # If a background download is currently in flight for this MMSI, await it
        if file_path is None and photo_manager.is_in_flight(mmsi):
            await photo_manager.wait_for_in_flight(mmsi, timeout=6.0)
            file_path = photo_manager.find_photo_file(mmsi, idx, is_debug=is_dbg)
            if file_path is None and idx != 1:
                file_path = photo_manager.find_photo_file(mmsi, 1, is_debug=is_dbg)

        if file_path is None and not photo_manager.has_resolved_photos(mmsi, is_debug=is_dbg):
            # Look up metadata from active session or DB
            meta = await _lookup_vessel_meta(mmsi)
            is_dbg = photo_manager.is_debug_vessel(mmsi, meta.get("vessel_name"))
            if is_dbg:
                await photo_manager.ensure_photos_for_vessel(
                    mmsi=mmsi,
                    imo_number=meta.get("imo_number"),
                    vessel_name=meta.get("vessel_name"),
                    vessel_type=meta.get("vessel_type"),
                    ship_length=meta.get("ship_length"),
                    is_debug=True,
                )
            else:
                photo_manager.schedule_ensure_photos(
                    mmsi=mmsi,
                    imo_number=meta.get("imo_number"),
                    vessel_name=meta.get("vessel_name"),
                    vessel_type=meta.get("vessel_type"),
                    ship_length=meta.get("ship_length"),
                    is_debug=False,
                )
                # Wait briefly (up to 3.0s) for first image chunk to resolve before falling back to 404/placeholder
                await photo_manager.wait_for_in_flight(mmsi, timeout=3.0)
            file_path = photo_manager.find_photo_file(mmsi, idx, is_debug=is_dbg)
            if file_path is None and idx != 1:
                file_path = photo_manager.find_photo_file(mmsi, 1, is_debug=is_dbg)

        if file_path is None or not file_path.exists():
            raise HTTPException(status_code=404, detail="Photo not found")

        media_map = {
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".png": "image/png",
            ".webp": "image/webp",
            ".svg": "image/svg+xml",
        }
        media_type = media_map.get(file_path.suffix.lower(), "application/octet-stream")
        return FileResponse(
            path=str(file_path),
            media_type=media_type,
            headers={"Cache-Control": "no-cache"},
        )

    @app.post("/api/photos/{mmsi}/restore", dependencies=[Depends(_require_admin)])
    async def restore_vessel_photo_api(mmsi: int) -> dict[str, Any]:
        """Clear any deleted state for `mmsi` and restore its default photo."""
        meta = await _lookup_vessel_meta(mmsi)
        is_dbg = photo_manager.is_debug_vessel(mmsi, meta.get("vessel_name"))
        urls = await photo_manager.restore_default_photo(
            mmsi=mmsi,
            imo_number=meta.get("imo_number"),
            vessel_name=meta.get("vessel_name"),
            vessel_type=meta.get("vessel_type"),
            ship_length=meta.get("ship_length"),
            is_debug=is_dbg,
        )
        stats = await photo_manager.get_library_stats_async()
        return {
            "status": "ok",
            "mmsi": int(mmsi),
            "has_photo": len(urls) > 0,
            "photo_urls": urls,
            "photo_library": stats,
        }

    @app.post("/api/photos/{mmsi}/upload", dependencies=[Depends(_require_admin)])
    async def upload_vessel_photo_api(mmsi: int, request: Request) -> dict[str, Any]:
        """Save a single user-uploaded photo for `mmsi`, replacing any existing photos."""
        content_type = request.headers.get("content-type", "")
        raw_filename = request.headers.get("x-filename", "")
        filename = urllib.parse.unquote(raw_filename) if raw_filename else None

        try:
            if "application/json" in content_type.lower():
                payload = await request.json()
                b64_data = str(payload.get("image_base64") or payload.get("data_url") or "")
                filename = payload.get("filename") or filename
                if "," in b64_data and b64_data.startswith("data:"):
                    header, b64_data = b64_data.split(",", 1)
                    if ";" in header and ":" in header:
                        content_type = header.split(":", 1)[1].split(";", 1)[0]
                raw_bytes = base64.b64decode(b64_data)
            else:
                raw_bytes = await request.body()

            urls = await photo_manager.save_uploaded_photo(
                mmsi=mmsi,
                raw_bytes=raw_bytes,
                content_type=content_type,
                filename=filename,
            )
        except ValueError as err:
            raise HTTPException(status_code=400, detail=str(err)) from err
        except Exception as err:
            raise HTTPException(status_code=400, detail=f"Failed to process uploaded photo: {err}") from err

        stats = await photo_manager.get_library_stats_async()
        return {
            "status": "ok",
            "mmsi": int(mmsi),
            "has_photo": len(urls) > 0,
            "photo_urls": urls,
            "photo_library": stats,
        }

    @app.delete("/api/photos/{mmsi}", dependencies=[Depends(_require_admin)])
    async def delete_vessel_photos_api(mmsi: int) -> dict[str, Any]:
        """Delete all photos associated with `mmsi` and revert to the placeholder."""
        urls = await photo_manager.delete_vessel_photos(mmsi=mmsi)
        stats = await photo_manager.get_library_stats_async()
        return {
            "status": "ok",
            "mmsi": int(mmsi),
            "has_photo": False,
            "photo_urls": urls,
            "photo_library": stats,
        }

    @app.delete("/api/photos/custom", dependencies=[Depends(_require_admin)])
    @app.post("/api/photos/custom/clear", dependencies=[Depends(_require_admin)])
    async def delete_custom_photos_api() -> dict[str, Any]:
        """Delete all user-uploaded vessel photos and revert those vessels to default photos or placeholders."""
        deleted = await photo_manager.delete_all_custom_photos()
        stats = await photo_manager.get_library_stats_async()
        return {
            "status": "ok",
            "deleted": deleted,
            "photo_library": stats,
            "message": f"Deleted {deleted} custom uploaded ship photo(s).",
        }

    @app.get("/api/geofence/lookup")
    async def geofence_lookup_api(
        q: str = Query(default="", description="Address, postcode, or place name to geocode"),
        limit: int = Query(default=5, ge=1, le=10, description="Maximum number of candidate results"),
    ) -> dict[str, Any]:
        """Lookup coordinates for an address or place name using OpenStreetMap Nominatim."""
        results = await geocode_address(q, limit=limit)
        return {"query": q, "results": results}

    _ALL_SYS_KEYS = {
        "ingest_source_preset",
        "ingest_mode",
        "aiscatcher_url",
        "mqtt_host",
        "mqtt_port",
        "mqtt_username",
        "mqtt_password",
        "mqtt_topic",
        "mqtt_tls",
        "udp_port",
        "tcp_host",
        "tcp_port",
        "geofence_mode",
        "home_address",
        "home_lat",
        "home_lon",
        "radius_km",
        "lat_min",
        "lat_max",
        "lon_min",
        "lon_max",
        "exit_hysteresis_factor",
        "moored_sog_threshold_knots",
        "moored_time_threshold_minutes",
        "include_class_b",
        "session_timeout_minutes",
        "stale_feed_minutes",
        "vessel_watchlist",
        "vessel_blacklist",
        "timezone",
        "tides_enabled",
        "tide_provider",
        "tide_station_id",
        "tide_station_name",
        "tide_time_offset_min",
        "tide_datum",
        "tide_unit",
        "ukho_api_key",
        "worldtides_api_key",
        "gemini_insights_enabled",
        "gemini_api_key",
        "gemini_model",
        "nore_mcp_api_key",
    }

    _INGEST_SYS_KEYS = {
        "ingest_source_preset",
        "ingest_mode",
        "aiscatcher_url",
        "mqtt_host",
        "mqtt_port",
        "mqtt_username",
        "mqtt_password",
        "mqtt_topic",
        "mqtt_tls",
        "udp_port",
        "tcp_host",
        "tcp_port",
    }

    _MASKED_SECRET = "••••••••"
    _SECRET_SYS_KEYS = ("mqtt_password", "ukho_api_key", "worldtides_api_key", "gemini_api_key", "nore_mcp_api_key")

    def _mask_secret(value: str | None) -> str:
        return _MASKED_SECRET if value else ""

    def _build_settings_config_payload() -> dict[str, Any]:
        return {
            "ingest_source_preset": settings.ingest_source_preset,
            "effective_ingest_source_preset": settings.effective_ingest_source_preset,
            "ingest_mode": settings.ingest_mode.upper(),
            "aiscatcher_url": settings.aiscatcher_url,
            "local_ip": get_local_lan_ip(),
            "mqtt_host": settings.mqtt_host,
            "mqtt_port": settings.mqtt_port,
            "mqtt_username": settings.mqtt_username,
            "mqtt_password": _mask_secret(settings.mqtt_password),
            "has_mqtt_password": bool(settings.mqtt_password),
            "mqtt_topic": settings.mqtt_topic,
            "mqtt_tls": settings.mqtt_tls,
            "udp_port": settings.udp_port,
            "effective_udp_port": settings.effective_udp_port,
            "tcp_host": settings.tcp_host,
            "effective_tcp_host": settings.effective_tcp_host,
            "tcp_port": settings.tcp_port,
            "effective_tcp_port": settings.effective_tcp_port,
            "ingestor_status": tracker.ingestor_status,
            "ingestor_details": tracker.ingestor_details,
            "total_messages_received": tracker.total_messages_received,
            "geofence_mode": settings.geofence_mode,
            "effective_geofence_mode": settings.effective_geofence_mode,
            "home_address": settings.home_address,
            "home_lat": settings.home_lat,
            "home_lon": settings.home_lon,
            "radius_km": settings.radius_km,
            "lat_min": settings.lat_min,
            "lat_max": settings.lat_max,
            "lon_min": settings.lon_min,
            "lon_max": settings.lon_max,
            "exit_hysteresis_factor": settings.exit_hysteresis_factor,
            "moored_sog_threshold_knots": settings.moored_sog_threshold_knots,
            "moored_time_threshold_minutes": settings.moored_time_threshold_minutes,
            "include_class_b": settings.include_class_b,
            "session_timeout_minutes": settings.session_timeout_minutes,
            "stale_feed_minutes": settings.stale_feed_minutes,
            "vessel_watchlist": settings.vessel_watchlist,
            "vessel_blacklist": settings.vessel_blacklist,
            "timezone": settings.timezone,
            "enable_debug": settings.enable_debug,
            "enable_wrapped": settings.enable_wrapped,
            "tides_enabled": settings.tides_enabled,
            "tide_provider": settings.tide_provider,
            "tide_station_id": settings.tide_station_id,
            "tide_station_name": settings.tide_station_name,
            "tide_time_offset_min": settings.tide_time_offset_min,
            "tide_datum": settings.tide_datum,
            "tide_unit": settings.tide_unit,
            "ukho_api_key": _mask_secret(settings.ukho_api_key),
            "has_ukho_api_key": bool(settings.ukho_api_key),
            "worldtides_api_key": _mask_secret(settings.worldtides_api_key),
            "has_worldtides_api_key": bool(settings.worldtides_api_key),
            "gemini_insights_enabled": settings.gemini_insights_enabled,
            "gemini_api_key": _mask_secret(settings.gemini_api_key),
            "has_gemini_api_key": bool(settings.gemini_api_key),
            "gemini_model": settings.gemini_model,
            "gemini_insights_available": bool(settings.gemini_insights_enabled and settings.gemini_api_key),
            "nore_mcp_api_key": _mask_secret(settings.nore_mcp_api_key),
            "has_nore_mcp_api_key": bool(settings.nore_mcp_api_key),
        }

    def _build_settings_system_payload() -> dict[str, Any]:
        build_channel, commit_sha = _get_build_metadata()
        return {
            "version": __version__,
            "build_channel": build_channel,
            "commit_sha": commit_sha,
            "geofence": geofence.describe(),
            "home_address": settings.home_address,
            "session_timeout_minutes": settings.session_timeout_minutes,
            "stale_feed_minutes": settings.stale_feed_minutes,
            "moored_sog_threshold_knots": settings.moored_sog_threshold_knots,
            "moored_time_threshold_minutes": settings.moored_time_threshold_minutes,
            "include_class_b": settings.include_class_b,
            "vessel_watchlist": settings.vessel_watchlist,
            "vessel_blacklist": settings.vessel_blacklist,
            "timezone": settings.timezone,
            "ingest_source_preset": settings.ingest_source_preset,
            "effective_ingest_source_preset": settings.effective_ingest_source_preset,
            "ingest_mode": settings.ingest_mode.upper(),
            "mqtt_host": settings.mqtt_host,
            "mqtt_port": settings.mqtt_port,
            "mqtt_username": settings.mqtt_username,
            "has_mqtt_password": bool(settings.mqtt_password),
            "mqtt_topic": settings.mqtt_topic,
            "mqtt_tls": settings.mqtt_tls,
            "udp_port": settings.udp_port,
            "effective_udp_port": settings.effective_udp_port,
            "tcp_host": settings.tcp_host,
            "effective_tcp_host": settings.effective_tcp_host,
            "tcp_port": settings.tcp_port,
            "effective_tcp_port": settings.effective_tcp_port,
            "ingestor_status": tracker.ingestor_status,
            "ingestor_details": tracker.ingestor_details,
            "total_messages_received": tracker.total_messages_received,
            "enable_debug": settings.enable_debug,
            "enable_wrapped": settings.enable_wrapped,
            "tides_enabled": settings.tides_enabled,
            "tide_provider": settings.tide_provider,
            "tide_station_id": settings.tide_station_id,
            "tide_station_name": settings.tide_station_name,
            "tide_time_offset_min": settings.tide_time_offset_min,
            "tide_datum": settings.tide_datum,
            "tide_unit": settings.tide_unit,
            "has_ukho_api_key": bool(settings.ukho_api_key),
            "has_worldtides_api_key": bool(settings.worldtides_api_key),
            "gemini_insights_enabled": settings.gemini_insights_enabled,
            "has_gemini_api_key": bool(settings.gemini_api_key),
            "gemini_model": settings.gemini_model,
            "gemini_insights_available": bool(settings.gemini_insights_enabled and settings.gemini_api_key),
            "has_nore_mcp_api_key": bool(settings.nore_mcp_api_key),
            "mcp_activity": mcp_activity.snapshot(),
        }

    @app.get("/api/auth/status")
    async def get_auth_status(request: Request) -> dict[str, Any]:
        """Return whether admin authentication is enabled and whether the caller is authenticated."""
        return {
            "auth_required": bool(settings.admin_token),
            "authenticated": _is_admin_authenticated(request),
            "ingest_auth_required": bool(settings.ingest_token),
        }

    @app.get("/api/ui-settings")
    async def get_public_ui_settings_api() -> dict[str, Any]:
        """Return non-sensitive UI display settings for the public dashboard."""
        ui_settings = await database.get_ui_settings()
        return {
            "ui_settings": ui_settings,
            "config": {
                "timezone": settings.timezone,
                "enable_debug": settings.enable_debug,
                "enable_wrapped": settings.enable_wrapped,
                "gemini_insights_available": bool(settings.gemini_insights_enabled and settings.gemini_api_key),
            },
        }

    @app.get("/api/settings", dependencies=[Depends(_require_admin)])
    async def get_settings_api() -> dict[str, Any]:
        """Return frontend settings, image library statistics, database metrics, and system configuration."""
        ui_settings = await database.get_ui_settings()
        db_settings = await database.get_system_settings()
        overridden_keys = [k for k in db_settings.keys() if k in _ALL_SYS_KEYS and db_settings[k] is not None]
        return {
            "ui_settings": ui_settings,
            "has_custom_overrides": len(overridden_keys) > 0,
            "overridden_keys": overridden_keys,
            "photo_library": await photo_manager.get_library_stats_async(),
            "database": await database.get_database_stats(),
            "gemini_usage": await database.get_insight_usage_stats(),
            "config": _build_settings_config_payload(),
            "system": _build_settings_system_payload(),
        }

    @app.post("/api/settings", dependencies=[Depends(_require_admin)])
    async def update_settings_api(request: Request) -> dict[str, Any]:
        """Update configurable frontend and system settings live (including AIS data sources)."""
        payload = await request.json()

        ui_updates: dict[str, Any] = {}
        if "daily_report_ship_count" in payload:
            ui_updates["daily_report_ship_count"] = max(
                1, min(50, int(payload["daily_report_ship_count"]))
            )
        if "daily_report_largest_pool" in payload:
            ui_updates["daily_report_largest_pool"] = max(
                1, min(50, int(payload["daily_report_largest_pool"]))
            )
        if "daily_report_awards_enabled" in payload:
            ui_updates["daily_report_awards_enabled"] = bool(
                payload["daily_report_awards_enabled"]
            )
        if "daily_report_priority_types" in payload:
            raw_ptypes = payload["daily_report_priority_types"]
            if isinstance(raw_ptypes, list):
                ui_updates["daily_report_priority_types"] = [
                    str(item).strip() for item in raw_ptypes if str(item).strip()
                ]
        if "daily_report_include_fastest" in payload:
            ui_updates["daily_report_include_fastest"] = bool(
                payload["daily_report_include_fastest"]
            )
        if "daily_report_include_watchlist" in payload:
            ui_updates["daily_report_include_watchlist"] = bool(
                payload["daily_report_include_watchlist"]
            )
        if "daily_report_sort_mode" in payload:
            mode = str(payload["daily_report_sort_mode"]).strip().lower()
            if mode in ("largest", "fastest", "balanced"):
                ui_updates["daily_report_sort_mode"] = mode
        if "wrapped_enabled" in payload:
            ui_updates["wrapped_enabled"] = bool(payload["wrapped_enabled"])
        if "wrapped_start_month" in payload:
            ui_updates["wrapped_start_month"] = max(
                1, min(12, int(payload["wrapped_start_month"]))
            )
        if "wrapped_start_day" in payload:
            ui_updates["wrapped_start_day"] = max(
                1, min(31, int(payload["wrapped_start_day"]))
            )
        if "wrapped_duration_days" in payload:
            ui_updates["wrapped_duration_days"] = max(
                1, min(90, int(payload["wrapped_duration_days"]))
            )
        if "relative_heading_enabled" in payload:
            ui_updates["relative_heading_enabled"] = bool(payload["relative_heading_enabled"])
        if "relative_heading_prioritised" in payload:
            ui_updates["relative_heading_prioritised"] = bool(payload["relative_heading_prioritised"])
        if "observer_facing_bearing" in payload:
            try:
                ui_updates["observer_facing_bearing"] = max(
                    0, min(359, int(float(payload["observer_facing_bearing"])))
                )
            except (ValueError, TypeError):
                pass
        if "onboarding_completed" in payload:
            ui_updates["onboarding_completed"] = bool(payload["onboarding_completed"])
        if "dashboard_layout" in payload:
            raw_layout = payload["dashboard_layout"]
            if isinstance(raw_layout, (str, list)):
                import json
                ui_updates["dashboard_layout"] = (
                    raw_layout if isinstance(raw_layout, str) else json.dumps(raw_layout)
                )
        if ui_updates:
            await database.update_ui_settings(ui_updates)

        sys_updates = {k: payload[k] for k in _ALL_SYS_KEYS if k in payload}
        # Preserve stored secrets if the masked placeholder was submitted unchanged
        for secret_key in _SECRET_SYS_KEYS:
            if sys_updates.get(secret_key) == _MASKED_SECRET:
                del sys_updates[secret_key]

        ingest_changed = False
        if sys_updates:
            ingest_changed = any(
                k in _INGEST_SYS_KEYS and getattr(settings, k, None) != sys_updates[k]
                for k in sys_updates
            )
            await database.update_system_settings(sys_updates)
            async with tracker._lock:
                settings.apply_overrides(sys_updates)
                geofence.reload(settings)
                tracker.geofence = geofence

        if ingest_changed:
            await ingestor.reload(settings)

        ui_settings = await database.get_ui_settings()
        db_settings = await database.get_system_settings()
        overridden_keys = [k for k in db_settings.keys() if k in _ALL_SYS_KEYS and db_settings[k] is not None]
        return {
            "status": "ok",
            "message": "Settings saved and applied live! (No restart required)",
            "ui_settings": ui_settings,
            "has_custom_overrides": len(overridden_keys) > 0,
            "overridden_keys": overridden_keys,
            "config": _build_settings_config_payload(),
            "system": _build_settings_system_payload(),
            "photo_library": await photo_manager.get_library_stats_async(),
            "gemini_usage": await database.get_insight_usage_stats(),
        }

    @app.post("/api/settings/test-gemini", dependencies=[Depends(_require_admin)])
    async def test_gemini_api_key_endpoint(request: Request) -> dict[str, Any]:
        """Validate a Gemini API key against the free model metadata endpoint (0 tokens)."""
        try:
            payload = await request.json()
        except Exception:  # noqa: BLE001
            payload = {}
        raw_key = str(payload.get("gemini_api_key") or "").strip()
        if not raw_key or raw_key == _MASKED_SECRET:
            raw_key = (settings.gemini_api_key or "").strip()
        model = str(payload.get("gemini_model") or settings.gemini_model or "gemini-2.5-flash").strip()
        try:
            result = await insight_manager.test_api_key(raw_key, model=model)
            return {
                "status": "ok",
                "message": f"Connected to Gemini ({result.get('display_name') or model}).",
                **result,
            }
        except InsightError as err:
            raise HTTPException(status_code=err.status_code, detail=err.message) from err

    @app.delete("/api/insights/purge", dependencies=[Depends(_require_admin)])
    async def purge_vessel_insights_api() -> dict[str, Any]:
        """Clear all cached Gemini vessel insights from SQLite."""
        deleted = await database.purge_vessel_insights()
        return {
            "status": "ok",
            "deleted": deleted,
            "message": f"Cleared {deleted} cached vessel insight(s).",
            "gemini_usage": await database.get_insight_usage_stats(),
        }

    @app.post("/api/insights/usage/reset", dependencies=[Depends(_require_admin)])
    async def reset_insight_usage_api() -> dict[str, Any]:
        """Reset Gemini insight usage counters while keeping cached vessel insights."""
        await database.reset_insight_usage_stats()
        return {
            "status": "ok",
            "message": "Reset Gemini usage counters.",
            "gemini_usage": await database.get_insight_usage_stats(),
        }

    async def _apply_settings_reset_live(fresh_install: bool = False) -> None:
        """Reset in-memory runtime settings, geofence, and ingestor back to env/default values."""
        async with tracker._lock:
            settings.reset_to_defaults(base_settings=base_settings)
            if fresh_install:
                settings.ingest_source_preset = "NONE"
                settings.ingest_mode = "NONE"
                settings.geofence_mode = "AUTO"
                settings.home_address = None
                settings.home_lat = None
                settings.home_lon = None
                settings.lat_min = None
                settings.lat_max = None
                settings.lon_min = None
                settings.lon_max = None
                settings.tide_station_id = None
                settings.tide_station_name = None
                settings.tide_time_offset_min = 0
                settings.tide_provider = "AUTO"
                settings.tide_datum = "CHART_DATUM"
                settings.tide_unit = "METRES"
                settings.timezone = "UTC"
            geofence.reload(settings)
            tracker.geofence = geofence
        tide_manager._prediction_cache.clear()
        await ingestor.reload(settings)

    async def _perform_factory_reset() -> dict[str, Any]:
        """Clear all persisted settings and reset runtime state to a fresh-install baseline."""
        await database.reset_all_app_settings()
        if base_settings is None:
            fresh_baseline: dict[str, Any] = {
                "ingest_source_preset": "NONE",
                "ingest_mode": "NONE",
                "geofence_mode": "AUTO",
                "home_address": None,
                "home_lat": None,
                "home_lon": None,
                "lat_min": None,
                "lat_max": None,
                "lon_min": None,
                "lon_max": None,
                "tide_station_id": None,
                "tide_station_name": None,
                "tide_time_offset_min": 0,
                "tide_provider": "AUTO",
                "tide_datum": "CHART_DATUM",
                "tide_unit": "METRES",
                "timezone": "UTC",
            }
            env_defaults = Settings()
            env_overrides = {
                k: v
                for k, v in fresh_baseline.items()
                if getattr(env_defaults, k, None) != v
            }
            if env_overrides:
                await database.update_system_settings(env_overrides)
        await _apply_settings_reset_live(fresh_install=True)
        ui_settings = await database.get_ui_settings()
        return {
            "status": "ok",
            "message": "All settings reset to defaults!",
            "ui_settings": ui_settings,
            "has_custom_overrides": False,
            "overridden_keys": [],
            "config": _build_settings_config_payload(),
            "system": _build_settings_system_payload(),
            "photo_library": await photo_manager.get_library_stats_async(),
            "gemini_usage": await database.get_insight_usage_stats(),
        }

    @app.post("/api/settings/test-gemini", dependencies=[Depends(_require_admin)])
    async def test_gemini_api_key_endpoint(request: Request) -> dict[str, Any]:
        """Validate a Gemini API key against the free model metadata endpoint (0 tokens)."""
        try:
            payload = await request.json()
        except Exception:  # noqa: BLE001
            payload = {}
        raw_key = str(payload.get("gemini_api_key") or "").strip()
        if not raw_key or raw_key == _MASKED_SECRET:
            raw_key = (settings.gemini_api_key or "").strip()
        model = str(payload.get("gemini_model") or settings.gemini_model or "gemini-2.5-flash").strip()
        try:
            result = await insight_manager.test_api_key(raw_key, model=model)
            return {
                "status": "ok",
                "message": f"Connected to Gemini ({result.get('display_name') or model}).",
                **result,
            }
        except InsightError as err:
            raise HTTPException(status_code=err.status_code, detail=err.message) from err

    @app.delete("/api/insights/purge", dependencies=[Depends(_require_admin)])
    async def purge_vessel_insights_api() -> dict[str, Any]:
        """Clear all cached Gemini vessel insights from SQLite."""
        deleted = await database.purge_vessel_insights()
        return {
            "status": "ok",
            "deleted": deleted,
            "message": f"Cleared {deleted} cached vessel insight(s).",
            "gemini_usage": await database.get_insight_usage_stats(),
        }

    @app.post("/api/insights/usage/reset", dependencies=[Depends(_require_admin)])
    async def reset_insight_usage_api() -> dict[str, Any]:
        """Reset Gemini insight usage counters while keeping cached vessel insights."""
        await database.reset_insight_usage_stats()
        return {
            "status": "ok",
            "message": "Reset Gemini usage counters.",
            "gemini_usage": await database.get_insight_usage_stats(),
        }

    async def _perform_system_purge() -> dict[str, Any]:
        """Purge all active ship sessions, database transit records, and cached photos."""
        await tracker.purge_all_memory()
        await database.purge_all()
        deleted_photos = await photo_manager.purge_all_photos()
        return {
            "status": "ok",
            "message": f"Purged all in-memory sessions, ship records, and {deleted_photos} cached photo(s).",
            "photo_library": await photo_manager.get_library_stats_async(),
        }

    @app.post("/api/settings/reset", dependencies=[Depends(_require_admin)])
    async def reset_settings_api() -> dict[str, Any]:
        """Reset system configuration to initial environment variable / .env defaults."""
        await database.reset_system_settings()
        await _apply_settings_reset_live()

        ui_settings = await database.get_ui_settings()
        return {
            "status": "ok",
            "message": "Settings reset to environment defaults!",
            "ui_settings": ui_settings,
            "has_custom_overrides": False,
            "overridden_keys": [],
            "config": _build_settings_config_payload(),
            "system": _build_settings_system_payload(),
            "photo_library": await photo_manager.get_library_stats_async(),
            "gemini_usage": await database.get_insight_usage_stats(),
        }

    @app.post("/api/settings/test-gemini", dependencies=[Depends(_require_admin)])
    async def test_gemini_api_key_endpoint(request: Request) -> dict[str, Any]:
        """Validate a Gemini API key against the free model metadata endpoint (0 tokens)."""
        try:
            payload = await request.json()
        except Exception:  # noqa: BLE001
            payload = {}
        raw_key = str(payload.get("gemini_api_key") or "").strip()
        if not raw_key or raw_key == _MASKED_SECRET:
            raw_key = (settings.gemini_api_key or "").strip()
        model = str(payload.get("gemini_model") or settings.gemini_model or "gemini-2.5-flash").strip()
        try:
            result = await insight_manager.test_api_key(raw_key, model=model)
            return {
                "status": "ok",
                "message": f"Connected to Gemini ({result.get('display_name') or model}).",
                **result,
            }
        except InsightError as err:
            raise HTTPException(status_code=err.status_code, detail=err.message) from err

    @app.delete("/api/insights/purge", dependencies=[Depends(_require_admin)])
    async def purge_vessel_insights_api() -> dict[str, Any]:
        """Clear all cached Gemini vessel insights from SQLite."""
        deleted = await database.purge_vessel_insights()
        return {
            "status": "ok",
            "deleted": deleted,
            "message": f"Cleared {deleted} cached vessel insight(s).",
            "gemini_usage": await database.get_insight_usage_stats(),
        }

    @app.post("/api/insights/usage/reset", dependencies=[Depends(_require_admin)])
    async def reset_insight_usage_api() -> dict[str, Any]:
        """Reset Gemini insight usage counters while keeping cached vessel insights."""
        await database.reset_insight_usage_stats()
        return {
            "status": "ok",
            "message": "Reset Gemini usage counters.",
            "gemini_usage": await database.get_insight_usage_stats(),
        }

    @app.post("/api/settings/factory-reset", dependencies=[Depends(_require_admin)])
    async def factory_reset_settings_api() -> dict[str, Any]:
        """Reset all backend, UI, and layout settings back to a fresh-install state."""
        return await _perform_factory_reset()

    @app.post("/api/system/purge", dependencies=[Depends(_require_admin)])
    async def purge_system_database_api() -> dict[str, Any]:
        """Clear all active ship sessions, database transit records, and cached/blacklisted photos."""
        return await _perform_system_purge()

    @app.post("/api/settings/test-mqtt", dependencies=[Depends(_require_admin)])
    async def test_mqtt_settings_api(request: Request) -> dict[str, Any]:
        """Test an MQTT broker connection and topic subscription without saving."""
        payload = await request.json()
        host = str(payload.get("mqtt_host", settings.mqtt_host) or "").strip()
        try:
            port = int(payload.get("mqtt_port") or settings.mqtt_port or 1883)
        except (ValueError, TypeError):
            port = 1883
        username = payload.get("mqtt_username", settings.mqtt_username)
        if isinstance(username, str):
            username = username.strip() or None
        raw_password = payload.get("mqtt_password")
        if raw_password == _MASKED_SECRET:
            password = settings.mqtt_password
        elif isinstance(raw_password, str):
            password = raw_password if raw_password != "" else None
        else:
            password = settings.mqtt_password
        tls = bool(payload.get("mqtt_tls", settings.mqtt_tls))
        topic = str(payload.get("mqtt_topic") or settings.mqtt_topic or "ais/#, aiscatcher/#").strip()

        return await test_mqtt_connection(
            host=host,
            port=port,
            username=username,
            password=password,
            tls=tls,
            topic=topic,
        )

    @app.post("/api/settings/discover-mqtt", dependencies=[Depends(_require_admin)])
    async def discover_mqtt_settings_api(request: Request) -> dict[str, Any]:
        """Auto-probe local network candidates for a Home Assistant / Mosquitto MQTT broker."""
        try:
            payload = await request.json()
        except Exception:  # noqa: BLE001
            payload = {}
        try:
            port = int(payload.get("mqtt_port") or settings.mqtt_port or 1883)
        except (ValueError, TypeError):
            port = 1883
        found_host = await discover_ha_mqtt_broker(port=port)
        if found_host:
            return {
                "found": True,
                "host": found_host,
                "port": port,
                "message": f"Discovered MQTT broker at {found_host}:{port}",
            }
        return {
            "found": False,
            "host": None,
            "port": port,
            "message": (
                f"No local Home Assistant / Mosquitto broker responded on port {port}. "
                "Enter your Home Assistant IP address manually (e.g. 192.168.1.x)."
            ),
        }

    @app.post("/api/settings/discover-aiscatcher", dependencies=[Depends(_require_admin)])
    async def discover_aiscatcher_settings_api(request: Request) -> dict[str, Any]:
        """Scan local hostnames and LAN subnet for AIS-catcher Web UI (:8100/:8080/:80) or TCP servers."""
        try:
            payload = await request.json()
        except Exception:  # noqa: BLE001
            payload = {}
        hint_host = payload.get("hint_host")
        forwarded = (request.headers.get("x-forwarded-for") or "").split(",")[0].strip()
        client_ip = forwarded or (request.client.host if request.client else None)
        return await discover_aiscatcher_sources(hint_host=hint_host, client_ip=client_ip)

    @app.post("/api/settings/test-aiscatcher", dependencies=[Depends(_require_admin)])
    async def test_aiscatcher_settings_api(request: Request) -> dict[str, Any]:
        """Verify connectivity to a user-specified AIS-catcher Web UI URL without saving."""
        payload = await request.json()
        url = str(payload.get("aiscatcher_url") or "").strip()
        return await test_aiscatcher_connection(url)

    def _schedule_server_restart(flush_active: bool = True) -> None:
        """Schedule a graceful process restart after HTTP response transmission."""

        async def _do_restart() -> None:
            await asyncio.sleep(1.0)  # Allow HTTP response to be transmitted first
            _LOGGER.info("🔄 Initiating Nore server restart requested from Web UI...")
            try:
                await ingestor.stop()
            except Exception:
                pass

            try:
                await photo_manager.stop()
            except Exception:
                pass

            if flush_active:
                try:
                    flushed = await tracker.flush_all_active(reason="restart")
                    if flushed:
                        _LOGGER.info("Flushed %d active vessel session(s) before restart.", flushed)
                except Exception as err:
                    _LOGGER.warning("Error during active vessel flush: %s", err)

            try:
                await database.close()
            except Exception:
                pass

            try:
                sys.stdout.flush()
                sys.stderr.flush()
            except Exception:
                pass

            # If executing inside a unit test runner, skip process re-execution
            if "unittest" in sys.modules or "pytest" in sys.modules or os.environ.get("PYTEST_CURRENT_TEST"):
                _LOGGER.info("Test environment detected; skipping actual process re-exec.")
                return

            executable = sys.executable or "python3"
            argv = list(sys.argv) if sys.argv else []

            # Build command to re-execute server process cleanly
            cmd: list[str] = []
            if argv and any("uvicorn" in arg for arg in argv[:3]):
                if "uvicorn" in argv[0]:
                    cmd = [executable, "-m", "uvicorn"] + argv[1:]
                elif len(argv) > 2 and argv[1] == "-m" and "uvicorn" in argv[2]:
                    cmd = [executable] + argv[1:]
                else:
                    cmd = [executable, "-m", "uvicorn"] + argv[1:]
            else:
                app_idx = -1
                for i, arg in enumerate(argv):
                    if "app.main" in arg:
                        app_idx = i
                        break
                if app_idx != -1:
                    cmd = [executable, "-m", "uvicorn"] + argv[app_idx:]
                else:
                    cmd = [
                        executable,
                        "-m",
                        "uvicorn",
                        "app.main:app",
                        "--host",
                        str(settings.host),
                        "--port",
                        str(settings.port),
                    ]

            _LOGGER.info("🔄 Re-executing Nore process: %s", " ".join(cmd))

            try:
                prog = cmd[0]
                if not os.path.isabs(prog):
                    resolved = shutil.which(prog)
                    if resolved:
                        prog = resolved
                os.execv(prog, cmd)
            except Exception as err:
                _LOGGER.critical("os.execv failed during restart: %s. Exiting process.", err)
                os._exit(1)

        asyncio.create_task(_do_restart(), name="nore_restart_task")

    @app.get("/api/system/backup", dependencies=[Depends(_require_admin)])
    async def download_database_backup_api() -> FileResponse:
        """Create and stream a consistent SQLite backup snapshot (.db)."""
        tmp_fd, tmp_name = tempfile.mkstemp(prefix="ais_backup_", suffix=".db")
        os.close(tmp_fd)
        tmp_path = Path(tmp_name)
        try:
            await database.create_backup(tmp_path)
        except Exception as err:
            tmp_path.unlink(missing_ok=True)
            raise HTTPException(status_code=500, detail=f"Failed to create database backup: {err}") from err

        stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d_%H%M%S")
        return FileResponse(
            path=str(tmp_path),
            media_type="application/octet-stream",
            filename=f"ais_records_backup_{stamp}.db",
            background=BackgroundTask(lambda p: Path(p).unlink(missing_ok=True), str(tmp_path)),
        )

    @app.post("/api/system/restore", dependencies=[Depends(_require_admin)])
    async def restore_database_backup_api(request: Request) -> dict[str, Any]:
        """Validate an uploaded SQLite backup (.db), replace the active database, and restart."""
        tmp_fd, tmp_name = tempfile.mkstemp(prefix="ais_restore_", suffix=".db")
        os.close(tmp_fd)
        tmp_path = Path(tmp_name)
        try:
            with tmp_path.open("wb") as out_fh:
                async for chunk in request.stream():
                    if chunk:
                        out_fh.write(chunk)

            try:
                meta = await asyncio.to_thread(Database.validate_backup_file, tmp_path)
            except ValueError as err:
                raise HTTPException(status_code=400, detail=str(err)) from err

            try:
                await ingestor.stop()
            except Exception:
                pass
            await tracker.purge_all_memory()
            await database.replace_database_file(tmp_path)
        finally:
            tmp_path.unlink(missing_ok=True)

        _schedule_server_restart(flush_active=False)
        return {
            "status": "restarting",
            "transits_count": meta["transits_count"],
            "message": (
                f"Database restored ({meta['transits_count']} transit(s)). "
                "Server is restarting and will reconnect automatically..."
            ),
        }

    @app.post("/api/system/restart", dependencies=[Depends(_require_admin)])
    async def restart_system_api() -> dict[str, Any]:
        """Trigger a graceful restart of the Nore server."""
        _schedule_server_restart(flush_active=True)
        return {
            "status": "restarting",
            "message": "Nore server is restarting. Automatically reconnecting...",
        }

    @app.post("/api/photos/backfill", dependencies=[Depends(_require_admin)])
    async def backfill_photos_api() -> dict[str, Any]:
        """Ensure photo is saved on disk for all active and recent vessels."""
        vessels_seen: dict[int, dict[str, Any]] = {}
        for mmsi, s in list(tracker.active_transits.items()):
            vessels_seen[int(mmsi)] = {
                "imo_number": s.imo_number,
                "vessel_name": s.vessel_name,
                "vessel_type": s.vessel_type,
                "ship_length": s.ship_length,
            }
        recent = await database.get_recent_transits(limit=50)
        for r in recent:
            mmsi = int(r["mmsi"])
            if mmsi not in vessels_seen:
                vessels_seen[mmsi] = {
                    "imo_number": r.get("imo_number"),
                    "vessel_name": r.get("vessel_name"),
                    "vessel_type": r.get("vessel_type"),
                    "ship_length": r.get("ship_length"),
                }

        processed = 0
        for mmsi, meta in vessels_seen.items():
            is_dbg = photo_manager.is_debug_vessel(mmsi, meta.get("vessel_name"))
            await photo_manager.ensure_photos_for_vessel(
                mmsi=mmsi,
                imo_number=meta.get("imo_number"),
                vessel_name=meta.get("vessel_name"),
                vessel_type=meta.get("vessel_type"),
                ship_length=meta.get("ship_length"),
                is_debug=is_dbg,
            )
            processed += 1

        stats = await photo_manager.get_library_stats_async()
        return {
            "status": "ok",
            "vessels_processed": processed,
            "photo_library": stats,
            "message": f"Ensured photo for {processed} vessel(s). Library now holds {stats['total_images']} image(s) ({stats['total_size_human']}).",
        }

    @app.post("/api/photos/purge", dependencies=[Depends(_require_admin)])
    async def purge_photos_api() -> dict[str, Any]:
        """Delete all cached vessel photos from disk and reset vessel_photos table."""
        deleted = await photo_manager.purge_all_photos()
        stats = await photo_manager.get_library_stats_async()
        return {
            "status": "ok",
            "deleted_files": deleted,
            "photo_library": stats,
            "message": f"Purged {deleted} image file(s) from the photo library.",
        }

    @app.post("/api/ingest", dependencies=[Depends(_require_ingest)])
    async def post_ingest(request: Request) -> dict[str, Any]:
        """Accept raw AIS-catcher JSON payloads directly over HTTP POST (AIS-catcher -H)."""
        if (
            settings.ingest_mode.upper().strip() == "NONE"
            or settings.effective_ingest_source_preset == "NONE"
        ):
            return {
                "status": "ignored",
                "reason": "no_source_selected",
                "messages_processed": 0,
                "active_vessels": len(tracker.active_transits),
            }
        max_ingest_bytes = 1_048_576  # 1 MiB cap per HTTP ingest request
        body = await request.body()
        if len(body) > max_ingest_bytes:
            raise HTTPException(status_code=413, detail="Ingest payload exceeds 1 MB limit.")
        processed = await ingestor.ingest_raw_payload(body, source="HTTP")
        return {
            "status": "ok",
            "messages_processed": processed,
            "active_vessels": len(tracker.active_transits),
        }

    # -------------------------------------------------------------------------
    # Debug & Time-Simulator API Routes (Guarded by ENABLE_DEBUG=true)
    # -------------------------------------------------------------------------

    @app.get("/api/debug/coords", dependencies=[Depends(_require_admin)])
    async def debug_sample_coords() -> dict[str, Any]:
        """Return sample coordinates inside, at home centre, and outside the active geofence."""
        _require_debug()
        in_lat, in_lon = geofence.sample_point(inside=True)
        out_lat, out_lon = geofence.sample_point(inside=False)
        return {
            "inside": {"lat": in_lat, "lon": in_lon},
            "outside": {"lat": out_lat, "lon": out_lon},
            "home": {"lat": round(geofence.home_lat, 6), "lon": round(geofence.home_lon, 6)},
        }

    @app.post("/api/debug/action", dependencies=[Depends(_require_admin)])
    async def debug_execute_action(request: Request) -> dict[str, Any]:
        """Execute a debug simulator action (spawn, burst, fast_forward, flush, seed_history, purge)."""
        _require_debug()
        payload = await request.json()
        action = str(payload.get("action", "")).strip().lower()

        if action == "spawn":
            preset = str(payload.get("preset", "random")).lower()
            count = max(1, min(15, int(payload.get("count", 1))))
            spawned: list[str] = []

            for _ in range(count):
                template = random.choice(_SAMPLE_FLEET)
                # Generate either a known fleet MMSI or a fresh random 9-digit MMSI
                if payload.get("unique_mmsi") or count > 1 or preset == "burst":
                    mmsi = random.randint(235100000, 235999999)
                    suffix = random.randint(10, 99)
                    name = f"{template['name']} {suffix}"
                    imo = str(random.randint(9100000, 9989999))
                    callsign = f"2{random.choice('ABCDEF')}{random.choice('GHJKLMN')}{random.randint(10, 99)}"
                else:
                    mmsi = int(template["mmsi"])
                    name = str(template["name"])
                    imo = str(template["imo"])
                    callsign = str(template.get("callsign") or "2HSS4")

                lat, lon = geofence.sample_point(inside=True)
                sog = round(float(template["sog"]) * random.uniform(0.85, 1.2), 1)
                status = 0
                shiptype = int(template["shiptype"])
                length = max(12, int(float(template["length"]) * random.uniform(0.9, 1.1)))
                width = max(4, int(float(template.get("width", max(5, length // 6))) * random.uniform(0.95, 1.05)))
                draught = round(float(template.get("draught", 5.0)) * random.uniform(0.92, 1.08), 1)

                if preset == "moored":
                    sog = round(random.uniform(0.0, 0.3), 1)
                    status = 5
                elif preset == "fast":
                    sog = round(random.uniform(28.0, 41.5), 1)
                    shiptype = 40
                    name = f"HSC {name}"
                    width = max(8, int(length / 4.5))
                    draught = round(random.uniform(2.8, 4.2), 1)
                    callsign = f"2HSC{random.randint(10, 99)}"
                elif preset == "award":
                    # Generate an award-winning vessel:
                    # Rare/new flag (e.g. 503 = Australia, 316 = Canada, 518 = Cook Islands, 375 = Saint Vincent),
                    # massive length, and high speed guaranteed to break records
                    rare_mid_prefixes = [503, 316, 518, 375, 412, 538]
                    chosen_mid = random.choice(rare_mid_prefixes)
                    mmsi = int(f"{chosen_mid}{random.randint(100000, 999999)}")
                    sog = round(random.uniform(34.0, 44.0), 1)
                    length = random.randint(395, 415)
                    width = random.randint(58, 62)
                    draught = round(random.uniform(15.5, 16.5), 1)
                    callsign = f"C6{random.choice('ABCDEF')}{random.randint(10, 99)}"
                    name = f"GLOBAL TITAN {random.randint(1, 99)}"
                    imo = str(random.randint(9800000, 9999999))
                    shiptype = 70

                course_deg = round(random.uniform(0.0, 359.0), 1)
                eta_dt = datetime.now(timezone.utc) + timedelta(hours=random.randint(3, 36))
                eta_str = eta_dt.strftime("%d/%m %H:%M UTC")

                packet = {
                    "mmsi": mmsi,
                    "imo": imo,
                    "shipname": name,
                    "shiptype": shiptype,
                    "length": length,
                    "width": width,
                    "draught": draught,
                    "callsign": callsign,
                    "eta": eta_str,
                    "lat": lat,
                    "lon": lon,
                    "speed": sog,
                    "course": course_deg,
                    "heading": int(course_deg),
                    "status": status,
                    "destination": template["dest"],
                }
                await ingestor.ingest_raw_payload(json.dumps(packet), source="DEBUG")
                photo_manager.mark_debug_vessel(mmsi)
                # Guarantee image is immediately available in low/debug environments
                await photo_manager.ensure_photos_for_vessel(
                    mmsi=mmsi,
                    imo_number=imo,
                    vessel_name=name,
                    vessel_type=template["type"],
                    ship_length=length,
                    allow_network=False,
                    is_debug=True,
                )
                if mmsi in tracker.active_transits:
                    session = tracker.active_transits[mmsi]
                    if preset == "moored":
                        # Pre-accumulate 15 minutes of moored time so it shows up immediately
                        session.first_seen -= timedelta(minutes=15)
                        session.moored_seconds += 900.0
                        session.was_moored = True
                        session.nav_status_string = "Moored"
                    elif sog > 0.5:
                        # Seed a short wake trail behind the vessel scaled to the active bounding box
                        bbox_vals = geofence.get_bbox()
                        lat_span_deg = max(0.001, abs(bbox_vals[2] - bbox_vals[0]))
                        lon_span_deg = max(0.001, abs(bbox_vals[3] - bbox_vals[1]))
                        step_deg = min(lat_span_deg, lon_span_deg) * 0.09
                        rev_rad = math.radians((course_deg + 180.0) % 360.0)
                        cos_lat = max(0.1, math.cos(math.radians(lat)))
                        wake_pts: list[list[float]] = []
                        total_dist = 0.0
                        prev_wlat: float | None = None
                        prev_wlon: float | None = None
                        for step_idx in (3, 2, 1):
                            d_deg = step_idx * step_deg
                            w_lat = round(lat + d_deg * math.cos(rev_rad), 6)
                            w_lon = round(lon + (d_deg * math.sin(rev_rad)) / cos_lat, 6)
                            wake_pts.append([w_lat, w_lon])
                            if prev_wlat is not None and prev_wlon is not None:
                                total_dist += haversine_km(prev_wlat, prev_wlon, w_lat, w_lon)
                            prev_wlat, prev_wlon = w_lat, w_lon
                        wake_pts.append([round(lat, 6), round(lon, 6)])
                        if prev_wlat is not None and prev_wlon is not None:
                            total_dist += haversine_km(prev_wlat, prev_wlon, round(lat, 6), round(lon, 6))

                        session.track = wake_pts
                        session.ping_count = len(wake_pts)
                        session.distance_travelled_km = round(total_dist, 2)
                        session.first_seen -= timedelta(minutes=len(wake_pts) * 3)
                        session.sog_count = len(wake_pts)
                        session.sog_sum = round(sog * session.sog_count, 1)
                        session.min_underway_sog = round(sog * 0.95, 1)
                        session.entry_cog = round(course_deg, 1)
                        session.exit_cog = round(course_deg, 1)

                    if session.db_id is not None and tracker.db is not None:
                        await tracker.db.update_transit(
                            session.db_id, session.to_db_row(is_active=1)
                        )
                spawned.append(f"{name} ({mmsi}, {length}m)")

            return {
                "status": "ok",
                "message": f"Spawned {len(spawned)} vessel(s): {', '.join(spawned)}",
                "active_vessels": len(tracker.active_transits),
                "photo_library": photo_manager.get_library_stats(),
            }

        if action == "fast_forward":
            minutes = float(payload.get("minutes", 5.0))
            updated = await tracker.fast_forward_active(minutes=minutes)
            return {
                "status": "ok",
                "message": f"Fast-forwarded {updated} active vessel(s) by +{int(minutes)} minutes.",
                "active_vessels": updated,
            }

        if action == "flush_active":
            flushed = await tracker.flush_all_active(reason="debug_manual_flush")
            return {
                "status": "ok",
                "message": f"Flushed {flushed} active vessel transit(s) to SQLite database.",
                "flushed": flushed,
            }

        if action == "seed_history":
            now = datetime.now(timezone.utc)
            inserted = 0
            # Create 25 historical transits across today, this week, and this month
            offsets_hours = [
                0.5, 1.2, 2.0, 2.8, 3.5, 4.2, 5.0, 6.0, 7.2, 8.5,  # Today (10 transits across varied ship sizes)
                26, 36, 48, 60, 72, 96, 120,                       # This Week
                180, 220, 260, 310, 360, 400, 450, 520,            # This Month
            ]
            seeded_mmsis: set[int] = set()
            home_lat = geofence.home_lat
            home_lon = geofence.home_lon
            cos_home = max(0.1, math.cos(math.radians(home_lat)))

            for idx, h_ago in enumerate(offsets_hours):
                vessel = _SAMPLE_FLEET[idx % len(_SAMPLE_FLEET)]
                end_dt = now - timedelta(hours=h_ago, minutes=random.randint(1, 25))
                dur_sec = random.randint(420, 5400)
                start_dt = end_dt - timedelta(seconds=dur_sec)
                is_moored = (idx % 3 == 0)
                moored_sec = int(dur_sec * random.uniform(0.4, 0.85)) if is_moored else 0
                max_sog = round(float(vessel["sog"]) * random.uniform(0.9, 1.35), 1)
                avg_sog = round(max_sog * (random.uniform(0.2, 0.5) if is_moored else random.uniform(0.82, 0.95)), 1)
                min_u_sog = round(avg_sog * random.uniform(0.65, 0.85), 1) if not is_moored else (round(random.uniform(0.5, 1.8), 1) if (dur_sec - moored_sec) > 300 else None)
                cpa_km = round(random.uniform(0.12, 3.80), 2)
                dist_km = round(max(0.5, (avg_sog * 1.852) * (dur_sec / 3600.0)), 2)

                # Realistic naval dimensions & static metadata
                ship_length = int(vessel["length"])
                ship_width = int(vessel.get("width") or max(5, ship_length // 6))
                draught = round(float(vessel.get("draught", 5.0)) * random.uniform(0.94, 1.06), 1)
                call_sign = str(vessel.get("callsign") or f"2{random.choice('ABCDEF')}{random.randint(10, 99)}")
                eta_dt = start_dt + timedelta(hours=random.randint(4, 48))
                eta_str = eta_dt.strftime("%d/%m %H:%M UTC")

                if is_moored:
                    nav_status = "Moored"
                elif idx % 6 == 0:
                    nav_status = "At anchor"
                else:
                    nav_status = "Under way using engine"

                # Navigation course & CPA position
                entry_cog = round(random.uniform(10.0, 350.0), 1)
                exit_cog = round((entry_cog + random.uniform(-18.0, 18.0)) % 360.0, 1)
                heading = int(exit_cog)
                cog = exit_cog

                cpa_dt = start_dt + timedelta(seconds=int(dur_sec * random.uniform(0.35, 0.65)))
                cpa_time_str = cpa_dt.strftime("%Y-%m-%dT%H:%M:%SZ")
                cpa_sog = round(avg_sog * random.uniform(0.95, 1.05), 1)

                cpa_angle_rad = math.radians(random.uniform(0.0, 360.0))
                cpa_lat = round(home_lat + (cpa_km * math.cos(cpa_angle_rad)) / 111.32, 6)
                cpa_lon = round(home_lon + (cpa_km * math.sin(cpa_angle_rad)) / (111.32 * cos_home), 6)

                # Generate track points passing through CPA
                num_pts = random.randint(5, 9)
                track_pts: list[list[float]] = []
                half_dist = dist_km / 2.0
                entry_rad = math.radians(entry_cog)
                for p_i in range(num_pts):
                    dist_from_cpa = -half_dist + (p_i / max(1, num_pts - 1)) * (half_dist * 2.0)
                    p_lat = round(cpa_lat + (dist_from_cpa * math.cos(entry_rad)) / 111.32, 6)
                    p_lon = round(cpa_lon + (dist_from_cpa * math.sin(entry_rad)) / (111.32 * cos_home), 6)
                    track_pts.append([p_lat, p_lon])
                track_json = json.dumps(track_pts)
                ping_count = max(len(track_pts), int(dur_sec / random.randint(20, 60)))

                await database.insert_transit(
                    {
                        "mmsi": vessel["mmsi"],
                        "vessel_name": vessel["name"],
                        "vessel_type": vessel["type"],
                        "vessel_class": "Class B" if vessel["shiptype"] == 37 else "Class A",
                        "call_sign": call_sign,
                        "imo_number": vessel["imo"],
                        "ship_length": ship_length,
                        "ship_width": ship_width,
                        "draught": draught,
                        "destination": vessel["dest"],
                        "eta": eta_str,
                        "nav_status_string": nav_status,
                        "start_time": start_dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
                        "end_time": end_dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
                        "duration_seconds": dur_sec,
                        "max_sog_knots": max_sog,
                        "avg_sog_knots": avg_sog,
                        "min_underway_sog_knots": min_u_sog,
                        "min_distance_km": cpa_km,
                        "distance_travelled_km": dist_km,
                        "cpa_time": cpa_time_str,
                        "cpa_lat": cpa_lat,
                        "cpa_lon": cpa_lon,
                        "cpa_sog": cpa_sog,
                        "entry_cog": entry_cog,
                        "exit_cog": exit_cog,
                        "was_moored": is_moored,
                        "moored_duration_seconds": moored_sec,
                        "ping_count": ping_count,
                        "is_active": 0,
                        "track_json": track_json,
                        "heading": heading,
                        "cog": cog,
                    }
                )
                await database.record_concurrency_peak(
                    random.randint(2, 7), timestamp=end_dt
                )
                if int(vessel["mmsi"]) not in seeded_mmsis:
                    seeded_mmsis.add(int(vessel["mmsi"]))
                    photo_manager.mark_debug_vessel(int(vessel["mmsi"]))
                    await photo_manager.ensure_photos_for_vessel(
                        mmsi=int(vessel["mmsi"]),
                        imo_number=vessel["imo"],
                        vessel_name=vessel["name"],
                        vessel_type=vessel["type"],
                        ship_length=vessel["length"],
                        allow_network=False,
                        is_debug=True,
                    )
                inserted += 1

            return {
                "status": "ok",
                "message": f"Seeded {inserted} historical transits + generated photos for {len(seeded_mmsis)} vessels!",
                "inserted": inserted,
                "photo_library": photo_manager.get_library_stats(),
            }

        if action == "purge":
            return await _perform_system_purge()

        if action == "factory_reset_settings":
            await _perform_factory_reset()
            return {
                "status": "ok",
                "message": "Factory-reset all settings to a fresh-install state.",
            }

        raise HTTPException(status_code=400, detail=f"Unknown debug action: {action}")

    @app.get("/api/ha/state")
    async def get_home_assistant_state() -> dict[str, Any]:
        """Return consolidated state formatted for the Home Assistant ais_ship_tracker integration."""
        counts = await database.get_counts()
        active_items = list(tracker.active_transits.items())
        leaderboards = await database.get_leaderboards(
            limit=5, current_live_count=len(active_items)
        )
        active_vessels = {
            str(mmsi): session.to_ha_vessel_dict()
            for mmsi, session in active_items
        }
        return {
            "status": "Connected",
            "version": __version__,
            "vessels_tracked": len(active_vessels),
            "packets_received": tracker.total_messages_received,
            "last_packet_received": (
                tracker.last_message_time.strftime("%Y-%m-%d %H:%M:%S")
                if tracker.last_message_time
                else "Never"
            ),
            "last_passing_ship": tracker.last_passing_ship,
            "active_vessels": active_vessels,
            "counts": counts,
            "leaderboards": leaderboards,
            "geofence": geofence.describe(),
        }

    @app.get("/api/health")
    async def get_health() -> Response:
        """Healthcheck endpoint for Docker and Portainer, verifying SQLite responsiveness."""
        db_ok = await database.ping()
        build_channel, commit_sha = _get_build_metadata()
        payload = {
            "status": "ok" if db_ok else "degraded",
            "database": "ok" if db_ok else "error",
            "version": __version__,
            "build_channel": build_channel,
            "commit_sha": commit_sha,
            "ingestor_status": tracker.ingestor_status,
            "active_vessels": len(tracker.active_transits),
            "total_messages_received": tracker.total_messages_received,
        }
        return JSONResponse(status_code=200 if db_ok else 503, content=payload)

    @app.get("/api/changelog", response_class=PlainTextResponse)
    async def get_changelog() -> Response:
        """Return the raw markdown content of CHANGELOG.md for display in release notes dialogs."""
        candidate_paths = [
            Path(__file__).resolve().parent.parent / "CHANGELOG.md",
            Path("/app/CHANGELOG.md"),
            Path("CHANGELOG.md"),
        ]
        for p in candidate_paths:
            if p.is_file():
                try:
                    content = p.read_text(encoding="utf-8")
                    return PlainTextResponse(content, media_type="text/markdown; charset=utf-8")
                except Exception as err:
                    _LOGGER.warning("Could not read changelog from %s: %s", p, err)
        return PlainTextResponse("# Changelog\n\nNo release notes found.", media_type="text/markdown; charset=utf-8")

    @app.websocket("/ws/live")
    async def websocket_live(ws: WebSocket) -> None:
        """Stream live vessel entry, update, and transit completion events over WebSocket."""
        await ws.accept()
        q = tracker.subscribe_ws()
        try:
            snapshot = await tracker.get_live_snapshot_async()
            await asyncio.wait_for(
                ws.send_json({"event": "snapshot", "data": snapshot}),
                timeout=10.0,
            )

            async def _receive_loop() -> None:
                while True:
                    msg = await ws.receive()
                    if msg.get("type") == "websocket.disconnect":
                        break

            async def _send_loop() -> None:
                while True:
                    event = await q.get()
                    await asyncio.wait_for(ws.send_json(event), timeout=10.0)

            recv_task = asyncio.create_task(_receive_loop())
            send_task = asyncio.create_task(_send_loop())
            try:
                done, pending = await asyncio.wait(
                    {recv_task, send_task},
                    return_when=asyncio.FIRST_COMPLETED,
                )
                for task in pending:
                    task.cancel()
                if pending:
                    await asyncio.gather(*pending, return_exceptions=True)
                for task in done:
                    if not task.cancelled():
                        exc = task.exception()
                        if exc and not isinstance(
                            exc,
                            (
                                WebSocketDisconnect,
                                RuntimeError,
                                ConnectionError,
                                asyncio.TimeoutError,
                            ),
                        ):
                            _LOGGER.debug("WebSocket stream task ended: %s", exc)
            finally:
                for task in (recv_task, send_task):
                    if not task.done():
                        task.cancel()
        except (
            WebSocketDisconnect,
            RuntimeError,
            ConnectionError,
            asyncio.TimeoutError,
        ):
            pass
        except Exception as err:  # noqa: BLE001
            _LOGGER.debug("WebSocket connection closed (%s)", err)
        finally:
            tracker.unsubscribe_ws(q)

    @app.middleware("http")
    async def mcp_and_agent_auth_middleware(request: Request, call_next: Any) -> Response:
        """Gate /mcp and /api/v1/agent/* behind NORE_MCP_API_KEY Bearer authentication."""
        path = request.url.path
        is_mcp_path = path == "/mcp" or path.startswith("/mcp/")
        is_agent_path = path == "/api/v1/agent" or path.startswith("/api/v1/agent/")
        if not (is_mcp_path or is_agent_path):
            return await call_next(request)

        expected_key = (settings.nore_mcp_api_key or "").strip()
        if not expected_key:
            return JSONResponse(
                status_code=503,
                content={
                    "detail": (
                        "MCP and agent endpoints are disabled. Set NORE_MCP_API_KEY in your "
                        "environment or configure an API key in Settings -> Connection & Area -> MCP."
                    )
                },
            )

        auth_header = request.headers.get("authorization", "")
        provided_token = ""
        if auth_header.lower().startswith("bearer "):
            provided_token = auth_header[7:].strip()

        if not provided_token or not secrets.compare_digest(
            provided_token.encode("utf-8"),
            expected_key.encode("utf-8"),
        ):
            mcp_activity.record_unauthorized()
            return JSONResponse(
                status_code=401,
                content={"detail": "Valid Bearer token required for MCP/agent access."},
                headers={"WWW-Authenticate": "Bearer"},
            )

        if is_mcp_path and mcp_server is None:
            return JSONResponse(
                status_code=503,
                content={"detail": "MCP SDK is not installed in this Python environment."},
            )

        mcp_activity.record_request(user_agent=request.headers.get("user-agent"))

        # Starlette Mount("/mcp", ...) only matches "/mcp/" (not "/mcp").
        # Normalize "/mcp" -> "/mcp/" in-place so clients posting to /mcp
        # succeed directly without a 307 redirect or 405 from spa_fallback.
        if path == "/mcp":
            request.scope["path"] = "/mcp/"

        return await call_next(request)

    @app.get("/api/v1/agent/summary")
    async def get_agent_summary(
        hours: int = Query(default=24, ge=1, le=720),
        top_n: int = Query(default=3, ge=1, le=25),
    ) -> dict[str, Any]:
        """Return a read-only JSON activity and leaderboard summary for non-MCP agents and scripts."""
        now = datetime.now(timezone.utc)
        since_iso = (now - timedelta(hours=hours)).strftime("%Y-%m-%dT%H:%M:%SZ")
        now_iso = now.strftime("%Y-%m-%dT%H:%M:%SZ")
        activity = await asyncio.to_thread(query_recent_activity_sync, database.db_path, hours, now)
        period_summary = await asyncio.to_thread(
            query_period_summary_sync,
            database.db_path,
            since_iso,
            now_iso,
            top_n,
        )
        return {
            "status": "ok",
            "read_only": True,
            "recent_activity": activity,
            "period_summary": period_summary,
        }

    if mcp_server is not None:
        app.mount("/mcp", create_mcp_http_app(mcp_server, activity=mcp_activity))

    _PUBLIC_ROOT_FILES: dict[str, str] = {
        "favicon.svg": "image/svg+xml",
        "favicon.ico": "image/x-icon",
        "favicon-16x16.png": "image/png",
        "favicon-32x32.png": "image/png",
        "apple-touch-icon.png": "image/png",
        "icon-192.png": "image/png",
        "icon-512.png": "image/png",
        "og-image.jpg": "image/jpeg",
        "manifest.webmanifest": "application/manifest+json",
    }

    @app.get("/{full_path:path}", include_in_schema=False)
    async def spa_fallback(full_path: str) -> Response:
        """Serve root public icon/manifest files or redirect unknown browser paths to the dashboard."""
        normalized = full_path.lstrip("/")
        if normalized in _PUBLIC_ROOT_FILES:
            target = FRONTEND_DIST_DIR / normalized
            if target.is_file():
                return FileResponse(path=str(target), media_type=_PUBLIC_ROOT_FILES[normalized])
            raise HTTPException(status_code=404, detail="Not found")
        if normalized.startswith(("api/", "ws/", "assets/", "mcp/")) or normalized in ("api", "ws", "assets", "mcp"):
            raise HTTPException(status_code=404, detail="Not found")
        return RedirectResponse(url="/", status_code=302)

    return app


app = create_app()


if __name__ == "__main__":
    import uvicorn
    try:
        from app.config import Settings
    except ImportError:
        from config import Settings  # type: ignore[no-redef]
    _cfg = Settings()
    uvicorn.run("app.main:app", host=_cfg.host, port=_cfg.port, log_level=_cfg.log_level.lower())


