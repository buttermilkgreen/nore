"""Read-only MCP (Model Context Protocol) server and agent query layer for Nore."""
from __future__ import annotations

import asyncio
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
import sqlite3
from typing import Any, Iterator

from .ais_constants import get_flag_for_mmsi, normalize_vessel_type

try:
    from mcp.server.mcpserver import MCPServer
    from mcp.server.transport_security import TransportSecuritySettings

    _HAS_MCP = True
except ImportError:  # pragma: no cover - fallback when mcp SDK is not installed
    MCPServer = None  # type: ignore[assignment,misc]
    TransportSecuritySettings = None  # type: ignore[assignment,misc]
    _HAS_MCP = False


def has_mcp_sdk() -> bool:
    """Return True if the official Python MCP SDK is available."""
    return _HAS_MCP


def _normalize_iso_bound(value: str, is_end: bool = False) -> str:
    """Parse an ISO 8601 date or datetime string into a UTC '%Y-%m-%dT%H:%M:%SZ' string."""
    raw = str(value or "").strip()
    if not raw:
        raise ValueError("Date/datetime parameter must not be empty.")

    # Date-only YYYY-MM-DD -> expand to start or end of UTC day
    if len(raw) == 10 and raw[4] == "-" and raw[7] == "-":
        dt = datetime.strptime(raw, "%Y-%m-%d").replace(tzinfo=timezone.utc)
        if is_end:
            dt = dt.replace(hour=23, minute=59, second=59)
        return dt.strftime("%Y-%m-%dT%H:%M:%SZ")

    normalized = raw[:-1] + "+00:00" if raw.endswith("Z") else raw
    dt = datetime.fromisoformat(normalized)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    else:
        dt = dt.astimezone(timezone.utc)
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


@contextmanager
def _open_readonly_db(db_path: str | Path) -> Iterator[sqlite3.Connection]:
    """Open a strict read-only SQLite connection using URI mode=ro."""
    resolved = Path(db_path).resolve()
    if not resolved.is_file():
        raise FileNotFoundError(f"Database file not found: {resolved}")

    uri = f"{resolved.as_uri()}?mode=ro"
    conn = sqlite3.connect(uri, uri=True, timeout=5.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("PRAGMA query_only = ON;")
        conn.execute("PRAGMA busy_timeout = 3000;")
        yield conn
    finally:
        conn.close()


def _format_transit_row(row: sqlite3.Row) -> dict[str, Any]:
    """Format a transits table row into a clean dictionary with explicit units."""
    mmsi = int(row["mmsi"])
    return {
        "id": int(row["id"]),
        "mmsi": mmsi,
        "vessel_name": row["vessel_name"] or f"MMSI {mmsi}",
        "vessel_type": normalize_vessel_type(row["vessel_type"]),
        "vessel_class": row["vessel_class"],
        "flag": get_flag_for_mmsi(mmsi),
        "call_sign": row["call_sign"],
        "imo_number": row["imo_number"],
        "ship_length_m": row["ship_length"],
        "ship_width_m": row["ship_width"],
        "draught_m": row["draught"],
        "destination": row["destination"],
        "start_time_utc": row["start_time"],
        "end_time_utc": row["end_time"],
        "duration_seconds": int(row["duration_seconds"] or 0),
        "max_sog_knots": round(float(row["max_sog_knots"]), 2) if row["max_sog_knots"] is not None else None,
        "avg_sog_knots": round(float(row["avg_sog_knots"]), 2) if row["avg_sog_knots"] is not None else None,
        "min_distance_km": round(float(row["min_distance_km"]), 3) if row["min_distance_km"] is not None else None,
        "distance_travelled_km": (
            round(float(row["distance_travelled_km"]), 3)
            if row["distance_travelled_km"] is not None
            else None
        ),
        "was_moored": bool(row["was_moored"]),
        "is_active": bool(row["is_active"]),
    }


def query_transits_sync(
    db_path: str | Path,
    start_date: str,
    end_date: str,
    limit: int = 100,
) -> dict[str, Any]:
    """Return vessel transits overlapping an ISO 8601 date/datetime window."""
    start_iso = _normalize_iso_bound(start_date, is_end=False)
    end_iso = _normalize_iso_bound(end_date, is_end=True)
    safe_limit = max(1, min(500, int(limit)))

    with _open_readonly_db(db_path) as conn:
        rows = conn.execute(
            """
            SELECT id, mmsi, vessel_name, vessel_type, vessel_class, call_sign, imo_number,
                   ship_length, ship_width, draught, destination, start_time, end_time,
                   duration_seconds, max_sog_knots, avg_sog_knots, min_distance_km,
                   distance_travelled_km, was_moored, is_active
            FROM transits
            WHERE end_time >= ? AND start_time <= ?
            ORDER BY end_time DESC
            LIMIT ?
            """,
            (start_iso, end_iso, safe_limit),
        ).fetchall()

    transits = [_format_transit_row(row) for row in rows]
    return {
        "start_utc": start_iso,
        "end_utc": end_iso,
        "limit": safe_limit,
        "count": len(transits),
        "transits": transits,
    }


def query_period_summary_sync(
    db_path: str | Path,
    start_date: str,
    end_date: str,
    top_n: int = 3,
) -> dict[str, Any]:
    """Return transit counts and top N fastest, longest, widest, and closest vessels."""
    start_iso = _normalize_iso_bound(start_date, is_end=False)
    end_iso = _normalize_iso_bound(end_date, is_end=True)
    safe_top_n = max(1, min(25, int(top_n)))

    with _open_readonly_db(db_path) as conn:
        counts_row = conn.execute(
            """
            SELECT COUNT(*) AS total_transits,
                   COUNT(DISTINCT mmsi) AS unique_vessels
            FROM transits
            WHERE end_time >= ? AND start_time <= ?
            """,
            (start_iso, end_iso),
        ).fetchone()

        leaderboard_specs = (
            ("fastest", "max_sog_knots", "max_sog_knots DESC", "knots"),
            ("longest", "ship_length", "ship_length DESC", "metres"),
            ("widest", "ship_width", "ship_width DESC", "metres"),
            ("closest", "min_distance_km", "min_distance_km ASC", "km"),
        )
        rankings: dict[str, list[dict[str, Any]]] = {}

        for key, column, order_clause, unit in leaderboard_specs:
            rows = conn.execute(
                f"""
                SELECT mmsi, vessel_name, vessel_type, call_sign, imo_number,
                       ship_length, ship_width, max_sog_knots, min_distance_km,
                       start_time, end_time, {column} AS metric_value
                FROM transits
                WHERE end_time >= ? AND start_time <= ?
                  AND {column} IS NOT NULL AND {column} > 0
                ORDER BY {order_clause}
                LIMIT ?
                """,
                (start_iso, end_iso, safe_top_n),
            ).fetchall()

            entries: list[dict[str, Any]] = []
            for r in rows:
                mmsi = int(r["mmsi"])
                raw_val = r["metric_value"]
                metric_val = round(float(raw_val), 3) if isinstance(raw_val, float) else raw_val
                entries.append(
                    {
                        "mmsi": mmsi,
                        "vessel_name": r["vessel_name"] or f"MMSI {mmsi}",
                        "vessel_type": normalize_vessel_type(r["vessel_type"]),
                        "flag": get_flag_for_mmsi(mmsi),
                        "value": metric_val,
                        "unit": unit,
                        "end_time_utc": r["end_time"],
                    }
                )
            rankings[key] = entries

    return {
        "start_utc": start_iso,
        "end_utc": end_iso,
        "total_transits": int(counts_row["total_transits"] or 0) if counts_row else 0,
        "unique_vessels": int(counts_row["unique_vessels"] or 0) if counts_row else 0,
        "top_n": safe_top_n,
        "top_fastest_knots": rankings["fastest"],
        "top_longest_m": rankings["longest"],
        "top_widest_m": rankings["widest"],
        "top_closest_km": rankings["closest"],
    }


def query_search_vessel_sync(
    db_path: str | Path,
    query: str,
    limit: int = 20,
) -> dict[str, Any]:
    """Search vessel history and recent transits by vessel name, MMSI, or call sign."""
    cleaned = str(query or "").strip()
    safe_limit = max(1, min(100, int(limit)))
    if not cleaned:
        return {"query": "", "vessel_count": 0, "transit_count": 0, "vessels": [], "recent_transits": []}

    pattern = f"%{cleaned.upper()}%"

    with _open_readonly_db(db_path) as conn:
        vessel_rows = conn.execute(
            """
            SELECT mmsi,
                   MAX(COALESCE(vessel_name, '')) AS vessel_name,
                   MAX(COALESCE(vessel_type, '')) AS vessel_type,
                   MAX(COALESCE(call_sign, '')) AS call_sign,
                   MAX(COALESCE(imo_number, '')) AS imo_number,
                   MAX(ship_length) AS ship_length,
                   MAX(ship_width) AS ship_width,
                   COUNT(*) AS transit_count,
                   MIN(start_time) AS first_seen_utc,
                   MAX(end_time) AS last_seen_utc
            FROM transits
            WHERE CAST(mmsi AS TEXT) LIKE ?
               OR UPPER(COALESCE(vessel_name, '')) LIKE ?
               OR UPPER(COALESCE(call_sign, '')) LIKE ?
            GROUP BY mmsi
            ORDER BY last_seen_utc DESC
            LIMIT ?
            """,
            (pattern, pattern, pattern, safe_limit),
        ).fetchall()

        transit_rows = conn.execute(
            """
            SELECT id, mmsi, vessel_name, vessel_type, vessel_class, call_sign, imo_number,
                   ship_length, ship_width, draught, destination, start_time, end_time,
                   duration_seconds, max_sog_knots, avg_sog_knots, min_distance_km,
                   distance_travelled_km, was_moored, is_active
            FROM transits
            WHERE CAST(mmsi AS TEXT) LIKE ?
               OR UPPER(COALESCE(vessel_name, '')) LIKE ?
               OR UPPER(COALESCE(call_sign, '')) LIKE ?
            ORDER BY end_time DESC
            LIMIT ?
            """,
            (pattern, pattern, pattern, safe_limit),
        ).fetchall()

    vessels = []
    for r in vessel_rows:
        mmsi = int(r["mmsi"])
        vessels.append(
            {
                "mmsi": mmsi,
                "vessel_name": r["vessel_name"] or f"MMSI {mmsi}",
                "vessel_type": normalize_vessel_type(r["vessel_type"] or None),
                "flag": get_flag_for_mmsi(mmsi),
                "call_sign": r["call_sign"] or None,
                "imo_number": r["imo_number"] or None,
                "ship_length_m": r["ship_length"],
                "ship_width_m": r["ship_width"],
                "transit_count": int(r["transit_count"] or 0),
                "first_seen_utc": r["first_seen_utc"],
                "last_seen_utc": r["last_seen_utc"],
            }
        )

    transits = [_format_transit_row(r) for r in transit_rows]
    return {
        "query": cleaned,
        "vessel_count": len(vessels),
        "transit_count": len(transits),
        "vessels": vessels,
        "recent_transits": transits,
    }


def query_recent_activity_sync(
    db_path: str | Path,
    hours: int = 24,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Return a concise digest of vessels seen in the last N hours."""
    safe_hours = max(1, min(720, int(hours)))
    ref = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    since_iso = (ref - timedelta(hours=safe_hours)).strftime("%Y-%m-%dT%H:%M:%SZ")
    now_iso = ref.strftime("%Y-%m-%dT%H:%M:%SZ")

    with _open_readonly_db(db_path) as conn:
        counts_row = conn.execute(
            """
            SELECT COUNT(*) AS total_transits,
                   COUNT(DISTINCT mmsi) AS unique_vessels,
                   SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) AS active_transits
            FROM transits
            WHERE end_time >= ?
            """,
            (since_iso,),
        ).fetchone()

        type_rows = conn.execute(
            """
            SELECT COALESCE(NULLIF(TRIM(vessel_type), ''), 'Unknown') AS vtype,
                   COUNT(*) AS transit_count,
                   COUNT(DISTINCT mmsi) AS vessel_count
            FROM transits
            WHERE end_time >= ?
            GROUP BY vtype
            ORDER BY transit_count DESC
            LIMIT 10
            """,
            (since_iso,),
        ).fetchall()

        recent_rows = conn.execute(
            """
            SELECT id, mmsi, vessel_name, vessel_type, vessel_class, call_sign, imo_number,
                   ship_length, ship_width, draught, destination, start_time, end_time,
                   duration_seconds, max_sog_knots, avg_sog_knots, min_distance_km,
                   distance_travelled_km, was_moored, is_active
            FROM transits
            WHERE end_time >= ?
            ORDER BY end_time DESC
            LIMIT 50
            """,
            (since_iso,),
        ).fetchall()

    return {
        "hours": safe_hours,
        "since_utc": since_iso,
        "as_of_utc": now_iso,
        "total_transits": int(counts_row["total_transits"] or 0) if counts_row else 0,
        "unique_vessels": int(counts_row["unique_vessels"] or 0) if counts_row else 0,
        "active_transits": int(counts_row["active_transits"] or 0) if counts_row else 0,
        "by_vessel_type": [
            {
                "vessel_type": normalize_vessel_type(r["vtype"]),
                "transit_count": int(r["transit_count"] or 0),
                "vessel_count": int(r["vessel_count"] or 0),
            }
            for r in type_rows
        ],
        "recent_transits": [_format_transit_row(r) for r in recent_rows],
    }


def create_mcp_server(db_path: str | Path) -> Any:
    """Create and configure the read-only MCPServer for Nore."""
    if not _HAS_MCP or MCPServer is None:
        return None

    mcp = MCPServer("Nore")

    @mcp.tool()
    async def get_transits(start_date: str, end_date: str, limit: int = 100) -> dict[str, Any]:
        """Return vessel transits overlapping an ISO 8601 date/datetime window.

        Args:
            start_date: Window start in ISO 8601 format (e.g. '2026-12-01' or '2026-12-01T00:00:00Z').
            end_date: Window end in ISO 8601 format (e.g. '2026-12-05' or '2026-12-05T23:59:59Z').
            limit: Maximum number of transits to return (1-500, default 100).

        Returns:
            Dictionary with UTC bounds and transits including speeds (knots), dimensions (metres),
            closest point of approach distance (km), and duration (seconds).
        """
        return await asyncio.to_thread(query_transits_sync, db_path, start_date, end_date, limit)

    @mcp.tool()
    async def get_period_summary(start_date: str, end_date: str, top_n: int = 3) -> dict[str, Any]:
        """Return transit counts and top N fastest, longest, widest, and closest vessels.

        Excludes null/zero values where AIS sensors did not report dimensions, speed, or distance.

        Args:
            start_date: Window start in ISO 8601 format (e.g. '2026-12-01').
            end_date: Window end in ISO 8601 format (e.g. '2026-12-05').
            top_n: Number of top vessels per category (1-25, default 3).

        Returns:
            Dictionary with total_transits, unique_vessels, and top N leaderboards with explicit units
            (knots for speed, metres for length/width, km for closest approach).
        """
        return await asyncio.to_thread(query_period_summary_sync, db_path, start_date, end_date, top_n)

    @mcp.tool()
    async def search_vessel(query: str, limit: int = 20) -> dict[str, Any]:
        """Search vessel history and recent transits by vessel name, MMSI, or call sign.

        Args:
            query: Case-insensitive partial or full vessel name, MMSI number, or radio call sign.
            limit: Maximum number of matching vessels and recent transits to return (1-100, default 20).

        Returns:
            Dictionary with matched vessel summaries (lengths/widths in metres, transit counts)
            and their most recent transits.
        """
        return await asyncio.to_thread(query_search_vessel_sync, db_path, query, limit)

    @mcp.tool()
    async def get_recent_activity(hours: int = 24) -> dict[str, Any]:
        """Return a concise digest of vessels seen in the last N hours for daily briefings.

        Args:
            hours: Lookback window in hours (1-720, default 24).

        Returns:
            Dictionary with transit/vessel counts, active transit count, vessel type breakdown,
            and up to 50 recent transits with explicit units (knots, metres, km).
        """
        return await asyncio.to_thread(query_recent_activity_sync, db_path, hours)

    return mcp


def create_mcp_http_app(mcp_server: Any) -> Any:
    """Build the stateless Streamable HTTP ASGI app for mounting at /mcp.

    DNS rebinding protection is disabled because /mcp is already gated by
    Bearer token authentication and is commonly accessed through reverse
    proxies or Cloudflare Tunnels with custom hostnames.
    """
    if mcp_server is None:
        return None

    transport_security = (
        TransportSecuritySettings(enable_dns_rebinding_protection=False)
        if TransportSecuritySettings is not None
        else None
    )
    return mcp_server.streamable_http_app(
        streamable_http_path="/",
        json_response=True,
        stateless_http=True,
        transport_security=transport_security,
    )
