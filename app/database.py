"""SQLite persistence layer for vessel transits and concurrency peaks."""
from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
import json
import logging
import os
from pathlib import Path
import shutil
import sqlite3
from typing import Any

try:
    import aiosqlite

    _HAS_AIOSQLITE = True
except ImportError:  # pragma: no cover - stdlib sqlite3 async wrapper fallback
    aiosqlite = None  # type: ignore[assignment]
    _HAS_AIOSQLITE = False

from .ais_constants import get_flag_for_mmsi, normalize_vessel_type
from .wrapped import build_wrapped_report, check_wrapped_availability

_LOGGER = logging.getLogger("nore.database")

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS transits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mmsi INTEGER NOT NULL,
    vessel_name TEXT,
    vessel_type TEXT,
    vessel_class TEXT,
    call_sign TEXT,
    imo_number TEXT,
    ship_length INTEGER,
    ship_width INTEGER,
    draught REAL,
    destination TEXT,
    eta TEXT,
    nav_status_string TEXT,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    duration_seconds INTEGER NOT NULL,
    max_sog_knots REAL,
    avg_sog_knots REAL,
    min_underway_sog_knots REAL,
    min_distance_km REAL,
    distance_travelled_km REAL,
    cpa_time TEXT,
    cpa_lat REAL,
    cpa_lon REAL,
    cpa_sog REAL,
    entry_cog REAL,
    exit_cog REAL,
    was_moored INTEGER NOT NULL DEFAULT 0,
    moored_duration_seconds INTEGER NOT NULL DEFAULT 0,
    ping_count INTEGER NOT NULL DEFAULT 1,
    is_active INTEGER NOT NULL DEFAULT 0,
    track_json TEXT,
    heading REAL,
    cog REAL,
    tide_height_m REAL,
    tide_state TEXT
);

CREATE INDEX IF NOT EXISTS idx_transits_mmsi ON transits(mmsi);
CREATE INDEX IF NOT EXISTS idx_transits_start_time ON transits(start_time);
CREATE INDEX IF NOT EXISTS idx_transits_end_time ON transits(end_time);
CREATE INDEX IF NOT EXISTS idx_transits_mmsi_end_time ON transits(mmsi, end_time DESC);

CREATE TABLE IF NOT EXISTS hourly_concurrency (
    hour_start TEXT PRIMARY KEY,
    max_concurrent INTEGER NOT NULL,
    peak_timestamp TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS vessel_photos (
    mmsi INTEGER NOT NULL,
    photo_index INTEGER NOT NULL,
    file_path TEXT NOT NULL,
    file_size_bytes INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL DEFAULT 'unknown',
    source_url TEXT,
    image_hash TEXT,
    created_at TEXT NOT NULL,
    PRIMARY KEY (mmsi, photo_index)
);

CREATE TABLE IF NOT EXISTS vessel_insights (
    mmsi INTEGER PRIMARY KEY,
    vessel_name TEXT,
    imo_number TEXT,
    insights_json TEXT NOT NULL,
    model TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS vessel_insight_usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    timestamp TEXT NOT NULL,
    mmsi INTEGER NOT NULL,
    event_type TEXT NOT NULL,
    model TEXT,
    prompt_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    total_tokens INTEGER NOT NULL DEFAULT 0,
    grounded INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_vessel_insight_usage_ts ON vessel_insight_usage(timestamp);
"""


class _StdlibAsyncCursor:
    """Thin async wrapper around sqlite3.Cursor when aiosqlite is not installed."""

    def __init__(self, cursor: sqlite3.Cursor) -> None:
        self._cursor = cursor
        self.lastrowid = cursor.lastrowid

    async def fetchone(self) -> sqlite3.Row | None:
        return self._cursor.fetchone()

    async def fetchall(self) -> list[sqlite3.Row]:
        return self._cursor.fetchall()


class _StdlibAsyncConnection:
    """Thin async wrapper around sqlite3.Connection when aiosqlite is not installed."""

    def __init__(self, db_path: str) -> None:
        self._conn = sqlite3.connect(db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row

    async def execute(
        self, sql: str, parameters: tuple[Any, ...] = ()
    ) -> _StdlibAsyncCursor:
        return _StdlibAsyncCursor(self._conn.execute(sql, parameters))

    async def executescript(self, sql_script: str) -> None:
        self._conn.executescript(sql_script)

    async def commit(self) -> None:
        self._conn.commit()

    async def close(self) -> None:
        self._conn.close()


class Database:
    """Asynchronous SQLite manager for Nore."""

    def __init__(self, db_path: str = "/data/ais_records.db") -> None:
        """Initialize the database manager."""
        self.db_path = self._resolve_writable_path(db_path)
        self._conn: Any = None
        self._write_lock = asyncio.Lock()

    @staticmethod
    def _resolve_writable_path(requested_path: str) -> str:
        """Ensure parent directory exists, falling back to ./data if /data is not writable outside Docker."""
        target = Path(requested_path)
        try:
            target.parent.mkdir(parents=True, exist_ok=True)
            if os.access(target.parent, os.W_OK):
                return str(target)
        except OSError:
            pass

        fallback = Path.cwd() / "data" / target.name
        fallback.parent.mkdir(parents=True, exist_ok=True)
        _LOGGER.info(
            "Using local fallback database path '%s' (requested '%s' was not writable).",
            fallback,
            requested_path,
        )
        return str(fallback)

    async def connect(self) -> None:
        """Open the SQLite connection, enable WAL mode, and initialize schema."""
        if _HAS_AIOSQLITE and aiosqlite is not None:
            self._conn = await aiosqlite.connect(self.db_path)
            self._conn.row_factory = aiosqlite.Row
        else:
            self._conn = _StdlibAsyncConnection(self.db_path)

        await self._conn.execute("PRAGMA journal_mode=WAL;")
        await self._conn.execute("PRAGMA synchronous=NORMAL;")
        await self._conn.execute("PRAGMA busy_timeout = 5000;")
        await self._conn.execute("PRAGMA cache_size = -16000;")
        await self._conn.execute("PRAGMA temp_store = MEMORY;")
        await self._conn.executescript(SCHEMA_SQL)
        # Ensure new columns exist on existing tables
        for col_sql in (
            "ALTER TABLE vessel_photos ADD COLUMN source_url TEXT;",
            "ALTER TABLE vessel_photos ADD COLUMN image_hash TEXT;",
            "ALTER TABLE transits ADD COLUMN is_active INTEGER NOT NULL DEFAULT 0;",
            "ALTER TABLE transits ADD COLUMN track_json TEXT;",
            "ALTER TABLE transits ADD COLUMN heading REAL;",
            "ALTER TABLE transits ADD COLUMN cog REAL;",
            "ALTER TABLE transits ADD COLUMN ship_width INTEGER;",
            "ALTER TABLE transits ADD COLUMN draught REAL;",
            "ALTER TABLE transits ADD COLUMN eta TEXT;",
            "ALTER TABLE transits ADD COLUMN nav_status_string TEXT;",
            "ALTER TABLE transits ADD COLUMN ping_count INTEGER NOT NULL DEFAULT 1;",
            "ALTER TABLE transits ADD COLUMN avg_sog_knots REAL;",
            "ALTER TABLE transits ADD COLUMN min_underway_sog_knots REAL;",
            "ALTER TABLE transits ADD COLUMN distance_travelled_km REAL;",
            "ALTER TABLE transits ADD COLUMN cpa_time TEXT;",
            "ALTER TABLE transits ADD COLUMN cpa_lat REAL;",
            "ALTER TABLE transits ADD COLUMN cpa_lon REAL;",
            "ALTER TABLE transits ADD COLUMN cpa_sog REAL;",
            "ALTER TABLE transits ADD COLUMN entry_cog REAL;",
            "ALTER TABLE transits ADD COLUMN exit_cog REAL;",
            "ALTER TABLE transits ADD COLUMN tide_height_m REAL;",
            "ALTER TABLE transits ADD COLUMN tide_state TEXT;",
        ):
            try:
                await self._conn.execute(col_sql)
            except Exception:  # noqa: BLE001
                pass
        try:
            await self._conn.execute("DROP INDEX IF EXISTS idx_transits_active;")
            await self._conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_transits_active ON transits(is_active, start_time ASC);"
            )
        except Exception:  # noqa: BLE001
            pass
        try:
            await self._conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_transits_mmsi_end_time ON transits(mmsi, end_time DESC);"
            )
        except Exception:  # noqa: BLE001
            pass
        await self._conn.execute(
            """
            UPDATE transits
            SET vessel_type = 'Cargo Ship'
            WHERE vessel_type LIKE 'Cargo%' AND vessel_type != 'Cargo Ship';
            """
        )
        await self._conn.execute(
            """
            UPDATE transits
            SET vessel_type = 'Tanker'
            WHERE vessel_type LIKE 'Tanker%' AND vessel_type != 'Tanker';
            """
        )
        await self._conn.execute(
            """
            UPDATE transits
            SET vessel_type = 'Passenger Ship'
            WHERE vessel_type LIKE 'Passenger%' AND vessel_type != 'Passenger Ship';
            """
        )
        await self._conn.execute(
            """
            UPDATE transits
            SET vessel_type = 'Dredging'
            WHERE vessel_type LIKE 'Dredging%' AND vessel_type != 'Dredging';
            """
        )
        await self._conn.commit()
        _LOGGER.info("SQLite database ready at %s (WAL mode enabled).", self.db_path)

    async def close(self) -> None:
        """Close the SQLite connection."""
        if self._conn is not None:
            await self._conn.close()
            self._conn = None

    async def ping(self) -> bool:
        """Verify SQLite responsiveness with a lightweight SELECT 1 query."""
        if self._conn is None:
            return False
        try:
            async with self._conn.execute("SELECT 1") as cursor:
                row = await cursor.fetchone()
                return bool(row and row[0] == 1)
        except Exception:  # noqa: BLE001
            return False

    @property
    def conn(self) -> Any:
        """Return active connection or raise RuntimeError."""
        if self._conn is None:
            raise RuntimeError("Database connection is not initialized.")
        return self._conn

    async def insert_transit(self, transit: dict[str, Any]) -> int:
        """Insert a completed vessel transit row into the database."""
        raw_vtype = transit.get("vessel_type")
        normalized_vtype = normalize_vessel_type(raw_vtype) if raw_vtype else None
        async with self._write_lock:
            cursor = await self.conn.execute(
                """
                INSERT INTO transits (
                    mmsi,
                    vessel_name,
                    vessel_type,
                    vessel_class,
                    call_sign,
                    imo_number,
                    ship_length,
                    ship_width,
                    draught,
                    destination,
                    eta,
                    nav_status_string,
                    start_time,
                    end_time,
                    duration_seconds,
                    max_sog_knots,
                    avg_sog_knots,
                    min_underway_sog_knots,
                    min_distance_km,
                    distance_travelled_km,
                    cpa_time,
                    cpa_lat,
                    cpa_lon,
                    cpa_sog,
                    entry_cog,
                    exit_cog,
                    was_moored,
                    moored_duration_seconds,
                    ping_count,
                    is_active,
                    track_json,
                    heading,
                    cog,
                    tide_height_m,
                    tide_state
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    int(transit["mmsi"]),
                    transit.get("vessel_name"),
                    normalized_vtype,
                    transit.get("vessel_class"),
                    transit.get("call_sign"),
                    transit.get("imo_number"),
                    transit.get("ship_length"),
                    transit.get("ship_width"),
                    round(float(transit["draught"]), 1) if transit.get("draught") is not None else None,
                    transit.get("destination"),
                    transit.get("eta"),
                    transit.get("nav_status_string"),
                    transit["start_time"],
                    transit["end_time"],
                    int(transit["duration_seconds"]),
                    round(float(transit["max_sog_knots"]), 2)
                    if transit.get("max_sog_knots") is not None
                    else 0.0,
                    round(float(transit["avg_sog_knots"]), 1)
                    if transit.get("avg_sog_knots") is not None
                    else None,
                    round(float(transit["min_underway_sog_knots"]), 1)
                    if transit.get("min_underway_sog_knots") is not None
                    else None,
                    round(float(transit["min_distance_km"]), 3)
                    if transit.get("min_distance_km") is not None
                    else None,
                    round(float(transit["distance_travelled_km"]), 2)
                    if transit.get("distance_travelled_km") is not None
                    else None,
                    transit.get("cpa_time"),
                    round(float(transit["cpa_lat"]), 6) if transit.get("cpa_lat") is not None else None,
                    round(float(transit["cpa_lon"]), 6) if transit.get("cpa_lon") is not None else None,
                    round(float(transit["cpa_sog"]), 1) if transit.get("cpa_sog") is not None else None,
                    round(float(transit["entry_cog"]), 1) if transit.get("entry_cog") is not None else None,
                    round(float(transit["exit_cog"]), 1) if transit.get("exit_cog") is not None else None,
                    1 if transit.get("was_moored") else 0,
                    int(round(float(transit.get("moored_duration_seconds", 0)))),
                    int(transit.get("ping_count") or 1),
                    int(transit.get("is_active", 0)),
                    transit.get("track_json"),
                    float(transit["heading"]) if transit.get("heading") is not None else None,
                    float(transit["cog"]) if transit.get("cog") is not None else None,
                    round(float(transit["tide_height_m"]), 2)
                    if transit.get("tide_height_m") is not None
                    else None,
                    transit.get("tide_state"),
                ),
            )
            await self.conn.commit()
            return cursor.lastrowid or 0

    async def update_transit(self, row_id: int, transit: dict[str, Any]) -> None:
        """Update an existing vessel transit row in the database."""
        raw_vtype = transit.get("vessel_type")
        normalized_vtype = normalize_vessel_type(raw_vtype) if raw_vtype else None
        is_active_val = transit.get("is_active")
        track_json_val = transit.get("track_json")
        heading_val = (
            float(transit["heading"])
            if transit.get("heading") is not None
            else None
        )
        cog_val = (
            float(transit["cog"])
            if transit.get("cog") is not None
            else None
        )
        avg_sog_val = (
            round(float(transit["avg_sog_knots"]), 1)
            if transit.get("avg_sog_knots") is not None
            else None
        )
        min_u_sog_val = (
            round(float(transit["min_underway_sog_knots"]), 1)
            if transit.get("min_underway_sog_knots") is not None
            else None
        )
        dist_km_val = (
            round(float(transit["distance_travelled_km"]), 2)
            if transit.get("distance_travelled_km") is not None
            else None
        )
        cpa_time_val = transit.get("cpa_time")
        cpa_lat_val = (
            round(float(transit["cpa_lat"]), 6)
            if transit.get("cpa_lat") is not None
            else None
        )
        cpa_lon_val = (
            round(float(transit["cpa_lon"]), 6)
            if transit.get("cpa_lon") is not None
            else None
        )
        cpa_sog_val = (
            round(float(transit["cpa_sog"]), 1)
            if transit.get("cpa_sog") is not None
            else None
        )
        entry_cog_val = (
            round(float(transit["entry_cog"]), 1)
            if transit.get("entry_cog") is not None
            else None
        )
        exit_cog_val = (
            round(float(transit["exit_cog"]), 1)
            if transit.get("exit_cog") is not None
            else None
        )
        ping_count_val = int(transit["ping_count"]) if transit.get("ping_count") is not None else None
        ship_width_val = transit.get("ship_width")
        draught_val = round(float(transit["draught"]), 1) if transit.get("draught") is not None else None
        eta_val = transit.get("eta")
        nav_status_val = transit.get("nav_status_string")
        tide_height_val = (
            round(float(transit["tide_height_m"]), 2)
            if transit.get("tide_height_m") is not None
            else None
        )
        tide_state_val = transit.get("tide_state")

        async with self._write_lock:
            await self.conn.execute(
                """
                UPDATE transits SET
                    vessel_name = COALESCE(?, vessel_name),
                    vessel_type = COALESCE(?, vessel_type),
                    vessel_class = COALESCE(?, vessel_class),
                    call_sign = COALESCE(?, call_sign),
                    imo_number = COALESCE(?, imo_number),
                    ship_length = COALESCE(?, ship_length),
                    ship_width = COALESCE(?, ship_width),
                    draught = COALESCE(?, draught),
                    destination = COALESCE(?, destination),
                    eta = COALESCE(?, eta),
                    nav_status_string = COALESCE(?, nav_status_string),
                    end_time = ?,
                    duration_seconds = ?,
                    max_sog_knots = ?,
                    avg_sog_knots = COALESCE(?, avg_sog_knots),
                    min_underway_sog_knots = COALESCE(?, min_underway_sog_knots),
                    min_distance_km = ?,
                    distance_travelled_km = COALESCE(?, distance_travelled_km),
                    cpa_time = COALESCE(?, cpa_time),
                    cpa_lat = COALESCE(?, cpa_lat),
                    cpa_lon = COALESCE(?, cpa_lon),
                    cpa_sog = COALESCE(?, cpa_sog),
                    entry_cog = COALESCE(?, entry_cog),
                    exit_cog = COALESCE(?, exit_cog),
                    was_moored = ?,
                    moored_duration_seconds = ?,
                    ping_count = COALESCE(?, ping_count),
                    is_active = COALESCE(?, is_active),
                    track_json = COALESCE(?, track_json),
                    heading = COALESCE(?, heading),
                    cog = COALESCE(?, cog),
                    tide_height_m = COALESCE(?, tide_height_m),
                    tide_state = COALESCE(?, tide_state)
                WHERE id = ?
                """,
                (
                    transit.get("vessel_name"),
                    normalized_vtype,
                    transit.get("vessel_class"),
                    transit.get("call_sign"),
                    transit.get("imo_number"),
                    transit.get("ship_length"),
                    ship_width_val,
                    draught_val,
                    transit.get("destination"),
                    eta_val,
                    nav_status_val,
                    transit["end_time"],
                    int(transit["duration_seconds"]),
                    round(float(transit["max_sog_knots"]), 2)
                    if transit.get("max_sog_knots") is not None
                    else 0.0,
                    avg_sog_val,
                    min_u_sog_val,
                    round(float(transit["min_distance_km"]), 3)
                    if transit.get("min_distance_km") is not None
                    else None,
                    dist_km_val,
                    cpa_time_val,
                    cpa_lat_val,
                    cpa_lon_val,
                    cpa_sog_val,
                    entry_cog_val,
                    exit_cog_val,
                    1 if transit.get("was_moored") else 0,
                    int(round(float(transit.get("moored_duration_seconds", 0)))),
                    ping_count_val,
                    int(is_active_val) if is_active_val is not None else None,
                    track_json_val,
                    heading_val,
                    cog_val,
                    tide_height_val,
                    tide_state_val,
                    int(row_id),
                ),
            )
            await self.conn.commit()

    async def find_resumable_transit(
        self, mmsi: int, max_gap_seconds: float = 900.0, now: datetime | None = None
    ) -> dict[str, Any] | None:
        """Find the most recent transit for an MMSI that is either active or ended within max_gap_seconds."""
        cur = await self.conn.execute(
            """
            SELECT * FROM transits
            WHERE mmsi = ?
            ORDER BY end_time DESC
            LIMIT 1
            """,
            (int(mmsi),),
        )
        row = await cur.fetchone()
        if not row:
            return None

        row_dict = dict(row)
        if int(row_dict.get("is_active") or 0) == 1:
            return row_dict

        # Check gap between end_time and now
        ref_time = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
        try:
            end_iso = str(row_dict["end_time"]).replace("Z", "+00:00")
            end_dt = datetime.fromisoformat(end_iso).astimezone(timezone.utc)
            gap = (ref_time - end_dt).total_seconds()
            if 0.0 <= gap <= max_gap_seconds:
                return row_dict
        except Exception as err:
            _LOGGER.debug("Error parsing transit end_time %s: %s", row_dict.get("end_time"), err)

        return None

    async def get_mmsi_transit_count(self, mmsi: int) -> int:
        """Return the total number of transits recorded for a specific MMSI."""
        cur = await self.conn.execute(
            "SELECT COUNT(*) AS cnt FROM transits WHERE mmsi = ?",
            (int(mmsi),),
        )
        row = await cur.fetchone()
        return max(1, int(row["cnt"] or 0)) if row else 1

    async def get_active_transits(self) -> list[dict[str, Any]]:
        """Return all transits currently marked as active (is_active = 1)."""
        cur = await self.conn.execute(
            """
            SELECT
                transits.*,
                (SELECT COUNT(*) FROM transits t2 WHERE t2.mmsi = transits.mmsi) AS total_transits
            FROM transits
            WHERE is_active = 1
            ORDER BY start_time ASC
            """
        )
        rows = await cur.fetchall()
        return [dict(r) for r in rows]

    async def mark_transit_completed(self, transit_id: int) -> None:
        """Mark a transit row as completed (is_active = 0)."""
        async with self._write_lock:
            await self.conn.execute(
                "UPDATE transits SET is_active = 0 WHERE id = ?",
                (int(transit_id),),
            )
            await self.conn.commit()

    async def cull_and_merge_duplicates(
        self,
        max_gap_seconds: float = 900.0,
        dry_run: bool = False,
        lookback_days: int | None = 7,
    ) -> dict[str, Any]:
        """Scan, detect, and merge split / duplicate transits into continuous voyages.

        Args:
            max_gap_seconds: Maximum time gap (default 15 minutes = 900s) between
                a transit's end_time and the next transit's start_time for the same MMSI
                to be considered a split duplicate.
            dry_run: If True, preview candidates without deleting or altering records.
            lookback_days: Number of days of history to scan (default 7 days). If None,
                scans all historical transits.
        """
        # Step 1: Scan for candidate records outside self._write_lock, excluding heavy track_json
        query = """
            SELECT id, mmsi, vessel_name, vessel_type, vessel_class, call_sign,
                   imo_number, ship_length, ship_width, draught, destination, eta,
                   nav_status_string, start_time, end_time, duration_seconds,
                   max_sog_knots, avg_sog_knots, min_underway_sog_knots, min_distance_km,
                   distance_travelled_km, cpa_time, cpa_lat, cpa_lon, cpa_sog,
                   entry_cog, exit_cog, was_moored, moored_duration_seconds,
                   ping_count, is_active
            FROM transits
        """
        params: list[Any] = []
        if lookback_days is not None and lookback_days > 0:
            query += " WHERE start_time >= datetime('now', ?)"
            params.append(f"-{int(lookback_days)} days")
        query += " ORDER BY mmsi ASC, start_time ASC, id ASC"

        cur = await self.conn.execute(query, tuple(params))
        rows = [dict(r) for r in await cur.fetchall()]
        total_records_before = len(rows)

        if not rows:
            return {
                "duplicates_found": 0,
                "merged_transits": 0,
                "total_records_before": 0,
                "total_records_after": 0,
                "details": [],
                "dry_run": dry_run,
            }

        # Group rows by MMSI preserving chronological order
        grouped: dict[int, list[dict[str, Any]]] = {}
        for r in rows:
            grouped.setdefault(int(r["mmsi"]), []).append(r)

        merged_details: list[dict[str, Any]] = []
        # Track final merged records to update and duplicate IDs to delete
        final_updates: dict[int, dict[str, Any]] = {}
        ids_to_delete: set[int] = set()

        for mmsi, mmsi_rows in grouped.items():
            if len(mmsi_rows) < 2:
                continue

            idx = 0
            while idx < len(mmsi_rows) - 1:
                curr = mmsi_rows[idx]
                nxt = mmsi_rows[idx + 1]

                try:
                    curr_start = datetime.fromisoformat(str(curr["start_time"]).replace("Z", "+00:00"))
                    curr_end = datetime.fromisoformat(str(curr["end_time"]).replace("Z", "+00:00"))
                    nxt_start = datetime.fromisoformat(str(nxt["start_time"]).replace("Z", "+00:00"))
                    nxt_end = datetime.fromisoformat(str(nxt["end_time"]).replace("Z", "+00:00"))
                except Exception as parse_err:
                    _LOGGER.debug("Skipping transit pair due to timestamp parse error: %s", parse_err)
                    idx += 1
                    continue

                gap_seconds = (nxt_start - curr_end).total_seconds()

                # Conditions for duplicate / split transit:
                # 1. Adjacent or overlapping transit within max_gap_seconds (e.g. 15 min restart window)
                # 2. Or second transit has duration <= 15s (phantom zero-ping restart blip within 30 min)
                is_adjacent_split = -3600.0 <= gap_seconds <= max_gap_seconds
                is_phantom_blip = int(nxt.get("duration_seconds") or 0) <= 15 and -3600.0 <= gap_seconds <= 1800.0

                if is_adjacent_split or is_phantom_blip:
                    # Merge nxt into curr
                    merged_start = min(curr_start, nxt_start)
                    merged_end = max(curr_end, nxt_end)
                    merged_dur = max(0, int(round((merged_end - merged_start).total_seconds())))

                    sog_curr = float(curr.get("max_sog_knots") or 0.0)
                    sog_nxt = float(nxt.get("max_sog_knots") or 0.0)
                    merged_max_sog = max(sog_curr, sog_nxt)

                    dist_vals = [
                        float(v) for v in (curr.get("min_distance_km"), nxt.get("min_distance_km"))
                        if v is not None
                    ]
                    merged_min_dist = min(dist_vals) if dist_vals else None

                    merged_was_moored = 1 if (curr.get("was_moored") or nxt.get("was_moored")) else 0
                    merged_moored_sec = int(curr.get("moored_duration_seconds") or 0) + int(nxt.get("moored_duration_seconds") or 0)
                    merged_is_active = 1 if (curr.get("is_active") or nxt.get("is_active")) else 0

                    # Merge breadcrumb tracks on-demand if candidate matches
                    merged_track_json = curr.get("track_json")
                    if merged_track_json is None:
                        # Lazy load tracks only for matched merging transits
                        track_cur = await self.conn.execute(
                            "SELECT id, track_json FROM transits WHERE id IN (?, ?)",
                            (int(curr["id"]), int(nxt["id"])),
                        )
                        track_rows = {int(r["id"]): r["track_json"] for r in await track_cur.fetchall()}
                        t_curr_raw = track_rows.get(int(curr["id"]))
                        t_nxt_raw = track_rows.get(int(nxt["id"]))
                    else:
                        t_curr_raw = merged_track_json
                        t_nxt_raw = nxt.get("track_json")

                    if t_nxt_raw:
                        try:
                            t_curr = json.loads(t_curr_raw or "[]")
                            t_nxt = json.loads(t_nxt_raw or "[]")
                            combined_t = (t_curr + t_nxt)[-100:]
                            merged_track_json = json.dumps(combined_t)
                        except Exception:
                            merged_track_json = t_curr_raw or t_nxt_raw
                    else:
                        merged_track_json = t_curr_raw

                    p_curr = int(curr.get("ping_count") or 1)
                    p_nxt = int(nxt.get("ping_count") or 1)
                    s_curr = float(curr.get("avg_sog_knots") or curr.get("max_sog_knots") or 0.0)
                    s_nxt = float(nxt.get("avg_sog_knots") or nxt.get("max_sog_knots") or 0.0)
                    merged_avg_sog = round((s_curr * p_curr + s_nxt * p_nxt) / (p_curr + p_nxt), 1) if (p_curr + p_nxt) > 0 else None

                    u_vals = [float(v) for v in (curr.get("min_underway_sog_knots"), nxt.get("min_underway_sog_knots")) if v is not None]
                    merged_min_u_sog = min(u_vals) if u_vals else None

                    dist_curr = float(curr.get("distance_travelled_km") or 0.0)
                    dist_nxt = float(nxt.get("distance_travelled_km") or 0.0)
                    merged_dist = round(dist_curr + dist_nxt, 2)

                    curr_cpa = float(curr["min_distance_km"]) if curr.get("min_distance_km") is not None else 999.0
                    nxt_cpa = float(nxt["min_distance_km"]) if nxt.get("min_distance_km") is not None else 999.0
                    if nxt_cpa < curr_cpa and nxt.get("cpa_time"):
                        merged_cpa_time = nxt.get("cpa_time")
                        merged_cpa_lat = nxt.get("cpa_lat")
                        merged_cpa_lon = nxt.get("cpa_lon")
                        merged_cpa_sog = nxt.get("cpa_sog")
                    else:
                        merged_cpa_time = curr.get("cpa_time") or nxt.get("cpa_time")
                        merged_cpa_lat = curr.get("cpa_lat") if curr.get("cpa_lat") is not None else nxt.get("cpa_lat")
                        merged_cpa_lon = curr.get("cpa_lon") if curr.get("cpa_lon") is not None else nxt.get("cpa_lon")
                        merged_cpa_sog = curr.get("cpa_sog") if curr.get("cpa_sog") is not None else nxt.get("cpa_sog")

                    merged_entry_cog = curr.get("entry_cog") if curr.get("entry_cog") is not None else nxt.get("entry_cog")
                    merged_exit_cog = nxt.get("exit_cog") if nxt.get("exit_cog") is not None else curr.get("exit_cog")

                    merged_record = {
                        "id": curr["id"],
                        "mmsi": mmsi,
                        "vessel_name": nxt.get("vessel_name") or curr.get("vessel_name"),
                        "vessel_type": nxt.get("vessel_type") or curr.get("vessel_type"),
                        "vessel_class": nxt.get("vessel_class") or curr.get("vessel_class"),
                        "call_sign": nxt.get("call_sign") or curr.get("call_sign"),
                        "imo_number": nxt.get("imo_number") or curr.get("imo_number"),
                        "ship_length": nxt.get("ship_length") or curr.get("ship_length"),
                        "ship_width": nxt.get("ship_width") or curr.get("ship_width"),
                        "draught": nxt.get("draught") or curr.get("draught"),
                        "destination": nxt.get("destination") or curr.get("destination"),
                        "eta": nxt.get("eta") or curr.get("eta"),
                        "nav_status_string": nxt.get("nav_status_string") or curr.get("nav_status_string"),
                        "start_time": merged_start.strftime("%Y-%m-%dT%H:%M:%SZ"),
                        "end_time": merged_end.strftime("%Y-%m-%dT%H:%M:%SZ"),
                        "duration_seconds": merged_dur,
                        "max_sog_knots": round(merged_max_sog, 2),
                        "avg_sog_knots": merged_avg_sog,
                        "min_underway_sog_knots": merged_min_u_sog,
                        "min_distance_km": round(merged_min_dist, 3) if merged_min_dist is not None else None,
                        "distance_travelled_km": merged_dist,
                        "cpa_time": merged_cpa_time,
                        "cpa_lat": merged_cpa_lat,
                        "cpa_lon": merged_cpa_lon,
                        "cpa_sog": merged_cpa_sog,
                        "entry_cog": merged_entry_cog,
                        "exit_cog": merged_exit_cog,
                        "was_moored": merged_was_moored,
                        "moored_duration_seconds": merged_moored_sec,
                        "ping_count": p_curr + p_nxt,
                        "is_active": merged_is_active,
                        "track_json": merged_track_json,
                    }

                    merged_details.append({
                        "mmsi": mmsi,
                        "vessel_name": merged_record["vessel_name"] or "Unknown Vessel",
                        "kept_id": curr["id"],
                        "culled_id": nxt["id"],
                        "gap_seconds": max(0, int(round(gap_seconds))),
                        "original_starts": [curr["start_time"], nxt["start_time"]],
                        "merged_duration_seconds": merged_dur,
                    })

                    if not dry_run:
                        final_updates[int(curr["id"])] = merged_record
                        ids_to_delete.add(int(nxt["id"]))

                    # Update curr in-place with merged values and pop nxt so chained splits (3+ fragments) merge cleanly
                    mmsi_rows[idx] = merged_record
                    mmsi_rows.pop(idx + 1)
                else:
                    idx += 1

        # Step 2: Acquire self._write_lock ONLY when writing updates/deletes to disk
        if not dry_run and merged_details:
            async with self._write_lock:
                for kept_id, rec in final_updates.items():
                    await self.conn.execute(
                        """
                        UPDATE transits SET
                            vessel_name = ?,
                            vessel_type = ?,
                            vessel_class = ?,
                            call_sign = ?,
                            imo_number = ?,
                            ship_length = ?,
                            ship_width = ?,
                            draught = ?,
                            destination = ?,
                            eta = ?,
                            nav_status_string = ?,
                            start_time = ?,
                            end_time = ?,
                            duration_seconds = ?,
                            max_sog_knots = ?,
                            avg_sog_knots = ?,
                            min_underway_sog_knots = ?,
                            min_distance_km = ?,
                            distance_travelled_km = ?,
                            cpa_time = ?,
                            cpa_lat = ?,
                            cpa_lon = ?,
                            cpa_sog = ?,
                            entry_cog = ?,
                            exit_cog = ?,
                            was_moored = ?,
                            moored_duration_seconds = ?,
                            ping_count = ?,
                            is_active = ?,
                            track_json = ?
                        WHERE id = ?
                        """,
                        (
                            rec["vessel_name"],
                            rec["vessel_type"],
                            rec["vessel_class"],
                            rec["call_sign"],
                            rec["imo_number"],
                            rec["ship_length"],
                            rec.get("ship_width"),
                            rec.get("draught"),
                            rec["destination"],
                            rec.get("eta"),
                            rec.get("nav_status_string"),
                            rec["start_time"],
                            rec["end_time"],
                            rec["duration_seconds"],
                            rec["max_sog_knots"],
                            rec.get("avg_sog_knots"),
                            rec.get("min_underway_sog_knots"),
                            rec["min_distance_km"],
                            rec.get("distance_travelled_km"),
                            rec.get("cpa_time"),
                            rec.get("cpa_lat"),
                            rec.get("cpa_lon"),
                            rec.get("cpa_sog"),
                            rec.get("entry_cog"),
                            rec.get("exit_cog"),
                            rec["was_moored"],
                            rec["moored_duration_seconds"],
                            rec.get("ping_count") or 1,
                            rec["is_active"],
                            rec["track_json"],
                            kept_id,
                        ),
                    )
                for culled_id in ids_to_delete:
                    await self.conn.execute(
                        "DELETE FROM transits WHERE id = ?",
                        (culled_id,),
                    )
                await self.conn.commit()

        culled_count = len(merged_details)
        return {
            "duplicates_found": culled_count,
            "merged_transits": culled_count,
            "total_records_before": total_records_before,
            "total_records_after": total_records_before - culled_count,
            "details": merged_details,
            "dry_run": dry_run,
        }

    async def record_concurrency_peak(
        self, concurrent_count: int, timestamp: datetime | None = None
    ) -> None:
        """Record or update the maximum simultaneous vessel count for the current UTC hour."""
        if concurrent_count <= 0:
            return
        now = (timestamp or datetime.now(timezone.utc)).astimezone(timezone.utc)
        hour_bucket = now.strftime("%Y-%m-%dT%H:00:00Z")
        peak_ts = now.strftime("%Y-%m-%dT%H:%M:%SZ")

        async with self._write_lock:
            await self.conn.execute(
                """
                INSERT INTO hourly_concurrency (hour_start, max_concurrent, peak_timestamp)
                VALUES (?, ?, ?)
                ON CONFLICT(hour_start) DO UPDATE SET
                    max_concurrent = excluded.max_concurrent,
                    peak_timestamp = excluded.peak_timestamp
                WHERE excluded.max_concurrent > hourly_concurrency.max_concurrent
                """,
                (hour_bucket, int(concurrent_count), peak_ts),
            )
            await self.conn.commit()

    async def lookup_vessel_metadata(self, mmsi: int) -> dict[str, Any]:
        """Look up the most recent static metadata for an MMSI from past transits."""
        cursor = await self.conn.execute(
            """
            SELECT vessel_name, vessel_type, vessel_class, call_sign, imo_number, ship_length, ship_width, draught, destination
            FROM transits
            WHERE mmsi = ? AND (vessel_name IS NOT NULL OR vessel_type IS NOT NULL)
            ORDER BY end_time DESC
            LIMIT 1
            """,
            (int(mmsi),),
        )
        row = await cursor.fetchone()
        if not row:
            return {}
        return {k: row[k] for k in row.keys() if row[k] not in (None, "")}

    async def get_counts(self, now: datetime | None = None) -> dict[str, Any]:
        """Return total transits and unique vessels for today, rolling 7 days, this month, and all time."""
        ref = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
        start_of_day = ref.replace(hour=0, minute=0, second=0, microsecond=0).strftime(
            "%Y-%m-%dT%H:%M:%SZ"
        )
        # Rolling 7-day window (168 hours) to prevent Monday morning zero wipeouts
        start_of_week = (ref - timedelta(days=7)).strftime("%Y-%m-%dT%H:%M:%SZ")
        start_of_month = ref.replace(
            day=1, hour=0, minute=0, second=0, microsecond=0
        ).strftime("%Y-%m-%dT%H:%M:%SZ")
        since_24h = (ref - timedelta(hours=24)).strftime("%Y-%m-%dT%H:%M:%SZ")

        async def _count_since(since_iso: str | None) -> dict[str, int]:
            if since_iso:
                cur = await self.conn.execute(
                    """
                    SELECT COUNT(*) AS total_transits,
                           COUNT(DISTINCT mmsi) AS unique_vessels
                    FROM transits
                    WHERE end_time >= ?
                    """,
                    (since_iso,),
                )
            else:
                cur = await self.conn.execute(
                    """
                    SELECT COUNT(*) AS total_transits,
                           COUNT(DISTINCT mmsi) AS unique_vessels
                    FROM transits
                    """
                )
            row = await cur.fetchone()
            return {
                "transits": int(row["total_transits"] or 0) if row else 0,
                "unique_vessels": int(row["unique_vessels"] or 0) if row else 0,
            }

        today = await _count_since(start_of_day)
        this_week = await _count_since(start_of_week)
        this_month = await _count_since(start_of_month)
        all_time = await _count_since(None)
        past_24h = await _count_since(since_24h)

        # Look up the most recent completed transit in the last 24h for story preview avatar
        cur_prev = await self.conn.execute(
            """
            SELECT mmsi, end_time FROM transits
            WHERE end_time >= ? OR start_time >= ?
            ORDER BY end_time DESC LIMIT 1
            """,
            (since_24h, since_24h),
        )
        prev_row = await cur_prev.fetchone()
        preview_mmsi = int(prev_row["mmsi"]) if prev_row else None
        latest_end_time = str(prev_row["end_time"]) if prev_row else None

        ui_cfg = await self.get_ui_settings()
        wrapped_info = check_wrapped_availability(ui_cfg, now=ref)

        return {
            "today": today["transits"],
            "this_week": this_week["transits"],
            "this_month": this_month["transits"],
            "all_time": all_time["transits"],
            "past_24h": past_24h["transits"],
            "story_preview": {
                "count": past_24h["transits"],
                "preview_mmsi": preview_mmsi,
                "latest_time": latest_end_time,
            },
            "wrapped_preview": wrapped_info,
            "breakdown": {
                "today": today,
                "this_week": this_week,
                "this_month": this_month,
                "all_time": all_time,
                "past_24h": past_24h,
            },
        }

    async def _get_dimension_leaderboard(
        self, column: str, limit: int
    ) -> list[dict[str, Any]]:
        """Return deduplicated top vessels ranked by a positive dimension column."""
        if column not in {"ship_length", "ship_width", "draught"}:
            raise ValueError(f"Unsupported dimension leaderboard column: {column}")

        cur = await self.conn.execute(
            f"""
            WITH ranked_vessels AS (
                SELECT
                    id,
                    mmsi,
                    COALESCE(
                        NULLIF(vessel_name, 'Unknown Ship Name'),
                        (
                            SELECT t2.vessel_name FROM transits t2
                            WHERE t2.mmsi = transits.mmsi
                              AND t2.vessel_name IS NOT NULL
                              AND t2.vessel_name != 'Unknown Ship Name'
                            ORDER BY t2.end_time DESC LIMIT 1
                        ),
                        'Unknown Vessel'
                    ) AS vessel_name,
                    COALESCE(
                        NULLIF(vessel_type, 'Unknown'),
                        (
                            SELECT t2.vessel_type FROM transits t2
                            WHERE t2.mmsi = transits.mmsi
                              AND t2.vessel_type IS NOT NULL
                              AND t2.vessel_type != 'Unknown'
                            ORDER BY t2.end_time DESC LIMIT 1
                        ),
                        'Unknown'
                    ) AS vessel_type,
                    ship_length,
                    ship_width,
                    draught,
                    destination,
                    max_sog_knots,
                    min_distance_km,
                    duration_seconds,
                    start_time,
                    end_time,
                    ROW_NUMBER() OVER (
                        PARTITION BY mmsi
                        ORDER BY {column} DESC, end_time DESC
                    ) AS rn
                FROM transits
                WHERE {column} IS NOT NULL AND {column} > 0
            )
            SELECT
                id,
                mmsi,
                vessel_name,
                vessel_type,
                ship_length,
                ship_width,
                draught,
                destination,
                max_sog_knots,
                min_distance_km,
                duration_seconds,
                start_time,
                end_time,
                (SELECT COUNT(*) FROM transits t2 WHERE t2.mmsi = ranked_vessels.mmsi) AS total_transits
            FROM ranked_vessels
            WHERE rn = 1
            ORDER BY {column} DESC, end_time DESC
            LIMIT ?
            """,
            (limit,),
        )
        return [dict(r) for r in await cur.fetchall()]

    async def get_leaderboards(
        self, limit: int = 10, current_live_count: int = 0
    ) -> dict[str, Any]:
        """Return historical leaderboards for most frequent, fastest, longest moored, longest/widest/deepest draught ships, closest CPA, time in zone, and peak concurrency."""
        freq_cur = await self.conn.execute(
            """
            SELECT
                mmsi,
                COALESCE(
                    MAX(CASE WHEN vessel_name IS NOT NULL AND vessel_name != 'Unknown Ship Name' THEN vessel_name END),
                    MAX(vessel_name),
                    'Unknown Vessel'
                ) AS vessel_name,
                COALESCE(MAX(vessel_type), 'Unknown') AS vessel_type,
                MAX(ship_length) AS ship_length,
                MAX(destination) AS destination,
                COUNT(*) AS transit_count,
                COUNT(*) AS total_transits,
                SUM(duration_seconds) AS total_duration_seconds,
                MAX(max_sog_knots) AS top_speed_knots,
                MIN(min_distance_km) AS closest_approach_km,
                MAX(start_time) AS start_time,
                MAX(end_time) AS last_seen
            FROM transits
            GROUP BY mmsi
            ORDER BY transit_count DESC, last_seen DESC
            LIMIT ?
            """,
            (limit,),
        )
        most_frequent = [dict(r) for r in await freq_cur.fetchall()]

        fast_cur = await self.conn.execute(
            """
            SELECT
                id,
                mmsi,
                COALESCE(vessel_name, 'Unknown Vessel') AS vessel_name,
                COALESCE(vessel_type, 'Unknown') AS vessel_type,
                ship_length,
                destination,
                max_sog_knots,
                min_distance_km,
                duration_seconds,
                start_time,
                end_time,
                (SELECT COUNT(*) FROM transits t2 WHERE t2.mmsi = transits.mmsi) AS total_transits
            FROM transits
            WHERE max_sog_knots IS NOT NULL AND max_sog_knots > 0
            ORDER BY max_sog_knots DESC, start_time DESC
            LIMIT ?
            """,
            (limit,),
        )
        fastest_transits = [dict(r) for r in await fast_cur.fetchall()]

        moored_cur = await self.conn.execute(
            """
            SELECT
                MAX(id) AS id,
                mmsi,
                COALESCE(
                    MAX(CASE WHEN vessel_name IS NOT NULL AND vessel_name NOT IN ('', 'Unknown', 'Unknown Vessel', 'Unknown Ship Name') THEN vessel_name END),
                    (
                        SELECT t2.vessel_name FROM transits t2
                        WHERE t2.mmsi = transits.mmsi
                          AND t2.vessel_name IS NOT NULL
                          AND t2.vessel_name NOT IN ('', 'Unknown', 'Unknown Vessel', 'Unknown Ship Name')
                        ORDER BY t2.end_time DESC LIMIT 1
                    ),
                    MAX(vessel_name),
                    'Unknown Vessel'
                ) AS vessel_name,
                COALESCE(
                    MAX(CASE WHEN vessel_type IS NOT NULL AND vessel_type NOT IN ('', 'Unknown') THEN vessel_type END),
                    (
                        SELECT t2.vessel_type FROM transits t2
                        WHERE t2.mmsi = transits.mmsi
                          AND t2.vessel_type IS NOT NULL
                          AND t2.vessel_type NOT IN ('', 'Unknown')
                        ORDER BY t2.end_time DESC LIMIT 1
                    ),
                    MAX(vessel_type),
                    'Unknown'
                ) AS vessel_type,
                MAX(ship_length) AS ship_length,
                MAX(destination) AS destination,
                MAX(max_sog_knots) AS max_sog_knots,
                SUM(moored_duration_seconds) AS moored_duration_seconds,
                SUM(duration_seconds) AS duration_seconds,
                MIN(min_distance_km) AS min_distance_km,
                MAX(start_time) AS start_time,
                MAX(end_time) AS end_time,
                (SELECT COUNT(*) FROM transits t2 WHERE t2.mmsi = transits.mmsi) AS total_transits
            FROM transits
            WHERE was_moored = 1 AND moored_duration_seconds > 0
            GROUP BY mmsi
            ORDER BY moored_duration_seconds DESC, end_time DESC
            LIMIT ?
            """,
            (limit,),
        )
        longest_moored = [dict(r) for r in await moored_cur.fetchall()]

        longest_ships = await self._get_dimension_leaderboard("ship_length", limit)
        widest_ships = await self._get_dimension_leaderboard("ship_width", limit)
        deepest_draught_ships = await self._get_dimension_leaderboard("draught", limit)

        cpa_cur = await self.conn.execute(
            """
            WITH ranked_cpa AS (
                SELECT
                    id,
                    mmsi,
                    COALESCE(
                        NULLIF(vessel_name, 'Unknown Ship Name'),
                        (
                            SELECT t2.vessel_name FROM transits t2
                            WHERE t2.mmsi = transits.mmsi
                              AND t2.vessel_name IS NOT NULL
                              AND t2.vessel_name != 'Unknown Ship Name'
                            ORDER BY t2.end_time DESC LIMIT 1
                        ),
                        'Unknown Vessel'
                    ) AS vessel_name,
                    COALESCE(
                        NULLIF(vessel_type, 'Unknown'),
                        (
                            SELECT t2.vessel_type FROM transits t2
                            WHERE t2.mmsi = transits.mmsi
                              AND t2.vessel_type IS NOT NULL
                              AND t2.vessel_type != 'Unknown'
                            ORDER BY t2.end_time DESC LIMIT 1
                        ),
                        'Unknown'
                    ) AS vessel_type,
                    COALESCE(
                        ship_length,
                        (
                            SELECT t2.ship_length FROM transits t2
                            WHERE t2.mmsi = transits.mmsi
                              AND t2.ship_length IS NOT NULL
                              AND t2.ship_length > 0
                            ORDER BY t2.end_time DESC LIMIT 1
                        )
                    ) AS ship_length,
                    destination,
                    max_sog_knots,
                    min_distance_km,
                    duration_seconds,
                    start_time,
                    end_time,
                    ROW_NUMBER() OVER (
                        PARTITION BY mmsi
                        ORDER BY min_distance_km ASC, end_time DESC
                    ) AS rn
                FROM transits
                WHERE min_distance_km IS NOT NULL AND min_distance_km >= 0
            )
            SELECT
                id,
                mmsi,
                vessel_name,
                vessel_type,
                ship_length,
                destination,
                max_sog_knots,
                min_distance_km,
                duration_seconds,
                start_time,
                end_time,
                (SELECT COUNT(*) FROM transits t2 WHERE t2.mmsi = ranked_cpa.mmsi) AS total_transits
            FROM ranked_cpa
            WHERE rn = 1
            ORDER BY min_distance_km ASC, end_time DESC
            LIMIT ?
            """,
            (limit,),
        )
        closest_cpa = [dict(r) for r in await cpa_cur.fetchall()]

        time_in_zone_cur = await self.conn.execute(
            """
            SELECT
                MAX(id) AS id,
                mmsi,
                COALESCE(
                    MAX(CASE WHEN vessel_name IS NOT NULL AND vessel_name NOT IN ('', 'Unknown', 'Unknown Vessel', 'Unknown Ship Name') THEN vessel_name END),
                    (
                        SELECT t2.vessel_name FROM transits t2
                        WHERE t2.mmsi = transits.mmsi
                          AND t2.vessel_name IS NOT NULL
                          AND t2.vessel_name NOT IN ('', 'Unknown', 'Unknown Vessel', 'Unknown Ship Name')
                        ORDER BY t2.end_time DESC LIMIT 1
                    ),
                    MAX(vessel_name),
                    'Unknown Vessel'
                ) AS vessel_name,
                COALESCE(
                    MAX(CASE WHEN vessel_type IS NOT NULL AND vessel_type NOT IN ('', 'Unknown') THEN vessel_type END),
                    (
                        SELECT t2.vessel_type FROM transits t2
                        WHERE t2.mmsi = transits.mmsi
                          AND t2.vessel_type IS NOT NULL
                          AND t2.vessel_type NOT IN ('', 'Unknown')
                        ORDER BY t2.end_time DESC LIMIT 1
                    ),
                    MAX(vessel_type),
                    'Unknown'
                ) AS vessel_type,
                MAX(ship_length) AS ship_length,
                MAX(destination) AS destination,
                COUNT(*) AS transit_count,
                COUNT(*) AS total_transits,
                SUM(duration_seconds) AS total_duration_seconds,
                SUM(duration_seconds) AS duration_seconds,
                MAX(duration_seconds) AS max_duration_seconds,
                MAX(max_sog_knots) AS top_speed_knots,
                MIN(min_distance_km) AS closest_approach_km,
                MAX(start_time) AS start_time,
                MAX(end_time) AS last_seen
            FROM transits
            WHERE duration_seconds IS NOT NULL AND duration_seconds > 0
            GROUP BY mmsi
            ORDER BY total_duration_seconds DESC, last_seen DESC
            LIMIT ?
            """,
            (limit,),
        )
        time_in_zone = [dict(r) for r in await time_in_zone_cur.fetchall()]

        peak_cur = await self.conn.execute(
            """
            SELECT hour_start, max_concurrent, peak_timestamp
            FROM hourly_concurrency
            ORDER BY max_concurrent DESC, peak_timestamp DESC
            LIMIT ?
            """,
            (limit,),
        )
        peak_history = [dict(r) for r in await peak_cur.fetchall()]

        all_time_peak = current_live_count
        all_time_peak_ts: str | None = (
            datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            if current_live_count > 0
            else None
        )
        if peak_history and int(peak_history[0]["max_concurrent"]) >= all_time_peak:
            all_time_peak = int(peak_history[0]["max_concurrent"])
            all_time_peak_ts = peak_history[0]["peak_timestamp"]

        # 7. Flag / Country Leaderboard
        flag_cur = await self.conn.execute(
            """
            WITH ranked_vessels AS (
                SELECT
                    mmsi,
                    COALESCE(
                        NULLIF(vessel_name, 'Unknown Ship Name'),
                        (
                            SELECT t2.vessel_name FROM transits t2
                            WHERE t2.mmsi = transits.mmsi
                              AND t2.vessel_name IS NOT NULL
                              AND t2.vessel_name != 'Unknown Ship Name'
                            ORDER BY t2.end_time DESC LIMIT 1
                        ),
                        'Unknown Vessel'
                    ) AS vessel_name,
                    COALESCE(
                        NULLIF(vessel_type, 'Unknown'),
                        (
                            SELECT t2.vessel_type FROM transits t2
                            WHERE t2.mmsi = transits.mmsi
                              AND t2.vessel_type IS NOT NULL
                              AND t2.vessel_type != 'Unknown'
                            ORDER BY t2.end_time DESC LIMIT 1
                        ),
                        'Unknown'
                    ) AS vessel_type,
                    COUNT(*) AS vessel_transit_count,
                    MAX(end_time) AS last_seen
                FROM transits
                WHERE mmsi IS NOT NULL AND mmsi > 0
                GROUP BY mmsi
            )
            SELECT mmsi, vessel_name, vessel_type, vessel_transit_count, last_seen
            FROM ranked_vessels
            ORDER BY vessel_transit_count DESC, last_seen DESC
            """
        )
        flag_rows = [dict(r) for r in await flag_cur.fetchall()]
        flags_map: dict[str, dict[str, Any]] = {}
        for r in flag_rows:
            f_info = get_flag_for_mmsi(r["mmsi"])
            c_name = f_info["country"]
            if c_name not in flags_map:
                flags_map[c_name] = {
                    "country_name": c_name,
                    "flag_emoji": f_info["flag"],
                    "iso_code": f_info["iso"],
                    "transit_count": 0,
                    "unique_vessels": 0,
                    "top_vessel_mmsi": r["mmsi"],
                    "top_vessel_name": r["vessel_name"],
                    "top_vessel_type": r["vessel_type"],
                    "top_vessel_transits": r["vessel_transit_count"],
                }
            flags_map[c_name]["transit_count"] += int(r["vessel_transit_count"])
            flags_map[c_name]["unique_vessels"] += 1

        top_flags = sorted(
            flags_map.values(),
            key=lambda x: (
                1 if x["country_name"] == "Unknown" else 0,
                -x["transit_count"],
                -x["unique_vessels"],
            ),
        )[:limit]

        # 8. Vessel Category Leaderboard
        cat_cur = await self.conn.execute(
            """
            WITH cat_transits AS (
                SELECT
                    COALESCE(NULLIF(vessel_type, ''), 'Unknown') AS category,
                    mmsi,
                    COALESCE(
                        NULLIF(vessel_name, 'Unknown Ship Name'),
                        (
                            SELECT t2.vessel_name FROM transits t2
                            WHERE t2.mmsi = transits.mmsi
                              AND t2.vessel_name IS NOT NULL
                              AND t2.vessel_name != 'Unknown Ship Name'
                            ORDER BY t2.end_time DESC LIMIT 1
                        ),
                        'Unknown Vessel'
                    ) AS vessel_name,
                    COUNT(*) AS vessel_transit_count,
                    ROW_NUMBER() OVER (
                        PARTITION BY COALESCE(NULLIF(vessel_type, ''), 'Unknown')
                        ORDER BY COUNT(*) DESC, MAX(end_time) DESC
                    ) AS rn
                FROM transits
                GROUP BY category, mmsi
            ),
            cat_totals AS (
                SELECT
                    COALESCE(NULLIF(vessel_type, ''), 'Unknown') AS category,
                    COUNT(*) AS transit_count,
                    COUNT(DISTINCT mmsi) AS unique_vessels
                FROM transits
                GROUP BY category
            )
            SELECT
                t.category,
                t.transit_count,
                t.unique_vessels,
                ct.mmsi AS top_vessel_mmsi,
                ct.vessel_name AS top_vessel_name,
                ct.vessel_transit_count AS top_vessel_transits
            FROM cat_totals t
            LEFT JOIN cat_transits ct ON t.category = ct.category AND ct.rn = 1
            WHERE t.category IS NOT NULL AND t.category != ''
            ORDER BY
                CASE WHEN t.category = 'Unknown' THEN 1 ELSE 0 END,
                t.transit_count DESC,
                t.unique_vessels DESC
            LIMIT ?
            """,
            (limit,),
        )
        top_categories = [dict(r) for r in await cat_cur.fetchall()]

        # 9. Day of the Week Leaderboard
        dow_cur = await self.conn.execute(
            """
            WITH day_transits AS (
                SELECT
                    strftime('%w', start_time) AS day_num,
                    mmsi,
                    COALESCE(
                        NULLIF(vessel_name, 'Unknown Ship Name'),
                        (
                            SELECT t2.vessel_name FROM transits t2
                            WHERE t2.mmsi = transits.mmsi
                              AND t2.vessel_name IS NOT NULL
                              AND t2.vessel_name != 'Unknown Ship Name'
                            ORDER BY t2.end_time DESC LIMIT 1
                        ),
                        'Unknown Vessel'
                    ) AS vessel_name,
                    vessel_type,
                    COUNT(*) AS vessel_transit_count,
                    ROW_NUMBER() OVER (
                        PARTITION BY strftime('%w', start_time)
                        ORDER BY COUNT(*) DESC, MAX(end_time) DESC
                    ) AS rn
                FROM transits
                WHERE start_time IS NOT NULL AND start_time != ''
                GROUP BY strftime('%w', start_time), mmsi
            ),
            day_totals AS (
                SELECT
                    strftime('%w', start_time) AS day_num,
                    COUNT(*) AS transit_count,
                    COUNT(DISTINCT mmsi) AS unique_vessels
                FROM transits
                WHERE start_time IS NOT NULL AND start_time != ''
                GROUP BY day_num
            )
            SELECT
                t.day_num,
                t.transit_count,
                t.unique_vessels,
                dt.mmsi AS top_vessel_mmsi,
                dt.vessel_name AS top_vessel_name,
                dt.vessel_type AS top_vessel_type,
                dt.vessel_transit_count AS top_vessel_transits
            FROM day_totals t
            LEFT JOIN day_transits dt ON t.day_num = dt.day_num AND dt.rn = 1
            ORDER BY t.transit_count DESC
            """
        )
        dow_names = {
            "0": "Sunday",
            "1": "Monday",
            "2": "Tuesday",
            "3": "Wednesday",
            "4": "Thursday",
            "5": "Friday",
            "6": "Saturday",
        }
        busiest_days = []
        for r in await dow_cur.fetchall():
            row_dict = dict(r)
            d_str = str(row_dict.get("day_num", ""))
            row_dict["day_name"] = dow_names.get(d_str, "Unknown")
            busiest_days.append(row_dict)

        return {
            "most_frequent_vessels": most_frequent,
            "fastest_transits": fastest_transits,
            "longest_moored_vessels": longest_moored,
            "longest_ships": longest_ships,
            "widest_ships": widest_ships,
            "deepest_draught_ships": deepest_draught_ships,
            "closest_cpa": closest_cpa,
            "cpa_leaderboard": closest_cpa,
            "time_in_zone": time_in_zone,
            "time_in_zone_leaderboard": time_in_zone,
            "peak_concurrency": {
                "all_time_peak": all_time_peak,
                "all_time_peak_timestamp": all_time_peak_ts,
                "hourly_peaks": peak_history,
            },
            "top_flags": top_flags,
            "flag_leaderboard": top_flags,
            "top_categories": top_categories,
            "category_leaderboard": top_categories,
            "busiest_days_of_week": busiest_days,
            "day_of_week_leaderboard": busiest_days,
        }

    async def get_recent_transits(self, limit: int = 20) -> list[dict[str, Any]]:
        """Return the most recently completed vessel transits."""
        cur = await self.conn.execute(
            """
            SELECT
                id,
                mmsi,
                COALESCE(vessel_name, 'Unknown Vessel') AS vessel_name,
                COALESCE(vessel_type, 'Unknown') AS vessel_type,
                vessel_class,
                imo_number,
                ship_length,
                ship_width,
                draught,
                destination,
                nav_status_string,
                start_time,
                end_time,
                duration_seconds,
                max_sog_knots,
                min_distance_km,
                was_moored,
                moored_duration_seconds,
                heading,
                cog,
                tide_height_m,
                tide_state,
                (SELECT COUNT(*) FROM transits t2 WHERE t2.mmsi = transits.mmsi) AS total_transits
            FROM transits
            ORDER BY start_time DESC, id DESC
            LIMIT ?
            """,
            (limit,),
        )
        return [dict(r) for r in await cur.fetchall()]

    async def get_transit_by_id(self, transit_id: int) -> dict[str, Any] | None:
        """Fetch a single completed transit by its primary key ID."""
        cur = await self.conn.execute(
            "SELECT * FROM transits WHERE id = ?",
            (int(transit_id),),
        )
        row = await cur.fetchone()
        return dict(row) if row else None

    async def get_latest_transit_by_mmsi(self, mmsi: int) -> dict[str, Any] | None:
        """Fetch the most recent completed transit for a specific MMSI."""
        cur = await self.conn.execute(
            """
            SELECT
                id,
                mmsi,
                COALESCE(vessel_name, 'Unknown Vessel') AS vessel_name,
                COALESCE(vessel_type, 'Unknown') AS vessel_type,
                vessel_class,
                call_sign,
                imo_number,
                ship_length,
                ship_width,
                draught,
                destination,
                nav_status_string,
                start_time,
                end_time,
                duration_seconds,
                max_sog_knots,
                min_distance_km,
                was_moored,
                moored_duration_seconds,
                heading,
                cog,
                tide_height_m,
                tide_state,
                (SELECT COUNT(*) FROM transits t2 WHERE t2.mmsi = transits.mmsi) AS total_transits
            FROM transits
            WHERE mmsi = ?
            ORDER BY end_time DESC, id DESC
            LIMIT 1
            """,
            (int(mmsi),),
        )
        row = await cur.fetchone()
        return dict(row) if row else None

    async def record_vessel_photo(
        self,
        mmsi: int,
        photo_index: int,
        file_path: str,
        file_size_bytes: int,
        source: str = "shipspotting",
        source_url: str | None = None,
        image_hash: str | None = None,
    ) -> None:
        """Record or update metadata for a stored vessel photo."""
        now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        async with self._write_lock:
            await self.conn.execute(
                """
                INSERT INTO vessel_photos (
                    mmsi, photo_index, file_path, file_size_bytes, source, source_url, image_hash, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(mmsi, photo_index) DO UPDATE SET
                    file_path = excluded.file_path,
                    file_size_bytes = excluded.file_size_bytes,
                    source = excluded.source,
                    source_url = excluded.source_url,
                    image_hash = excluded.image_hash,
                    created_at = excluded.created_at
                """,
                (
                    int(mmsi),
                    int(photo_index),
                    str(file_path),
                    int(file_size_bytes),
                    str(source),
                    source_url,
                    image_hash,
                    now_iso,
                ),
            )
            await self.conn.commit()

    async def get_vessel_photo_record(
        self, mmsi: int, photo_index: int = 1
    ) -> dict[str, Any] | None:
        """Return the stored vessel_photos row for (mmsi, photo_index) if present."""
        cur = await self.conn.execute(
            """
            SELECT mmsi, photo_index, file_path, file_size_bytes, source, source_url, image_hash, created_at
            FROM vessel_photos
            WHERE mmsi = ? AND photo_index = ?
            """,
            (int(mmsi), int(photo_index)),
        )
        row = await cur.fetchone()
        return dict(row) if row else None

    async def delete_vessel_photos_for_mmsi(self, mmsi: int) -> None:
        """Remove stored photo metadata for a specific MMSI."""
        async with self._write_lock:
            await self.conn.execute(
                "DELETE FROM vessel_photos WHERE mmsi = ?;", (int(mmsi),)
            )
            await self.conn.commit()

    async def delete_all_vessel_photos(self) -> None:
        """Remove all rows from vessel_photos."""
        async with self._write_lock:
            await self.conn.execute("DELETE FROM vessel_photos;")
            await self.conn.commit()

    async def get_custom_photos_count(self) -> int:
        """Return total number of user-uploaded ship photos."""
        try:
            cur = await self.conn.execute(
                "SELECT COUNT(*) AS count FROM vessel_photos WHERE source = 'user_upload';"
            )
            row = await cur.fetchone()
            return int(row["count"]) if row else 0
        except Exception:  # noqa: BLE001
            return 0

    async def get_custom_photos(self) -> list[dict[str, Any]]:
        """Return all user-uploaded ship photo records."""
        try:
            cur = await self.conn.execute(
                """
                SELECT mmsi, photo_index, file_path, source_url, image_hash
                FROM vessel_photos
                WHERE source = 'user_upload';
                """
            )
            return [dict(r) for r in await cur.fetchall()]
        except Exception:  # noqa: BLE001
            return []

    async def delete_custom_photos(self) -> int:
        """Delete all vessel_photos records with source = 'user_upload'."""
        try:
            async with self._write_lock:
                count = await self.get_custom_photos_count()
                await self.conn.execute(
                    "DELETE FROM vessel_photos WHERE source = 'user_upload';"
                )
                await self.conn.commit()
                return count
        except Exception:  # noqa: BLE001
            return 0

    async def get_system_settings(self) -> dict[str, Any]:
        """Return persistent system and geofencing configuration from app_settings."""
        cur = await self.conn.execute("SELECT key, value FROM app_settings;")
        rows = await cur.fetchall()
        settings: dict[str, Any] = {}
        float_keys = {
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
            "session_timeout_minutes",
        }
        bool_keys = {"include_class_b", "tides_enabled", "mqtt_tls"}
        int_keys = {
            "daily_report_ship_count",
            "daily_report_largest_pool",
            "tide_time_offset_min",
            "mqtt_port",
            "udp_port",
            "tcp_port",
        }

        # Keys where the literal string "NONE" is a valid value rather than null
        literal_none_keys = {"geofence_mode", "ingest_source_preset", "ingest_mode"}

        for row in rows:
            k = row["key"]
            v = row["value"]
            if v is None or v == "" or (k not in literal_none_keys and v.lower() in ("none", "null")):
                settings[k] = None
                continue

            if k in float_keys:
                try:
                    settings[k] = float(v)
                except (ValueError, TypeError):
                    settings[k] = None
            elif k in bool_keys:
                s = str(v).strip().lower()
                settings[k] = s in ("1", "true", "yes", "on")
            elif k in int_keys:
                try:
                    settings[k] = int(v)
                except (ValueError, TypeError):
                    pass
            else:
                settings[k] = v
        return settings

    async def update_system_settings(self, updates: dict[str, Any]) -> dict[str, Any]:
        """Persist updated system configuration into app_settings."""
        async with self._write_lock:
            for k, v in updates.items():
                key_str = str(k).strip()
                if v is None:
                    val_str = ""
                elif isinstance(v, bool):
                    val_str = "true" if v else "false"
                else:
                    val_str = str(v).strip()

                await self.conn.execute(
                    """
                    INSERT INTO app_settings (key, value) VALUES (?, ?)
                    ON CONFLICT(key) DO UPDATE SET value = excluded.value
                    """,
                    (key_str, val_str),
                )
            await self.conn.commit()
        return await self.get_system_settings()

    async def reset_system_settings(self, keys: list[str] | None = None) -> None:
        """Remove persistent system settings overrides from app_settings."""
        async with self._write_lock:
            if keys:
                placeholders = ",".join("?" for _ in keys)
                await self.conn.execute(
                    f"DELETE FROM app_settings WHERE key IN ({placeholders});",
                    keys,
                )
            else:
                sys_keys = [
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
                ]
                placeholders = ",".join("?" for _ in sys_keys)
                await self.conn.execute(
                    f"DELETE FROM app_settings WHERE key IN ({placeholders});",
                    sys_keys,
                )
            await self.conn.commit()

    async def reset_all_app_settings(self) -> None:
        """Delete all persisted settings overrides (system, UI, and layout) from app_settings."""
        async with self._write_lock:
            await self.conn.execute("DELETE FROM app_settings;")
            await self.conn.commit()
        _LOGGER.warning("🔄 Cleared all persisted settings from app_settings.")

    async def get_ui_settings(self) -> dict[str, Any]:
        """Return persistent frontend settings with sensible defaults."""
        defaults: dict[str, Any] = {
            "daily_report_ship_count": 5,
            "daily_report_largest_pool": 7,
            "daily_report_awards_enabled": True,
            "daily_report_priority_types": [],
            "daily_report_include_fastest": False,
            "daily_report_include_watchlist": False,
            "daily_report_sort_mode": "largest",
            "wrapped_enabled": True,
            "wrapped_start_month": 12,
            "wrapped_start_day": 20,
            "wrapped_duration_days": 14,
            "relative_heading_enabled": False,
            "relative_heading_prioritised": False,
            "observer_facing_bearing": 180,
            "onboarding_completed": False,
        }
        cur = await self.conn.execute("SELECT key, value FROM app_settings;")
        rows = await cur.fetchall()
        for row in rows:
            k = row["key"]
            v = row["value"]
            if k in ("daily_report_ship_count", "daily_report_largest_pool"):
                try:
                    defaults[k] = max(1, min(50, int(v)))
                except (ValueError, TypeError):
                    pass
            elif k in (
                "daily_report_awards_enabled",
                "daily_report_include_fastest",
                "daily_report_include_watchlist",
                "wrapped_enabled",
                "relative_heading_enabled",
                "relative_heading_prioritised",
                "onboarding_completed",
            ):
                s = str(v).strip().lower()
                defaults[k] = s in ("1", "true", "yes", "on")
            elif k == "daily_report_priority_types":
                try:
                    parsed = json.loads(v) if isinstance(v, str) else v
                    if isinstance(parsed, list):
                        defaults[k] = [str(item).strip() for item in parsed if str(item).strip()]
                except (ValueError, TypeError):
                    pass
            elif k == "daily_report_sort_mode":
                mode = str(v).strip().lower()
                if mode in ("largest", "fastest", "balanced"):
                    defaults[k] = mode
            elif k == "observer_facing_bearing":
                try:
                    defaults[k] = max(0, min(359, int(float(v))))
                except (ValueError, TypeError):
                    pass
            elif k == "wrapped_start_month":
                try:
                    defaults[k] = max(1, min(12, int(v)))
                except (ValueError, TypeError):
                    pass
            elif k == "wrapped_start_day":
                try:
                    defaults[k] = max(1, min(31, int(v)))
                except (ValueError, TypeError):
                    pass
            elif k == "wrapped_duration_days":
                try:
                    defaults[k] = max(1, min(90, int(v)))
                except (ValueError, TypeError):
                    pass
            else:
                defaults[k] = v
        return defaults

    async def update_ui_settings(self, updates: dict[str, Any]) -> dict[str, Any]:
        """Persist updated frontend settings into app_settings."""
        async with self._write_lock:
            for k, v in updates.items():
                if v is None:
                    continue
                if k in ("daily_report_ship_count", "daily_report_largest_pool"):
                    val_str = str(max(1, min(50, int(v))))
                elif k in (
                    "daily_report_awards_enabled",
                    "daily_report_include_fastest",
                    "daily_report_include_watchlist",
                    "wrapped_enabled",
                    "relative_heading_enabled",
                    "relative_heading_prioritised",
                    "onboarding_completed",
                ):
                    val_str = "true" if bool(v) else "false"
                elif k == "daily_report_priority_types":
                    if isinstance(v, list):
                        val_str = json.dumps([str(item).strip() for item in v if str(item).strip()])
                    else:
                        val_str = str(v)
                elif k == "daily_report_sort_mode":
                    mode = str(v).strip().lower()
                    val_str = mode if mode in ("largest", "fastest", "balanced") else "largest"
                elif k == "observer_facing_bearing":
                    try:
                        val_str = str(max(0, min(359, int(float(v)))))
                    except (ValueError, TypeError):
                        val_str = "180"
                elif k == "wrapped_start_month":
                    val_str = str(max(1, min(12, int(v))))
                elif k == "wrapped_start_day":
                    val_str = str(max(1, min(31, int(v))))
                elif k == "wrapped_duration_days":
                    val_str = str(max(1, min(90, int(v))))
                else:
                    val_str = str(v)
                await self.conn.execute(
                    """
                    INSERT INTO app_settings (key, value) VALUES (?, ?)
                    ON CONFLICT(key) DO UPDATE SET value = excluded.value
                    """,
                    (str(k), val_str),
                )
            await self.conn.commit()
        return await self.get_ui_settings()

    async def get_database_stats(self) -> dict[str, Any]:
        """Compute database file size on disk and total transit records."""
        total_records = 0
        try:
            if self._conn is not None:
                cursor = await self.conn.execute("SELECT COUNT(*) AS count FROM transits;")
                row = await cursor.fetchone()
                if row:
                    total_records = int(row["count"])
        except Exception as err:
            _LOGGER.warning("Failed to count database records: %s", err)

        total_bytes = 0
        p = Path(self.db_path)
        for target in [p, Path(str(p) + "-wal"), Path(str(p) + "-shm")]:
            try:
                if target.is_file():
                    total_bytes += target.stat().st_size
            except OSError:
                pass

        if total_bytes >= 1024 * 1024:
            size_human = f"{total_bytes / (1024 * 1024):.2f} MB"
        elif total_bytes >= 1024:
            size_human = f"{total_bytes / 1024:.1f} KB"
        else:
            size_human = f"{total_bytes} B"

        return {
            "total_records": total_records,
            "total_bytes": total_bytes,
            "total_size_human": size_human,
            "db_path": str(self.db_path),
        }

    async def get_daily_report(
        self,
        active_sessions: list[dict[str, Any]] | None = None,
        ship_count: int | None = None,
        largest_pool: int | None = None,
        target_date: str | None = None,
        now: datetime | None = None,
        awards_enabled: bool | None = None,
        priority_types: list[str] | None = None,
        include_fastest: bool | None = None,
        include_watchlist: bool | None = None,
        sort_mode: str | None = None,
        watchlist_mmsis: set[int] | None = None,
    ) -> dict[str, Any]:
        """Build the Daily Ship Report ('Wrapped' style) covering the last 24 hours (or a specific date).

        Selection algorithm:
        1. Collect all vessel transits from the last 24 hours (or `target_date` YYYY-MM-DD),
           merging any currently active vessels in the zone.
        2. Deduplicate by MMSI (preserving earliest start_time, max ship_length,
           max speed, closest CPA, total transit count/duration, and marking is_live).
        3. If awards_enabled is True, compute records & milestones:
           - All-time largest, fastest, closest ever seen.
           - Sighting count milestones (10th, 25th, 50th, 100th, 250th, 500th, 1000th).
           - First time country flag seen.
           Vessels winning any award are always promoted into the story card selection.
        4. Fill remaining slots up to `ship_count` using optional promotions
           (watchlist, fastest ship of the day, up to 2 per priority vessel type)
           and then rank remaining candidates by `sort_mode` (largest, fastest, or balanced).
        5. Order the selected vessels chronologically by `start_time ASC`.
        """
        ui_cfg = await self.get_ui_settings()
        effective_count = (
            max(1, int(ship_count))
            if ship_count is not None
            else int(ui_cfg.get("daily_report_ship_count", 5))
        )
        effective_pool = (
            max(effective_count, int(largest_pool))
            if largest_pool is not None
            else max(effective_count, int(ui_cfg.get("daily_report_largest_pool", 7)))
        )
        effective_awards_enabled = (
            bool(awards_enabled)
            if awards_enabled is not None
            else bool(ui_cfg.get("daily_report_awards_enabled", True))
        )
        raw_priority_types = (
            priority_types
            if priority_types is not None
            else ui_cfg.get("daily_report_priority_types", [])
        )
        effective_priority_types = [
            str(t).strip() for t in (raw_priority_types or []) if str(t).strip()
        ]
        effective_include_fastest = (
            bool(include_fastest)
            if include_fastest is not None
            else bool(ui_cfg.get("daily_report_include_fastest", False))
        )
        effective_include_watchlist = (
            bool(include_watchlist)
            if include_watchlist is not None
            else bool(ui_cfg.get("daily_report_include_watchlist", False))
        )
        raw_sort_mode = (
            sort_mode
            if sort_mode is not None
            else ui_cfg.get("daily_report_sort_mode", "largest")
        )
        effective_sort_mode = (
            str(raw_sort_mode).strip().lower()
            if str(raw_sort_mode).strip().lower() in ("largest", "fastest", "balanced")
            else "largest"
        )
        if watchlist_mmsis is not None:
            effective_watchlist = {int(m) for m in watchlist_mmsis}
        else:
            effective_watchlist = set()
            for token in str(ui_cfg.get("vessel_watchlist") or "").split(","):
                tok = token.strip()
                if tok.isdigit():
                    effective_watchlist.add(int(tok))

        now_utc = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
        is_rolling_24h = target_date is None

        if target_date:
            requested_date = target_date
            day_prefix = f"{requested_date}T"
            window_start_iso = f"{day_prefix}00:00:00Z"
            cur = await self.conn.execute(
                """
                SELECT
                    id, mmsi, vessel_name, vessel_type, vessel_class,
                    call_sign, imo_number, ship_length, ship_width, draught, destination,
                    start_time, end_time, duration_seconds,
                    max_sog_knots, min_distance_km, was_moored,
                    moored_duration_seconds, heading, cog
                FROM transits
                WHERE start_time LIKE ? OR end_time LIKE ?
                ORDER BY start_time ASC
                """,
                (f"{day_prefix}%", f"{day_prefix}%"),
            )
            period_label = requested_date
        else:
            cutoff_24h = (now_utc - timedelta(hours=24)).strftime("%Y-%m-%dT%H:%M:%SZ")
            window_start_iso = cutoff_24h
            requested_date = "Last 24 Hours"
            period_label = "Last 24 Hours"
            cur = await self.conn.execute(
                """
                SELECT
                    id, mmsi, vessel_name, vessel_type, vessel_class,
                    call_sign, imo_number, ship_length, ship_width, draught, destination,
                    start_time, end_time, duration_seconds,
                    max_sog_knots, min_distance_km, was_moored,
                    moored_duration_seconds, heading, cog
                FROM transits
                WHERE end_time >= ? OR start_time >= ?
                ORDER BY start_time ASC
                """,
                (cutoff_24h, cutoff_24h),
            )

        rows = [dict(r) for r in await cur.fetchall()]

        # Mark all database transits as completed (not live)
        for r in rows:
            r["is_live"] = False

        # Merge active sessions into the candidate list
        for active in active_sessions or []:
            first_seen = str(active.get("first_seen") or now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"))
            last_seen = str(active.get("last_seen") or first_seen)
            in_window = True
            if target_date:
                in_window = first_seen.startswith(target_date) or last_seen.startswith(target_date)
            if in_window or not rows:
                rows.append(
                    {
                        "id": 0,
                        "mmsi": int(active["mmsi"]),
                        "vessel_name": active.get("vessel_name"),
                        "vessel_type": active.get("vessel_type"),
                        "vessel_class": active.get("vessel_class") or "Class A",
                        "call_sign": active.get("call_sign"),
                        "imo_number": active.get("imo_number"),
                        "ship_length": active.get("ship_length"),
                        "ship_width": active.get("ship_width"),
                        "draught": active.get("draught"),
                        "destination": active.get("destination"),
                        "start_time": first_seen,
                        "end_time": last_seen,
                        "duration_seconds": int(active.get("duration_seconds") or 0),
                        "max_sog_knots": float(
                            active.get("max_sog_knots")
                            if active.get("max_sog_knots") is not None
                            else (active.get("sog") or 0.0)
                        ),
                        "sog": (
                            round(float(active["sog"]), 1)
                            if active.get("sog") is not None
                            else None
                        ),
                        "min_distance_km": float(
                            active.get("min_distance_km")
                            if active.get("min_distance_km") is not None
                            else 999.0
                        ),
                        "was_moored": 1 if active.get("was_moored") else 0,
                        "moored_duration_seconds": int(active.get("moored_seconds") or 0),
                        "is_live": True,
                        "heading": active.get("heading"),
                        "cog": active.get("cog"),
                    }
                )

        # Deduplicate by MMSI while aggregating day stats
        by_mmsi: dict[int, dict[str, Any]] = {}
        for r in rows:
            mmsi = int(r["mmsi"])
            is_live = bool(r.get("is_live", False))
            name = r.get("vessel_name")
            if name in (None, "", "Unknown", "Unknown Ship Name"):
                name = "Unknown Vessel"
            vtype = r.get("vessel_type") or "Unknown"
            length = int(r["ship_length"]) if r.get("ship_length") is not None else 0
            sog = float(r["max_sog_knots"]) if r.get("max_sog_knots") is not None else 0.0
            cpa = (
                float(r["min_distance_km"])
                if r.get("min_distance_km") is not None
                else None
            )
            dur = int(r.get("duration_seconds") or 0)
            moored_dur = int(r.get("moored_duration_seconds") or 0)

            if mmsi not in by_mmsi:
                by_mmsi[mmsi] = {
                    "mmsi": mmsi,
                    "vessel_name": name,
                    "vessel_type": vtype,
                    "vessel_class": r.get("vessel_class") or "Class A",
                    "call_sign": r.get("call_sign"),
                    "imo_number": r.get("imo_number"),
                    "ship_length": length,
                    "ship_width": r.get("ship_width"),
                    "draught": r.get("draught"),
                    "destination": r.get("destination"),
                    "first_start_time": r["start_time"],
                    "start_time": r["start_time"],
                    "end_time": r["end_time"],
                    "duration_seconds": dur,
                    "max_sog_knots": round(sog, 1),
                    "sog": r.get("sog"),
                    "min_distance_km": round(cpa, 2) if cpa is not None else None,
                    "was_moored": bool(r.get("was_moored")),
                    "moored_duration_seconds": moored_dur,
                    "is_live": is_live,
                    "transit_count_today": 1,
                    "heading": r.get("heading"),
                    "cog": r.get("cog"),
                }
            else:
                entry = by_mmsi[mmsi]
                entry["transit_count_today"] += 1
                if r["start_time"] < entry.get("first_start_time", r["start_time"]):
                    entry["first_start_time"] = r["start_time"]
                if is_live:
                    entry["is_live"] = True
                    entry["sog"] = r.get("sog")
                    if r.get("heading") is not None:
                        entry["heading"] = r.get("heading")
                    if r.get("cog") is not None:
                        entry["cog"] = r.get("cog")
                    # If this vessel is currently LIVE, update its chronology to this latest entrance
                    entry["start_time"] = r["start_time"]
                    entry["end_time"] = r["end_time"]
                elif not entry.get("is_live"):
                    if entry.get("heading") is None and r.get("heading") is not None:
                        entry["heading"] = r.get("heading")
                    if entry.get("cog") is None and r.get("cog") is not None:
                        entry["cog"] = r.get("cog")
                    if r["start_time"] < entry["start_time"]:
                        entry["start_time"] = r["start_time"]
                    if r["end_time"] > entry["end_time"]:
                        entry["end_time"] = r["end_time"]
                if name != "Unknown Vessel" and entry["vessel_name"] == "Unknown Vessel":
                    entry["vessel_name"] = name
                if vtype != "Unknown" and entry["vessel_type"] == "Unknown":
                    entry["vessel_type"] = vtype
                if r.get("imo_number") and not entry.get("imo_number"):
                    entry["imo_number"] = r["imo_number"]
                if r.get("call_sign") and not entry.get("call_sign"):
                    entry["call_sign"] = r["call_sign"]
                if r.get("destination") and not entry.get("destination"):
                    entry["destination"] = r["destination"]
                if length > int(entry.get("ship_length") or 0):
                    entry["ship_length"] = length
                if r.get("ship_width") and not entry.get("ship_width"):
                    entry["ship_width"] = r["ship_width"]
                if r.get("draught") and not entry.get("draught"):
                    entry["draught"] = r["draught"]
                entry["duration_seconds"] += dur
                entry["moored_duration_seconds"] += moored_dur
                if sog > float(entry["max_sog_knots"] or 0.0):
                    entry["max_sog_knots"] = round(sog, 1)
                if cpa is not None and (
                    entry["min_distance_km"] is None or cpa < entry["min_distance_km"]
                ):
                    entry["min_distance_km"] = round(cpa, 2)
                if r.get("was_moored"):
                    entry["was_moored"] = True

        all_unique = list(by_mmsi.values())

        # Query all-time transit counts per MMSI
        all_counts_cur = await self.conn.execute(
            """
            SELECT
                mmsi,
                SUM(CASE WHEN COALESCE(is_active, 0) = 0 THEN 1 ELSE 0 END) AS completed_cnt,
                COUNT(*) AS total_cnt
            FROM transits
            GROUP BY mmsi
            """
        )
        mmsi_completed_counts: dict[int, int] = {}
        mmsi_total_counts: dict[int, int] = {}
        for r_cnt in await all_counts_cur.fetchall():
            m_id = int(r_cnt["mmsi"])
            mmsi_completed_counts[m_id] = int(r_cnt["completed_cnt"] or 0)
            mmsi_total_counts[m_id] = int(r_cnt["total_cnt"] or 0)

        for ship in all_unique:
            m_id = int(ship["mmsi"])
            if ship.get("is_live"):
                ship["total_transits"] = max(
                    mmsi_total_counts.get(m_id, 0),
                    mmsi_completed_counts.get(m_id, 0) + 1,
                    int(ship.get("transit_count_today") or 1),
                )
            else:
                ship["total_transits"] = max(
                    mmsi_total_counts.get(m_id, 0),
                    int(ship.get("transit_count_today") or 1),
                )

        for r in rows:
            m_id = int(r["mmsi"])
            r["total_transits"] = by_mmsi[m_id]["total_transits"] if m_id in by_mmsi else max(1, mmsi_total_counts.get(m_id, 1))

        # Step 1: Detect All-Time Records, Sighting Milestones, and First Flags
        all_time_max_length = 0
        all_time_max_speed = 0.0
        all_time_min_cpa = None
        prior_countries: set[str] = set()
        prior_mmsi_counts: dict[int, int] = {}

        if effective_awards_enabled:
            # Query prior transits (before this report window) to establish historical benchmarks
            prior_benchmark_cur = await self.conn.execute(
                """
                SELECT
                    MAX(ship_length) AS max_len,
                    MAX(max_sog_knots) AS max_speed,
                    MIN(CASE WHEN min_distance_km IS NOT NULL AND min_distance_km > 0 THEN min_distance_km END) AS min_cpa
                FROM transits
                WHERE start_time < ? AND end_time < ?
                """,
                (window_start_iso, window_start_iso),
            )
            bm_row = await prior_benchmark_cur.fetchone()
            if bm_row:
                all_time_max_length = int(bm_row["max_len"] or 0)
                all_time_max_speed = float(bm_row["max_speed"] or 0.0)
                all_time_min_cpa = (
                    float(bm_row["min_cpa"]) if bm_row["min_cpa"] is not None else None
                )

            # Query prior MMSIs and countries recorded before this window
            prior_mmsi_cur = await self.conn.execute(
                """
                SELECT mmsi, COUNT(*) AS cnt
                FROM transits
                WHERE start_time < ? AND end_time < ?
                GROUP BY mmsi
                """,
                (window_start_iso, window_start_iso),
            )
            for r in await prior_mmsi_cur.fetchall():
                m_int = int(r["mmsi"])
                cnt_int = int(r["cnt"] or 0)
                prior_mmsi_counts[m_int] = cnt_int
                flag = get_flag_for_mmsi(m_int)
                c_name = flag.get("country")
                if c_name and c_name != "Unknown":
                    prior_countries.add(c_name)

            # Check if there is any transit history prior to this window.
            # In live rolling 24h mode, awards can always be evaluated (a fresh database starts tracking records immediately).
            # For target_date archive queries, awards are evaluated only when prior baseline history exists.
            can_evaluate_records = is_rolling_24h or (
                all_time_max_length > 0
                or all_time_max_speed > 0
                or all_time_min_cpa is not None
                or len(prior_countries) > 0
            )

        # Find the single best winners across the current window for record breaking
        window_longest_ship = (
            max(all_unique, key=lambda x: int(x.get("ship_length") or 0))
            if all_unique
            else None
        )
        window_fastest_ship = (
            max(all_unique, key=lambda x: float(x.get("max_sog_knots") or 0.0))
            if all_unique
            else None
        )
        valid_cpas = [x for x in all_unique if x.get("min_distance_km") is not None and float(x["min_distance_km"]) > 0]
        window_closest_ship = (
            min(valid_cpas, key=lambda x: float(x["min_distance_km"]))
            if valid_cpas
            else None
        )

        seen_countries_in_window: set[str] = set()
        award_winning_mmsis: set[int] = set()
        sighting_milestones = (1000, 500, 250, 100, 50, 25, 10)

        # Attribute awards to each unique vessel
        for ship in all_unique:
            awards: list[dict[str, str]] = []
            mmsi = int(ship["mmsi"])

            if effective_awards_enabled and can_evaluate_records:
                # 1. Largest Ever
                curr_len = int(ship.get("ship_length") or 0)
                if (
                    curr_len > 0
                    and window_longest_ship
                    and mmsi == int(window_longest_ship["mmsi"])
                    and curr_len > all_time_max_length
                ):
                    awards.append({
                        "id": "largest_record",
                        "emoji": "🐋",
                        "label": "Largest Ever",
                        "detail": f"New all-time record: {curr_len}m",
                    })

                # 2. Fastest Ever
                curr_sog = float(ship.get("max_sog_knots") or 0.0)
                if (
                    curr_sog > 0.0
                    and window_fastest_ship
                    and mmsi == int(window_fastest_ship["mmsi"])
                    and curr_sog > all_time_max_speed
                ):
                    awards.append({
                        "id": "fastest_record",
                        "emoji": "🚀",
                        "label": "Fastest Ever",
                        "detail": f"New all-time speed record: {curr_sog:.1f} kn",
                    })

                # 3. Closest Ever
                curr_cpa = float(ship["min_distance_km"]) if ship.get("min_distance_km") is not None else None
                if (
                    curr_cpa is not None
                    and curr_cpa > 0.0
                    and window_closest_ship
                    and mmsi == int(window_closest_ship["mmsi"])
                    and (all_time_min_cpa is None or curr_cpa < all_time_min_cpa)
                ):
                    awards.append({
                        "id": "closest_record",
                        "emoji": "🎯",
                        "label": "Closest Ever",
                        "detail": f"New closest approach record: {curr_cpa:.2f} km",
                    })

                # 4. Sighting Count Milestone (10th, 25th, 50th, 100th, etc.)
                p_cnt = prior_mmsi_counts.get(mmsi, 0)
                w_cnt = int(ship.get("transit_count_today") or 1)
                tot_cnt = p_cnt + w_cnt
                for ms in sighting_milestones:
                    if p_cnt < ms <= tot_cnt:
                        suffix = "th"
                        if ms % 10 == 1 and ms % 100 != 11:
                            suffix = "st"
                        elif ms % 10 == 2 and ms % 100 != 12:
                            suffix = "nd"
                        elif ms % 10 == 3 and ms % 100 != 13:
                            suffix = "rd"
                        awards.append({
                            "id": "milestone_seen",
                            "emoji": "🏅",
                            "label": f"{ms}{suffix} Time Seen",
                            "detail": f"Passed for the {ms}{suffix} time",
                        })
                        break

                # 5. First Time Flag Seen
                flag_data = get_flag_for_mmsi(mmsi)
                country_name = flag_data.get("country")
                if (
                    country_name
                    and country_name != "Unknown"
                    and country_name not in prior_countries
                    and country_name not in seen_countries_in_window
                ):
                    seen_countries_in_window.add(country_name)
                    flag_emoji = flag_data.get("flag") or "🏴"
                    awards.append({
                        "id": "new_flag",
                        "emoji": flag_emoji,
                        "label": f"First {country_name} Flag",
                        "detail": f"First vessel seen flying the flag of {country_name}",
                    })

            ship["awards"] = awards
            if awards:
                award_winning_mmsis.add(mmsi)

        # Step 2: Story Selection
        # 2a. Award winners are always promoted (even if they exceed effective_count)
        promoted_vessels = [v for v in all_unique if int(v["mmsi"]) in award_winning_mmsis]
        promoted_mmsis = {int(v["mmsi"]) for v in promoted_vessels}

        def _by_size_key(v: dict[str, Any]) -> tuple[int, float]:
            return (int(v.get("ship_length") or 0), float(v.get("max_sog_knots") or 0.0))

        def _by_speed_key(v: dict[str, Any]) -> tuple[float, int]:
            return (float(v.get("max_sog_knots") or 0.0), int(v.get("ship_length") or 0))

        # 2b. Optional spotlight promotions (only fill up to effective_count)
        if effective_include_watchlist and effective_watchlist and len(promoted_vessels) < effective_count:
            watchlist_candidates = sorted(
                [
                    v
                    for v in all_unique
                    if int(v["mmsi"]) in effective_watchlist and int(v["mmsi"]) not in promoted_mmsis
                ],
                key=_by_size_key,
                reverse=True,
            )
            for v in watchlist_candidates:
                if len(promoted_vessels) >= effective_count:
                    break
                promoted_vessels.append(v)
                promoted_mmsis.add(int(v["mmsi"]))

        if effective_include_fastest and len(promoted_vessels) < effective_count:
            fastest_candidates = [
                v
                for v in all_unique
                if float(v.get("max_sog_knots") or 0.0) > 0.0
                and int(v["mmsi"]) not in promoted_mmsis
            ]
            if fastest_candidates:
                fastest_ship_candidate = max(fastest_candidates, key=_by_speed_key)
                promoted_vessels.append(fastest_ship_candidate)
                promoted_mmsis.add(int(fastest_ship_candidate["mmsi"]))

        if effective_priority_types and len(promoted_vessels) < effective_count:
            for ptype in effective_priority_types:
                if len(promoted_vessels) >= effective_count:
                    break
                ptype_lower = ptype.lower()
                type_candidates = sorted(
                    [
                        v
                        for v in all_unique
                        if int(v["mmsi"]) not in promoted_mmsis
                        and str(v.get("vessel_type") or "").strip().lower() == ptype_lower
                    ],
                    key=_by_size_key,
                    reverse=True,
                )
                for v in type_candidates[:2]:
                    if len(promoted_vessels) >= effective_count:
                        break
                    promoted_vessels.append(v)
                    promoted_mmsis.add(int(v["mmsi"]))

        # 2c. Fill remaining slots using the configured sort mode
        remaining_candidates = [
            v for v in all_unique if int(v["mmsi"]) not in promoted_mmsis
        ]
        if effective_sort_mode == "fastest":
            ranked_candidates = sorted(
                remaining_candidates, key=_by_speed_key, reverse=True
            )
        elif effective_sort_mode == "balanced":
            max_len = max((int(v.get("ship_length") or 0) for v in remaining_candidates), default=0)
            max_spd = max((float(v.get("max_sog_knots") or 0.0) for v in remaining_candidates), default=0.0)

            def _balanced_key(v: dict[str, Any]) -> tuple[float, int, float]:
                v_len = int(v.get("ship_length") or 0)
                v_spd = float(v.get("max_sog_knots") or 0.0)
                norm_len = (v_len / max_len) if max_len > 0 else 0.0
                norm_spd = (v_spd / max_spd) if max_spd > 0 else 0.0
                return (0.55 * norm_len + 0.45 * norm_spd, v_len, v_spd)

            ranked_candidates = sorted(
                remaining_candidates, key=_balanced_key, reverse=True
            )
        else:
            ranked_candidates = sorted(
                remaining_candidates, key=_by_size_key, reverse=True
            )

        needed_slots = max(0, effective_count - len(promoted_vessels))
        selected_from_pool = ranked_candidates[:needed_slots]
        selected_vessels = promoted_vessels + selected_from_pool

        # Step 3: Sort the selected vessels in chronological order (earliest start_time first)
        chronological_ships = sorted(
            selected_vessels,
            key=lambda x: str(x.get("start_time") or ""),
        )

        # Mapping of MMSI -> index in chronological story deck
        story_mmsi_to_idx = {
            int(s["mmsi"]): idx for idx, s in enumerate(chronological_ships)
        }

        # Step 4: Build all_unique_ships sorted chronologically by first appearance (first_start_time ASC)
        all_unique_ships = []
        for v in all_unique:
            mmsi = int(v["mmsi"])
            is_in_story = mmsi in story_mmsi_to_idx
            v_copy = dict(v)
            v_copy["in_story"] = is_in_story
            v_copy["story_slide_idx"] = story_mmsi_to_idx.get(mmsi)
            v_copy["awards"] = v.get("awards", [])
            all_unique_ships.append(v_copy)

        all_unique_ships.sort(
            key=lambda x: str(x.get("first_start_time") or x.get("start_time") or "")
        )

        # Step 5: Build all_transits list of every passage in chronological running order (start_time ASC)
        all_transits = []
        for t in rows:
            mmsi = int(t["mmsi"])
            is_in_story = mmsi in story_mmsi_to_idx
            name = t.get("vessel_name")
            if name in (None, "", "Unknown", "Unknown Ship Name"):
                name = "Unknown Vessel"
            vtype = t.get("vessel_type") or "Unknown"
            v_awards = by_mmsi.get(mmsi, {}).get("awards", [])
            t_entry = {
                "id": t.get("id"),
                "mmsi": mmsi,
                "vessel_name": name,
                "vessel_type": vtype,
                "vessel_class": t.get("vessel_class") or "Class A",
                "call_sign": t.get("call_sign"),
                "imo_number": t.get("imo_number"),
                "ship_length": t.get("ship_length"),
                "ship_width": t.get("ship_width"),
                "draught": t.get("draught"),
                "destination": t.get("destination"),
                "start_time": t.get("start_time"),
                "end_time": t.get("end_time"),
                "duration_seconds": int(t.get("duration_seconds") or 0),
                "max_sog_knots": round(float(t.get("max_sog_knots") or 0.0), 1),
                "sog": round(float(t["sog"]), 1) if t.get("sog") is not None else None,
                "min_distance_km": round(float(t["min_distance_km"]), 2) if t.get("min_distance_km") is not None else None,
                "was_moored": bool(t.get("was_moored")),
                "is_live": bool(t.get("is_live")),
                "heading": t.get("heading"),
                "cog": t.get("cog"),
                "in_story": is_in_story,
                "story_slide_idx": story_mmsi_to_idx.get(mmsi),
                "awards": v_awards,
            }
            all_transits.append(t_entry)

        all_transits.sort(key=lambda x: str(x.get("start_time") or ""))

        # Compute summary highlights across the selected ships (or all day's ships)
        summary_pool = chronological_ships or all_unique
        largest_ship = (
            max(summary_pool, key=lambda x: int(x.get("ship_length") or 0))
            if summary_pool
            else None
        )
        fastest_ship = (
            max(summary_pool, key=lambda x: float(x.get("max_sog_knots") or 0.0))
            if summary_pool
            else None
        )
        closest_candidates = [
            x for x in summary_pool if x.get("min_distance_km") is not None
        ]
        closest_ship = (
            min(closest_candidates, key=lambda x: float(x["min_distance_km"]))
            if closest_candidates
            else None
        )

        return {
            "date": period_label,
            "period": period_label,
            "is_rolling_24h": is_rolling_24h,
            "ship_count_setting": effective_count,
            "largest_pool_setting": effective_pool,
            "awards_enabled": effective_awards_enabled,
            "total_unique_vessels_day": len(all_unique),
            "total_transits_day": len(rows),
            "ships": chronological_ships,
            "all_unique_ships": all_unique_ships,
            "all_transits": all_transits,
            "summary": {
                "featured_count": len(chronological_ships),
                "total_unique_vessels": len(all_unique),
                "total_transits": len(rows),
                "all_unique_ships": all_unique_ships,
                "all_transits": all_transits,
                "largest_ship": {
                    "vessel_name": largest_ship["vessel_name"],
                    "mmsi": largest_ship["mmsi"],
                    "ship_length": largest_ship["ship_length"],
                    "vessel_type": largest_ship["vessel_type"],
                }
                if largest_ship
                else None,
                "fastest_ship": {
                    "vessel_name": fastest_ship["vessel_name"],
                    "mmsi": fastest_ship["mmsi"],
                    "max_sog_knots": fastest_ship["max_sog_knots"],
                    "vessel_type": fastest_ship["vessel_type"],
                }
                if fastest_ship
                else None,
                "closest_ship": {
                    "vessel_name": closest_ship["vessel_name"],
                    "mmsi": closest_ship["mmsi"],
                    "min_distance_km": closest_ship["min_distance_km"],
                    "vessel_type": closest_ship["vessel_type"],
                }
                if closest_ship
                else None,
            },
        }

    async def get_wrapped_report(
        self,
        active_sessions: list[dict[str, Any]] | None = None,
        year: int | None = None,
        month: int | None = None,
        simulate: bool = False,
        now: datetime | None = None,
        watchlist_mmsis: set[int] | list[int] | list[str] | None = None,
    ) -> dict[str, Any]:
        """Build the Nore Wrapped report for a calendar year (or month), optionally in spoiler-free simulator mode."""
        effective_watchlist: set[int]
        if watchlist_mmsis is not None:
            effective_watchlist = {int(m) for m in watchlist_mmsis}
        else:
            ui_cfg = await self.get_ui_settings()
            effective_watchlist = set()
            for token in str(ui_cfg.get("vessel_watchlist") or "").split(","):
                tok = token.strip()
                if tok.isdigit():
                    effective_watchlist.add(int(tok))
        return await build_wrapped_report(
            conn=self.conn,
            active_sessions=active_sessions,
            year=year,
            month=month,
            simulate=simulate,
            now=now,
            watchlist_mmsis=effective_watchlist,
        )

    async def purge_all(self) -> None:
        """Delete all historical transits and concurrency peaks from SQLite."""
        async with self._write_lock:
            await self.conn.execute("DELETE FROM transits;")
            await self.conn.execute("DELETE FROM hourly_concurrency;")
            try:
                await self.conn.execute(
                    "DELETE FROM sqlite_sequence WHERE name IN ('transits');"
                )
            except Exception:  # noqa: BLE001
                pass
            await self.conn.commit()
        _LOGGER.warning("🧹 Purged all ship records from SQLite database.")

    async def create_backup(self, dest_path: str | Path) -> Path:
        """Create a consistent, self-contained SQLite backup snapshot at `dest_path`."""
        dest = Path(dest_path)
        dest.parent.mkdir(parents=True, exist_ok=True)
        async with self._write_lock:
            if self._conn is not None:
                await self._conn.commit()

            def _run_backup() -> None:
                src = sqlite3.connect(self.db_path, timeout=10.0)
                dst = sqlite3.connect(str(dest))
                try:
                    src.backup(dst)
                finally:
                    dst.close()
                    src.close()

            await asyncio.to_thread(_run_backup)
        return dest

    @staticmethod
    def validate_backup_file(file_path: str | Path) -> dict[str, Any]:
        """Verify that `file_path` is a valid, uncorrupted AIS tracker SQLite database."""
        path = Path(file_path)
        if not path.is_file() or path.stat().st_size < 100:
            raise ValueError("Uploaded file is empty or too small to be a valid SQLite database.")

        with path.open("rb") as fh:
            header = fh.read(16)
        if header != b"SQLite format 3\x00":
            raise ValueError("Uploaded file is not a valid SQLite 3 database.")

        conn = sqlite3.connect(str(path))
        try:
            check_row = conn.execute("PRAGMA quick_check;").fetchone()
            if not check_row or str(check_row[0]).lower() != "ok":
                raise ValueError("Database integrity check failed.")

            tables = {
                row[0]
                for row in conn.execute(
                    "SELECT name FROM sqlite_master WHERE type='table';"
                ).fetchall()
            }
            if not {"transits", "app_settings"}.issubset(tables):
                raise ValueError(
                    "Database does not contain the expected transits and app_settings tables."
                )

            count_row = conn.execute("SELECT COUNT(*) FROM transits;").fetchone()
            transits_count = int(count_row[0]) if count_row else 0
            return {"transits_count": transits_count, "tables": sorted(tables)}
        except sqlite3.DatabaseError as err:
            raise ValueError(f"Invalid or corrupted SQLite database: {err}") from err
        finally:
            conn.close()

    async def replace_database_file(self, backup_path: str | Path) -> None:
        """Atomically replace the active SQLite database with a validated backup file."""
        src = Path(backup_path)
        target = Path(self.db_path)
        tmp_target = Path(f"{self.db_path}.restore_tmp")

        async with self._write_lock:
            await self.close()
            try:
                shutil.copyfile(src, tmp_target)
                for suffix in ("-wal", "-shm"):
                    Path(f"{self.db_path}{suffix}").unlink(missing_ok=True)
                os.replace(tmp_target, target)
            except Exception:
                tmp_target.unlink(missing_ok=True)
                await self.connect()
                raise
            await self.connect()
        _LOGGER.info("💾 Restored SQLite database from backup (%s).", target)

    # ------------------------------------------------------------------
    # Gemini Vessel Insights Cache & Usage Tracking
    # ------------------------------------------------------------------

    async def get_vessel_insight(self, mmsi: int) -> dict[str, Any] | None:
        """Fetch a cached Gemini insight record for an MMSI, if present."""
        cursor = await self.conn.execute(
            """
            SELECT mmsi, vessel_name, imo_number, insights_json, model, created_at, updated_at
            FROM vessel_insights
            WHERE mmsi = ?;
            """,
            (int(mmsi),),
        )
        row = await cursor.fetchone()
        if not row:
            return None
        try:
            payload = json.loads(row["insights_json"])
        except (TypeError, ValueError):
            payload = {}
        return {
            "mmsi": int(row["mmsi"]),
            "vessel_name": row["vessel_name"],
            "imo_number": row["imo_number"],
            "bullets": payload.get("bullets") or [],
            "no_info": bool(payload.get("no_info", False)),
            "sources": payload.get("sources") or [],
            "model": row["model"],
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
        }

    async def save_vessel_insight(
        self,
        mmsi: int,
        vessel_name: str | None,
        imo_number: str | None,
        insights: dict[str, Any],
        model: str,
    ) -> dict[str, Any]:
        """Insert or update a cached Gemini insight record for an MMSI."""
        now_iso = datetime.now(timezone.utc).isoformat()
        stored_payload = {
            "bullets": insights.get("bullets") or [],
            "no_info": bool(insights.get("no_info", False)),
            "sources": insights.get("sources") or [],
        }
        insights_json = json.dumps(stored_payload, ensure_ascii=False)
        async with self._write_lock:
            await self.conn.execute(
                """
                INSERT INTO vessel_insights (mmsi, vessel_name, imo_number, insights_json, model, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(mmsi) DO UPDATE SET
                    vessel_name = excluded.vessel_name,
                    imo_number = excluded.imo_number,
                    insights_json = excluded.insights_json,
                    model = excluded.model,
                    updated_at = excluded.updated_at;
                """,
                (int(mmsi), vessel_name, imo_number, insights_json, model, now_iso, now_iso),
            )
            await self.conn.commit()
        return {
            "mmsi": int(mmsi),
            "vessel_name": vessel_name,
            "imo_number": imo_number,
            "bullets": stored_payload["bullets"],
            "no_info": stored_payload["no_info"],
            "sources": stored_payload["sources"],
            "model": model,
            "created_at": now_iso,
            "updated_at": now_iso,
        }

    async def delete_vessel_insight(self, mmsi: int) -> bool:
        """Delete cached Gemini insight for a single MMSI."""
        async with self._write_lock:
            cursor = await self.conn.execute(
                "DELETE FROM vessel_insights WHERE mmsi = ?;",
                (int(mmsi),),
            )
            await self.conn.commit()
            return bool(getattr(cursor, "rowcount", 0))

    async def purge_vessel_insights(self) -> int:
        """Delete all cached Gemini vessel insights."""
        async with self._write_lock:
            count_cur = await self.conn.execute("SELECT COUNT(*) FROM vessel_insights;")
            row = await count_cur.fetchone()
            deleted = int(row[0]) if row else 0
            await self.conn.execute("DELETE FROM vessel_insights;")
            await self.conn.commit()
        return deleted

    async def record_insight_usage(
        self,
        mmsi: int,
        event_type: str,
        model: str | None = None,
        prompt_tokens: int = 0,
        output_tokens: int = 0,
        total_tokens: int = 0,
        grounded: bool = False,
    ) -> None:
        """Log a Gemini insight API call or cache hit for usage tracking."""
        now_iso = datetime.now(timezone.utc).isoformat()
        async with self._write_lock:
            await self.conn.execute(
                """
                INSERT INTO vessel_insight_usage (
                    timestamp, mmsi, event_type, model,
                    prompt_tokens, output_tokens, total_tokens, grounded
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?);
                """,
                (
                    now_iso,
                    int(mmsi),
                    str(event_type),
                    model,
                    max(0, int(prompt_tokens or 0)),
                    max(0, int(output_tokens or 0)),
                    max(0, int(total_tokens or 0)),
                    1 if grounded else 0,
                ),
            )
            await self.conn.commit()

    async def get_insight_usage_stats(self) -> dict[str, Any]:
        """Return aggregated Gemini insight lookup, cache hit, and token usage statistics."""
        now_utc = datetime.now(timezone.utc)
        today_start = now_utc.replace(hour=0, minute=0, second=0, microsecond=0).isoformat()
        thirty_days_ago = (now_utc - timedelta(days=30)).isoformat()

        cached_cur = await self.conn.execute("SELECT COUNT(*) FROM vessel_insights;")
        cached_row = await cached_cur.fetchone()
        cached_vessels = int(cached_row[0]) if cached_row else 0

        cur = await self.conn.execute(
            """
            SELECT
                SUM(CASE WHEN event_type = 'api_call' AND timestamp >= ? THEN 1 ELSE 0 END) AS lookups_today,
                SUM(CASE WHEN event_type = 'api_call' AND timestamp >= ? THEN 1 ELSE 0 END) AS lookups_30d,
                SUM(CASE WHEN event_type = 'api_call' THEN 1 ELSE 0 END) AS lookups_total,
                SUM(CASE WHEN event_type = 'cache_hit' THEN 1 ELSE 0 END) AS cache_hits_total,
                SUM(CASE WHEN event_type = 'api_call' THEN prompt_tokens ELSE 0 END) AS prompt_tokens_total,
                SUM(CASE WHEN event_type = 'api_call' THEN output_tokens ELSE 0 END) AS output_tokens_total,
                SUM(CASE WHEN event_type = 'api_call' THEN total_tokens ELSE 0 END) AS total_tokens_total,
                SUM(CASE WHEN event_type = 'api_call' AND grounded = 1 THEN 1 ELSE 0 END) AS grounded_calls_total
            FROM vessel_insight_usage;
            """,
            (today_start, thirty_days_ago),
        )
        row = await cur.fetchone()

        lookups_today = int((row["lookups_today"] if row else 0) or 0)
        lookups_30d = int((row["lookups_30d"] if row else 0) or 0)
        lookups_total = int((row["lookups_total"] if row else 0) or 0)
        cache_hits_total = int((row["cache_hits_total"] if row else 0) or 0)
        prompt_tokens_total = int((row["prompt_tokens_total"] if row else 0) or 0)
        output_tokens_total = int((row["output_tokens_total"] if row else 0) or 0)
        total_tokens_total = int((row["total_tokens_total"] if row else 0) or 0)
        grounded_calls_total = int((row["grounded_calls_total"] if row else 0) or 0)

        # Ballpark paid-tier token cost estimate using Gemini 2.5 Flash standard rates
        # ($0.30 / 1M input tokens, $2.50 / 1M output tokens). Free tier is $0.
        est_token_cost = (prompt_tokens_total / 1_000_000.0) * 0.30 + (
            output_tokens_total / 1_000_000.0
        ) * 2.50

        return {
            "cached_vessels": cached_vessels,
            "lookups_today": lookups_today,
            "lookups_30d": lookups_30d,
            "lookups_total": lookups_total,
            "cache_hits_total": cache_hits_total,
            "prompt_tokens_total": prompt_tokens_total,
            "output_tokens_total": output_tokens_total,
            "total_tokens_total": total_tokens_total,
            "grounded_calls_total": grounded_calls_total,
            "estimated_cost_usd": round(est_token_cost, 4),
        }

    async def reset_insight_usage_stats(self) -> None:
        """Clear Gemini insight usage telemetry counters (preserves cached insights)."""
        async with self._write_lock:
            await self.conn.execute("DELETE FROM vessel_insight_usage;")
            await self.conn.commit()



