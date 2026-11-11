"""Shipsy Wrapped — Year (and Month) in Review analytics, awards, facts, and quiz generator."""
from __future__ import annotations

import calendar
from datetime import date, datetime, timedelta, timezone
import random
from typing import Any

from .ais_constants import get_flag_for_mmsi

# Fallback fleet used only when the database has fewer than 6 unique vessels
# (e.g. a brand-new installation running Simulator Wrapped before seeding)
_FALLBACK_SHIPS: list[dict[str, Any]] = [
    {
        "mmsi": 235055512,
        "vessel_name": "SVITZER HAWK",
        "vessel_type": "Tug",
        "vessel_class": "Class A",
        "imo_number": "9429194",
        "ship_length": 32,
        "ship_width": 11,
        "draught": 4.8,
        "destination": "AVONMOUTH",
    },
    {
        "mmsi": 353136000,
        "vessel_name": "EVER GIVEN",
        "vessel_type": "Cargo",
        "vessel_class": "Class A",
        "imo_number": "9811000",
        "ship_length": 399,
        "ship_width": 59,
        "draught": 16.0,
        "destination": "ROTTERDAM",
    },
    {
        "mmsi": 235092451,
        "vessel_name": "CELTIC PRIDE",
        "vessel_type": "High speed craft",
        "vessel_class": "Class A",
        "imo_number": "9514220",
        "ship_length": 42,
        "ship_width": 10,
        "draught": 2.2,
        "destination": "CARDIFF",
    },
    {
        "mmsi": 538009123,
        "vessel_name": "PACIFIC VOYAGER",
        "vessel_type": "Tanker",
        "vessel_class": "Class A",
        "imo_number": "9741102",
        "ship_length": 248,
        "ship_width": 42,
        "draught": 14.5,
        "destination": "MILFORD HAVEN",
    },
    {
        "mmsi": 232004811,
        "vessel_name": "BRISTOL PILOT",
        "vessel_type": "Pilot Vessel",
        "vessel_class": "Class A",
        "imo_number": "9112204",
        "ship_length": 16,
        "ship_width": 5,
        "draught": 1.7,
        "destination": "PORTISHEAD",
    },
    {
        "mmsi": 244810992,
        "vessel_name": "NORTH SEA GIANT",
        "vessel_type": "Dredger",
        "vessel_class": "Class A",
        "imo_number": "9620011",
        "ship_length": 145,
        "ship_width": 26,
        "draught": 8.0,
        "destination": "ANTWERP",
    },
    {
        "mmsi": 311000842,
        "vessel_name": "QUEEN MARY 2",
        "vessel_type": "Passenger",
        "vessel_class": "Class A",
        "imo_number": "9241061",
        "ship_length": 345,
        "ship_width": 41,
        "draught": 10.3,
        "destination": "SOUTHAMPTON",
    },
    {
        "mmsi": 576001290,
        "vessel_name": "CORAL TRADER",
        "vessel_type": "Cargo",
        "vessel_class": "Class A",
        "imo_number": "9381190",
        "ship_length": 182,
        "ship_width": 30,
        "draught": 9.8,
        "destination": "LISBON",
    },
]


def _safe_date(year: int, month: int, day: int) -> date:
    """Create a valid calendar date clamping day to the month's max days."""
    m = max(1, min(12, int(month)))
    max_d = calendar.monthrange(year, m)[1]
    d = max(1, min(max_d, int(day)))
    return date(year, m, d)


def check_wrapped_availability(
    ui_settings: dict[str, Any], now: datetime | None = None
) -> dict[str, Any]:
    """Determine if Shipsy Wrapped is currently within its active display window."""
    ref = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    today = ref.date()

    enabled = bool(ui_settings.get("wrapped_enabled", True))
    start_month = max(1, min(12, int(ui_settings.get("wrapped_start_month", 12))))
    start_day = max(1, min(31, int(ui_settings.get("wrapped_start_day", 20))))
    duration_days = max(1, min(90, int(ui_settings.get("wrapped_duration_days", 14))))

    # Check both current year's window and previous year's spillover window (e.g. Dec 20 -> Jan 3)
    start_curr = _safe_date(today.year, start_month, start_day)
    end_curr = start_curr + timedelta(days=duration_days)

    start_prev = _safe_date(today.year - 1, start_month, start_day)
    end_prev = start_prev + timedelta(days=duration_days)

    is_available = False
    target_year = today.year
    active_start = start_curr
    active_end = end_curr

    if enabled:
        if start_curr <= today < end_curr:
            is_available = True
            target_year = today.year
            active_start = start_curr
            active_end = end_curr
        elif start_prev <= today < end_prev:
            is_available = True
            target_year = today.year - 1
            active_start = start_prev
            active_end = end_prev

    return {
        "available": is_available,
        "enabled": enabled,
        "year": target_year,
        "start_month": start_month,
        "start_day": start_day,
        "duration_days": duration_days,
        "window_start": active_start.isoformat(),
        "window_end": (active_end - timedelta(days=1)).isoformat(),
    }


def _length_object_comparison(length_m: int) -> str:
    """Return a playful real-world object comparison for a single ship's length."""
    if length_m <= 18:
        buses = max(1, round(length_m / 11.2, 1))
        return f"🚌 ~{buses:g} London Bus{'es' if buses != 1 else ''} ({length_m}m)"
    if length_m <= 42:
        whales = max(1, round(length_m / 25.0, 1))
        return f"🐋 ~{whales:g} Blue Whale{'s' if whales != 1 else ''} ({length_m}m)"
    if length_m <= 85:
        jets = max(1, round(length_m / 71.0, 1))
        return f"✈️ ~{jets:g} Jumbo Jet{'s' if jets != 1 else ''} ({length_m}m)"
    if length_m <= 165:
        pitches = max(1, round(length_m / 105.0, 1))
        return f"⚽ ~{pitches:g} Football Pitch{'es' if pitches != 1 else ''} ({length_m}m)"
    if length_m <= 260:
        statues = max(2, round(length_m / 93.0, 1))
        return f"🗽 ~{statues:g} Statues of Liberty ({length_m}m)"
    towers = max(1, round(length_m / 330.0, 1))
    return f"🗼 ~{towers:g} Eiffel Tower{'s' if towers != 1 else ''} ({length_m}m)"


def _format_ship_card(v: dict[str, Any]) -> dict[str, Any]:
    """Normalize a vessel dictionary for frontend Wrapped cards and quiz thumbnails."""
    mmsi = int(v["mmsi"])
    flag_info = get_flag_for_mmsi(mmsi)
    return {
        "mmsi": mmsi,
        "vessel_name": v.get("vessel_name") or "Unknown Vessel",
        "vessel_type": v.get("vessel_type") or "Unknown",
        "vessel_class": v.get("vessel_class") or "Class A",
        "imo_number": v.get("imo_number"),
        "call_sign": v.get("call_sign"),
        "ship_length": int(v.get("ship_length") or 0),
        "destination": v.get("destination"),
        "transit_count": int(v.get("transit_count") or 1),
        "night_transits": int(v.get("night_transits") or 0),
        "duration_seconds": int(v.get("duration_seconds") or 0),
        "moored_duration_seconds": int(v.get("moored_duration_seconds") or 0),
        "max_sog_knots": round(float(v.get("max_sog_knots") or 0.0), 1),
        "min_underway_sog_knots": round(
            float(v.get("min_underway_sog_knots") or v.get("max_sog_knots") or 0.0), 1
        ),
        "min_distance_km": (
            round(float(v["min_distance_km"]), 2)
            if v.get("min_distance_km") is not None
            else None
        ),
        "start_time": v.get("start_time") or "",
        "end_time": v.get("end_time") or "",
        "photo_url": f"/api/photos/{mmsi}/1",
        "flag_country": flag_info.get("country", "Unknown"),
        "flag_emoji": flag_info.get("flag", "🏴"),
        "flag_iso": flag_info.get("iso", ""),
    }


async def build_wrapped_report(
    conn: Any,
    active_sessions: list[dict[str, Any]] | None = None,
    year: int | None = None,
    month: int | None = None,
    simulate: bool = False,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Compile the Shipsy Wrapped report for a calendar year (or month) with awards, facts, and quiz pool."""
    now_utc = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    target_year = int(year) if year is not None else now_utc.year

    if month is not None and 1 <= int(month) <= 12:
        m_int = int(month)
        prefix = f"{target_year:04d}-{m_int:02d}-"
        period_type = "month"
        period_label = f"{calendar.month_name[m_int]} {target_year}"
    else:
        prefix = f"{target_year:04d}-"
        period_type = "year"
        period_label = str(target_year)

    cur = await conn.execute(
        """
        SELECT
            id, mmsi, vessel_name, vessel_type, vessel_class,
            call_sign, imo_number, ship_length, destination,
            start_time, end_time, duration_seconds,
            max_sog_knots, min_distance_km, was_moored,
            moored_duration_seconds
        FROM transits
        WHERE start_time LIKE ? OR end_time LIKE ?
        ORDER BY start_time ASC
        """,
        (f"{prefix}%", f"{prefix}%"),
    )
    rows = [dict(r) for r in await cur.fetchall()]

    # If in simulate mode (or if current period has no rows yet), pull all DB rows so real ships & photos are used
    if simulate and len(rows) < 10:
        all_cur = await conn.execute(
            """
            SELECT
                id, mmsi, vessel_name, vessel_type, vessel_class,
                call_sign, imo_number, ship_length, destination,
                start_time, end_time, duration_seconds,
                max_sog_knots, min_distance_km, was_moored,
                moored_duration_seconds
            FROM transits
            ORDER BY start_time ASC
            """
        )
        rows = [dict(r) for r in await all_cur.fetchall()]

    # Also include active sessions if they belong to the window (or if rows are empty)
    for active in active_sessions or []:
        first_seen = str(active.get("first_seen") or now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"))
        last_seen = str(active.get("last_seen") or first_seen)
        if first_seen.startswith(prefix) or last_seen.startswith(prefix) or not rows:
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
                    "destination": active.get("destination"),
                    "start_time": first_seen,
                    "end_time": last_seen,
                    "duration_seconds": int(active.get("duration_seconds") or 0),
                    "max_sog_knots": float(
                        active.get("max_sog_knots")
                        if active.get("max_sog_knots") is not None
                        else (active.get("sog") or 0.0)
                    ),
                    "min_distance_km": float(
                        active.get("min_distance_km")
                        if active.get("min_distance_km") is not None
                        else 1.5
                    ),
                    "was_moored": 1 if active.get("was_moored") else 0,
                    "moored_duration_seconds": int(active.get("moored_seconds") or 0),
                }
            )

    # Aggregate unique vessels from rows
    by_mmsi: dict[int, dict[str, Any]] = {}
    intervals: list[tuple[datetime, datetime]] = []
    day_counts: dict[str, int] = {}
    dow_counts: dict[int, int] = {}
    hour_counts: dict[int, int] = {}
    destination_counts: dict[str, int] = {}
    total_length_all_transits_m = 0

    for r in rows:
        mmsi = int(r["mmsi"])
        raw_name = r.get("vessel_name")
        name = (
            str(raw_name).strip()
            if raw_name not in (None, "", "Unknown", "Unknown Vessel", "Unknown Ship Name")
            else "Unknown Vessel"
        )
        vtype = r.get("vessel_type")
        if vtype in (None, "", "Unknown"):
            vtype = "Unknown"
        length = int(r["ship_length"]) if r.get("ship_length") is not None else 0
        sog = float(r["max_sog_knots"]) if r.get("max_sog_knots") is not None else 0.0
        cpa = float(r["min_distance_km"]) if r.get("min_distance_km") is not None else None
        dur = max(0, int(r.get("duration_seconds") or 0))
        moored_dur = max(0, int(r.get("moored_duration_seconds") or 0))
        was_moored = bool(r.get("was_moored"))
        dest_raw = str(r.get("destination") or "").strip().upper()

        if dest_raw and dest_raw not in ("UNKNOWN", "NOT BROADCAST", "NONE", "N/A", "TBA", "FOR ORDERS"):
            destination_counts[dest_raw] = destination_counts.get(dest_raw, 0) + 1

        is_night = False
        st_str = str(r.get("start_time") or "")
        et_str = str(r.get("end_time") or st_str)
        try:
            st_dt = datetime.fromisoformat(st_str.replace("Z", "+00:00"))
            et_dt = datetime.fromisoformat(et_str.replace("Z", "+00:00"))
            if et_dt >= st_dt:
                intervals.append((st_dt, et_dt))
            day_key = st_dt.strftime("%Y-%m-%d")
            day_counts[day_key] = day_counts.get(day_key, 0) + 1
            dow_counts[st_dt.weekday()] = dow_counts.get(st_dt.weekday(), 0) + 1
            hour_counts[st_dt.hour] = hour_counts.get(st_dt.hour, 0) + 1
            if 0 <= st_dt.hour < 5:
                is_night = True
        except Exception:
            pass

        if mmsi not in by_mmsi:
            by_mmsi[mmsi] = {
                "mmsi": mmsi,
                "vessel_name": name,
                "vessel_type": vtype,
                "vessel_class": r.get("vessel_class") or "Class A",
                "call_sign": r.get("call_sign"),
                "imo_number": r.get("imo_number"),
                "ship_length": length,
                "destination": dest_raw or None,
                "start_time": st_str,
                "end_time": et_str,
                "duration_seconds": dur,
                "moored_duration_seconds": moored_dur,
                "was_moored": was_moored,
                "max_sog_knots": sog,
                "min_underway_sog_knots": sog if (not was_moored and sog >= 0.5) else None,
                "min_distance_km": cpa,
                "transit_count": 1,
                "night_transits": 1 if is_night else 0,
            }
        else:
            entry = by_mmsi[mmsi]
            entry["transit_count"] += 1
            if is_night:
                entry["night_transits"] += 1
            if name != "Unknown Vessel" and entry["vessel_name"] == "Unknown Vessel":
                entry["vessel_name"] = name
            if vtype != "Unknown" and entry["vessel_type"] == "Unknown":
                entry["vessel_type"] = vtype
            if dest_raw and not entry.get("destination"):
                entry["destination"] = dest_raw
            if length > int(entry.get("ship_length") or 0):
                entry["ship_length"] = length
            entry["duration_seconds"] += dur
            entry["moored_duration_seconds"] += moored_dur
            if was_moored:
                entry["was_moored"] = True
            if sog > float(entry.get("max_sog_knots") or 0.0):
                entry["max_sog_knots"] = sog
            if not was_moored and sog >= 0.5:
                prev_min = entry.get("min_underway_sog_knots")
                if prev_min is None or sog < prev_min:
                    entry["min_underway_sog_knots"] = sog
            if cpa is not None and cpa > 0:
                if entry.get("min_distance_km") is None or cpa < entry["min_distance_km"]:
                    entry["min_distance_km"] = cpa
            if et_str > str(entry.get("end_time") or ""):
                entry["end_time"] = et_str

    # Backfill total bow-to-stern length using resolved vessel length per MMSI
    for r in rows:
        mmsi = int(r["mmsi"])
        v_len = int(r.get("ship_length") or by_mmsi.get(mmsi, {}).get("ship_length") or 0)
        total_length_all_transits_m += v_len

    # Peak concurrency query
    peak_cur = await conn.execute(
        """
        SELECT hour_start, max_concurrent, peak_timestamp
        FROM hourly_concurrency
        WHERE hour_start LIKE ?
        ORDER BY max_concurrent DESC, peak_timestamp DESC
        LIMIT 1
        """,
        (f"{prefix}%",),
    )
    peak_row = await peak_cur.fetchone()
    peak_concurrent = int(peak_row["max_concurrent"]) if peak_row else (1 if rows else 0)
    peak_concurrent_ts = str(peak_row["peak_timestamp"]) if peak_row else None

    # =========================================================================
    # SIMULATOR SPOILER-FREE MODE:
    # Pulls real ships & photos from the DB, pads if < 6 ships, and shuffles
    # stats, winners, and numbers so production results remain a total surprise!
    # =========================================================================
    if simulate:
        rng = random.Random()
        vessel_pool = [
            v for v in by_mmsi.values() if v.get("vessel_name") != "Unknown Vessel"
        ]
        existing_mmsis = {int(v["mmsi"]) for v in vessel_pool}
        for fb in _FALLBACK_SHIPS:
            if len(vessel_pool) >= 8:
                break
            if int(fb["mmsi"]) not in existing_mmsis:
                vessel_pool.append(dict(fb))
                existing_mmsis.add(int(fb["mmsi"]))

        rng.shuffle(vessel_pool)

        sim_vessels: list[dict[str, Any]] = []
        sim_destinations = ["ROTTERDAM", "AVONMOUTH", "ANTWERP", "SOUTHAMPTON", "CARDIFF", "SINGAPORE", "HAMBURG"]
        for idx, base_v in enumerate(vessel_pool):
            v_copy = dict(base_v)
            v_copy["transit_count"] = rng.randint(4, 95)
            v_copy["night_transits"] = rng.randint(1, max(2, v_copy["transit_count"] // 3))
            v_copy["duration_seconds"] = v_copy["transit_count"] * rng.randint(1200, 4200)
            v_copy["moored_duration_seconds"] = (
                rng.randint(7200, 195000) if idx % 2 == 0 else 0
            )
            v_copy["was_moored"] = v_copy["moored_duration_seconds"] > 0
            v_copy["max_sog_knots"] = round(rng.uniform(8.5, 29.5), 1)
            v_copy["min_underway_sog_knots"] = round(rng.uniform(1.8, 6.4), 1)
            v_copy["min_distance_km"] = round(rng.uniform(0.18, 4.20), 2)
            if not v_copy.get("ship_length") or int(v_copy["ship_length"]) <= 0:
                v_copy["ship_length"] = rng.choice([18, 32, 85, 140, 225, 330])
            if not v_copy.get("ship_width") or int(v_copy["ship_width"]) <= 0:
                v_len = int(v_copy["ship_length"])
                v_copy["ship_width"] = max(4, int(v_len / rng.uniform(4.8, 6.8)))
            if not v_copy.get("draught") or float(v_copy["draught"]) <= 0.0:
                v_len = int(v_copy["ship_length"])
                v_copy["draught"] = round(min(16.5, max(1.5, (v_len / 22.0) * rng.uniform(0.85, 1.15))), 1)
            if not v_copy.get("destination"):
                v_copy["destination"] = rng.choice(sim_destinations)
            sim_vessels.append(v_copy)

        # Guarantee distinct, dramatic winners in simulator mode
        if len(sim_vessels) >= 6:
            sim_vessels[0]["transit_count"] = rng.randint(112, 185)  # Hardest Worker
            sim_vessels[1]["moored_duration_seconds"] = rng.randint(240000, 420000)  # Couch Potato
            sim_vessels[1]["was_moored"] = True
            sim_vessels[2]["min_underway_sog_knots"] = round(rng.uniform(0.8, 1.9), 1)  # Slowpoke
            sim_vessels[3]["max_sog_knots"] = round(rng.uniform(32.5, 41.2), 1)  # Call me Colin
            sim_vessels[4]["min_distance_km"] = round(rng.uniform(0.08, 0.24), 2)  # Nosey Bird
            sim_vessels[5]["night_transits"] = rng.randint(28, 64)  # 3AM Creep

        by_mmsi = {int(v["mmsi"]): v for v in sim_vessels}
        sim_total_transits = sum(int(v["transit_count"]) for v in sim_vessels)
        total_length_all_transits_m = sum(
            int(v["ship_length"]) * int(v["transit_count"]) for v in sim_vessels
        )
        peak_concurrent = rng.randint(7, 16)
        tracked_days = rng.randint(120, 290)
        first_dt = now_utc - timedelta(days=tracked_days)
        last_dt = now_utc
        covered_seconds = int(tracked_days * 86400 * rng.uniform(0.18, 0.46))
        total_watch_seconds = int(covered_seconds * rng.uniform(1.2, 1.8))
        busiest_day_date_label = (now_utc - timedelta(days=rng.randint(12, 90))).strftime("%-d %b")
        busiest_day_count = rng.randint(28, 64)
        busiest_dow_name = rng.choice(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"])
        busiest_hour_int = rng.choice([8, 11, 14, 16, 19])
        busiest_hour_count = rng.randint(45, 110)
        destination_counts = {
            "AVONMOUTH": rng.randint(40, 85),
            "ROTTERDAM": rng.randint(25, 39),
            "ANTWERP": rng.randint(15, 24),
            "CARDIFF": rng.randint(10, 14),
        }
    else:
        sim_total_transits = len(rows)
        if intervals:
            intervals.sort(key=lambda x: x[0])
            first_dt = intervals[0][0]
            last_dt = max(x[1] for x in intervals)
            tracked_days = max(1, (last_dt.date() - first_dt.date()).days + 1)

            # Merge overlapping intervals for accurate zone occupancy percentage
            merged: list[tuple[datetime, datetime]] = []
            for cur_st, cur_et in intervals:
                if not merged:
                    merged.append((cur_st, cur_et))
                else:
                    prev_st, prev_et = merged[-1]
                    if cur_st <= prev_et:
                        merged[-1] = (prev_st, max(prev_et, cur_et))
                    else:
                        merged.append((cur_st, cur_et))
            covered_seconds = int(
                sum(max(0.0, (et - st).total_seconds()) for st, et in merged)
            )
        else:
            first_dt = now_utc
            last_dt = now_utc
            tracked_days = 1
            covered_seconds = 0

        total_watch_seconds = sum(int(v["duration_seconds"]) for v in by_mmsi.values())

        if day_counts:
            best_day_iso, busiest_day_count = max(day_counts.items(), key=lambda x: x[1])
            try:
                busiest_day_date_label = datetime.strptime(best_day_iso, "%Y-%m-%d").strftime("%-d %b")
            except Exception:
                busiest_day_date_label = best_day_iso
        else:
            busiest_day_date_label = "—"
            busiest_day_count = 0

        dow_names = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
        if dow_counts:
            best_dow_idx = max(dow_counts.items(), key=lambda x: x[1])[0]
            busiest_dow_name = dow_names[best_dow_idx]
        else:
            busiest_dow_name = "—"

        if hour_counts:
            busiest_hour_int, busiest_hour_count = max(hour_counts.items(), key=lambda x: x[1])
        else:
            busiest_hour_int = 12
            busiest_hour_count = 0

    all_vessels = list(by_mmsi.values())
    named_vessels = [
        v for v in all_vessels if v.get("vessel_name") not in (None, "", "Unknown Vessel")
    ] or all_vessels

    # Timeframe formatting
    first_date_label = first_dt.strftime("%-d %b")
    last_date_label = last_dt.strftime("%-d %b %Y")
    timeframe_span_Seconds = max(86400, tracked_days * 86400)
    coverage_pct = round(min(100.0, (covered_seconds / timeframe_span_Seconds) * 100.0), 1)

    # =========================================================================
    # COMPUTE THE 7 FUNNY AWARDS
    # =========================================================================
    # 1. 💪🏼 Hardest Worker (Most passes)
    hardest_worker_v = (
        max(named_vessels, key=lambda x: (int(x.get("transit_count") or 0), int(x.get("duration_seconds") or 0)))
        if named_vessels
        else None
    )

    # 2. 🛋️ Couch Potato (Most cumulative time moored, fallback to total duration)
    moored_candidates = [v for v in named_vessels if int(v.get("moored_duration_seconds") or 0) > 0]
    couch_potato_v = (
        max(moored_candidates, key=lambda x: int(x.get("moored_duration_seconds") or 0))
        if moored_candidates
        else (
            max(named_vessels, key=lambda x: int(x.get("duration_seconds") or 0))
            if named_vessels
            else None
        )
    )

    # 3. 🐌 The Slowpoke Award (Slowest non-moored underway crawl)
    slow_candidates = [
        v
        for v in named_vessels
        if v.get("min_underway_sog_knots") is not None and 0.4 <= float(v["min_underway_sog_knots"]) <= 12.0
    ]
    if not slow_candidates:
        slow_candidates = [v for v in named_vessels if float(v.get("max_sog_knots") or 0) > 0.3]
    slowpoke_v = (
        min(
            slow_candidates,
            key=lambda x: float(x.get("min_underway_sog_knots") or x.get("max_sog_knots") or 99.0),
        )
        if slow_candidates
        else None
    )

    # 4. 🏎️ Call me Colin (Fastest vessel clocked tearing through the zone)
    speed_candidates = [v for v in named_vessels if float(v.get("max_sog_knots") or 0.0) > 0]
    call_me_colin_v = (
        max(speed_candidates, key=lambda x: float(x.get("max_sog_knots") or 0.0))
        if speed_candidates
        else None
    )

    # 5. 🦜 Nosey Bird (Closest passing to home coordinates)
    cpa_candidates = [
        v for v in named_vessels if v.get("min_distance_km") is not None and float(v["min_distance_km"]) > 0
    ]
    nosey_bird_v = (
        min(cpa_candidates, key=lambda x: float(x["min_distance_km"]))
        if cpa_candidates
        else None
    )

    # 6. 👀 The 3AM Creep (Most frequent late-night visitor 00:00-05:00)
    night_candidates = [v for v in named_vessels if int(v.get("night_transits") or 0) > 0]
    three_am_creep_v = (
        max(night_candidates, key=lambda x: (int(x.get("night_transits") or 0), int(x.get("transit_count") or 0)))
        if night_candidates
        else hardest_worker_v
    )

    # 7. 🐋 Snail vs Whale (Shortest vessel vs Largest titan)
    sized_candidates = [v for v in named_vessels if int(v.get("ship_length") or 0) > 0]
    shortest_v = (
        min(sized_candidates, key=lambda x: int(x["ship_length"]))
        if sized_candidates
        else None
    )
    largest_v = (
        max(sized_candidates, key=lambda x: int(x["ship_length"]))
        if sized_candidates
        else None
    )

    # =========================================================================
    # PASSPORT CONTROL (FLAGS) & DESTINATION ROULETTE
    # =========================================================================
    flags_map: dict[str, dict[str, Any]] = {}
    for v in all_vessels:
        f_info = get_flag_for_mmsi(int(v["mmsi"]))
        c_name = f_info.get("country", "Unknown")
        if c_name == "Unknown":
            continue
        if c_name not in flags_map:
            flags_map[c_name] = {
                "country_name": c_name,
                "flag_emoji": f_info.get("flag", "🏴"),
                "iso_code": f_info.get("iso", ""),
                "transit_count": 0,
                "unique_vessels": 0,
                "sample_ship": _format_ship_card(v),
            }
        flags_map[c_name]["transit_count"] += int(v.get("transit_count") or 1)
        flags_map[c_name]["unique_vessels"] += 1

    sorted_flags = sorted(
        flags_map.values(),
        key=lambda x: (-x["transit_count"], -x["unique_vessels"]),
    )
    top_flags = sorted_flags[:5]

    # Rarest flag: prefer a non-top-1 country with the lowest transit count (ideally 1 visit)
    rarest_flag = None
    if len(sorted_flags) > 1:
        rarest_flag = sorted(
            sorted_flags[1:],
            key=lambda x: (x["transit_count"], x["unique_vessels"]),
        )[0]
    elif sorted_flags:
        rarest_flag = sorted_flags[0]

    sorted_destinations = sorted(
        destination_counts.items(), key=lambda x: x[1], reverse=True
    )
    top_dest_name = sorted_destinations[0][0] if sorted_destinations else "OPEN SEA"
    top_dest_count = sorted_destinations[0][1] if sorted_destinations else 0

    # =========================================================================
    # BUILD POOL OF 6 DATA-DRIVEN MULTIPLE-CHOICE QUIZ QUESTIONS
    # =========================================================================
    quiz_pool: list[dict[str, Any]] = []
    rng_quiz = random.Random()

    # Ensure we have a helper to pick 3 distinct distractor ships
    def _pick_ship_options(winner: dict[str, Any], sort_key: str) -> list[dict[str, Any]]:
        winner_mmsi = int(winner["mmsi"])
        others = [v for v in named_vessels if int(v["mmsi"]) != winner_mmsi]
        # Supplement with fallback ships if DB has fewer than 4 unique ships
        for fb in _FALLBACK_SHIPS:
            if len(others) >= 6:
                break
            if int(fb["mmsi"]) != winner_mmsi and all(int(o["mmsi"]) != int(fb["mmsi"]) for o in others):
                others.append(dict(fb))
        rng_quiz.shuffle(others)
        chosen = [_format_ship_card(winner)] + [_format_ship_card(o) for o in others[:3]]
        rng_quiz.shuffle(chosen)
        return [
            {
                "id": str(c["mmsi"]),
                "label": c["vessel_name"],
                "sublabel": c["vessel_type"],
                "photo_url": c["photo_url"],
                "flag_emoji": c["flag_emoji"],
            }
            for c in chosen
        ]

    # Quiz 1: "How long is [Frequent Ship]?" with playful object equivalents
    if sized_candidates:
        freq_sized = sorted(
            sized_candidates,
            key=lambda x: (int(x.get("transit_count") or 1), int(x.get("ship_length") or 0)),
            reverse=True,
        )
        target_ship = freq_sized[0]
        actual_len = int(target_ship["ship_length"])
        correct_label = _length_object_comparison(actual_len)

        candidate_buckets = [14, 32, 72, 110, 210, 340]
        distractor_labels: list[str] = []
        for b_len in candidate_buckets:
            if abs(b_len - actual_len) >= max(18, int(actual_len * 0.35)):
                lbl = _length_object_comparison(b_len)
                if lbl != correct_label and lbl not in distractor_labels:
                    distractor_labels.append(lbl)
        rng_quiz.shuffle(distractor_labels)
        len_choices = [correct_label] + distractor_labels[:3]
        rng_quiz.shuffle(len_choices)

        quiz_pool.append(
            {
                "id": "quiz_ship_length",
                "type": "text_options",
                "emoji": "📏",
                "question": f"How long is regular visitor {target_ship['vessel_name']}?",
                "hero_ship": _format_ship_card(target_ship),
                "options": [{"id": lbl, "label": lbl} for lbl in len_choices],
                "correct_id": correct_label,
                "reveal_fact": f"{target_ship['vessel_name']} measures {actual_len} metres from bow to stern!",
            }
        )

    # Quiz 2: Hardest Worker (Most passes) with ship thumbnails
    if hardest_worker_v:
        opts = _pick_ship_options(hardest_worker_v, "transit_count")
        quiz_pool.append(
            {
                "id": "quiz_hardest_worker",
                "type": "ship_options",
                "emoji": "💪🏼",
                "question": "Which vessel clocked the most passes this year?",
                "options": opts,
                "correct_id": str(hardest_worker_v["mmsi"]),
                "reveal_fact": f"{hardest_worker_v['vessel_name']} sailed past {hardest_worker_v['transit_count']} times!",
            }
        )

    # Quiz 3: The 3AM Creep (Late night visits) with ship thumbnails
    if three_am_creep_v:
        opts = _pick_ship_options(three_am_creep_v, "night_transits")
        night_cnt = max(1, int(three_am_creep_v.get("night_transits") or 1))
        quiz_pool.append(
            {
                "id": "quiz_3am_creep",
                "type": "ship_options",
                "emoji": "👀",
                "question": "Who was the biggest 3AM Creep (most midnight–5am visits)?",
                "options": opts,
                "correct_id": str(three_am_creep_v["mmsi"]),
                "reveal_fact": f"{three_am_creep_v['vessel_name']} snuck by {night_cnt} time{'s' if night_cnt != 1 else ''} in the dead of night!",
            }
        )

    # Quiz 4: Couch Potato (Longest moored) with ship thumbnails
    if couch_potato_v:
        opts = _pick_ship_options(couch_potato_v, "moored_duration_seconds")
        moored_hrs = round(
            max(
                int(couch_potato_v.get("moored_duration_seconds") or 0),
                int(couch_potato_v.get("duration_seconds") or 0),
            )
            / 3600.0,
            1,
        )
        quiz_pool.append(
            {
                "id": "quiz_couch_potato",
                "type": "ship_options",
                "emoji": "🛋️",
                "question": "Which Couch Potato spent the most hours parked in your view?",
                "options": opts,
                "correct_id": str(couch_potato_v["mmsi"]),
                "reveal_fact": f"{couch_potato_v['vessel_name']} chilled in your zone for {moored_hrs:g} hours!",
            }
        )

    # Quiz 5: Nosey Bird (Closest approach) with ship thumbnails
    if nosey_bird_v and nosey_bird_v.get("min_distance_km") is not None:
        opts = _pick_ship_options(nosey_bird_v, "min_distance_km")
        cpa_val = float(nosey_bird_v["min_distance_km"])
        cpa_str = f"{int(round(cpa_val * 1000))}m" if cpa_val < 1.0 else f"{cpa_val:.2f} km"
        quiz_pool.append(
            {
                "id": "quiz_nosey_bird",
                "type": "ship_options",
                "emoji": "🦜",
                "question": "Which Nosey Bird passed closest to your home coordinates?",
                "options": opts,
                "correct_id": str(nosey_bird_v["mmsi"]),
                "reveal_fact": f"{nosey_bird_v['vessel_name']} came within just {cpa_str} of home!",
            }
        )

    # Quiz 6: Destination Roulette
    if top_dest_count > 0:
        fallback_ports = ["ROTTERDAM", "ANTWERP", "HAMBURG", "SINGAPORE", "SOUTHAMPTON", "LE HAVRE", "FELIXSTOWE"]
        other_ports = [p for p, _ in sorted_destinations[1:] if p != top_dest_name]
        for fp in fallback_ports:
            if fp != top_dest_name and fp not in other_ports:
                other_ports.append(fp)
        rng_quiz.shuffle(other_ports)
        port_choices = [top_dest_name] + other_ports[:3]
        rng_quiz.shuffle(port_choices)
        quiz_pool.append(
            {
                "id": "quiz_top_destination",
                "type": "text_options",
                "emoji": "🧭",
                "question": "Which destination port was broadcast most often by passing ships?",
                "options": [{"id": p, "label": f"⚓ {p}"} for p in port_choices],
                "correct_id": top_dest_name,
                "reveal_fact": f"{top_dest_name} was the #1 broadcast destination ({top_dest_count} voyages)!",
            }
        )

    # Format awards dictionary
    shortest_len = int(shortest_v["ship_length"]) if shortest_v and shortest_v.get("ship_length") else 0
    largest_len = int(largest_v["ship_length"]) if largest_v and largest_v.get("ship_length") else 0
    size_ratio = round(largest_len / shortest_len, 1) if shortest_len > 0 else 1.0

    return {
        "year": target_year,
        "month": month,
        "period_type": period_type,
        "period_label": period_label,
        "is_simulated": simulate,
        "timeframe": {
            "tracked_days": tracked_days,
            "first_date_label": first_date_label,
            "last_date_label": last_date_label,
            "subtitle": f"{tracked_days} Day{'s' if tracked_days != 1 else ''} Tracked ({first_date_label} – {last_date_label})",
        },
        "totals": {
            "total_transits": sim_total_transits,
            "unique_vessels": len(by_mmsi),
            "avg_transits_per_day": round(sim_total_transits / max(1, tracked_days), 1),
        },
        "facts": {
            "non_stop_watch": {
                "tracked_days": tracked_days,
                "covered_seconds": covered_seconds,
                "total_watch_seconds": total_watch_seconds,
                "total_ship_hours": round(total_watch_seconds / 3600.0, 1),
                "total_ship_days": round(total_watch_seconds / 86400.0, 1),
                "coverage_pct": coverage_pct,
            },
            "rush_hour": {
                "peak_concurrent": peak_concurrent,
                "peak_concurrent_timestamp": peak_concurrent_ts,
                "busiest_day_date": busiest_day_date_label,
                "busiest_day_count": busiest_day_count,
                "busiest_day_of_week": busiest_dow_name,
                "busiest_hour_label": f"{busiest_hour_int:02d}:00 – {(busiest_hour_int + 1) % 24:02d}:00",
                "busiest_hour_count": busiest_hour_count,
            },
            "bow_to_stern": {
                "total_length_m": total_length_all_transits_m,
                "total_length_km": round(total_length_all_transits_m / 1000.0, 1),
                "football_pitches": max(1, int(round(total_length_all_transits_m / 105.0))),
                "eiffel_towers": max(1, round(total_length_all_transits_m / 330.0, 1)),
                "blue_whales": max(1, int(round(total_length_all_transits_m / 25.0))),
                "london_buses": max(1, int(round(total_length_all_transits_m / 11.2))),
            },
            "passport_control": {
                "total_countries": len(flags_map),
                "top_flags": top_flags,
                "rarest_flag": rarest_flag,
            },
            "destination_roulette": {
                "top_destination": top_dest_name,
                "top_destination_count": top_dest_count,
                "unique_destinations": len(destination_counts),
                "top_list": [
                    {"destination": k, "count": v} for k, v in sorted_destinations[:4]
                ],
            },
        },
        "awards": {
            "hardest_worker": (
                {
                    "id": "hardest_worker",
                    "emoji": "💪🏼",
                    "title": "Hardest Worker",
                    "subtitle": "Most passes through your zone",
                    "stat_label": f"{hardest_worker_v['transit_count']} passes",
                    "substat_label": f"{round(int(hardest_worker_v.get('duration_seconds') or 0) / 3600.0, 1):g}h total in view",
                    "ship": _format_ship_card(hardest_worker_v),
                }
                if hardest_worker_v
                else None
            ),
            "couch_potato": (
                {
                    "id": "couch_potato",
                    "emoji": "🛋️",
                    "title": "Couch Potato",
                    "subtitle": "Most cumulative time parked in view",
                    "stat_label": f"{round(max(int(couch_potato_v.get('moored_duration_seconds') or 0), int(couch_potato_v.get('duration_seconds') or 0)) / 3600.0, 1):g} hrs parked",
                    "substat_label": f"Across {couch_potato_v['transit_count']} visit{'s' if couch_potato_v['transit_count'] != 1 else ''}",
                    "ship": _format_ship_card(couch_potato_v),
                }
                if couch_potato_v
                else None
            ),
            "slowpoke": (
                {
                    "id": "slowpoke",
                    "emoji": "🐌",
                    "title": "The Slowpoke Award",
                    "subtitle": "Slowest underway crawl through the zone",
                    "stat_label": f"{float(slowpoke_v.get('min_underway_sog_knots') or slowpoke_v.get('max_sog_knots') or 0.0):.1f} kn",
                    "substat_label": "Absolute zero rush",
                    "ship": _format_ship_card(slowpoke_v),
                }
                if slowpoke_v
                else None
            ),
            "call_me_colin": (
                {
                    "id": "call_me_colin",
                    "emoji": "🏎️",
                    "title": "Call me Colin",
                    "subtitle": "Fastest speed clocked tearing past",
                    "stat_label": f"{float(call_me_colin_v.get('max_sog_knots') or 0.0):.1f} kn",
                    "substat_label": "Full throttle",
                    "ship": _format_ship_card(call_me_colin_v),
                }
                if call_me_colin_v
                else None
            ),
            "nosey_bird": (
                {
                    "id": "nosey_bird",
                    "emoji": "🦜",
                    "title": "Nosey Bird",
                    "subtitle": "Closest pass to your home coordinates",
                    "stat_label": (
                        f"{int(round(float(nosey_bird_v['min_distance_km']) * 1000))} m"
                        if float(nosey_bird_v["min_distance_km"]) < 1.0
                        else f"{float(nosey_bird_v['min_distance_km']):.2f} km"
                    ),
                    "substat_label": "Practically in the living room",
                    "ship": _format_ship_card(nosey_bird_v),
                }
                if nosey_bird_v and nosey_bird_v.get("min_distance_km") is not None
                else None
            ),
            "three_am_creep": (
                {
                    "id": "three_am_creep",
                    "emoji": "👀",
                    "title": "The 3AM Creep",
                    "subtitle": "Most midnight to 5 AM passages",
                    "stat_label": f"{max(1, int(three_am_creep_v.get('night_transits') or 1))} night passes",
                    "substat_label": "00:00 – 05:00 shift",
                    "ship": _format_ship_card(three_am_creep_v),
                }
                if three_am_creep_v
                else None
            ),
            "snail_vs_whale": (
                {
                    "id": "snail_vs_whale",
                    "emoji": "🐋",
                    "title": "Snail vs Whale",
                    "subtitle": "Shortest vs longest vessel of the year",
                    "ratio": size_ratio,
                    "shortest_ship": _format_ship_card(shortest_v),
                    "largest_ship": _format_ship_card(largest_v),
                }
                if shortest_v and largest_v
                else None
            ),
        },
        "quiz_pool": quiz_pool,
    }
