"""Automated tests for Nore geofencing, ingestion, stateful transit tracker, SQLite storage, and API."""
from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import MagicMock, patch
import urllib.error

from app.config import Settings, sync_to_env_file
from app.database import Database
from app.geofence import Geofence
import app.geocoding as geocoding
from app.ingestor import IngestionManager, extract_ais_messages
from app.photos import PhotoManager
from app.tides import TideManager
from app.tracker import TransitTracker


class TestNoreCore(unittest.IsolatedAsyncioTestCase):
    """Comprehensive unit and integration tests for Nore."""

    def test_haversine_and_radial_geofence(self) -> None:
        """Verify Haversine distance and radial geofence filtering."""
        settings = Settings(
            GEOFENCE_MODE="RADIUS",
            HOME_LAT=51.0500,
            HOME_LON=1.5000,
            RADIUS_KM=10.0,
            EXIT_HYSTERESIS_FACTOR=1.05,
        )
        geo = Geofence(settings)

        # Exact home point -> 0.0 km, inside
        inside, clearly_out, dist = geo.evaluate(51.0500, 1.5000)
        self.assertTrue(inside)
        self.assertFalse(clearly_out)
        self.assertAlmostEqual(dist, 0.0, places=4)

        # ~5.5 km north -> inside
        inside2, clearly_out2, dist2 = geo.evaluate(51.1000, 1.5000)
        self.assertTrue(inside2)
        self.assertFalse(clearly_out2)
        self.assertTrue(5.0 < dist2 < 6.0)

        # ~22 km north -> outside and clearly outside hysteresis
        inside3, clearly_out3, dist3 = geo.evaluate(51.2500, 1.5000)
        self.assertFalse(inside3)
        self.assertTrue(clearly_out3)
        self.assertTrue(dist3 > 20.0)

    def test_bbox_geofence(self) -> None:
        """Verify bounding box geofence mode and CPA calculation to box centre."""
        settings = Settings(
            GEOFENCE_MODE="BBOX",
            LAT_MIN=50.90,
            LAT_MAX=51.20,
            LON_MIN=1.20,
            LON_MAX=1.80,
        )
        geo = Geofence(settings)

        inside, _, dist = geo.evaluate(51.05, 1.50)
        self.assertTrue(inside)
        self.assertAlmostEqual(dist, 0.0, places=1)

        outside, clearly_out, _ = geo.evaluate(51.50, 1.50)
        self.assertFalse(outside)
        self.assertTrue(clearly_out)

    def test_extract_ais_messages_formats(self) -> None:
        """Verify normalization of AIS-catcher JSON, wrapped msgs array, and AISStream schemas."""
        # 1. AIS-catcher native JSON with numeric shiptype (70 = Cargo Ship) and rxtime
        raw_aiscatcher = json.dumps(
            {
                "mmsi": 235001122,
                "shipname": "DOVER HIGHWAY@@@",
                "shiptype": 70,
                "lat": 51.051,
                "lon": 1.502,
                "speed": 14.3,
                "course": 245.0,
                "heading": 244,
                "status": 0,
                "rxtime": "20261018123000",
            }
        )
        msgs = extract_ais_messages(raw_aiscatcher)
        self.assertEqual(len(msgs), 1)
        m = msgs[0]
        self.assertEqual(m["mmsi"], 235001122)
        self.assertEqual(m["vessel_name"], "DOVER HIGHWAY")
        self.assertEqual(m["vessel_type"], "Cargo Ship")
        self.assertAlmostEqual(m["latitude"], 51.051)
        self.assertAlmostEqual(m["longitude"], 1.502)
        self.assertAlmostEqual(m["sog"], 14.3)
        self.assertAlmostEqual(m["cog"], 245.0)
        self.assertEqual(m["nav_status_string"], "Under way using engine")
        self.assertEqual(
            m["timestamp"], datetime(2026, 10, 18, 12, 30, 0, tzinfo=timezone.utc)
        )

        # 2. AIS-catcher JSON_FULL batch wrapper {"protocol": "jsonais", "msgs": [...]}
        wrapped = json.dumps(
            {
                "protocol": "jsonais",
                "msgs": [
                    {
                        "mmsi": 211998877,
                        "lat": 51.06,
                        "lon": 1.51,
                        "sog": 0.2,
                        "cog": 10.0,
                    },
                    {"mmsi": 211998877, "shipname": "NORDIC TUG", "shiptype": 52},
                ],
            }
        )
        batch = extract_ais_messages(wrapped)
        self.assertEqual(len(batch), 2)
        self.assertAlmostEqual(batch[0]["sog"], 0.2)
        self.assertEqual(batch[1]["vessel_name"], "NORDIC TUG")
        self.assertEqual(batch[1]["vessel_type"], "Tug")
        self.assertIsNone(batch[1]["latitude"])

    async def test_stateful_transit_lifecycle_and_sqlite_persistence(self) -> None:
        """Verify full in-memory session lifecycle, moored duration, CPA, concurrency, and SQLite flush."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_file = Path(tmpdir) / "test_ais.db"
            settings = Settings(
                DB_PATH=str(db_file),
                GEOFENCE_MODE="RADIUS",
                HOME_LAT=51.0500,
                HOME_LON=1.5000,
                RADIUS_KM=10.0,
                SESSION_TIMEOUT_MINUTES=15.0,
                MOORED_SOG_THRESHOLD_KNOTS=0.5,
            )
            db = Database(settings.db_path)
            await db.connect()
            try:
                geo = Geofence(settings)
                tracker = TransitTracker(settings, db, geo)

                t0 = datetime(2026, 10, 18, 10, 0, 0, tzinfo=timezone.utc)

                # 1. Ping outside geofence from unknown vessel -> dropped
                res_out = await tracker.process_normalized_message(
                    {
                        "mmsi": 999999999,
                        "vessel_name": "DISTANT SHIP",
                        "vessel_type": "Tanker",
                        "latitude": 52.0000,
                        "longitude": 2.5000,
                        "sog": 12.0,
                        "cog": 90.0,
                        "timestamp": t0,
                    }
                )
                self.assertEqual(res_out, "dropped_outside")
                self.assertEqual(len(tracker.active_transits), 0)

                # 2. Vessel 1 enters geofence at t0 (~3.3 km away, speed 11.5 kn)
                res_enter = await tracker.process_normalized_message(
                    {
                        "mmsi": 235111222,
                        "vessel_name": "PRIDE OF KENT",
                        "vessel_type": "Passenger Ship",
                        "latitude": 51.0800,
                        "longitude": 1.5000,
                        "sog": 11.5,
                        "cog": 180.0,
                        "timestamp": t0,
                    }
                )
                self.assertEqual(res_enter, "entered")
                self.assertEqual(len(tracker.active_transits), 1)

                # 3. Vessel 1 approaches closer at t0 + 5m (0.0 km CPA, faster 16.4 kn)
                t1 = t0 + timedelta(minutes=5)
                await tracker.process_normalized_message(
                    {
                        "mmsi": 235111222,
                        "latitude": 51.0500,
                        "longitude": 1.5000,
                        "sog": 16.4,
                        "cog": 180.0,
                        "timestamp": t1,
                    }
                )

                # 4. Vessel 1 slows down and moors (sog < 0.5 kn) from t1 -> t2 (600s) and t2 -> t3 (480s)
                t2 = t1 + timedelta(minutes=10)
                await tracker.process_normalized_message(
                    {
                        "mmsi": 235111222,
                        "latitude": 51.0502,
                        "longitude": 1.5002,
                        "sog": 0.2,
                        "cog": 180.0,
                        "timestamp": t2,
                    }
                )
                t3 = t2 + timedelta(minutes=8)
                await tracker.process_normalized_message(
                    {
                        "mmsi": 235111222,
                        "latitude": 51.0502,
                        "longitude": 1.5002,
                        "sog": 0.1,
                        "cog": 180.0,
                        "timestamp": t3,
                    }
                )

                session = tracker.active_transits[235111222]
                self.assertAlmostEqual(session.max_sog, 16.4)
                self.assertAlmostEqual(session.min_distance_km, 0.0, places=2)
                self.assertTrue(session.was_moored)
                self.assertAlmostEqual(session.moored_seconds, 1080.0)

                # 5. Vessel 2 enters simultaneously at t3 -> Peak concurrency becomes 2!
                await tracker.process_normalized_message(
                    {
                        "mmsi": 235333444,
                        "vessel_name": "HARBOUR PILOT",
                        "vessel_type": "Pilot Vessel",
                        "latitude": 51.0550,
                        "longitude": 1.5050,
                        "sog": 22.8,
                        "cog": 45.0,
                        "timestamp": t3,
                    }
                )
                self.assertEqual(len(tracker.active_transits), 2)
                self.assertEqual(tracker.peak_concurrent, 2)

                # 6. Vessel 2 leaves the geofence at t3 + 4m -> immediately flushed to SQLite
                t4 = t3 + timedelta(minutes=4)
                exit_res = await tracker.process_normalized_message(
                    {
                        "mmsi": 235333444,
                        "latitude": 51.3000,
                        "longitude": 1.5050,
                        "sog": 20.0,
                        "cog": 45.0,
                        "timestamp": t4,
                    }
                )
                self.assertEqual(exit_res, "exited_flushed")
                self.assertNotIn(235333444, tracker.active_transits)
                self.assertEqual(len(tracker.active_transits), 1)

                # 7. Vessel 1 goes silent for 16 minutes -> flushed by sweep_expired_sessions
                t5 = t3 + timedelta(minutes=16)
                flushed = await tracker.sweep_expired_sessions(now=t5)
                self.assertEqual(len(flushed), 1)
                self.assertEqual(len(tracker.active_transits), 0)

                # 8. Verify SQLite counts and leaderboards
                counts = await db.get_counts(now=t5)
                self.assertEqual(counts["today"], 2)
                self.assertEqual(counts["all_time"], 2)
                self.assertEqual(counts["breakdown"]["all_time"]["unique_vessels"], 2)

                lb = await db.get_leaderboards(limit=10)
                self.assertEqual(lb["peak_concurrency"]["all_time_peak"], 2)
                self.assertEqual(
                    lb["fastest_transits"][0]["vessel_name"], "HARBOUR PILOT"
                )
                self.assertAlmostEqual(
                    lb["fastest_transits"][0]["max_sog_knots"], 22.8
                )
                self.assertEqual(
                    lb["longest_moored_vessels"][0]["vessel_name"], "PRIDE OF KENT"
                )
                self.assertEqual(
                    lb["longest_moored_vessels"][0]["moored_duration_seconds"], 1080
                )
                self.assertIn("closest_cpa", lb)
                self.assertIn("longest_ships", lb)
                self.assertEqual(len(lb["closest_cpa"]), 2)
                self.assertEqual(lb["closest_cpa"][0]["vessel_name"], "PRIDE OF KENT")
                self.assertAlmostEqual(lb["closest_cpa"][0]["min_distance_km"], 0.0, places=2)
                self.assertEqual(lb["closest_cpa"][1]["vessel_name"], "HARBOUR PILOT")
            finally:
                await db.close()

    async def test_udp_and_tcp_ingestion_streams(self) -> None:
        """Verify UDP datagram protocol and TCP stream reader ingestion from AIS-catcher."""
        from app.ingestor import _UDPStreamProtocol

        with tempfile.TemporaryDirectory() as tmpdir:
            db_file = Path(tmpdir) / "stream_test.db"
            settings = Settings(
                INGEST_MODE="MQTT",
                MQTT_HOST="disabled",
                DB_PATH=str(db_file),
                GEOFENCE_MODE="RADIUS",
                HOME_LAT=51.0500,
                HOME_LON=1.5000,
                RADIUS_KM=15.0,
            )
            db = Database(settings.db_path)
            await db.connect()
            geo = Geofence(settings)
            tracker = TransitTracker(settings, db, geo)
            ingestor = IngestionManager(settings, tracker)

            try:
                # 1. Feed a TCP NDJSON stream into _handle_tcp_client_stream
                reader = asyncio.StreamReader()
                tcp_msg = (
                    json.dumps(
                        {
                            "mmsi": 235777888,
                            "shipname": "TCP VOYAGER",
                            "shiptype": 80,
                            "lat": 51.052,
                            "lon": 1.502,
                            "speed": 13.7,
                            "course": 110.0,
                        }
                    )
                    + "\n"
                )
                reader.feed_data(tcp_msg.encode("utf-8"))
                reader.feed_eof()

                class _DummyWriter:
                    def get_extra_info(self, name: str) -> str:
                        return "127.0.0.1:5001"

                    def close(self) -> None:
                        pass

                    async def wait_closed(self) -> None:
                        pass

                await ingestor._handle_tcp_client_stream(reader, _DummyWriter())  # type: ignore[arg-type]

                # 2. Feed a UDP datagram into _UDPStreamProtocol
                udp_proto = _UDPStreamProtocol(ingestor)
                udp_msg = json.dumps(
                    {
                        "mmsi": 235888999,
                        "shipname": "UDP MARINER",
                        "shiptype": 30,
                        "lat": 51.055,
                        "lon": 1.505,
                        "speed": 8.4,
                        "course": 210.0,
                    }
                )
                udp_proto.datagram_received(
                    udp_msg.encode("utf-8"), ("127.0.0.1", 55123)
                )
                await asyncio.sleep(0.05)

                snapshot = tracker.get_live_snapshot()
                self.assertEqual(snapshot["count"], 2)
                names = {v["vessel_name"] for v in snapshot["vessels"]}
                self.assertEqual(names, {"TCP VOYAGER", "UDP MARINER"})
            finally:
                await ingestor.stop()
                await db.close()

    async def test_photo_manager_single_image_and_library_stats(self) -> None:
        """Verify 1 image per vessel is saved to disk and library stats/purge work in low environments."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_file = Path(tmpdir) / "photos_test.db"
            photos_dir = Path(tmpdir) / "photos"
            db = Database(str(db_file))
            await db.connect()
            try:
                pm = PhotoManager(db, photos_dir=str(photos_dir))
                saved = await pm.ensure_photos_for_vessel(
                    mmsi=235991122,
                    imo_number="9999999",
                    vessel_name="DEBUG TITAN",
                    vessel_type="Cargo Ship",
                    ship_length=320,
                    allow_network=False,
                )
                self.assertEqual(len(saved), 1)
                self.assertTrue(pm.has_complete_photo_set(235991122))

                found = pm.find_photo_file(235991122, 1)
                self.assertIsNotNone(found)
                self.assertTrue(found.exists())  # type: ignore[union-attr]

                stats = pm.get_library_stats()
                self.assertEqual(stats["total_images"], 1)
                self.assertEqual(stats["vessels_with_photos"], 1)
                self.assertGreater(stats["total_bytes"], 500)

                deleted = await pm.purge_all_photos()
                self.assertEqual(deleted, 1)
                stats_after = pm.get_library_stats()
                self.assertEqual(stats_after["total_images"], 0)
            finally:
                await db.close()

    async def test_daily_ship_report_selection_and_chronological_ordering(self) -> None:
        """Verify Daily Ship Report selects top 5 of 7 largest vessels and orders them chronologically (earliest first)."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_file = Path(tmpdir) / "daily_report.db"
            db = Database(str(db_file))
            await db.connect()
            try:
                # Default UI settings: 5 ships from top 7 largest pool
                ui_cfg = await db.get_ui_settings()
                self.assertEqual(ui_cfg["daily_report_ship_count"], 5)
                self.assertEqual(ui_cfg["daily_report_largest_pool"], 7)

                # Insert 9 vessels on 2026-10-18 with staggered start times and lengths
                vessels = [
                    # (mmsi, name, length, hour, sog, cpa)
                    (235000001, "TINY LAUNCH", 18, 6, 12.0, 0.5),         # 06:00 (9th largest - excluded)
                    (235000002, "MEGA CONTAINER", 399, 14, 19.5, 1.2),    # 14:00 (1st largest - selected)
                    (235000003, "COASTAL TUG", 34, 7, 9.5, 0.4),          # 07:00 (8th largest - excluded)
                    (235000004, "MORNING FERRY", 215, 8, 17.0, 0.8),      # 08:00 (5th largest - selected, earliest!)
                    (235000005, "NOON TANKER", 330, 12, 13.2, 1.5),       # 12:00 (2nd largest - selected)
                    (235000006, "DREDGER ALPHA", 130, 9, 6.0, 0.9),       # 09:00 (7th largest - in pool of 7, but #7 > top 5)
                    (235000007, "BULK CARRIER", 290, 10, 14.1, 1.1),      # 10:00 (3rd largest - selected)
                    (235000008, "RO-RO EXPRESS", 250, 16, 21.0, 0.6),     # 16:00 (4th largest - selected)
                    (235000009, "FRIGATE", 160, 11, 24.0, 2.0),           # 11:00 (6th largest - in pool of 7, but #6 > top 5)
                ]
                for mmsi, name, length, hr, sog, cpa in vessels:
                    await db.insert_transit(
                        {
                            "mmsi": mmsi,
                            "vessel_name": name,
                            "vessel_type": "Cargo Ship",
                            "vessel_class": "Class A",
                            "imo_number": f"9{mmsi % 1000000:06d}",
                            "ship_length": length,
                            "destination": "BRISTOL",
                            "start_time": f"2026-10-18T{hr:02d}:00:00Z",
                            "end_time": f"2026-10-18T{hr:02d}:30:00Z",
                            "duration_seconds": 1800,
                            "max_sog_knots": sog,
                            "min_distance_km": cpa,
                            "was_moored": False,
                            "moored_duration_seconds": 0,
                        }
                    )

                report = await db.get_daily_report(target_date="2026-10-18")
                self.assertEqual(report["total_unique_vessels_day"], 9)
                ships = report["ships"]
                self.assertEqual(len(ships), 5)

                # Verify the 5 largest vessels were chosen (215m, 250m, 290m, 330m, 399m)
                selected_names = [s["vessel_name"] for s in ships]
                self.assertEqual(
                    selected_names,
                    [
                        "MORNING FERRY",   # 08:00 UTC (215m)
                        "BULK CARRIER",    # 10:00 UTC (290m)
                        "NOON TANKER",     # 12:00 UTC (330m)
                        "MEGA CONTAINER",  # 14:00 UTC (399m)
                        "RO-RO EXPRESS",   # 16:00 UTC (250m)
                    ],
                )

                # Verify chronological playback order (start_time ascending)
                start_times = [s["start_time"] for s in ships]
                self.assertEqual(start_times, sorted(start_times))

                # Update frontend config to include 3 ships and verify persistence
                await db.update_ui_settings({"daily_report_ship_count": 3})
                report_3 = await db.get_daily_report(target_date="2026-10-18")
                self.assertEqual(len(report_3["ships"]), 3)
                self.assertEqual(
                    [s["vessel_name"] for s in report_3["ships"]],
                    ["BULK CARRIER", "NOON TANKER", "MEGA CONTAINER"],
                )
            finally:
                await db.close()

    async def test_daily_report_live_vessel_current_sog(self) -> None:
        """Verify Daily Ship Report includes live vessel current sog alongside max_sog_knots."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_file = Path(tmpdir) / "daily_report_sog.db"
            db = Database(str(db_file))
            await db.connect()
            try:
                active_sessions = [
                    {
                        "mmsi": 235999888,
                        "vessel_name": "LIVE RUNNER",
                        "vessel_type": "Cargo Ship",
                        "vessel_class": "Class A",
                        "first_seen": "2026-10-18T10:00:00Z",
                        "last_seen": "2026-10-18T10:15:00Z",
                        "duration_seconds": 900,
                        "sog": 14.2,
                        "max_sog_knots": 18.5,
                        "min_distance_km": 1.2,
                        "ship_length": 220,
                        "was_moored": False,
                    }
                ]
                report = await db.get_daily_report(
                    active_sessions=active_sessions,
                    target_date="2026-10-18",
                )
                self.assertEqual(len(report["ships"]), 1)
                live_ship = report["ships"][0]
                self.assertEqual(live_ship["mmsi"], 235999888)
                self.assertTrue(live_ship["is_live"])
                self.assertEqual(live_ship["sog"], 14.2)
                self.assertEqual(live_ship["max_sog_knots"], 18.5)
            finally:
                await db.close()

    async def test_transit_heading_and_cog_persistence(self) -> None:
        """Verify heading and cog are persisted in transits table and returned in daily report and recent transits."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_file = Path(tmpdir) / "heading_test.db"
            db = Database(str(db_file))
            await db.connect()
            try:
                row_id = await db.insert_transit({
                    "mmsi": 235123456,
                    "vessel_name": "HEADING TESTER",
                    "vessel_type": "Cargo",
                    "vessel_class": "Class A",
                    "start_time": "2026-10-18T12:00:00Z",
                    "end_time": "2026-10-18T12:30:00Z",
                    "duration_seconds": 1800,
                    "max_sog_knots": 12.0,
                    "min_distance_km": 2.5,
                    "was_moored": 0,
                    "heading": 45.0,
                    "cog": 44.8,
                })
                self.assertGreater(row_id, 0)

                recent = await db.get_recent_transits(limit=5)
                self.assertEqual(len(recent), 1)
                self.assertEqual(recent[0]["heading"], 45.0)
                self.assertEqual(recent[0]["cog"], 44.8)

                report = await db.get_daily_report(target_date="2026-10-18")
                self.assertEqual(len(report["ships"]), 1)
                self.assertEqual(report["ships"][0]["heading"], 45.0)
                self.assertEqual(report["ships"][0]["cog"], 44.8)

                # Test ui_settings for relative heading and prioritisation
                defaults = await db.get_ui_settings()
                self.assertFalse(defaults["relative_heading_enabled"])
                self.assertFalse(defaults["relative_heading_prioritised"])
                self.assertEqual(defaults["observer_facing_bearing"], 180)

                updated = await db.update_ui_settings({
                    "relative_heading_enabled": True,
                    "relative_heading_prioritised": True,
                    "observer_facing_bearing": 270,
                })
                self.assertTrue(updated["relative_heading_enabled"])
                self.assertTrue(updated["relative_heading_prioritised"])
                self.assertEqual(updated["observer_facing_bearing"], 270)
            finally:
                await db.close()

    def test_debug_svg_xml_validity(self) -> None:
        """Verify all 3 generated SVG cards (including photo 3 with '& RADAR') parse as 100% valid XML."""
        import xml.etree.ElementTree as ET

        for idx in (1, 2, 3):
            svg_bytes = PhotoManager._generate_vessel_photo_svg(
                mmsi=538008523,
                photo_index=idx,
                vessel_name="ION M &amp; TEST",
                vessel_type="Tanker & Chemical",
                imo_number="9864344",
                ship_length=183,
            )
            # Must parse without xml.etree.ElementTree.ParseError
            root = ET.fromstring(svg_bytes)
            self.assertEqual(root.tag, "{http://www.w3.org/2000/svg}svg")

    async def test_genuine_vs_debug_ship_photos(self) -> None:
        """Verify genuine ships never receive SVG cards, while debug ships do receive vector cards."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_file = Path(tmpdir) / "test_iso.db"
            photos_dir = Path(tmpdir) / "photos"
            db = Database(str(db_file))
            await db.connect()
            try:
                pm = PhotoManager(db, photos_dir=str(photos_dir))

                # 1. Real ship with no network access -> must NOT get SVG placeholder
                await pm.ensure_photos_for_vessel(
                    mmsi=538008523,
                    imo_number="9864344",
                    vessel_name="ION M",
                    vessel_type="Tanker",
                    ship_length=183,
                    allow_network=False,
                    is_debug=False,
                )
                # Genuine ship must not have SVG files on disk
                real_files = pm.get_existing_files(538008523, allow_svg=False)
                all_files = pm.get_existing_files(538008523, allow_svg=True)
                self.assertEqual(len(real_files), 0)
                self.assertEqual(len(all_files), 0)
                self.assertFalse(pm.has_complete_photo_set(538008523, is_debug=False))

                # 2. Debug ship -> receives valid SVG card
                await pm.ensure_photos_for_vessel(
                    mmsi=235081100,
                    imo_number="9460887",
                    vessel_name="SEVERN SPIRIT",
                    vessel_type="Passenger Ship",
                    ship_length=213,
                    allow_network=False,
                    is_debug=True,
                )
                self.assertTrue(pm.has_complete_photo_set(235081100, is_debug=True))
                # Photo 1 must exist and be valid XML
                p1 = pm.find_photo_file(235081100, 1, is_debug=True)
                self.assertIsNotNone(p1)
                self.assertTrue(p1.exists())  # type: ignore[union-attr]
            finally:
                await db.close()

    async def test_rolling_7d_counts_and_24h_story_report(self) -> None:
        """Verify rolling 7-day counts cross Monday boundaries and 24h story includes active live vessels."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_file = Path(tmpdir) / "rolling_test.db"
            db = Database(str(db_file))
            await db.connect()
            try:
                # Reference time: Monday morning at 09:00 UTC
                ref_monday = datetime(2026, 10, 19, 9, 0, 0, tzinfo=timezone.utc)

                # 1. Ship transit from Sunday night (12h ago, within 24h & within 7d)
                await db.insert_transit(
                    {
                        "mmsi": 538008523,
                        "vessel_name": "ION M",
                        "vessel_type": "Tanker",
                        "vessel_class": "Class A",
                        "imo_number": "9864344",
                        "ship_length": 183,
                        "destination": "BRISTOL",
                        "start_time": "2026-10-18T20:30:00Z",
                        "end_time": "2026-10-18T20:45:00Z",
                        "duration_seconds": 900,
                        "max_sog_knots": 12.5,
                        "min_distance_km": 1.2,
                        "was_moored": False,
                        "moored_duration_seconds": 0,
                    }
                )

                # 2. Ship transit from 4 days ago (Thursday Oct 15 - inside 7d, outside 24h)
                await db.insert_transit(
                    {
                        "mmsi": 235081100,
                        "vessel_name": "SEVERN SPIRIT",
                        "vessel_type": "Passenger Ship",
                        "vessel_class": "Class A",
                        "imo_number": "9460887",
                        "ship_length": 213,
                        "destination": "BRISTOL",
                        "start_time": "2026-10-15T10:00:00Z",
                        "end_time": "2026-10-15T10:30:00Z",
                        "duration_seconds": 1800,
                        "max_sog_knots": 15.0,
                        "min_distance_km": 0.8,
                        "was_moored": False,
                        "moored_duration_seconds": 0,
                    }
                )

                # Verify get_counts on Monday morning
                counts = await db.get_counts(now=ref_monday)
                # Today (Monday 00:00 - 09:00) has 0 transits
                self.assertEqual(counts["today"], 0)
                self.assertEqual(counts["breakdown"]["today"]["unique_vessels"], 0)
                # Past 7 days includes Sunday night and Thursday -> 2 transits, 2 unique vessels
                self.assertEqual(counts["this_week"], 2)
                self.assertEqual(counts["breakdown"]["this_week"]["unique_vessels"], 2)
                # Past 24h has 1 transit (Sunday night)
                self.assertEqual(counts["past_24h"], 1)
                self.assertEqual(counts["story_preview"]["preview_mmsi"], 538008523)

                # Test 24-hour story report with an active live session
                active_live = [
                    {
                        "mmsi": 235092211,
                        "vessel_name": "AVONMOUTH TRADER",
                        "vessel_type": "Cargo Ship",
                        "vessel_class": "Class A",
                        "imo_number": "9811012",
                        "ship_length": 294,
                        "destination": "AVONMOUTH",
                        "first_seen": "2026-10-19T08:50:00Z",
                        "last_seen": "2026-10-19T08:55:00Z",
                        "duration_seconds": 300,
                        "sog": 11.8,
                        "max_sog_knots": 11.8,
                        "min_distance_km": 0.5,
                        "was_moored": False,
                        "moored_seconds": 0,
                    }
                ]

                report = await db.get_daily_report(active_sessions=active_live, now=ref_monday)
                self.assertEqual(report["period"], "Last 24 Hours")
                self.assertTrue(report["is_rolling_24h"])
                # 2 featured vessels: ION M (past) and AVONMOUTH TRADER (live)
                ships = report["ships"]
                self.assertEqual(len(ships), 2)

                live_ship = next(s for s in ships if s["mmsi"] == 235092211)
                self.assertTrue(live_ship["is_live"])

                past_ship = next(s for s in ships if s["mmsi"] == 538008523)
                self.assertFalse(past_ship["is_live"])
            finally:
                await db.close()

    def test_normalize_vessel_type(self) -> None:
        """Verify verbose ship type strings are shortened into concise categories."""
        from app.ais_constants import normalize_vessel_type

        self.assertEqual(
            normalize_vessel_type("Cargo ships - No additional information"),
            "Cargo Ship",
        )
        self.assertEqual(
            normalize_vessel_type("Tanker(s) - all ships of this type"),
            "Tanker",
        )
        self.assertEqual(
            normalize_vessel_type("Passenger ships - all ships of this type"),
            "Passenger Ship",
        )
        self.assertEqual(
            normalize_vessel_type("High speed craft (HSC), all ships of this type"),
            "High-Speed Craft",
        )
        self.assertEqual(
            normalize_vessel_type("Dredging or underwater ops"),
            "Dredging",
        )
        self.assertEqual(normalize_vessel_type("Tug"), "Tug")
        self.assertEqual(normalize_vessel_type(70), "Cargo Ship")
        self.assertEqual(normalize_vessel_type(80), "Tanker")
        self.assertEqual(normalize_vessel_type(60), "Passenger Ship")
        self.assertIsNone(normalize_vessel_type(None))
        self.assertIsNone(normalize_vessel_type("Unknown"))

    async def test_live_snapshot_first_seen_ordering(self) -> None:
        """Verify Currently in View table orders by first_seen descending with newest on top."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_file = Path(tmpdir) / "sort_test.db"
            settings = Settings(
                DB_PATH=str(db_file),
                GEOFENCE_MODE="RADIUS",
                HOME_LAT=51.0500,
                HOME_LON=1.5000,
                RADIUS_KM=20.0,
            )
            db = Database(settings.db_path)
            await db.connect()
            geo = Geofence(settings)
            tracker = TransitTracker(settings, db, geo)

            try:
                t0 = datetime(2026, 10, 19, 10, 0, 0, tzinfo=timezone.utc)
                t1 = datetime(2026, 10, 19, 10, 5, 0, tzinfo=timezone.utc)
                t2 = datetime(2026, 10, 19, 10, 10, 0, tzinfo=timezone.utc)

                # Ship A enters at 10:00
                await tracker.process_normalized_message(
                    {
                        "mmsi": 111111111,
                        "vessel_name": "EARLIER SHIP",
                        "latitude": 51.05,
                        "longitude": 1.50,
                        "sog": 10.0,
                        "timestamp": t0,
                    }
                )

                # Ship B enters at 10:05 (newer)
                await tracker.process_normalized_message(
                    {
                        "mmsi": 222222222,
                        "vessel_name": "NEWER SHIP",
                        "latitude": 51.05,
                        "longitude": 1.50,
                        "sog": 12.0,
                        "timestamp": t1,
                    }
                )

                # Ship A receives ping at 10:10 (updating last_seen to t2)
                await tracker.process_normalized_message(
                    {
                        "mmsi": 111111111,
                        "latitude": 51.051,
                        "longitude": 1.501,
                        "sog": 10.2,
                        "timestamp": t2,
                    }
                )

                # Live snapshot must have NEWER SHIP first because first_seen t1 > t0
                snap = tracker.get_live_snapshot(now=t2)
                vessels = snap["vessels"]
                self.assertEqual(len(vessels), 2)
                self.assertEqual(vessels[0]["mmsi"], 222222222)
                self.assertEqual(vessels[1]["mmsi"], 111111111)
            finally:
                await db.close()

    async def test_photo_deduplication_and_partial_urls(self) -> None:
        """Verify duplicate photos are purged and only existing photo URLs are returned."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_file = Path(tmpdir) / "test_photos.db"
            photos_dir = Path(tmpdir) / "photos"
            db = Database(str(db_file))
            await db.connect()
            try:
                pm = PhotoManager(db, photos_dir=str(photos_dir))
                vessel_dir = photos_dir / "232002807"
                vessel_dir.mkdir(parents=True, exist_ok=True)

                # Write 1.jpg and 2.jpg as identical duplicates, 3.jpg as distinct photo
                img1_bytes = b"\xff\xd8\xff\xe0" + b"X" * 3000
                img2_bytes = b"\xff\xd8\xff\xe0" + b"X" * 3000  # Duplicate of 1
                img3_bytes = b"\xff\xd8\xff\xe0" + b"Y" * 4000  # Unique

                (vessel_dir / "1.jpg").write_bytes(img1_bytes)
                (vessel_dir / "2.jpg").write_bytes(img2_bytes)
                (vessel_dir / "3.jpg").write_bytes(img3_bytes)

                existing = pm.get_existing_files(232002807, allow_svg=False)
                # Excess 2.jpg and 3.jpg should be pruned, leaving 1 photo
                self.assertEqual(len(existing), 1)
                self.assertTrue((vessel_dir / "1.jpg").exists())
                self.assertFalse((vessel_dir / "2.jpg").exists())
                self.assertFalse((vessel_dir / "3.jpg").exists())

                urls = pm.get_photo_urls(232002807)
                self.assertEqual(urls, ["/api/photos/232002807/1"])
            finally:
                await db.close()

    async def test_live_ship_chronology_updated_to_latest_passing(self) -> None:
        """Verify that a live ship that already passed earlier updates its chronology to the latest passing."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_file = Path(tmpdir) / "test_chronology.db"
            db = Database(str(db_file))
            await db.connect()
            try:
                now_utc = datetime.now(timezone.utc)
                # Ship 1 passed 8 hours ago
                t_earlier_start = (now_utc - timedelta(hours=8)).strftime("%Y-%m-%dT%H:%M:%SZ")
                t_earlier_end = (now_utc - timedelta(hours=7, minutes=30)).strftime("%Y-%m-%dT%H:%M:%SZ")
                # Ship 2 passed 4 hours ago
                t_ship2_start = (now_utc - timedelta(hours=4)).strftime("%Y-%m-%dT%H:%M:%SZ")
                t_ship2_end = (now_utc - timedelta(hours=3, minutes=30)).strftime("%Y-%m-%dT%H:%M:%SZ")

                await db.insert_transit(
                    {
                        "mmsi": 111111111,
                        "vessel_name": "REPEAT SHIP",
                        "vessel_type": "Cargo Ship",
                        "ship_length": 200,
                        "start_time": t_earlier_start,
                        "end_time": t_earlier_end,
                        "duration_seconds": 1800,
                        "max_sog_knots": 12.0,
                        "min_distance_km": 3.0,
                    }
                )

                await db.insert_transit(
                    {
                        "mmsi": 222222222,
                        "vessel_name": "INTERMEDIATE SHIP",
                        "vessel_type": "Tanker",
                        "ship_length": 190,
                        "start_time": t_ship2_start,
                        "end_time": t_ship2_end,
                        "duration_seconds": 1800,
                        "max_sog_knots": 11.0,
                        "min_distance_km": 2.5,
                    }
                )

                # Ship 1 enters geofence again right now (10 minutes ago, LIVE)
                t_live_start = (now_utc - timedelta(minutes=10)).strftime("%Y-%m-%dT%H:%M:%SZ")
                t_live_last = now_utc.strftime("%Y-%m-%dT%H:%M:%SZ")
                active_sessions = [
                    {
                        "mmsi": 111111111,
                        "vessel_name": "REPEAT SHIP",
                        "vessel_type": "Cargo Ship",
                        "ship_length": 200,
                        "first_seen": t_live_start,
                        "last_seen": t_live_last,
                        "duration_seconds": 600,
                        "max_sog_knots": 14.5,
                        "min_distance_km": 1.8,
                    }
                ]

                report = await db.get_daily_report(active_sessions=active_sessions)
                ships = report.get("ships", [])
                self.assertEqual(len(ships), 2)

                # Since Ship 1 is LIVE, its chronology must be updated to its latest passing (t_live_start)
                # Ship 2 (4 hours ago) must appear first in chronological order, followed by Ship 1 (10 mins ago)
                self.assertEqual(ships[0]["mmsi"], 222222222)
                self.assertEqual(ships[1]["mmsi"], 111111111)
                self.assertTrue(ships[1]["is_live"])
                self.assertEqual(ships[1]["start_time"], t_live_start)
            finally:
                await db.close()

    async def test_daily_report_summary_all_unique_and_running_order(self) -> None:
        """Verify summary all_unique_ships (first appearance ordering & pass count) and all_transits running order."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_file = Path(tmpdir) / "summary_test.db"
            db = Database(str(db_file))
            await db.connect()

            try:
                # Insert transits with recurring passes
                records = [
                    # Ship A (300m): Pass 1 at 07:00
                    {
                        "mmsi": 111000111,
                        "vessel_name": "CARRIER ALPHA",
                        "vessel_type": "Cargo Ship",
                        "ship_length": 300,
                        "start_time": "2026-10-18T07:00:00Z",
                        "end_time": "2026-10-18T07:30:00Z",
                        "duration_seconds": 1800,
                        "max_sog_knots": 14.0,
                    },
                    # Ship B (200m): Pass 1 at 08:30
                    {
                        "mmsi": 222000222,
                        "vessel_name": "FERRY BETA",
                        "vessel_type": "Passenger Ship",
                        "ship_length": 200,
                        "start_time": "2026-10-18T08:30:00Z",
                        "end_time": "2026-10-18T09:00:00Z",
                        "duration_seconds": 1800,
                        "max_sog_knots": 18.0,
                    },
                    # Ship C (100m): Pass 1 at 11:00 (single pass)
                    {
                        "mmsi": 333000333,
                        "vessel_name": "TUG GAMMA",
                        "vessel_type": "Tug",
                        "ship_length": 100,
                        "start_time": "2026-10-18T11:00:00Z",
                        "end_time": "2026-10-18T11:45:00Z",
                        "duration_seconds": 2700,
                        "max_sog_knots": 9.5,
                    },
                    # Ship A: Pass 2 at 14:00
                    {
                        "mmsi": 111000111,
                        "vessel_name": "CARRIER ALPHA",
                        "vessel_type": "Cargo Ship",
                        "ship_length": 300,
                        "start_time": "2026-10-18T14:00:00Z",
                        "end_time": "2026-10-18T14:30:00Z",
                        "duration_seconds": 1800,
                        "max_sog_knots": 15.2,
                    },
                    # Ship B: Pass 2 at 18:00
                    {
                        "mmsi": 222000222,
                        "vessel_name": "FERRY BETA",
                        "vessel_type": "Passenger Ship",
                        "ship_length": 200,
                        "start_time": "2026-10-18T18:00:00Z",
                        "end_time": "2026-10-18T18:30:00Z",
                        "duration_seconds": 1800,
                        "max_sog_knots": 17.5,
                    },
                    # Ship A: Pass 3 at 21:00
                    {
                        "mmsi": 111000111,
                        "vessel_name": "CARRIER ALPHA",
                        "vessel_type": "Cargo Ship",
                        "ship_length": 300,
                        "start_time": "2026-10-18T21:00:00Z",
                        "end_time": "2026-10-18T21:30:00Z",
                        "duration_seconds": 1800,
                        "max_sog_knots": 13.8,
                    },
                ]

                for rec in records:
                    await db.insert_transit(rec)

                # Set ship_count = 1 so only CARRIER ALPHA (300m) is featured in story slides
                report = await db.get_daily_report(ship_count=1, target_date="2026-10-18")

                # 1. Story slide count: exactly 1 featured ship
                self.assertEqual(len(report["ships"]), 1)
                self.assertEqual(report["ships"][0]["mmsi"], 111000111)

                # 2. all_unique_ships: all 3 ships, ordered strictly by FIRST appearance time
                unique_ships = report["all_unique_ships"]
                self.assertEqual(len(unique_ships), 3)

                # Order: ALPHA (07:00), BETA (08:30), GAMMA (11:00)
                self.assertEqual(unique_ships[0]["mmsi"], 111000111)
                self.assertEqual(unique_ships[0]["transit_count_today"], 3)
                self.assertEqual(unique_ships[0]["first_start_time"], "2026-10-18T07:00:00Z")
                self.assertTrue(unique_ships[0]["in_story"])
                self.assertEqual(unique_ships[0]["story_slide_idx"], 0)

                self.assertEqual(unique_ships[1]["mmsi"], 222000222)
                self.assertEqual(unique_ships[1]["transit_count_today"], 2)
                self.assertEqual(unique_ships[1]["first_start_time"], "2026-10-18T08:30:00Z")
                self.assertFalse(unique_ships[1]["in_story"])
                self.assertIsNone(unique_ships[1]["story_slide_idx"])

                self.assertEqual(unique_ships[2]["mmsi"], 333000333)
                self.assertEqual(unique_ships[2]["transit_count_today"], 1)
                self.assertEqual(unique_ships[2]["first_start_time"], "2026-10-18T11:00:00Z")
                self.assertFalse(unique_ships[2]["in_story"])

                # 3. all_transits: all 6 passages in top-to-bottom chronological running order
                all_transits = report["all_transits"]
                self.assertEqual(len(all_transits), 6)

                expected_running = [
                    (111000111, "2026-10-18T07:00:00Z", True),
                    (222000222, "2026-10-18T08:30:00Z", False),
                    (333000333, "2026-10-18T11:00:00Z", False),
                    (111000111, "2026-10-18T14:00:00Z", True),
                    (222000222, "2026-10-18T18:00:00Z", False),
                    (111000111, "2026-10-18T21:00:00Z", True),
                ]

                for idx, (exp_mmsi, exp_time, exp_in_story) in enumerate(expected_running):
                    self.assertEqual(all_transits[idx]["mmsi"], exp_mmsi)
                    self.assertEqual(all_transits[idx]["start_time"], exp_time)
                    self.assertEqual(all_transits[idx]["in_story"], exp_in_story)
                    if exp_in_story:
                        self.assertEqual(all_transits[idx]["story_slide_idx"], 0)

                # 4. Summary dict contains identical keys
                self.assertEqual(report["summary"]["all_unique_ships"], unique_ships)
                self.assertEqual(report["summary"]["all_transits"], all_transits)
            finally:
                await db.close()

    async def test_leaderboard_longest_ships_and_cpa(self) -> None:
        """Verify leaderboards for longest ships and closest CPA."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_file = Path(tmpdir) / "lb_test.db"
            db = Database(str(db_file))
            await db.connect()
            try:
                # Ship A (mmsi 100): length 350m, 2 transits (CPA 2.5km and CPA 0.4km)
                await db.insert_transit({
                    "mmsi": 100,
                    "vessel_name": "BIG CARGO",
                    "vessel_type": "Cargo Ship",
                    "ship_length": 350,
                    "max_sog_knots": 14.0,
                    "min_distance_km": 2.5,
                    "start_time": "2026-10-18T10:00:00Z",
                    "end_time": "2026-10-18T10:30:00Z",
                    "duration_seconds": 1800,
                })
                await db.insert_transit({
                    "mmsi": 100,
                    "vessel_name": "BIG CARGO",
                    "vessel_type": "Cargo Ship",
                    "ship_length": 350,
                    "max_sog_knots": 15.2,
                    "min_distance_km": 0.4,
                    "start_time": "2026-10-18T15:00:00Z",
                    "end_time": "2026-10-18T15:30:00Z",
                    "duration_seconds": 1800,
                })

                # Ship B (mmsi 200): length 120m, CPA 1.1km
                await db.insert_transit({
                    "mmsi": 200,
                    "vessel_name": "MEDIUM TANKER",
                    "vessel_type": "Tanker",
                    "ship_length": 120,
                    "max_sog_knots": 11.5,
                    "min_distance_km": 1.1,
                    "start_time": "2026-10-18T11:00:00Z",
                    "end_time": "2026-10-18T11:45:00Z",
                    "duration_seconds": 2700,
                })

                # Ship C (mmsi 300): length 400m, CPA 3.8km
                await db.insert_transit({
                    "mmsi": 300,
                    "vessel_name": "MEGA SHIP",
                    "vessel_type": "Cargo Ship",
                    "ship_length": 400,
                    "max_sog_knots": 18.0,
                    "min_distance_km": 3.8,
                    "start_time": "2026-10-18T12:00:00Z",
                    "end_time": "2026-10-18T12:40:00Z",
                    "duration_seconds": 2400,
                })

                # Ship D (mmsi 400): unknown length (None), CPA 0.1km
                await db.insert_transit({
                    "mmsi": 400,
                    "vessel_name": "CLOSE TUG",
                    "vessel_type": "Tug",
                    "ship_length": None,
                    "max_sog_knots": 8.0,
                    "min_distance_km": 0.1,
                    "start_time": "2026-10-18T13:00:00Z",
                    "end_time": "2026-10-18T13:20:00Z",
                    "duration_seconds": 1200,
                })

                lb = await db.get_leaderboards(limit=10)

                # 1. Longest Ships: Mega Ship (400m) > Big Cargo (350m) > Medium Tanker (120m)
                # Ship D (None length) excluded. Big Cargo appears once.
                longest = lb["longest_ships"]
                self.assertEqual(len(longest), 3)
                self.assertEqual(longest[0]["mmsi"], 300)
                self.assertEqual(longest[0]["vessel_name"], "MEGA SHIP")
                self.assertEqual(longest[0]["ship_length"], 400)
                self.assertEqual(longest[1]["mmsi"], 100)
                self.assertEqual(longest[1]["vessel_name"], "BIG CARGO")
                self.assertEqual(longest[1]["ship_length"], 350)
                self.assertEqual(longest[2]["mmsi"], 200)
                self.assertEqual(longest[2]["vessel_name"], "MEDIUM TANKER")
                self.assertEqual(longest[2]["ship_length"], 120)

                # 2. Closest CPA: Close Tug (0.1km) < Big Cargo (0.4km) < Medium Tanker (1.1km) < Mega Ship (3.8km)
                # Big Cargo appears once with its closest CPA (0.4km).
                cpa = lb["closest_cpa"]
                self.assertEqual(len(cpa), 4)
                self.assertEqual(cpa[0]["mmsi"], 400)
                self.assertEqual(cpa[0]["vessel_name"], "CLOSE TUG")
                self.assertAlmostEqual(cpa[0]["min_distance_km"], 0.1)
                self.assertEqual(cpa[1]["mmsi"], 100)
                self.assertEqual(cpa[1]["vessel_name"], "BIG CARGO")
                self.assertAlmostEqual(cpa[1]["min_distance_km"], 0.4)
                self.assertEqual(cpa[2]["mmsi"], 200)
                self.assertEqual(cpa[2]["vessel_name"], "MEDIUM TANKER")
                self.assertAlmostEqual(cpa[2]["min_distance_km"], 1.1)
                self.assertEqual(cpa[3]["mmsi"], 300)
                self.assertEqual(cpa[3]["vessel_name"], "MEGA SHIP")
                self.assertAlmostEqual(cpa[3]["min_distance_km"], 3.8)

                # 3. Check alias
                self.assertEqual(lb["cpa_leaderboard"], cpa)

                # 4. Time in Zone Leaderboard: Big Cargo (3600s) > Medium Tanker (2700s) > Mega Ship (2400s) > Close Tug (1200s)
                tiz = lb["time_in_zone"]
                self.assertEqual(len(tiz), 4)
                self.assertEqual(tiz[0]["mmsi"], 100)
                self.assertEqual(tiz[0]["vessel_name"], "BIG CARGO")
                self.assertEqual(tiz[0]["duration_seconds"], 3600)
                self.assertEqual(tiz[0]["transit_count"], 2)
                self.assertEqual(tiz[1]["mmsi"], 200)
                self.assertEqual(tiz[1]["vessel_name"], "MEDIUM TANKER")
                self.assertEqual(tiz[1]["duration_seconds"], 2700)
                self.assertEqual(tiz[1]["transit_count"], 1)
                self.assertEqual(tiz[2]["mmsi"], 300)
                self.assertEqual(tiz[2]["vessel_name"], "MEGA SHIP")
                self.assertEqual(tiz[2]["duration_seconds"], 2400)
                self.assertEqual(tiz[2]["transit_count"], 1)
                self.assertEqual(tiz[3]["mmsi"], 400)
                self.assertEqual(tiz[3]["vessel_name"], "CLOSE TUG")
                self.assertEqual(tiz[3]["duration_seconds"], 1200)
                self.assertEqual(tiz[3]["transit_count"], 1)
                self.assertEqual(lb["time_in_zone_leaderboard"], tiz)
            finally:
                await db.close()

    async def test_leaderboard_widest_and_deepest_draught_ships(self) -> None:
        """Verify leaderboards for widest ships and deepest draught ships."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_file = Path(tmpdir) / "lb_dim_test.db"
            db = Database(str(db_file))
            await db.connect()
            try:
                # Ship A (mmsi 100): 2 transits with different widths/draughts
                await db.insert_transit({
                    "mmsi": 100,
                    "vessel_name": "WIDE CARGO",
                    "vessel_type": "Cargo Ship",
                    "ship_length": 300,
                    "ship_width": 45,
                    "draught": 11.2,
                    "max_sog_knots": 14.0,
                    "min_distance_km": 1.2,
                    "start_time": "2026-10-18T10:00:00Z",
                    "end_time": "2026-10-18T10:30:00Z",
                    "duration_seconds": 1800,
                })
                await db.insert_transit({
                    "mmsi": 100,
                    "vessel_name": "WIDE CARGO",
                    "vessel_type": "Cargo Ship",
                    "ship_length": 300,
                    "ship_width": 48,
                    "draught": 13.8,
                    "max_sog_knots": 15.0,
                    "min_distance_km": 0.8,
                    "start_time": "2026-10-18T12:00:00Z",
                    "end_time": "2026-10-18T12:30:00Z",
                    "duration_seconds": 1800,
                })
                # Ship B (mmsi 200): wider than A, shallower draught
                await db.insert_transit({
                    "mmsi": 200,
                    "vessel_name": "BEAMY BARGE",
                    "vessel_type": "Cargo Ship",
                    "ship_length": 220,
                    "ship_width": 58,
                    "draught": 8.5,
                    "max_sog_knots": 10.0,
                    "min_distance_km": 1.5,
                    "start_time": "2026-10-18T11:00:00Z",
                    "end_time": "2026-10-18T11:40:00Z",
                    "duration_seconds": 2400,
                })
                # Ship C (mmsi 300): deepest draught, narrower width
                await db.insert_transit({
                    "mmsi": 300,
                    "vessel_name": "DEEP TANKER",
                    "vessel_type": "Tanker",
                    "ship_length": 280,
                    "ship_width": 42,
                    "draught": 16.4,
                    "max_sog_knots": 13.5,
                    "min_distance_km": 2.0,
                    "start_time": "2026-10-18T13:00:00Z",
                    "end_time": "2026-10-18T13:30:00Z",
                    "duration_seconds": 1800,
                })
                # Ship D (mmsi 400): zero/null width and draught -> excluded
                await db.insert_transit({
                    "mmsi": 400,
                    "vessel_name": "SMALL TUG",
                    "vessel_type": "Tug",
                    "ship_length": 30,
                    "ship_width": 0,
                    "draught": None,
                    "max_sog_knots": 9.0,
                    "min_distance_km": 0.5,
                    "start_time": "2026-10-18T14:00:00Z",
                    "end_time": "2026-10-18T14:20:00Z",
                    "duration_seconds": 1200,
                })

                lb = await db.get_leaderboards(limit=10)

                widest = lb["widest_ships"]
                self.assertEqual(len(widest), 3)
                self.assertEqual(widest[0]["mmsi"], 200)
                self.assertEqual(widest[0]["ship_width"], 58)
                self.assertEqual(widest[1]["mmsi"], 100)
                self.assertEqual(widest[1]["ship_width"], 48)
                self.assertEqual(widest[2]["mmsi"], 300)
                self.assertEqual(widest[2]["ship_width"], 42)

                deepest = lb["deepest_draught_ships"]
                self.assertEqual(len(deepest), 3)
                self.assertEqual(deepest[0]["mmsi"], 300)
                self.assertAlmostEqual(deepest[0]["draught"], 16.4)
                self.assertEqual(deepest[1]["mmsi"], 100)
                self.assertAlmostEqual(deepest[1]["draught"], 13.8)
                self.assertEqual(deepest[2]["mmsi"], 200)
                self.assertAlmostEqual(deepest[2]["draught"], 8.5)
            finally:
                await db.close()

    async def test_leaderboard_longest_moored_combined_running_total(self) -> None:
        """Verify longest moored leaderboard combines moored time as running total and deduplicates by vessel."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_file = Path(tmpdir) / "lb_moored_test.db"
            db = Database(str(db_file))
            await db.connect()
            try:
                # Vessel A (mmsi 232011021): 3 moored transits
                await db.insert_transit({
                    "mmsi": 232011021,
                    "vessel_name": "SVITZER AVON",
                    "vessel_type": "Tug",
                    "ship_length": 30,
                    "max_sog_knots": 8.5,
                    "min_distance_km": 0.5,
                    "was_moored": 1,
                    "moored_duration_seconds": 2139,
                    "duration_seconds": 2139,
                    "start_time": "2026-11-01T10:00:00Z",
                    "end_time": "2026-11-01T10:35:39Z",
                })
                await db.insert_transit({
                    "mmsi": 232011021,
                    "vessel_name": "SVITZER AVON",
                    "vessel_type": "Tug",
                    "ship_length": 30,
                    "max_sog_knots": 7.2,
                    "min_distance_km": 0.6,
                    "was_moored": 1,
                    "moored_duration_seconds": 1831,
                    "duration_seconds": 1831,
                    "start_time": "2026-11-01T12:00:00Z",
                    "end_time": "2026-11-01T12:30:31Z",
                })
                await db.insert_transit({
                    "mmsi": 232011021,
                    "vessel_name": "SVITZER AVON",
                    "vessel_type": "Tug",
                    "ship_length": 30,
                    "max_sog_knots": 6.8,
                    "min_distance_km": 0.4,
                    "was_moored": 1,
                    "moored_duration_seconds": 1739,
                    "duration_seconds": 1739,
                    "start_time": "2026-11-01T14:00:00Z",
                    "end_time": "2026-11-01T14:28:59Z",
                })

                # Vessel B (mmsi 999999999): 1 moored transit of 3000s
                await db.insert_transit({
                    "mmsi": 999999999,
                    "vessel_name": "ANCHORED FERRY",
                    "vessel_type": "Ferry",
                    "ship_length": 150,
                    "max_sog_knots": 12.0,
                    "min_distance_km": 1.2,
                    "was_moored": 1,
                    "moored_duration_seconds": 3000,
                    "duration_seconds": 4000,
                    "start_time": "2026-11-01T08:00:00Z",
                    "end_time": "2026-11-01T09:06:40Z",
                })

                # Vessel C (mmsi 888888888): unmoored transit (should be excluded)
                await db.insert_transit({
                    "mmsi": 888888888,
                    "vessel_name": "FAST BOAT",
                    "vessel_type": "Pleasure Craft",
                    "ship_length": 15,
                    "max_sog_knots": 25.0,
                    "min_distance_km": 0.3,
                    "was_moored": 0,
                    "moored_duration_seconds": 0,
                    "duration_seconds": 600,
                    "start_time": "2026-11-01T16:00:00Z",
                    "end_time": "2026-11-01T16:10:00Z",
                })

                lb = await db.get_leaderboards(limit=10)
                moored = lb["longest_moored_vessels"]

                # SVITZER AVON appears only once, combined: 2139 + 1831 + 1739 = 5709s
                self.assertEqual(len(moored), 2)
                self.assertEqual(moored[0]["mmsi"], 232011021)
                self.assertEqual(moored[0]["vessel_name"], "SVITZER AVON")
                self.assertEqual(moored[0]["moored_duration_seconds"], 5709)
                self.assertEqual(moored[0]["duration_seconds"], 5709)

                # ANCHORED FERRY is #2
                self.assertEqual(moored[1]["mmsi"], 999999999)
                self.assertEqual(moored[1]["vessel_name"], "ANCHORED FERRY")
                self.assertEqual(moored[1]["moored_duration_seconds"], 3000)
                self.assertEqual(moored[1]["duration_seconds"], 4000)
            finally:
                await db.close()

    async def test_leaderboards_flags_categories_and_day_of_week(self) -> None:
        """Verify leaderboards for top flags, vessel categories, and busiest days of the week."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_file = Path(tmpdir) / "lb_new_test.db"
            db = Database(str(db_file))
            await db.connect()
            try:
                # Sunday = 2026-10-25, Monday = 2026-10-26
                # 235 = United Kingdom, 351 = Panama, 636 = Liberia
                await db.insert_transit({
                    "mmsi": 235081100,
                    "vessel_name": "UK QUEEN",
                    "vessel_type": "Passenger Ship",
                    "start_time": "2026-10-25T10:00:00Z",
                    "end_time": "2026-10-25T10:30:00Z",
                    "duration_seconds": 1800,
                })
                await db.insert_transit({
                    "mmsi": 235081100,
                    "vessel_name": "UK QUEEN",
                    "vessel_type": "Passenger Ship",
                    "start_time": "2026-10-25T14:00:00Z",
                    "end_time": "2026-10-25T14:30:00Z",
                    "duration_seconds": 1800,
                })
                await db.insert_transit({
                    "mmsi": 351111222,
                    "vessel_name": "PANAMA BULKER",
                    "vessel_type": "Cargo Ship",
                    "start_time": "2026-10-25T12:00:00Z",
                    "end_time": "2026-10-25T12:45:00Z",
                    "duration_seconds": 2700,
                })
                await db.insert_transit({
                    "mmsi": 636333444,
                    "vessel_name": "LIBERIA TANKER",
                    "vessel_type": "Tanker",
                    "start_time": "2026-10-26T08:00:00Z",
                    "end_time": "2026-10-26T08:40:00Z",
                    "duration_seconds": 2400,
                })

                lb = await db.get_leaderboards(limit=10)

                # 1. Top Flags
                flags = lb["top_flags"]
                self.assertGreaterEqual(len(flags), 3)
                self.assertEqual(flags[0]["country_name"], "United Kingdom")
                self.assertEqual(flags[0]["flag_emoji"], "🇬🇧")
                self.assertEqual(flags[0]["transit_count"], 2)
                self.assertEqual(flags[0]["top_vessel_name"], "UK QUEEN")
                self.assertEqual(flags[0]["top_vessel_mmsi"], 235081100)

                # Alias check
                self.assertEqual(lb["flag_leaderboard"], flags)

                # 2. Top Categories
                cats = lb["top_categories"]
                self.assertGreaterEqual(len(cats), 3)
                self.assertEqual(cats[0]["category"], "Passenger Ship")
                self.assertEqual(cats[0]["transit_count"], 2)
                self.assertEqual(cats[0]["top_vessel_name"], "UK QUEEN")
                self.assertEqual(cats[0]["top_vessel_mmsi"], 235081100)

                # Alias check
                self.assertEqual(lb["category_leaderboard"], cats)

                # 3. Busiest Days of the Week (Sunday has 3, Monday has 1)
                dow = lb["busiest_days_of_week"]
                self.assertGreaterEqual(len(dow), 2)
                self.assertEqual(dow[0]["day_name"], "Sunday")
                self.assertEqual(dow[0]["transit_count"], 3)
                self.assertEqual(dow[0]["top_vessel_name"], "UK QUEEN")
                self.assertEqual(dow[1]["day_name"], "Monday")
                self.assertEqual(dow[1]["transit_count"], 1)
                self.assertEqual(dow[1]["top_vessel_name"], "LIBERIA TANKER")

                # Alias check
                self.assertEqual(lb["day_of_week_leaderboard"], dow)
            finally:
                await db.close()

    async def test_system_settings_db_persistence(self) -> None:
        """Verify saving and retrieving system settings to/from SQLite app_settings."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = str(Path(tmpdir) / "test_settings.db")
            db = Database(db_path)
            await db.connect()

            try:
                # Initially empty
                init_settings = await db.get_system_settings()
                self.assertEqual(init_settings, {})

                # Update with bounding box, home coords, moored threshold, class b, etc.
                updates = {
                    "geofence_mode": "BBOX",
                    "lat_min": 51.40,
                    "lat_max": 51.60,
                    "lon_min": -2.90,
                    "lon_max": -2.70,
                    "home_address": "Bristol Floating Harbour",
                    "home_lat": 51.50,
                    "home_lon": -2.80,
                    "radius_km": 20.0,
                    "moored_sog_threshold_knots": 0.8,
                    "include_class_b": False,
                    "session_timeout_minutes": 25.0,
                    "vessel_watchlist": "235081100, 235092211",
                }
                res = await db.update_system_settings(updates)
                self.assertEqual(res["geofence_mode"], "BBOX")
                self.assertAlmostEqual(res["lat_min"], 51.40)
                self.assertAlmostEqual(res["lat_max"], 51.60)
                self.assertAlmostEqual(res["lon_min"], -2.90)
                self.assertAlmostEqual(res["lon_max"], -2.70)
                self.assertEqual(res["home_address"], "Bristol Floating Harbour")
                self.assertAlmostEqual(res["home_lat"], 51.50)
                self.assertAlmostEqual(res["home_lon"], -2.80)
                self.assertAlmostEqual(res["radius_km"], 20.0)
                self.assertAlmostEqual(res["moored_sog_threshold_knots"], 0.8)
                self.assertFalse(res["include_class_b"])
                self.assertAlmostEqual(res["session_timeout_minutes"], 25.0)
                self.assertEqual(res["vessel_watchlist"], "235081100, 235092211")

                # Disconnect and reconnect (simulating server restart)
                await db.close()

                db2 = Database(db_path)
                await db2.connect()
                try:
                    reloaded = await db2.get_system_settings()
                    self.assertEqual(reloaded["geofence_mode"], "BBOX")
                    self.assertEqual(reloaded["home_address"], "Bristol Floating Harbour")
                    self.assertAlmostEqual(reloaded["lat_min"], 51.40)
                    self.assertFalse(reloaded["include_class_b"])
                    self.assertAlmostEqual(reloaded["moored_sog_threshold_knots"], 0.8)

                    # Reset system settings and verify cleared
                    await db2.reset_system_settings()
                    after_reset = await db2.get_system_settings()
                    self.assertEqual(after_reset, {})
                finally:
                    await db2.close()
            finally:
                if db._conn:
                    await db.close()

    async def test_geofence_mode_none_persistence(self) -> None:
        """Verify geofence_mode='NONE' persists across DB reconnect and Settings.apply_overrides."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = str(Path(tmpdir) / "test_geofence_none.db")
            db = Database(db_path)
            await db.connect()
            try:
                res = await db.update_system_settings({"geofence_mode": "NONE"})
                self.assertEqual(res["geofence_mode"], "NONE")
                await db.close()

                db2 = Database(db_path)
                await db2.connect()
                try:
                    reloaded = await db2.get_system_settings()
                    self.assertEqual(reloaded["geofence_mode"], "NONE")

                    cfg = Settings(geofence_mode="AUTO")
                    cfg.apply_overrides(reloaded)
                    self.assertEqual(cfg.geofence_mode, "NONE")
                    self.assertEqual(cfg.effective_geofence_mode, "NONE")
                finally:
                    await db2.close()
            finally:
                if db._conn:
                    await db.close()

    async def test_database_stats(self) -> None:
        """Verify get_database_stats reports transit counts and human-readable file size."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = str(Path(tmpdir) / "test_stats.db")
            db = Database(db_path)
            await db.connect()
            try:
                stats = await db.get_database_stats()
                self.assertEqual(stats["total_records"], 0)
                self.assertIn("B", stats["total_size_human"])
                self.assertEqual(stats["db_path"], db_path)

                # Insert a dummy transit
                dummy = {
                    "mmsi": 235081100,
                    "vessel_name": "TEST SHIP",
                    "vessel_type": "Cargo Ship",
                    "vessel_class": "A",
                    "start_time": "2026-03-29T10:00:00+00:00",
                    "end_time": "2026-03-29T10:15:00+00:00",
                    "duration_seconds": 900,
                    "max_sog_knots": 12.0,
                    "min_distance_km": 3.5,
                    "was_moored": 0,
                    "moored_duration_seconds": 0,
                }
                await db.insert_transit(dummy)

                updated_stats = await db.get_database_stats()
                self.assertEqual(updated_stats["total_records"], 1)
                self.assertGreater(updated_stats["total_bytes"], 0)
            finally:
                if db._conn:
                    await db.close()

    def test_settings_apply_overrides_and_geofence_reload(self) -> None:
        """Verify dynamic in-memory application of config overrides and geofence reload."""
        settings = Settings(
            GEOFENCE_MODE="RADIUS",
            HOME_LAT=51.0500,
            HOME_LON=1.5000,
            RADIUS_KM=10.0,
            INCLUDE_CLASS_B=True,
            MOORED_SOG_THRESHOLD_KNOTS=0.5,
        )
        geo = Geofence(settings)
        self.assertEqual(geo.mode, "RADIUS")

        # Point inside the 10km radius
        inside, _, _ = geo.evaluate(51.06, 1.50)
        self.assertTrue(inside)

        # Apply overrides to switch to BBOX
        settings.apply_overrides({
            "geofence_mode": "BBOX",
            "lat_min": 51.47,
            "lat_max": 51.55,
            "lon_min": -2.85,
            "lon_max": -2.75,
            "home_lat": 51.51,
            "home_lon": -2.80,
            "include_class_b": False,
            "moored_sog_threshold_knots": 0.7,
        })
        geo.reload(settings)

        self.assertEqual(geo.mode, "BBOX")
        self.assertFalse(settings.include_class_b)
        self.assertAlmostEqual(settings.moored_sog_threshold_knots, 0.7)

        # Old Dover point (51.06, 1.50) is outside the new Bristol Channel bbox
        inside_old, clearly_out, _ = geo.evaluate(51.06, 1.50)
        self.assertFalse(inside_old)
        self.assertTrue(clearly_out)

        # Point inside new bbox (51.50, -2.80) is inside
        inside_new, clearly_out_new, dist = geo.evaluate(51.50, -2.80)
        self.assertTrue(inside_new)
        self.assertFalse(clearly_out_new)
        self.assertTrue(dist < 5.0)

        # Reset back to initial settings
        settings.reset_to_defaults(Settings(
            GEOFENCE_MODE="RADIUS",
            HOME_LAT=51.0500,
            HOME_LON=1.5000,
            RADIUS_KM=10.0,
            INCLUDE_CLASS_B=True,
            MOORED_SOG_THRESHOLD_KNOTS=0.5,
            LAT_MIN=None,
            LAT_MAX=None,
            LON_MIN=None,
            LON_MAX=None,
        ))
        geo.reload(settings)
        self.assertEqual(geo.mode, "RADIUS")
        self.assertTrue(settings.include_class_b)
        self.assertAlmostEqual(settings.moored_sog_threshold_knots, 0.5)
        self.assertAlmostEqual(settings.radius_km, 10.0)

    def test_sync_to_env_file(self) -> None:
        """Verify syncing updated settings back to .env file on disk."""
        with tempfile.TemporaryDirectory() as tmpdir:
            env_file = Path(tmpdir) / ".env"
            env_file.write_text(
                "# Initial config\n"
                "GEOFENCE_MODE=RADIUS\n"
                "LAT_MIN=\n"
                "INCLUDE_CLASS_B=true\n"
                "MOORED_SOG_THRESHOLD_KNOTS=0.5\n",
                encoding="utf-8",
            )

            success = sync_to_env_file(
                {
                    "geofence_mode": "BBOX",
                    "lat_min": 51.45,
                    "include_class_b": False,
                    "moored_sog_threshold_knots": 0.9,
                    "radius_km": 18.5,
                },
                env_path=env_file,
            )
            self.assertTrue(success)

            content = env_file.read_text(encoding="utf-8")
            self.assertIn("GEOFENCE_MODE=BBOX", content)
            self.assertIn("LAT_MIN=51.45", content)
            self.assertIn("INCLUDE_CLASS_B=false", content)
            self.assertIn("MOORED_SOG_THRESHOLD_KNOTS=0.9", content)
            self.assertIn("RADIUS_KM=18.5", content)
            self.assertIn("# Initial config", content)

    async def test_api_settings_update_route(self) -> None:
        """Verify POST /api/settings and GET /api/settings route handling."""
        try:
            from app.main import create_app
        except ImportError:
            self.skipTest("fastapi is not installed in bare host environment")

        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = str(Path(tmpdir) / "route_test.db")
            photos_dir = str(Path(tmpdir) / "photos")
            custom_settings = Settings(
                DB_PATH=db_path,
                GEOFENCE_MODE="RADIUS",
                HOME_LAT=51.05,
                HOME_LON=1.50,
            )
            app = create_app(custom_settings=custom_settings, photos_dir=photos_dir)

            get_settings = None
            post_settings = None
            post_reset = None
            post_restart = None
            for route in app.routes:
                path = getattr(route, "path", None)
                methods = getattr(route, "methods", set())
                if path == "/api/settings":
                    if "GET" in methods:
                        get_settings = route.endpoint
                    if "POST" in methods:
                        post_settings = route.endpoint
                elif path == "/api/settings/reset" and "POST" in methods:
                    post_reset = route.endpoint
                elif path == "/api/system/restart" and "POST" in methods:
                    post_restart = route.endpoint

            self.assertIsNotNone(get_settings)
            self.assertIsNotNone(post_settings)
            self.assertIsNotNone(post_reset)
            self.assertIsNotNone(post_restart)

            await app.state.db.connect()
            try:
                # Call GET /api/settings
                res = await get_settings()
                self.assertIn("config", res)
                self.assertIn("system", res)
                self.assertEqual(res["config"]["geofence_mode"], "RADIUS")
                self.assertFalse(res["has_custom_overrides"])
                self.assertEqual(res["overridden_keys"], [])

                # Mock Request for POST /api/settings
                class FakeRequest:
                    async def json(self):
                        return {
                            "geofence_mode": "BBOX",
                            "lat_min": 51.45,
                            "lat_max": 51.55,
                            "lon_min": -2.85,
                            "lon_max": -2.75,
                            "home_lat": 51.50,
                            "home_lon": -2.80,
                            "include_class_b": False,
                            "moored_sog_threshold_knots": 0.6,
                        }

                post_res = await post_settings(FakeRequest())
                self.assertEqual(post_res["status"], "ok")
                self.assertEqual(post_res["config"]["geofence_mode"], "BBOX")
                self.assertFalse(post_res["config"]["include_class_b"])
                self.assertAlmostEqual(post_res["config"]["lat_min"], 51.45)
                self.assertAlmostEqual(post_res["config"]["moored_sog_threshold_knots"], 0.6)
                self.assertTrue(post_res["has_custom_overrides"])

                # Verify geofence was live updated in-memory
                self.assertEqual(app.state.geofence.mode, "BBOX")
                self.assertAlmostEqual(app.state.geofence.lat_min, 51.45)

                # Reset back to environment defaults via POST /api/settings/reset
                reset_res = await post_reset()
                self.assertEqual(reset_res["status"], "ok")
                self.assertFalse(reset_res["has_custom_overrides"])
                self.assertEqual(reset_res["config"]["geofence_mode"], "RADIUS")
                self.assertTrue(reset_res["config"]["include_class_b"])
                self.assertEqual(app.state.geofence.mode, "RADIUS")

                # Verify restart endpoint returns status
                restart_res = await post_restart()
                self.assertEqual(restart_res["status"], "restarting")

                # Verify changelog endpoint
                get_changelog = None
                for route in app.routes:
                    if getattr(route, "path", None) == "/api/changelog" and "GET" in getattr(route, "methods", set()):
                        get_changelog = route.endpoint
                        break
                self.assertIsNotNone(get_changelog)
                cl_resp = await get_changelog()
                self.assertEqual(cl_resp.status_code, 200)
                self.assertIn("# Changelog", cl_resp.body.decode("utf-8"))
            finally:
                await app.state.db.close()

    async def test_api_settings_masks_credentials_and_api_keys(self) -> None:
        """Verify GET/POST/reset /api/settings mask secrets and preserve them on masked round-trip."""
        try:
            from app.main import create_app
        except ImportError:
            self.skipTest("fastapi is not installed in bare host environment")

        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = str(Path(tmpdir) / "mask_test.db")
            photos_dir = str(Path(tmpdir) / "photos")
            custom_settings = Settings(
                DB_PATH=db_path,
                GEOFENCE_MODE="RADIUS",
                HOME_LAT=51.05,
                HOME_LON=1.50,
                MQTT_PASSWORD="super-secret-mqtt",
                UKHO_API_KEY="ukho-secret-123",
                WORLDTIDES_API_KEY="wt-secret-456",
            )
            app = create_app(custom_settings=custom_settings, photos_dir=photos_dir)

            get_settings = None
            post_settings = None
            post_reset = None
            for route in app.routes:
                path = getattr(route, "path", None)
                methods = getattr(route, "methods", set())
                if path == "/api/settings":
                    if "GET" in methods:
                        get_settings = route.endpoint
                    if "POST" in methods:
                        post_settings = route.endpoint
                elif path == "/api/settings/reset" and "POST" in methods:
                    post_reset = route.endpoint

            self.assertIsNotNone(get_settings)
            self.assertIsNotNone(post_settings)
            self.assertIsNotNone(post_reset)

            await app.state.db.connect()
            try:
                # 1. GET /api/settings masks all credentials & API keys
                res = await get_settings()
                for key in ("mqtt_password", "ukho_api_key", "worldtides_api_key"):
                    self.assertEqual(res["config"][key], "••••••••")
                    self.assertNotIn(key, res["system"])
                self.assertTrue(res["config"]["has_mqtt_password"])
                self.assertTrue(res["config"]["has_ukho_api_key"])
                self.assertTrue(res["config"]["has_worldtides_api_key"])
                self.assertTrue(res["system"]["has_mqtt_password"])
                self.assertTrue(res["system"]["has_ukho_api_key"])
                self.assertTrue(res["system"]["has_worldtides_api_key"])

                class FakeRequest:
                    def __init__(self, body: dict[str, object]) -> None:
                        self._body = body

                    async def json(self) -> dict[str, object]:
                        return self._body

                # 2. Submitting masked placeholders preserves existing secrets
                post_res = await post_settings(FakeRequest({
                    "mqtt_password": "••••••••",
                    "ukho_api_key": "••••••••",
                    "worldtides_api_key": "••••••••",
                    "include_class_b": False,
                }))
                self.assertEqual(app.state.settings.mqtt_password, "super-secret-mqtt")
                self.assertEqual(app.state.settings.ukho_api_key, "ukho-secret-123")
                self.assertEqual(app.state.settings.worldtides_api_key, "wt-secret-456")
                self.assertEqual(post_res["config"]["ukho_api_key"], "••••••••")
                self.assertEqual(post_res["config"]["worldtides_api_key"], "••••••••")

                # 3. Updating one key and clearing another works, and response remains masked
                update_res = await post_settings(FakeRequest({
                    "ukho_api_key": "new-ukho-key",
                    "worldtides_api_key": "",
                }))
                self.assertEqual(app.state.settings.ukho_api_key, "new-ukho-key")
                self.assertIsNone(app.state.settings.worldtides_api_key)
                self.assertEqual(update_res["config"]["ukho_api_key"], "••••••••")
                self.assertTrue(update_res["config"]["has_ukho_api_key"])
                self.assertEqual(update_res["config"]["worldtides_api_key"], "")
                self.assertFalse(update_res["config"]["has_worldtides_api_key"])

                # 4. Resetting restores env defaults and still returns masked values
                reset_res = await post_reset()
                self.assertEqual(app.state.settings.ukho_api_key, "ukho-secret-123")
                self.assertEqual(app.state.settings.worldtides_api_key, "wt-secret-456")
                self.assertEqual(reset_res["config"]["ukho_api_key"], "••••••••")
                self.assertEqual(reset_res["config"]["worldtides_api_key"], "••••••••")
                self.assertNotIn("ukho_api_key", reset_res["system"])
                self.assertNotIn("worldtides_api_key", reset_res["system"])
            finally:
                await app.state.db.close()

    async def test_vessel_in_view_immediately_recorded_in_other_tables(self) -> None:
        """Verify that ships in view immediately appear in recent transits and leaderboards without waiting to exit."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_file = Path(tmpdir) / "live_tables_test.db"
            settings = Settings(
                DB_PATH=str(db_file),
                GEOFENCE_MODE="RADIUS",
                HOME_LAT=51.0500,
                HOME_LON=1.5000,
                RADIUS_KM=10.0,
            )
            db = Database(str(db_file))
            geofence = Geofence(settings)
            tracker = TransitTracker(settings, db, geofence)

            await db.connect()
            try:
                t1 = datetime(2026, 10, 25, 12, 0, 0, tzinfo=timezone.utc)
                # Vessel enters zone
                res = await tracker.process_normalized_message(
                    {
                        "mmsi": 999888777,
                        "vessel_name": "INSTANT SHIP",
                        "vessel_type": "Cargo Ship",
                        "latitude": 51.0500,
                        "longitude": 1.5000,
                        "sog": 15.5,
                        "cog": 90.0,
                        "timestamp": t1,
                    }
                )
                self.assertEqual(res, "entered")
                # Vessel is currently in view (active session)
                self.assertIn(999888777, tracker.active_transits)

                # 1. Immediately appears in recent transits table
                recent = await db.get_recent_transits(limit=10)
                self.assertEqual(len(recent), 1)
                self.assertEqual(recent[0]["mmsi"], 999888777)
                self.assertEqual(recent[0]["vessel_name"], "INSTANT SHIP")
                self.assertAlmostEqual(recent[0]["max_sog_knots"], 15.5)

                # 2. Immediately appears in leaderboards
                lb = await db.get_leaderboards(limit=10)
                self.assertEqual(len(lb["fastest_transits"]), 1)
                self.assertEqual(lb["fastest_transits"][0]["vessel_name"], "INSTANT SHIP")

                # 3. Immediately counted
                counts = await db.get_counts(now=t1)
                self.assertEqual(counts["today"], 1)

                # Vessel receives faster ping while still in view
                t2 = t1 + timedelta(seconds=30)
                await tracker.process_normalized_message(
                    {
                        "mmsi": 999888777,
                        "latitude": 51.0510,
                        "longitude": 1.5010,
                        "sog": 18.2,
                        "timestamp": t2,
                    }
                )
                recent_updated = await db.get_recent_transits(limit=10)
                self.assertAlmostEqual(recent_updated[0]["max_sog_knots"], 18.2)

                # 4. Exit zone: flush updates the existing row without creating duplicates
                t3 = t1 + timedelta(minutes=10)
                exit_res = await tracker.process_normalized_message(
                    {
                        "mmsi": 999888777,
                        "latitude": 52.0000,
                        "longitude": 1.5000,
                        "sog": 18.2,
                        "timestamp": t3,
                    }
                )
                self.assertEqual(exit_res, "exited_flushed")
                final_recent = await db.get_recent_transits(limit=10)
                self.assertEqual(len(final_recent), 1)
                self.assertAlmostEqual(final_recent[0]["max_sog_knots"], 18.2)
            finally:
                await db.close()

    async def test_daily_report_no_fallback_after_24h(self) -> None:
        """Verify that story reports show no ships after 24 hours without falling back to older dates."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_file = Path(tmpdir) / "story_24h_test.db"
            db = Database(str(db_file))
            await db.connect()
            try:
                now_ref = datetime(2026, 10, 25, 12, 0, 0, tzinfo=timezone.utc)
                # Ship from 2 days ago (48 hours ago)
                t_old_start = (now_ref - timedelta(hours=48)).strftime("%Y-%m-%dT%H:%M:%SZ")
                t_old_end = (now_ref - timedelta(hours=47)).strftime("%Y-%m-%dT%H:%M:%SZ")
                await db.insert_transit(
                    {
                        "mmsi": 123456789,
                        "vessel_name": "OLD VESSEL",
                        "vessel_type": "Tanker",
                        "start_time": t_old_start,
                        "end_time": t_old_end,
                        "duration_seconds": 3600,
                        "max_sog_knots": 12.0,
                        "min_distance_km": 1.5,
                    }
                )

                # Report for rolling 24h (no target_date)
                report = await db.get_daily_report(now=now_ref)
                # Must NOT fall back to the 48h old vessel
                self.assertEqual(len(report["ships"]), 0)
                self.assertEqual(len(report["all_unique_ships"]), 0)
                self.assertEqual(len(report["all_transits"]), 0)
                self.assertEqual(report["date"], "Last 24 Hours")
            finally:
                await db.close()

    async def test_system_restart_flushes_and_handles_reexec(self) -> None:
        """Verify that /api/system/restart gracefully flushes active vessels and signals restart."""
        try:
            from app.main import create_app
        except ImportError:
            self.skipTest("fastapi is not installed in bare host environment")

        with tempfile.TemporaryDirectory() as tmpdir:
            db_file = Path(tmpdir) / "restart_test.db"
            settings = Settings(
                DB_PATH=str(db_file),
                GEOFENCE_MODE="RADIUS",
                HOME_LAT=51.0500,
                HOME_LON=1.5000,
                RADIUS_KM=15.0,
            )
            app = create_app(custom_settings=settings, photos_dir=tmpdir)

            post_restart = None
            for route in app.routes:
                if getattr(route, "path", None) == "/api/system/restart" and "POST" in getattr(route, "methods", set()):
                    post_restart = route.endpoint
                    break
            self.assertIsNotNone(post_restart)

            await app.state.db.connect()
            try:
                # Add an active transit to tracker
                await app.state.tracker.process_normalized_message({
                    "mmsi": 777666555,
                    "vessel_name": "RESTART VESSEL",
                    "vessel_type": "Cargo Ship",
                    "latitude": 51.0500,
                    "longitude": 1.5000,
                    "sog": 12.0,
                    "cog": 180.0,
                    "timestamp": datetime.now(timezone.utc),
                })
                self.assertEqual(len(app.state.tracker.active_transits), 1)

                # Trigger restart API
                res = await post_restart()
                self.assertEqual(res["status"], "restarting")
                self.assertIn("Nore server is restarting", res["message"])
            finally:
                await app.state.db.close()

    async def test_blacklist_filter(self) -> None:
        """Verify MMSIs in vessel_blacklist are excluded from recording."""
        with tempfile.TemporaryDirectory() as tmpdir:
            settings = Settings(
                DB_PATH=str(Path(tmpdir) / "test_bl.db"),
                GEOFENCE_MODE="NONE",
                VESSEL_BLACKLIST="235999000, 235999111",
            )
            db = Database(settings.db_path)
            await db.connect()
            try:
                geofence = Geofence(settings)
                tracker = TransitTracker(settings, db, geofence)

                # Message from blacklisted vessel
                res1 = await tracker.process_normalized_message(
                    {
                        "mmsi": 235999000,
                        "vessel_name": "BLACKLISTED SHIP",
                        "latitude": 51.05,
                        "longitude": 1.50,
                        "sog": 10.0,
                    }
                )
                self.assertEqual(res1, "filtered_out")
                self.assertNotIn(235999000, tracker.active_transits)

                # Message from non-blacklisted vessel
                res2 = await tracker.process_normalized_message(
                    {
                        "mmsi": 235123456,
                        "vessel_name": "ALLOWED SHIP",
                        "latitude": 51.05,
                        "longitude": 1.50,
                        "sog": 10.0,
                    }
                )
                self.assertEqual(res2, "entered")
                self.assertIn(235123456, tracker.active_transits)
            finally:
                if db._conn:
                    await db.close()

    async def test_moored_time_threshold_classification(self) -> None:
        """Verify vessel is not counted as moored until low-speed duration satisfies moored_time_threshold_minutes."""
        with tempfile.TemporaryDirectory() as tmpdir:
            settings = Settings(
                DB_PATH=str(Path(tmpdir) / "test_moor.db"),
                GEOFENCE_MODE="NONE",
                MOORED_SOG_THRESHOLD_KNOTS=1.0,
                MOORED_TIME_THRESHOLD_MINUTES=5.0,  # 300 seconds
            )
            db = Database(settings.db_path)
            await db.connect()
            try:
                geofence = Geofence(settings)
                tracker = TransitTracker(settings, db, geofence)

                t0 = datetime(2026, 4, 1, 12, 0, 0, tzinfo=timezone.utc)
                # Initial ping at low speed (0.2 kn)
                await tracker.process_normalized_message(
                    {
                        "mmsi": 235777888,
                        "vessel_name": "SLOW DOCKER",
                        "latitude": 51.05,
                        "longitude": 1.50,
                        "sog": 0.2,
                        "timestamp": t0,
                    }
                )
                session = tracker.active_transits[235777888]
                # At entry with 0 elapsed seconds, was_moored must be False because threshold is 5 min
                self.assertFalse(session.was_moored)
                self.assertEqual(session.moored_seconds, 0.0)

                # Ping 3 minutes later at low speed (180 sec < 300 sec)
                t1 = t0 + timedelta(minutes=3)
                await tracker.process_normalized_message(
                    {
                        "mmsi": 235777888,
                        "latitude": 51.05,
                        "longitude": 1.50,
                        "sog": 0.3,
                        "timestamp": t1,
                    }
                )
                self.assertAlmostEqual(session.moored_seconds, 180.0)
                self.assertFalse(session.was_moored)

                # Ping 6 minutes after t0 (360 sec total >= 300 sec threshold)
                t2 = t0 + timedelta(minutes=6)
                await tracker.process_normalized_message(
                    {
                        "mmsi": 235777888,
                        "latitude": 51.05,
                        "longitude": 1.50,
                        "sog": 0.1,
                        "timestamp": t2,
                    }
                )
                self.assertAlmostEqual(session.moored_seconds, 360.0)
                self.assertTrue(session.was_moored)
            finally:
                if db._conn:
                    await db.close()

    async def test_moving_vessel_with_moored_ais_status_does_not_accrue_moored_time(self) -> None:
        """Verify a moving vessel (sog >= threshold) with AIS nav_status 'Moored' does not accumulate moored time."""
        with tempfile.TemporaryDirectory() as tmpdir:
            settings = Settings(
                DB_PATH=str(Path(tmpdir) / "test_moor_mismatch.db"),
                GEOFENCE_MODE="NONE",
                MOORED_SOG_THRESHOLD_KNOTS=0.5,
                MOORED_TIME_THRESHOLD_MINUTES=0.0,
            )
            db = Database(settings.db_path)
            await db.connect()
            try:
                geofence = Geofence(settings)
                tracker = TransitTracker(settings, db, geofence)

                t0 = datetime(2026, 4, 1, 12, 0, 0, tzinfo=timezone.utc)
                await tracker.process_normalized_message(
                    {
                        "mmsi": 235777889,
                        "vessel_name": "STALE STATUS",
                        "latitude": 51.05,
                        "longitude": 1.50,
                        "sog": 12.4,
                        "nav_status_string": "Moored",
                        "timestamp": t0,
                    }
                )
                session = tracker.active_transits[235777889]
                self.assertFalse(session.was_moored)
                self.assertEqual(session.moored_seconds, 0.0)

                t1 = t0 + timedelta(minutes=10)
                await tracker.process_normalized_message(
                    {
                        "mmsi": 235777889,
                        "latitude": 51.06,
                        "longitude": 1.51,
                        "sog": 11.8,
                        "nav_status_string": "Moored",
                        "timestamp": t1,
                    }
                )
                self.assertFalse(session.was_moored)
                self.assertEqual(session.moored_seconds, 0.0)
                self.assertEqual(session.nav_status_string, "Moored")
            finally:
                if db._conn:
                    await db.close()

    async def test_photo_delete_and_restore_lifecycle(self) -> None:
        """Verify deleting reverts to placeholder and restore_default_photo restores the default photo."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = str(Path(tmpdir) / "test_photo_restore.db")
            photos_dir = str(Path(tmpdir) / "photos")
            db = Database(db_path)
            await db.connect()
            try:
                pm = PhotoManager(db, photos_dir=photos_dir)
                mmsi = 235081100
                pm.mark_debug_vessel(mmsi)

                # 1. Initial photo generation (Angle 1 SVG card)
                urls_1 = await pm.ensure_photos_for_vessel(
                    mmsi=mmsi,
                    imo_number="9460887",
                    vessel_name="SEVERN SPIRIT",
                    vessel_type="Passenger Ship",
                    ship_length=213,
                    allow_network=False,
                    is_debug=True,
                )
                self.assertEqual(len(urls_1), 1)
                file_1 = pm.find_photo_file(mmsi, 1, is_debug=True)
                self.assertIsNotNone(file_1)
                bytes_1 = file_1.read_bytes()  # type: ignore[union-attr]
                self.assertIn(b"CAM 01", bytes_1)

                # 2. Delete photo -> reverts to placeholder
                urls_none = await pm.delete_vessel_photos(mmsi)
                self.assertEqual(urls_none, [])
                self.assertIsNone(pm.find_photo_file(mmsi, 1, is_debug=True))

                # 3. Restore default photo -> clears deleted marker and restores Angle 1
                urls_restored = await pm.restore_default_photo(
                    mmsi=mmsi,
                    imo_number="9460887",
                    vessel_name="SEVERN SPIRIT",
                    vessel_type="Passenger Ship",
                    ship_length=213,
                    allow_network=False,
                    is_debug=True,
                )
                self.assertEqual(len(urls_restored), 1)
                file_restored = pm.find_photo_file(mmsi, 1, is_debug=True)
                self.assertIsNotNone(file_restored)
                self.assertIn(b"CAM 01", file_restored.read_bytes())  # type: ignore[union-attr]
            finally:
                await db.close()

    async def test_photo_delete_and_upload_lifecycle(self) -> None:
        """Verify binning deletes all photos and stays on placeholder, and uploading replaces with a single photo."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = str(Path(tmpdir) / "test_photo_del_up.db")
            photos_dir = str(Path(tmpdir) / "photos")
            db = Database(db_path)
            await db.connect()
            try:
                pm = PhotoManager(db, photos_dir=photos_dir)
                mmsi = 235081100
                pm.mark_debug_vessel(mmsi)

                # 1. Generate initial photo
                urls_init = await pm.ensure_photos_for_vessel(
                    mmsi=mmsi,
                    imo_number="9460887",
                    vessel_name="SEVERN SPIRIT",
                    vessel_type="Passenger Ship",
                    ship_length=213,
                    allow_network=False,
                    is_debug=True,
                )
                self.assertEqual(len(urls_init), 1)

                # 2. Bin (Delete all photos for MMSI) -> reverts to placeholder and suppresses auto-ensure
                urls_after_del = await pm.delete_vessel_photos(mmsi)
                self.assertEqual(urls_after_del, [])
                self.assertIsNone(pm.find_photo_file(mmsi, 1, is_debug=True))
                self.assertTrue(pm.has_resolved_photos(mmsi, is_debug=True))

                # Background ensure must not recreate a photo while binned
                urls_auto = await pm.ensure_photos_for_vessel(
                    mmsi=mmsi,
                    imo_number="9460887",
                    vessel_name="SEVERN SPIRIT",
                    vessel_type="Passenger Ship",
                    ship_length=213,
                    allow_network=False,
                    is_debug=True,
                )
                self.assertEqual(urls_auto, [])

                # 3. Upload a custom PNG photo -> replaces placeholder with uploaded image
                sample_png = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
                urls_uploaded = await pm.save_uploaded_photo(
                    mmsi=mmsi,
                    raw_bytes=sample_png,
                    content_type="image/png",
                    filename="custom_ship.png",
                )
                self.assertEqual(urls_uploaded, [f"/api/photos/{mmsi}/1"])
                saved_file = pm.find_photo_file(mmsi, 1, is_debug=True)
                self.assertIsNotNone(saved_file)
                self.assertEqual(saved_file.suffix, ".png")  # type: ignore[union-attr]
                self.assertEqual(saved_file.read_bytes(), sample_png)  # type: ignore[union-attr]
                rec = await db.get_vessel_photo_record(mmsi, 1)
                self.assertIsNotNone(rec)
                self.assertEqual(rec["source"], "user_upload")  # type: ignore[index]
            finally:
                await db.close()

    async def test_delete_all_custom_photos_and_stats_metric(self) -> None:
        """Verify custom_photos_count metric accurately reflects uploads and delete_all_custom_photos clears them."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = str(Path(tmpdir) / "test_custom_photos.db")
            photos_dir = str(Path(tmpdir) / "photos")
            db = Database(db_path)
            await db.connect()
            try:
                pm = PhotoManager(db, photos_dir=photos_dir)
                sample_png = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"

                # 1. Upload custom photos for 2 ships
                await pm.save_uploaded_photo(
                    mmsi=235001001,
                    raw_bytes=sample_png,
                    content_type="image/png",
                    filename="ship_a.png",
                )
                await pm.save_uploaded_photo(
                    mmsi=235002002,
                    raw_bytes=sample_png,
                    content_type="image/png",
                    filename="ship_b.png",
                )

                stats = await pm.get_library_stats_async()
                self.assertEqual(stats["custom_photos_count"], 2)
                self.assertEqual(await db.get_custom_photos_count(), 2)

                # 2. Delete all custom photos
                deleted = await pm.delete_all_custom_photos()
                self.assertEqual(deleted, 2)

                stats_after = await pm.get_library_stats_async()
                self.assertEqual(stats_after["custom_photos_count"], 0)
                self.assertEqual(await db.get_custom_photos_count(), 0)
                self.assertIsNone(pm.find_photo_file(235001001, 1))
                self.assertIsNone(pm.find_photo_file(235002002, 1))
            finally:
                await db.close()

    async def test_vessel_movement_track_and_geofence_bbox(self) -> None:
        """Verify live vessel sessions record movement tracks and geofence exposes bbox."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_file = Path(tmpdir) / "test_track.db"
            settings = Settings(
                DB_PATH=str(db_file),
                GEOFENCE_MODE="BBOX",
                LAT_MIN=51.40,
                LAT_MAX=51.60,
                LON_MIN=-2.90,
                LON_MAX=-2.70,
            )
            db = Database(settings.db_path)
            await db.connect()
            geo = Geofence(settings)
            tracker = TransitTracker(settings, db, geo)
            try:
                desc = geo.describe()
                self.assertEqual(desc["bbox"], [51.4, -2.9, 51.6, -2.7])

                t0 = datetime(2026, 10, 19, 12, 0, 0, tzinfo=timezone.utc)
                t1 = datetime(2026, 10, 19, 12, 2, 0, tzinfo=timezone.utc)
                await tracker.process_normalized_message(
                    {
                        "mmsi": 235081100,
                        "vessel_name": "SEVERN SPIRIT",
                        "latitude": 51.45,
                        "longitude": -2.85,
                        "sog": 12.0,
                        "cog": 45.0,
                        "timestamp": t0,
                    }
                )
                await tracker.process_normalized_message(
                    {
                        "mmsi": 235081100,
                        "latitude": 51.46,
                        "longitude": -2.84,
                        "sog": 12.5,
                        "cog": 45.0,
                        "timestamp": t1,
                    }
                )
                snap = tracker.get_live_snapshot(now=t1)
                self.assertEqual(snap["count"], 1)
                vessel = snap["vessels"][0]
                self.assertEqual(len(vessel["track"]), 2)
                self.assertEqual(vessel["track"][0], [51.45, -2.85])
                self.assertEqual(vessel["track"][1], [51.46, -2.84])
            finally:
                await db.close()

    async def test_tide_manager_curve_and_extrema(self) -> None:
        """Verify TideManager produces a 24h curve and HH:MM low/high tide times."""
        tm = TideManager()
        data = await tm.get_tide_data(
            lat=51.5125,
            lon=-2.8053,
            tz_name="Europe/London",
            allow_network=False,
        )
        self.assertEqual(data["station_name"], "Portishead")
        self.assertIn(data["state"], ("rising", "falling"))
        self.assertIsNotNone(data["low_tide"])
        self.assertIsNotNone(data["high_tide"])
        self.assertRegex(data["low_tide"]["time"], r"^\d{2}:\d{2}$")
        self.assertRegex(data["high_tide"]["time"], r"^\d{2}:\d{2}$")
        self.assertGreaterEqual(len(data["curve"]), 90)
        for pt in data["curve"]:
            self.assertRegex(pt["time"], r"^\d{2}:\d{2}$")
            self.assertGreaterEqual(pt["norm"], 0.0)
            self.assertLessEqual(pt["norm"], 1.0)

    async def test_tide_manager_disabled_and_feet_offset(self) -> None:
        """Verify TideManager handles disabled state, feet unit conversion, and time offset."""
        tm = TideManager()
        # 1. Disabled state
        disabled_data = await tm.get_tide_data(
            lat=51.5125,
            lon=-2.8053,
            tides_enabled=False,
            allow_network=False,
        )
        self.assertFalse(disabled_data["enabled"])
        self.assertEqual(disabled_data["status"], "disabled")
        self.assertEqual(len(disabled_data["curve"]), 0)

        # 2. Feet conversion and time offset
        feet_data = await tm.get_tide_data(
            lat=51.5125,
            lon=-2.8053,
            tz_name="Europe/London",
            tides_enabled=True,
            unit="FEET",
            time_offset_min=30,
            allow_network=False,
        )
        self.assertTrue(feet_data["enabled"])
        self.assertEqual(feet_data["unit"], "ft")
        self.assertEqual(feet_data["time_offset_min"], 30)
        self.assertGreater(feet_data["current_height"], feet_data["current_height_m"])
        self.assertGreaterEqual(len(feet_data["curve"]), 90)

    async def test_tide_upcoming_times_and_midnight_formatting(self) -> None:
        """Verify high/low tide predictions prioritize next upcoming events and format midnight with leading zeros."""
        tm = TideManager()
        now_utc = datetime.now(timezone.utc)
        # Create synthetic events:
        # 1. Past high tide (2 hours ago)
        # 2. Past low tide (1 hour ago)
        # 3. Next upcoming high tide (3 hours from now)
        # 4. Next upcoming low tide at midnight (00:23 tomorrow)
        past_h_dt = now_utc - timedelta(hours=2)
        past_l_dt = now_utc - timedelta(hours=1)
        next_h_dt = now_utc + timedelta(hours=3)
        tomorrow_date = (now_utc + timedelta(days=1)).date()
        midnight_l_dt = datetime(tomorrow_date.year, tomorrow_date.month, tomorrow_date.day, 0, 23, 0, tzinfo=timezone.utc)

        raw_data = {
            "station_id": "test_st",
            "station_name": "Test Station",
            "source": "test",
            "source_label": "Test Forecast",
            "events": [
                {"type": "H", "dt_utc": past_h_dt, "height_m": 8.5},
                {"type": "L", "dt_utc": past_l_dt, "height_m": 1.2},
                {"type": "H", "dt_utc": next_h_dt, "height_m": 7.9},
                {"type": "L", "dt_utc": midnight_l_dt, "height_m": 0.8},
            ],
            "series": [],
        }

        formatted = tm._format_for_window(raw_data, tz_name="UTC")

        # Must not show past high (8.5m) or past low (1.2m)
        self.assertIsNotNone(formatted["next_high"])
        self.assertIsNotNone(formatted["next_low"])
        self.assertEqual(formatted["next_high"]["height_m"], 7.9)
        self.assertEqual(formatted["next_high"]["time"], next_h_dt.strftime("%H:%M"))

        # Midnight event must read as '00:23' with leading zero for hour
        self.assertEqual(formatted["next_low"]["height_m"], 0.8)
        self.assertEqual(formatted["next_low"]["time"], "00:23")
        self.assertTrue(formatted["next_low"]["is_tomorrow"])

    async def test_tide_candidate_stations(self) -> None:
        """Verify list_candidate_stations lists nearest ports sorted by distance."""
        tm = TideManager()
        cands = await tm.list_candidate_stations(lat=51.5125, lon=-2.8053, provider="AUTO")
        self.assertGreater(len(cands), 0)
        self.assertEqual(cands[0]["raw_name"], "Portishead")
        self.assertIn("Portishead", cands[0]["name"])
        self.assertFalse(cands[0]["is_primary"])
        self.assertLess(cands[0]["distance_km"], 10.0)

        # Check auto-offset calculation for Portishead relative to Avonmouth
        offset_info = tm.calculate_time_offset(lat=51.5125, lon=-2.8053, reference_station_id="0523")
        self.assertEqual(offset_info["offset_min"], -15)
        self.assertIn("Portishead", offset_info["explanation"])

        # Check auto-offset uses provided reference_station instead of falling back to hardcoded list
        custom_offset = tm.calculate_time_offset(
            lat=52.4862,
            lon=-1.8904,
            reference_station={"id": "0525", "name": "Wellhouse Rock", "lat": 51.6083, "lon": -2.6583},
        )
        self.assertEqual(custom_offset["reference_station_name"], "Wellhouse Rock")
        self.assertIn("Wellhouse Rock", custom_offset["explanation"])

        # Check NOAA candidate listing
        us_cands = await tm.list_candidate_stations(lat=40.7128, lon=-74.0060, provider="NOAA")
        self.assertGreater(len(us_cands), 0)
        self.assertIn("The Battery, NY", us_cands[0]["name"])

    async def test_tide_settings_persistence(self) -> None:
        """Verify tide settings persist and roundtrip through database system settings."""
        with tempfile.TemporaryDirectory() as td:
            db_path = Path(td) / "test.db"
            db = Database(str(db_path))
            await db.connect()
            try:
                updates = {
                    "tides_enabled": False,
                    "tide_provider": "NOAA",
                    "tide_station_id": "8518750",
                    "tide_station_name": "The Battery, NY",
                    "tide_time_offset_min": 15,
                    "tide_datum": "MLLW",
                    "tide_unit": "FEET",
                }
                await db.update_system_settings(updates)
                saved = await db.get_system_settings()
                self.assertFalse(saved["tides_enabled"])
                self.assertEqual(saved["tide_provider"], "NOAA")
                self.assertEqual(saved["tide_station_id"], "8518750")
                self.assertEqual(saved["tide_station_name"], "The Battery, NY")
                self.assertEqual(saved["tide_time_offset_min"], 15)
                self.assertEqual(saved["tide_datum"], "MLLW")
                self.assertEqual(saved["tide_unit"], "FEET")
            finally:
                await db.close()

    async def test_database_get_latest_transit_by_mmsi(self) -> None:
        """Verify Database.get_latest_transit_by_mmsi fetches the most recent transit for an MMSI."""
        with tempfile.TemporaryDirectory() as td:
            db_path = Path(td) / "test_mmsi.db"
            db = Database(str(db_path))
            await db.connect()
            try:
                # None if not found
                res_none = await db.get_latest_transit_by_mmsi(235055512)
                self.assertIsNone(res_none)

                # Insert older transit
                await db.insert_transit({
                    "mmsi": 235055512,
                    "vessel_name": "ATLANTIC EXPRESS OLD",
                    "vessel_type": "High-Speed Craft",
                    "vessel_class": "Class A",
                    "imo_number": "9650014",
                    "ship_length": 118,
                    "destination": "CARDIFF",
                    "start_time": "2026-11-01T08:00:00Z",
                    "end_time": "2026-11-01T08:30:00Z",
                    "duration_seconds": 1800,
                    "max_sog_knots": 30.0,
                    "min_distance_km": 2.0,
                    "was_moored": False,
                    "moored_duration_seconds": 0,
                })

                # Insert newer transit
                await db.insert_transit({
                    "mmsi": 235055512,
                    "vessel_name": "ATLANTIC EXPRESS",
                    "vessel_type": "High-Speed Craft",
                    "vessel_class": "Class A",
                    "imo_number": "9650014",
                    "ship_length": 118,
                    "destination": "CARDIFF",
                    "start_time": "2026-11-01T12:00:00Z",
                    "end_time": "2026-11-01T12:30:00Z",
                    "duration_seconds": 1800,
                    "max_sog_knots": 34.2,
                    "min_distance_km": 1.1,
                    "was_moored": False,
                    "moored_duration_seconds": 0,
                })

                latest = await db.get_latest_transit_by_mmsi(235055512)
                self.assertIsNotNone(latest)
                self.assertEqual(latest["vessel_name"], "ATLANTIC EXPRESS")
                self.assertEqual(latest["max_sog_knots"], 34.2)
                self.assertEqual(latest["end_time"], "2026-11-01T12:30:00Z")
            finally:
                await db.close()

    async def test_get_vessel_by_mmsi_endpoint(self) -> None:
        """Verify GET /api/vessels/{mmsi} resolves active vessels, historical transits, and returns 404 for unknown MMSIs."""
        try:
            from app.main import create_app
            import httpx
        except ImportError:
            self.skipTest("fastapi or httpx is not installed in bare host environment")

        with tempfile.TemporaryDirectory() as td:
            db_path = Path(td) / "test_vessel_api.db"
            photos_dir = Path(td) / "photos"
            cfg = Settings(
                db_path=str(db_path),
                enable_debug=True,
                geofence_mode="RADIUS",
                home_lat=51.45,
                home_lon=-2.71,
                radius_km=15.0,
            )
            app = create_app(custom_settings=cfg, photos_dir=str(photos_dir))

            async with app.router.lifespan_context(app):
                # 1. Unknown MMSI -> 404
                client = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")
                async with client:
                    resp_404 = await client.get("/api/vessels/999999999")
                    self.assertEqual(resp_404.status_code, 404)
                    self.assertIn("not found", resp_404.json()["detail"].lower())

                    # 2. Insert completed historical transit into database
                    db: Database = app.state.db
                    await db.insert_transit({
                        "mmsi": 235055512,
                        "vessel_name": "ATLANTIC EXPRESS",
                        "vessel_type": "High-Speed Craft",
                        "vessel_class": "Class A",
                        "imo_number": "9650014",
                        "ship_length": 118,
                        "destination": "CARDIFF",
                        "start_time": "2026-11-01T10:00:00Z",
                        "end_time": "2026-11-01T10:30:00Z",
                        "duration_seconds": 1800,
                        "max_sog_knots": 32.5,
                        "min_distance_km": 1.25,
                        "was_moored": False,
                        "moored_duration_seconds": 0,
                    })

                    resp_hist = await client.get("/api/vessels/235055512")
                    self.assertEqual(resp_hist.status_code, 200)
                    hist_data = resp_hist.json()
                    self.assertEqual(hist_data["mmsi"], 235055512)
                    self.assertEqual(hist_data["vessel_name"], "ATLANTIC EXPRESS")
                    self.assertEqual(hist_data["vessel_type"], "High-Speed Craft")
                    self.assertEqual(hist_data["ship_length"], 118)
                    self.assertFalse(hist_data["is_live"])
                    self.assertIn("photo_urls", hist_data)

                    # 3. Simulate active live transit in Tracker
                    tracker: TransitTracker = app.state.tracker
                    ingestor = app.state.ingestor
                    # Ingest ping inside geofence
                    geofence = app.state.geofence
                    lat, lon = geofence.sample_point(inside=True)
                    packet = {
                        "mmsi": 235081100,
                        "shipname": "SEVERN SPIRIT",
                        "shiptype": 60,
                        "length": 213,
                        "lat": lat,
                        "lon": lon,
                        "speed": 14.2,
                        "course": 90.0,
                        "heading": 90,
                        "status": 0,
                        "destination": "BRISTOL",
                    }
                    await ingestor.ingest_raw_payload(json.dumps(packet), source="TEST")
                    self.assertIn(235081100, tracker.active_transits)

                    resp_live = await client.get("/api/vessels/235081100")
                    self.assertEqual(resp_live.status_code, 200)
                    live_data = resp_live.json()
                    self.assertEqual(live_data["mmsi"], 235081100)
                    self.assertEqual(live_data["vessel_name"], "SEVERN SPIRIT")
                    self.assertTrue(live_data["is_live"])

    async def test_geocoding_lookup(self):
        """Test the Nominatim geocode lookup with mocked external responses."""
        from unittest.mock import patch
        from app.geocoding import geocode_address

        with patch("app.geocoding._nominatim_search_sync", return_value=[{
            "display_name": "Dover, Dover District, Kent, England, United Kingdom",
            "name": "Dover",
            "lat": 51.127885,
            "lon": 1.313404,
            "type": "town",
            "category": "place",
            "importance": 0.65,
        }]):
            results = await geocode_address("Dover")
            self.assertEqual(len(results), 1)
            self.assertEqual(results[0]["name"], "Dover")
            self.assertAlmostEqual(results[0]["lat"], 51.127885)
            self.assertAlmostEqual(results[0]["lon"], 1.313404)

        # Empty or single character query returns empty list
        empty_res = await geocode_address(" ")
        self.assertEqual(empty_res, [])
        short_res = await geocode_address("a")
        self.assertEqual(short_res, [])

    async def test_geocoding_lookup_api(self):
        """Test the Nominatim geocode lookup endpoint with mocked external responses."""
        from unittest.mock import patch
        try:
            from app.main import create_app
        except ImportError:
            self.skipTest("fastapi is not installed in bare host environment")

        mock_nominatim_resp = [
            {
                "lat": "51.127885",
                "lon": "1.313404",
                "display_name": "Dover, Dover District, Kent, England, United Kingdom",
                "name": "Dover",
                "type": "town",
                "category": "place",
                "importance": 0.65,
            }
        ]

        with tempfile.TemporaryDirectory() as tmpdir:
            from httpx import ASGITransport, AsyncClient
            db_path = str(Path(tmpdir) / "test.db")
            cfg = Settings(
                db_path=db_path,
                ingest_mode="NONE",
                mqtt_host="disabled",
                home_lat=51.0500,
                home_lon=1.5000,
            )
            app = create_app(custom_settings=cfg, photos_dir=str(Path(tmpdir) / "photos"))
            transport = ASGITransport(app=app)
            async with app.router.lifespan_context(app), AsyncClient(
                transport=transport, base_url="http://test"
            ) as client:
                with patch("app.geocoding._nominatim_search_sync", return_value=[{
                    "display_name": "Dover, Dover District, Kent, England, United Kingdom",
                    "name": "Dover",
                    "lat": 51.127885,
                    "lon": 1.313404,
                    "type": "town",
                    "category": "place",
                    "importance": 0.65,
                }]):
                    resp = await client.get("/api/geofence/lookup?q=Dover")
                    self.assertEqual(resp.status_code, 200)
                    data = resp.json()
                    self.assertEqual(data["query"], "Dover")
                    self.assertEqual(len(data["results"]), 1)
                    self.assertAlmostEqual(data["results"][0]["lat"], 51.127885)
                    self.assertEqual(data["results"][0]["name"], "Dover")

                # Empty query returns empty list
                resp_empty = await client.get("/api/geofence/lookup?q=")
                self.assertEqual(resp_empty.status_code, 200)
                self.assertEqual(resp_empty.json()["results"], [])

    async def test_photo_manager_in_flight_and_notifications(self) -> None:
        """Verify PhotoManager in-flight tracking, awaiting, and resolution callback dispatch."""
        with tempfile.TemporaryDirectory() as td:
            db_path = Path(td) / "test_pm_inflight.db"
            photos_dir = Path(td) / "photos"
            db = Database(str(db_path))
            await db.connect()
            try:
                pm = PhotoManager(db, photos_dir=str(photos_dir))
                resolved_events: list[tuple[int, list[str]]] = []
                pm.register_on_photos_resolved(lambda m, urls: resolved_events.append((m, urls)))

                mmsi = 235084022
                self.assertFalse(pm.is_in_flight(mmsi))

                # Schedule ensure for a debug vessel so it completes reliably in test
                task = pm.schedule_ensure_photos(
                    mmsi=mmsi,
                    vessel_name="DEBUG WHITHAVEN",
                    vessel_type="Tanker",
                    is_debug=True,
                )
                self.assertIsNotNone(task)
                self.assertTrue(pm.is_in_flight(mmsi))

                # Wait for in-flight task
                urls = await pm.wait_for_in_flight(mmsi, timeout=5.0)
                self.assertFalse(pm.is_in_flight(mmsi))
                self.assertEqual(len(urls), 1)
                self.assertIn(f"/api/photos/{mmsi}/1", urls[0])

                # Verify callback was dispatched
                self.assertTrue(any(ev[0] == mmsi and len(ev[1]) > 0 for ev in resolved_events))
            finally:
                await db.close()

    async def test_daily_report_awards_and_promotion(self) -> None:
        """Verify Daily Report awards calculation (records, milestones, new flag) and story promotion."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_file = Path(tmpdir) / "awards_test.db"
            db = Database(str(db_file))
            await db.connect()
            try:
                # 1. Establish prior history before the report window (before 2026-10-18)
                # Historical records: max_len = 250m, max_speed = 22.0 kn, min_cpa = 1.5 km
                # MMSI 235111222 (UK) has 9 prior transits.
                for i in range(9):
                    await db.insert_transit({
                        "mmsi": 235111222,
                        "vessel_name": "LOYAL LOCAL",
                        "vessel_type": "Tug",
                        "ship_length": 32,
                        "max_sog_knots": 10.0,
                        "min_distance_km": 2.0,
                        "start_time": f"2026-10-10T{i:02d}:00:00Z",
                        "end_time": f"2026-10-10T{i:02d}:30:00Z",
                        "duration_seconds": 1800,
                    })

                # Another historical baseline transit
                await db.insert_transit({
                    "mmsi": 235000001,
                    "vessel_name": "HISTORIC BULKER",
                    "vessel_type": "Cargo Ship",
                    "ship_length": 250,
                    "max_sog_knots": 22.0,
                    "min_distance_km": 1.5,
                    "start_time": "2026-10-15T12:00:00Z",
                    "end_time": "2026-10-15T13:00:00Z",
                    "duration_seconds": 3600,
                })

                # 2. Window transits on 2026-10-18:
                # Vessel A: 235111222 (Tug, 32m) reaches 10th transit milestone! (Small boat, normally excluded)
                await db.insert_transit({
                    "mmsi": 235111222,
                    "vessel_name": "LOYAL LOCAL",
                    "vessel_type": "Tug",
                    "ship_length": 32,
                    "max_sog_knots": 9.0,
                    "min_distance_km": 2.5,
                    "start_time": "2026-10-18T08:00:00Z",
                    "end_time": "2026-10-18T08:30:00Z",
                    "duration_seconds": 1800,
                })

                # Vessel B: 503000001 (Australia, rare flag), 40m, speed 38.0 kn (breaks speed record 38 > 22)
                await db.insert_transit({
                    "mmsi": 503000001,
                    "vessel_name": "AUSSIE ROCKET",
                    "vessel_type": "High-Speed Craft",
                    "ship_length": 40,
                    "max_sog_knots": 38.0,
                    "min_distance_km": 1.8,
                    "start_time": "2026-10-18T10:00:00Z",
                    "end_time": "2026-10-18T10:30:00Z",
                    "duration_seconds": 1800,
                })

                # Vessel C: 235999999 (UK), 380m (breaks length record 380 > 250)
                await db.insert_transit({
                    "mmsi": 235999999,
                    "vessel_name": "COLOSSUS",
                    "vessel_type": "Cargo Ship",
                    "ship_length": 380,
                    "max_sog_knots": 15.0,
                    "min_distance_km": 2.2,
                    "start_time": "2026-10-18T12:00:00Z",
                    "end_time": "2026-10-18T12:30:00Z",
                    "duration_seconds": 1800,
                })

                # Vessel D: 235888888 (UK), 280m, CPA 0.4 km (breaks CPA record 0.4 < 1.5)
                await db.insert_transit({
                    "mmsi": 235888888,
                    "vessel_name": "CLOSE VOYAGER",
                    "vessel_type": "Tanker",
                    "ship_length": 280,
                    "max_sog_knots": 12.0,
                    "min_distance_km": 0.4,
                    "start_time": "2026-10-18T14:00:00Z",
                    "end_time": "2026-10-18T14:30:00Z",
                    "duration_seconds": 1800,
                })

                # Vessel E: 235777777 (UK), 260m, regular ship without awards
                await db.insert_transit({
                    "mmsi": 235777777,
                    "vessel_name": "REGULAR SHIP",
                    "vessel_type": "Cargo Ship",
                    "ship_length": 260,
                    "max_sog_knots": 14.0,
                    "min_distance_km": 3.0,
                    "start_time": "2026-10-18T16:00:00Z",
                    "end_time": "2026-10-18T16:30:00Z",
                    "duration_seconds": 1800,
                })

                # 3. Request daily report with ship_count=5
                report = await db.get_daily_report(ship_count=5, target_date="2026-10-18")
                self.assertTrue(report.get("awards_enabled"))

                # Check that award winners exist
                ships = report["ships"]
                ship_map = {s["mmsi"]: s for s in ships}

                # Loyal Local (32m) was promoted into the story because of its 10th time milestone award
                self.assertIn(235111222, ship_map)
                loyal_awards = ship_map[235111222].get("awards", [])
                self.assertTrue(any(a["id"] == "milestone_seen" and "10th" in a["label"] for a in loyal_awards))

                # Aussie Rocket won new flag and speed record
                self.assertIn(503000001, ship_map)
                aussie_awards = ship_map[503000001].get("awards", [])
                self.assertTrue(any(a["id"] == "new_flag" for a in aussie_awards))
                self.assertTrue(any(a["id"] == "fastest_record" for a in aussie_awards))

                # Colossus won largest record
                self.assertIn(235999999, ship_map)
                colossus_awards = ship_map[235999999].get("awards", [])
                self.assertTrue(any(a["id"] == "largest_record" for a in colossus_awards))

                # Close Voyager won closest record
                self.assertIn(235888888, ship_map)
                close_awards = ship_map[235888888].get("awards", [])
                self.assertTrue(any(a["id"] == "closest_record" for a in close_awards))

                # 4. Test disabling awards: awards should be empty and small boat should NOT be promoted if ship_count=3
                report_disabled = await db.get_daily_report(
                    ship_count=3, target_date="2026-10-18", awards_enabled=False
                )
                self.assertFalse(report_disabled.get("awards_enabled"))
                # Only 3 longest ships chosen (380m, 280m, 260m)
                disabled_mmsis = [s["mmsi"] for s in report_disabled["ships"]]
                self.assertEqual(disabled_mmsis, [235999999, 235888888, 235777777])
                for s in report_disabled["ships"]:
                    self.assertEqual(s.get("awards"), [])
            finally:
                await db.close()

    async def test_resilient_restart_recovery_prevents_duplicates(self) -> None:
        """Verify that restarting Nore while vessels are active does NOT duplicate transits."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = str(Path(tmpdir) / "test_restart.db")
            db = Database(db_path)
            await db.connect()
            try:
                settings = Settings(
                    DB_PATH=db_path,
                    GEOFENCE_MODE="RADIUS",
                    HOME_LAT=51.0500,
                    HOME_LON=1.5000,
                    RADIUS_KM=15.0,
                    SESSION_TIMEOUT_MINUTES=10.0,
                )
                geo = Geofence(settings)
                tracker = TransitTracker(settings, db, geo)

                # 1. Ship arrives inside geofence
                msg1 = {
                    "mmsi": 235123456,
                    "vessel_name": "RESOLUTE TITAN",
                    "vessel_type": "Cargo Ship",
                    "vessel_class": "Class A",
                    "latitude": 51.0510,
                    "longitude": 1.5010,
                    "sog": 12.5,
                    "cog": 88.0,
                }
                res1 = await tracker.process_normalized_message(msg1)
                self.assertEqual(res1, "entered")
                self.assertEqual(len(tracker.active_transits), 1)

                counts_before = await db.get_counts()
                self.assertEqual(counts_before["all_time"], 1)

                # 2. Simulate shutdown: flush active transits
                flushed = await tracker.flush_all_active(reason="shutdown")
                self.assertEqual(flushed, 1)
                self.assertEqual(len(tracker.active_transits), 0)

                # Row in DB is still 1
                counts_at_shutdown = await db.get_counts()
                self.assertEqual(counts_at_shutdown["all_time"], 1)

                # 3. Simulate startup of new tracker instance
                tracker2 = TransitTracker(settings, db, geo)
                restored = await tracker2.restore_active_sessions()
                self.assertEqual(restored, 1)
                self.assertIn(235123456, tracker2.active_transits)
                session = tracker2.active_transits[235123456]
                self.assertEqual(session.vessel_name, "RESOLUTE TITAN")
                self.assertEqual(session.max_sog, 12.5)

                # 4. Next AIS packet arrives for the same vessel post-restart
                msg2 = {
                    "mmsi": 235123456,
                    "vessel_name": "RESOLUTE TITAN",
                    "vessel_type": "Cargo Ship",
                    "vessel_class": "Class A",
                    "latitude": 51.0520,
                    "longitude": 1.5020,
                    "sog": 14.2,
                    "cog": 90.0,
                }
                res2 = await tracker2.process_normalized_message(msg2)
                self.assertEqual(res2, "updated")

                # Verify all-time count did NOT increment from 1 to 2!
                counts_after = await db.get_counts()
                self.assertEqual(counts_after["all_time"], 1)

                # And max SOG was updated on the existing record
                self.assertEqual(tracker2.active_transits[235123456].max_sog, 14.2)
            finally:
                await db.close()

    async def test_crash_recovery_and_resumption_stitch(self) -> None:
        """Verify that an ungraceful crash / dropout seamlessly resumes via find_resumable_transit."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = str(Path(tmpdir) / "test_crash.db")
            db = Database(db_path)
            await db.connect()
            try:
                settings = Settings(
                    DB_PATH=db_path,
                    GEOFENCE_MODE="RADIUS",
                    HOME_LAT=51.0500,
                    HOME_LON=1.5000,
                    RADIUS_KM=15.0,
                    SESSION_TIMEOUT_MINUTES=10.0,
                )
                geo = Geofence(settings)
                tracker = TransitTracker(settings, db, geo)

                # 1. Vessel entered
                await tracker.process_normalized_message({
                    "mmsi": 235999000,
                    "vessel_name": "CELTIC VOYAGER",
                    "latitude": 51.0505,
                    "longitude": 1.5005,
                    "sog": 10.0,
                })
                self.assertEqual(len(tracker.active_transits), 1)

                # 2. Simulate ungraceful crash where memory is cleared but DB had is_active = 1
                tracker.active_transits.clear()

                # 3. Next message arrives without restore_active_sessions running
                res = await tracker.process_normalized_message({
                    "mmsi": 235999000,
                    "vessel_name": "CELTIC VOYAGER",
                    "latitude": 51.0510,
                    "longitude": 1.5010,
                    "sog": 11.5,
                })
                self.assertEqual(res, "resumed")
                self.assertEqual(len(tracker.active_transits), 1)

                counts = await db.get_counts()
                self.assertEqual(counts["all_time"], 1)
            finally:
                await db.close()

    async def test_cull_and_merge_duplicates(self) -> None:
        """Verify that cull_and_merge_duplicates accurately merges split restart duplicates."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = str(Path(tmpdir) / "test_cull.db")
            db = Database(db_path)
            await db.connect()
            try:
                # Seed two split transit halves for the same vessel (e.g. from a manual restart)
                t1 = {
                    "mmsi": 235014455,
                    "vessel_name": "SVITZER BRISTOL",
                    "vessel_type": "Tug",
                    "vessel_class": "Class A",
                    "start_time": "2026-11-05T13:40:00Z",
                    "end_time": "2026-11-05T13:58:00Z",
                    "duration_seconds": 1080,
                    "max_sog_knots": 8.5,
                    "min_distance_km": 2.1,
                    "was_moored": 0,
                    "moored_duration_seconds": 0,
                }
                t2 = {
                    "mmsi": 235014455,
                    "vessel_name": "SVITZER BRISTOL",
                    "vessel_type": "Tug",
                    "vessel_class": "Class A",
                    "start_time": "2026-11-05T13:58:15Z",  # 15 seconds later (restart split)
                    "end_time": "2026-11-05T14:15:00Z",
                    "duration_seconds": 1005,
                    "max_sog_knots": 10.2,  # Faster in second half
                    "min_distance_km": 1.4,  # Closer in second half
                    "was_moored": 0,
                    "moored_duration_seconds": 0,
                }
                # And a separate legitimate transit 5 hours later
                t3 = {
                    "mmsi": 235014455,
                    "vessel_name": "SVITZER BRISTOL",
                    "vessel_type": "Tug",
                    "vessel_class": "Class A",
                    "start_time": "2026-11-05T19:00:00Z",
                    "end_time": "2026-11-05T19:25:00Z",
                    "duration_seconds": 1500,
                    "max_sog_knots": 9.0,
                    "min_distance_km": 3.0,
                    "was_moored": 0,
                    "moored_duration_seconds": 0,
                }
                # And an unrelated vessel
                t4 = {
                    "mmsi": 235067788,
                    "vessel_name": "CELTIC PIONEER",
                    "vessel_type": "Tanker",
                    "vessel_class": "Class A",
                    "start_time": "2026-11-05T13:30:00Z",
                    "end_time": "2026-11-05T14:00:00Z",
                    "duration_seconds": 1800,
                    "max_sog_knots": 12.0,
                    "min_distance_km": 4.5,
                    "was_moored": 0,
                    "moored_duration_seconds": 0,
                }
                id1 = await db.insert_transit(t1)
                id2 = await db.insert_transit(t2)
                id3 = await db.insert_transit(t3)
                id4 = await db.insert_transit(t4)

                counts = await db.get_counts()
                self.assertEqual(counts["all_time"], 4)

                # 1. Dry run preview
                preview = await db.cull_and_merge_duplicates(max_gap_seconds=900.0, dry_run=True, lookback_days=None)
                self.assertEqual(preview["duplicates_found"], 1)
                self.assertEqual(preview["total_records_before"], 4)
                self.assertEqual(preview["total_records_after"], 3)
                self.assertEqual(preview["details"][0]["kept_id"], id1)
                self.assertEqual(preview["details"][0]["culled_id"], id2)

                # Database records untouched after preview
                self.assertEqual((await db.get_counts())["all_time"], 4)

                # 2. Execute culling
                result = await db.cull_and_merge_duplicates(max_gap_seconds=900.0, dry_run=False, lookback_days=None)
                self.assertEqual(result["duplicates_found"], 1)
                self.assertEqual(result["merged_transits"], 1)

                # Database count reduced from 4 to 3
                counts_after = await db.get_counts()
                self.assertEqual(counts_after["all_time"], 3)

                # Verify merged record has continuous span & best metrics
                cur = await db.conn.execute("SELECT * FROM transits WHERE id = ?", (id1,))
                merged = dict(await cur.fetchone())
                self.assertEqual(merged["start_time"], "2026-11-05T13:40:00Z")
                self.assertEqual(merged["end_time"], "2026-11-05T14:15:00Z")
                self.assertEqual(merged["max_sog_knots"], 10.2)
                self.assertEqual(merged["min_distance_km"], 1.4)
                self.assertEqual(merged["duration_seconds"], 2100)

                # Verify culled duplicate row is gone
                cur2 = await db.conn.execute("SELECT * FROM transits WHERE id = ?", (id2,))
                self.assertIsNone(await cur2.fetchone())

                # Verify legitimate evening transit and unrelated vessel are intact
                cur3 = await db.conn.execute("SELECT * FROM transits WHERE id = ?", (id3,))
                self.assertIsNotNone(await cur3.fetchone())
                cur4 = await db.conn.execute("SELECT * FROM transits WHERE id = ?", (id4,))
                self.assertIsNotNone(await cur4.fetchone())
            finally:
                await db.close()

    async def test_migration_legacy_database_without_is_active(self) -> None:
        """Verify that connecting to an existing database lacking is_active/track_json migrates cleanly."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_file = Path(tmpdir) / "legacy_nore.db"
            # Manually bootstrap legacy schema without is_active or track_json
            legacy_conn = sqlite3.connect(str(db_file))
            legacy_conn.executescript(
                """
                CREATE TABLE transits (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    mmsi INTEGER NOT NULL,
                    vessel_name TEXT,
                    vessel_type TEXT,
                    vessel_class TEXT,
                    call_sign TEXT,
                    imo_number TEXT,
                    ship_length INTEGER,
                    destination TEXT,
                    start_time TEXT NOT NULL,
                    end_time TEXT NOT NULL,
                    duration_seconds INTEGER NOT NULL,
                    max_sog_knots REAL,
                    min_distance_km REAL,
                    was_moored INTEGER NOT NULL DEFAULT 0,
                    moored_duration_seconds INTEGER NOT NULL DEFAULT 0
                );
                CREATE INDEX idx_transits_mmsi ON transits(mmsi);
                CREATE INDEX idx_transits_start_time ON transits(start_time);
                CREATE INDEX idx_transits_end_time ON transits(end_time);
                """
            )
            legacy_conn.close()

            db = Database(str(db_file))
            try:
                # Should not raise sqlite3.OperationalError: no such column: is_active
                await db.connect()

                # Verify columns now exist
                cur = await db.conn.execute("PRAGMA table_info(transits)")
                columns = {row[1] for row in await cur.fetchall()}
                self.assertIn("is_active", columns)
                self.assertIn("track_json", columns)

                # Verify index exists
                cur = await db.conn.execute(
                    "SELECT name FROM sqlite_master WHERE type='index' AND name='idx_transits_active'"
                )
                self.assertIsNotNone(await cur.fetchone())
            finally:
                await db.close()

    def test_nav_status_mapping(self) -> None:
        """Verify ITU-R M.1371 nav status mapping including regional towing statuses."""
        from app.ais_constants import NAV_STATUS_MAP
        self.assertEqual(NAV_STATUS_MAP[0], "Under way using engine")
        self.assertEqual(NAV_STATUS_MAP[1], "At anchor")
        self.assertEqual(NAV_STATUS_MAP[11], "Power-driven vessel towing astern (regional use)")
        self.assertEqual(NAV_STATUS_MAP[12], "Power-driven vessel pushing ahead or towing alongside (regional use)")
        self.assertEqual(NAV_STATUS_MAP[15], "Not defined")

    async def test_audit_remediations_concurrency_and_teardown(self) -> None:
        """Verify bounded MMSI caches, track copy isolation, and clean teardown of idle TCP & UDP tasks."""
        from app.photos import _BoundedIntSet

        # 1. Bounded MMSI set evicts oldest items in LRU order
        bset = _BoundedIntSet(maxsize=3)
        bset.add(100)
        bset.add(200)
        bset.add(300)
        bset.add(100)  # touch 100 so 200 becomes oldest
        bset.add(400)
        self.assertEqual(len(bset), 3)
        self.assertNotIn(200, bset)
        self.assertIn(100, bset)
        self.assertIn(300, bset)
        self.assertIn(400, bset)

        with tempfile.TemporaryDirectory() as tmpdir:
            db_file = Path(tmpdir) / "audit_test.db"
            settings = Settings(
                INGEST_MODE="MQTT",
                MQTT_HOST="disabled",
                DB_PATH=str(db_file),
                GEOFENCE_MODE="RADIUS",
                HOME_LAT=51.0500,
                HOME_LON=1.5000,
                RADIUS_KM=15.0,
            )
            db = Database(settings.db_path)
            await db.connect()
            geo = Geofence(settings)
            tracker = TransitTracker(settings, db, geo)
            ingestor = IngestionManager(settings, tracker)

            try:
                # 2. Schedule UDP payload and verify task is anchored then cleaned up
                payload = json.dumps(
                    {
                        "mmsi": 235123456,
                        "shipname": "AUDIT SHIP",
                        "shiptype": 70,
                        "lat": 51.051,
                        "lon": 1.501,
                        "speed": 10.5,
                        "course": 90.0,
                    }
                )
                ingestor.schedule_payload(payload, source="UDP:test")
                self.assertGreaterEqual(len(ingestor._payload_tasks), 1)
                await asyncio.sleep(0.05)
                self.assertEqual(len(ingestor._payload_tasks), 0)

                # 3. Verify track list in to_live_dict() is an isolated copy
                session = tracker.active_transits[235123456]
                live_dict = session.to_live_dict()
                original_track_len = len(live_dict["track"])
                session.track.append([51.06, 1.52])
                self.assertEqual(len(live_dict["track"]), original_track_len)

                # 4. Verify idle TCP client stream is tracked and cleanly cancelled by ingestor.stop()
                idle_reader = asyncio.StreamReader()
                closed_flag = False

                class _IdleWriter:
                    def get_extra_info(self, name: str) -> str:
                        return "127.0.0.1:5999"

                    def close(self) -> None:
                        nonlocal closed_flag
                        closed_flag = True

                    async def wait_closed(self) -> None:
                        pass

                client_task = asyncio.create_task(
                    ingestor._handle_tcp_client_stream(idle_reader, _IdleWriter())  # type: ignore[arg-type]
                )
                await asyncio.sleep(0.02)
                self.assertEqual(len(ingestor._tcp_client_tasks), 1)
                self.assertEqual(len(ingestor._tcp_writers), 1)

                await ingestor.stop()
                self.assertTrue(closed_flag)
                self.assertEqual(len(ingestor._tcp_client_tasks), 0)
                self.assertEqual(len(ingestor._tcp_writers), 0)
                self.assertTrue(client_task.done())
            finally:
                await ingestor.stop()
                await db.close()

    async def test_nore_wrapped_report_and_availability_window(self) -> None:
        """Verify Nore Wrapped availability window calculation, awards, inferred facts, quiz pool, and simulator mode."""
        from app.wrapped import check_wrapped_availability

        # 1. Verify availability window (Dec 20 for 14 days -> active on Dec 25 and Jan 2 of next year)
        ui_cfg = {
            "wrapped_enabled": True,
            "wrapped_start_month": 12,
            "wrapped_start_day": 20,
            "wrapped_duration_days": 14,
        }
        active_dec = check_wrapped_availability(
            ui_cfg, now=datetime(2026, 12, 25, 12, 0, tzinfo=timezone.utc)
        )
        self.assertTrue(active_dec["available"])
        self.assertEqual(active_dec["year"], 2026)

        active_jan = check_wrapped_availability(
            ui_cfg, now=datetime(2027, 1, 2, 10, 0, tzinfo=timezone.utc)
        )
        self.assertTrue(active_jan["available"])
        self.assertEqual(active_jan["year"], 2026)

        inactive_summer = check_wrapped_availability(
            ui_cfg, now=datetime(2026, 7, 15, 12, 0, tzinfo=timezone.utc)
        )
        self.assertFalse(inactive_summer["available"])

        # 2. Verify Wrapped report compilation against SQLite & Spoiler-Free Simulator Mode
        with tempfile.TemporaryDirectory() as tmpdir:
            db_file = Path(tmpdir) / "test_wrapped.db"
            db = Database(str(db_file))
            await db.connect()
            try:
                # Busy UK local tug doing multiple escorts (including night passes & moored time)
                for day in (10, 11, 12):
                    await db.insert_transit(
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
                            "start_time": f"2026-06-{day:02d}T02:15:00Z",
                            "end_time": f"2026-06-{day:02d}T04:15:00Z",
                            "duration_seconds": 7200,
                            "max_sog_knots": 11.4,
                            "min_distance_km": 0.15,
                            "was_moored": True,
                            "moored_duration_seconds": 3600,
                        }
                    )
                # Visiting wide cargo ship (Panama)
                await db.insert_transit(
                    {
                        "mmsi": 353136000,
                        "vessel_name": "EVER GIVEN",
                        "vessel_type": "Cargo",
                        "vessel_class": "Class A",
                        "imo_number": "9811000",
                        "ship_length": 399,
                        "ship_width": 59,
                        "draught": 14.0,
                        "destination": "ROTTERDAM",
                        "start_time": "2026-09-14T14:00:00Z",
                        "end_time": "2026-09-14T15:00:00Z",
                        "duration_seconds": 3600,
                        "max_sog_knots": 18.2,
                        "min_distance_km": 1.40,
                        "was_moored": False,
                        "moored_duration_seconds": 0,
                    }
                )
                # Visiting deep-draught tanker (Marshall Islands)
                await db.insert_transit(
                    {
                        "mmsi": 538009123,
                        "vessel_name": "PACIFIC VOYAGER",
                        "vessel_type": "Tanker",
                        "vessel_class": "Class A",
                        "imo_number": "9741102",
                        "ship_length": 248,
                        "ship_width": 42,
                        "draught": 16.0,
                        "destination": "ROTTERDAM",
                        "start_time": "2026-08-20T01:30:00Z",
                        "end_time": "2026-08-20T03:00:00Z",
                        "duration_seconds": 5400,
                        "max_sog_knots": 14.5,
                        "min_distance_km": 0.60,
                        "was_moored": False,
                        "moored_duration_seconds": 0,
                    }
                )
                # Second Marshall Islands visiting cargo ship (night pass & moored)
                await db.insert_transit(
                    {
                        "mmsi": 538009999,
                        "vessel_name": "CORAL TRADER",
                        "vessel_type": "Cargo",
                        "vessel_class": "Class A",
                        "imo_number": "9381190",
                        "ship_length": 182,
                        "ship_width": 30,
                        "draught": 9.8,
                        "destination": "ANTWERP",
                        "start_time": "2026-07-05T03:10:00Z",
                        "end_time": "2026-07-05T05:10:00Z",
                        "duration_seconds": 7200,
                        "max_sog_knots": 6.5,
                        "min_distance_km": 0.45,
                        "was_moored": True,
                        "moored_duration_seconds": 1800,
                    }
                )

                real_wrapped = await db.get_wrapped_report(
                    year=2026,
                    simulate=False,
                    watchlist_mmsis={235055512, 353136000, 538009123, 538009999},
                )
                self.assertFalse(real_wrapped["is_simulated"])
                self.assertTrue(real_wrapped["waters_personality"]["title"])
                self.assertTrue(real_wrapped["waters_personality"]["tagline"])
                self.assertEqual(real_wrapped["totals"]["total_transits"], 6)
                self.assertEqual(real_wrapped["totals"]["unique_vessels"], 4)
                # VIP sightings caps at max 3 ships even when 4 watchlisted ships visited
                self.assertIsNotNone(real_wrapped["vip_sightings"])
                self.assertEqual(
                    real_wrapped["vip_sightings"]["total_vip_ships_spotted"], 4
                )
                self.assertEqual(len(real_wrapped["vip_sightings"]["ships"]), 3)
                self.assertEqual(
                    real_wrapped["vip_sightings"]["ships"][0]["mmsi"], 235055512
                )

                # When no watchlisted ships match, vip_sightings is None
                no_vip_wrapped = await db.get_wrapped_report(
                    year=2026, simulate=False, watchlist_mmsis=set()
                )
                self.assertIsNone(no_vip_wrapped["vip_sightings"])
                # Local tug rightfully wins Hardest Worker, but visiting ships win the rest
                self.assertEqual(
                    real_wrapped["awards"]["hardest_worker"]["ship"]["mmsi"], 235055512
                )
                self.assertNotEqual(
                    real_wrapped["awards"]["three_am_creep"]["ship"]["mmsi"], 235055512
                )
                self.assertNotEqual(
                    real_wrapped["awards"]["nosey_bird"]["ship"]["mmsi"], 235055512
                )
                self.assertNotEqual(
                    real_wrapped["awards"]["couch_potato"]["ship"]["mmsi"], 235055512
                )
                # Passport Control ranks by unique vessels (Marshall Islands: 2 > UK tug: 1)
                self.assertEqual(
                    real_wrapped["facts"]["passport_control"]["top_flags"][0]["country_name"],
                    "Marshall Islands",
                )
                self.assertEqual(
                    real_wrapped["facts"]["passport_control"]["top_flags"][0]["unique_vessels"],
                    2,
                )
                # Destination Roulette counts unique visiting ships (ROTTERDAM: 2, ignoring tug's AVONMOUTH)
                self.assertEqual(
                    real_wrapped["facts"]["destination_roulette"]["top_destination"],
                    "ROTTERDAM",
                )
                self.assertEqual(
                    real_wrapped["facts"]["destination_roulette"]["top_destination_count"],
                    2,
                )
                self.assertEqual(
                    real_wrapped["awards"]["snail_vs_whale"]["shortest_ship"]["ship_length"],
                    32,
                )
                self.assertEqual(
                    real_wrapped["awards"]["snail_vs_whale"]["largest_ship"]["ship_length"],
                    399,
                )
                self.assertEqual(real_wrapped["awards"]["wide_load"]["title"], "Wide Load")
                self.assertEqual(real_wrapped["awards"]["wide_load"]["stat_label"], "Beam: 59 m")
                self.assertEqual(real_wrapped["awards"]["wide_load"]["ship"]["ship_width"], 59)
                self.assertEqual(
                    real_wrapped["awards"]["deepest_draught"]["title"], "Bottom Scraper"
                )
                self.assertEqual(
                    real_wrapped["awards"]["deepest_draught"]["stat_label"], "Draught: 16.0 m"
                )
                self.assertEqual(
                    real_wrapped["awards"]["deepest_draught"]["ship"]["draught"], 16.0
                )
                self.assertTrue(
                    real_wrapped["awards"]["call_me_colin"]["stat_label"].startswith("Top speed: ")
                )
                self.assertTrue(
                    real_wrapped["awards"]["slowpoke"]["stat_label"].startswith("Top speed: ")
                )
                self.assertTrue(
                    real_wrapped["awards"]["nosey_bird"]["stat_label"].startswith(
                        "Closest pass to home: "
                    )
                )
                self.assertIn(
                    "early hours pass", real_wrapped["awards"]["three_am_creep"]["stat_label"]
                )
                self.assertLessEqual(
                    len(real_wrapped["facts"]["destination_roulette"]["top_list"]), 3
                )
                real_quiz_ids = {q["id"] for q in real_wrapped["quiz_pool"]}
                self.assertIn("quiz_wide_load", real_quiz_ids)
                self.assertIn("quiz_deepest_draught", real_quiz_ids)
                self.assertGreaterEqual(len(real_wrapped["quiz_pool"]), 6)

                sim_wrapped = await db.get_wrapped_report(year=2026, simulate=True)
                self.assertTrue(sim_wrapped["is_simulated"])
                self.assertGreater(sim_wrapped["totals"]["total_transits"], 10)
                self.assertIsNotNone(sim_wrapped["awards"]["hardest_worker"])
                self.assertIsNotNone(sim_wrapped["awards"]["slowpoke"])
                self.assertIsNotNone(sim_wrapped["awards"]["call_me_colin"])
                self.assertIsNotNone(sim_wrapped["awards"]["nosey_bird"])
                self.assertIsNotNone(sim_wrapped["awards"]["three_am_creep"])
                self.assertIsNotNone(sim_wrapped["awards"]["wide_load"])
                self.assertIsNotNone(sim_wrapped["awards"]["deepest_draught"])
                self.assertEqual(
                    len(sim_wrapped["facts"]["destination_roulette"]["top_list"]), 3
                )
                self.assertGreaterEqual(len(sim_wrapped["quiz_pool"]), 7)
            finally:
                await db.close()

    async def test_phase1_database_pragmas_and_composite_indexes(self) -> None:
        """Verify SQLite pragmas and composite index creation for Phase 1."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "test_phase1.db"
            db = Database(str(db_path))
            await db.connect()
            try:
                # Check busy timeout
                cur = await db.conn.execute("PRAGMA busy_timeout;")
                row = await cur.fetchone()
                busy_timeout = row[0] if row else 0
                self.assertEqual(busy_timeout, 5000)

                # Check temp_store (2 = MEMORY)
                cur = await db.conn.execute("PRAGMA temp_store;")
                row = await cur.fetchone()
                temp_store = row[0] if row else 0
                self.assertEqual(temp_store, 2)

                # Check index list for transits
                cur = await db.conn.execute("PRAGMA index_list('transits');")
                indexes = [r[1] for r in await cur.fetchall()]
                self.assertIn("idx_transits_mmsi_end_time", indexes)
                self.assertIn("idx_transits_active", indexes)

                # Check columns in idx_transits_active
                cur = await db.conn.execute("PRAGMA index_info('idx_transits_active');")
                cols = [r[2] for r in await cur.fetchall()]
                self.assertEqual(cols, ["is_active", "start_time"])

                # Check columns in idx_transits_mmsi_end_time
                cur = await db.conn.execute("PRAGMA index_info('idx_transits_mmsi_end_time');")
                cols = [r[2] for r in await cur.fetchall()]
                self.assertEqual(cols, ["mmsi", "end_time"])
            finally:
                await db.close()

    def test_phase1_photo_download_429_guard(self) -> None:
        """Verify HTTP 429 errors are not retried with unverified SSL."""
        with patch("urllib.request.urlopen") as mock_urlopen, patch("ssl._create_unverified_context") as mock_unv_ctx:
            mock_urlopen.side_effect = urllib.error.HTTPError(
                url="https://example.com/photo.jpg",
                code=429,
                msg="Too Many Requests",
                hdrs={},
                fp=None,
            )
            data = PhotoManager._download_url_bytes("https://example.com/photo.jpg")
            self.assertIsNone(data)
            # Should have called urlopen once, and never attempted unverified context retry
            self.assertEqual(mock_urlopen.call_count, 1)
            mock_unv_ctx.assert_not_called()

    async def test_phase1_geocoding_negative_caching_and_pacing(self) -> None:
        """Verify negative cache TTL is short (10s) and calls are paced."""
        geocoding._GEOCODE_CACHE.clear()
        with patch.object(geocoding, "_nominatim_search_sync") as mock_search:
            mock_search.return_value = []
            res1 = await geocoding.geocode_address("nonexistent place xyz")
            self.assertEqual(res1, [])

            # Check cache TTL
            expire_at, cached = geocoding._GEOCODE_CACHE["nonexistent place xyz"]
            self.assertEqual(cached, [])
            now = geocoding.time.monotonic()
            # TTL should be ~10s, definitely far less than 3600s
            remaining_ttl = expire_at - now
            self.assertLessEqual(remaining_ttl, 11.0)
            self.assertGreater(remaining_ttl, 0.0)

    async def test_phase2_duplicate_culling_lookback_and_track_merging(self) -> None:
        """Verify duplicate culling lookback_days filtering and on-demand track merging."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = str(Path(tmpdir) / "test_phase2_cull.db")
            db = Database(db_path)
            await db.connect()
            try:
                # Seed an old split pair (20 days ago) and a recent split pair (1 day ago)
                now_utc = datetime.now(timezone.utc)
                old_time = now_utc - timedelta(days=20)
                recent_time = now_utc - timedelta(days=1)

                # Old pair (MMSI 111111111)
                await db.insert_transit({
                    "mmsi": 111111111,
                    "vessel_name": "OLD VESSEL",
                    "start_time": old_time.strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "end_time": (old_time + timedelta(minutes=10)).strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "duration_seconds": 600,
                    "track_json": json.dumps([[50.0, 1.0]]),
                })
                await db.insert_transit({
                    "mmsi": 111111111,
                    "vessel_name": "OLD VESSEL",
                    "start_time": (old_time + timedelta(minutes=10, seconds=15)).strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "end_time": (old_time + timedelta(minutes=20)).strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "duration_seconds": 600,
                    "track_json": json.dumps([[50.1, 1.1]]),
                })

                # Recent pair (MMSI 222222222)
                await db.insert_transit({
                    "mmsi": 222222222,
                    "vessel_name": "RECENT VESSEL",
                    "start_time": recent_time.strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "end_time": (recent_time + timedelta(minutes=10)).strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "duration_seconds": 600,
                    "track_json": json.dumps([[51.0, 1.5]]),
                })
                await db.insert_transit({
                    "mmsi": 222222222,
                    "vessel_name": "RECENT VESSEL",
                    "start_time": (recent_time + timedelta(minutes=10, seconds=15)).strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "end_time": (recent_time + timedelta(minutes=20)).strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "duration_seconds": 600,
                    "track_json": json.dumps([[51.2, 1.6]]),
                })

                # Cull with lookback_days=7: should only find and merge the recent pair
                res = await db.cull_and_merge_duplicates(max_gap_seconds=900.0, dry_run=False, lookback_days=7)
                self.assertEqual(res["duplicates_found"], 1)
                self.assertEqual(res["details"][0]["mmsi"], 222222222)

                # Check merged record for recent vessel has combined track_json
                cur = await db.conn.execute("SELECT track_json FROM transits WHERE mmsi = 222222222")
                row = await cur.fetchone()
                tracks = json.loads(row["track_json"])
                self.assertEqual(len(tracks), 2)
                self.assertEqual(tracks[0], [51.0, 1.5])
                self.assertEqual(tracks[1], [51.2, 1.6])
            finally:
                await db.close()

    async def test_phase2_tracker_db_throttling_and_lock_decoupling(self) -> None:
        """Verify position updates are throttled to at most once per 10s during approach."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = str(Path(tmpdir) / "test_phase2_tracker.db")
            db = Database(db_path)
            await db.connect()
            try:
                settings = Settings(
                    GEOFENCE_MODE="RADIUS",
                    HOME_LAT=51.0500,
                    HOME_LON=1.5000,
                    RADIUS_KM=10.0,
                )
                geo = Geofence(settings)
                tracker = TransitTracker(settings=settings, database=db, geofence=geo)

                t0 = datetime.now(timezone.utc)
                # First ping enters geofence -> triggers initial save
                m1 = {
                    "mmsi": 987654321,
                    "vessel_name": "FAST APPROACHER",
                    "latitude": 51.0600,
                    "longitude": 1.5000,
                    "sog": 15.0,
                    "timestamp": t0,
                }
                res1 = await tracker.process_normalized_message(m1)
                self.assertEqual(res1, "entered")
                session = tracker.active_transits[987654321]
                self.assertIsNotNone(session.db_id)
                self.assertEqual(session._last_db_save, t0)

                # Second ping 2 seconds later (closer CPA) -> throttled, does not update _last_db_save
                t1 = t0 + timedelta(seconds=2)
                m2 = {
                    "mmsi": 987654321,
                    "vessel_name": "FAST APPROACHER",
                    "latitude": 51.0550,
                    "longitude": 1.5000,
                    "sog": 16.0,
                    "timestamp": t1,
                }
                res2 = await tracker.process_normalized_message(m2)
                self.assertEqual(res2, "updated")
                # _last_db_save should remain at t0 because 2s < 10s
                self.assertEqual(session._last_db_save, t0)

                # Third ping 11 seconds after t0 -> triggers throttled update
                t2 = t0 + timedelta(seconds=11)
                m3 = {
                    "mmsi": 987654321,
                    "vessel_name": "FAST APPROACHER",
                    "latitude": 51.0520,
                    "longitude": 1.5000,
                    "sog": 16.5,
                    "timestamp": t2,
                }
                res3 = await tracker.process_normalized_message(m3)
                self.assertEqual(res3, "updated")
                self.assertEqual(session._last_db_save, t2)
            finally:
                await db.close()

    async def test_phase2_tide_stale_while_revalidate(self) -> None:
        """Verify stale tidal forecasts are retained and extended by 30 mins on network failure."""
        tides = TideManager()
        lat, lon = 51.0500, 1.5000
        cache_key = f"{lat:.3f}:{lon:.3f}:AUTO:auto:CHART_DATUM"
        now_mono = geocoding.time.monotonic()

        # Seed expired cache with valid external forecast
        cached_forecast = tides._build_harmonic_fallback(lat, lon, station_name="Dover Harbour")
        cached_forecast["source"] = "ukho_api"
        expired_cached = {
            "data": cached_forecast,
            "expires_at": now_mono - 10.0,  # Expired
        }
        tides._prediction_cache[cache_key] = expired_cached

        # When network fetch fails, stale-while-revalidate should extend TTL and preserve ukho_api data
        with patch.object(tides, "_find_candidate_uk_stations", return_value=[]), \
             patch.object(tides, "_fetch_open_meteo", side_effect=Exception("503 Service Unavailable")):
            res = await tides.get_tide_data(lat, lon, provider="AUTO", allow_network=True)
            self.assertEqual(res["source"], "ukho_api")
            self.assertEqual(res["station_name"], "Dover Harbour")
            # Cache should now be extended by ~1800s
            updated_cache = tides._prediction_cache[cache_key]
            self.assertGreater(updated_cache["expires_at"], now_mono + 1700.0)

    async def test_dashboard_layout_ui_settings_persistence(self) -> None:
        """Verify dashboard table layout and visibility configurations persist in ui_settings."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = str(Path(tmpdir) / "test_dashboard_layout.db")
            db = Database(db_path)
            await db.connect()
            try:
                layout_data = [
                    {"id": "fastest", "visible": True},
                    {"id": "frequent", "visible": False},
                    {"id": "recent_transits", "visible": True},
                ]
                await db.update_ui_settings({"dashboard_layout": json.dumps(layout_data)})
                ui_settings = await db.get_ui_settings()
                self.assertIn("dashboard_layout", ui_settings)
                persisted = json.loads(ui_settings["dashboard_layout"])
                self.assertEqual(len(persisted), 3)
                self.assertEqual(persisted[0]["id"], "fastest")
                self.assertTrue(persisted[0]["visible"])
                self.assertEqual(persisted[1]["id"], "frequent")
                self.assertFalse(persisted[1]["visible"])
            finally:
                await db.close()

    def test_ingestor_normalizes_beam_and_draught(self) -> None:
        """Verify normalizer extracts beam (to_port + to_starboard) and draught with decimetre scaling."""
        from app.ingestor import _normalize_single_item, _normalize_aisstream_item

        # 1. Standard / AIS-catcher format with to_port / to_starboard and decimetre draught (75 dm = 7.5 m)
        raw_catcher = {
            "mmsi": 235123456,
            "shipname": "PACIFIC EXPLORER",
            "type_text": "Tanker",
            "to_bow": 150,
            "to_stern": 30,
            "to_port": 15,
            "to_starboard": 17,
            "draught": 75,
            "eta": "12/11 18:00 UTC",
            "lat": 51.5,
            "lon": -2.7,
            "speed": 12.4,
            "course": 210.5,
        }
        res1 = _normalize_single_item(raw_catcher)
        self.assertIsNotNone(res1)
        self.assertEqual(res1["ship_length"], 180)
        self.assertEqual(res1["ship_width"], 32)
        self.assertEqual(res1["draught"], 7.5)
        self.assertEqual(res1["eta"], "12/11 18:00 UTC")

        # 2. AISStream ShipStaticData format with Dimension A,B,C,D and MaximumStaticDraught
        raw_aisstream = {
            "MessageType": "ShipStaticData",
            "MetaData": {
                "MMSI": 235987654,
                "ShipName": "OCEAN VOYAGER",
                "time_utc": "2026-11-11T12:00:00Z",
            },
            "Message": {
                "ShipStaticData": {
                    "Type": 70,
                    "Dimension": {"A": 100, "B": 20, "C": 12, "D": 14},
                    "MaximumStaticDraught": 6.8,
                    "Eta": {"Month": 11, "Day": 12, "Hour": 14, "Minute": 30},
                    "CallSign": "GXYZ",
                    "ImoNumber": 9123456,
                    "Destination": "PORTISHEAD",
                }
            },
        }
        res2 = _normalize_aisstream_item(raw_aisstream)
        self.assertIsNotNone(res2)
        self.assertEqual(res2["ship_length"], 120)
        self.assertEqual(res2["ship_width"], 26)
        self.assertEqual(res2["draught"], 6.8)
        self.assertEqual(res2["eta"], "12/11 14:30 UTC")

    async def test_extended_telemetry_tracking_and_db_persistence(self) -> None:
        """Verify Tiers 1-3 metrics (beam, draft, avg/min speed, distance, CPA details, entry/exit COG) are captured and saved."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = str(Path(tmpdir) / "test_extended_telemetry.db")
            db = Database(db_path)
            await db.connect()
            try:
                settings = Settings()
                settings.geofence_mode = "RADIUS"
                settings.home_lat = 51.5000
                settings.home_lon = -2.7000
                settings.radius_km = 10.0
                settings.session_timeout_minutes = 15.0
                settings.moored_sog_threshold_knots = 0.5
                geofence = Geofence(settings)
                tracker = TransitTracker(settings, db, geofence)

                mmsi = 235000111
                # Ping 1: Entry ping
                msg1 = {
                    "mmsi": mmsi,
                    "vessel_name": "TELEMETRY TITAN",
                    "vessel_type": "Cargo Ship",
                    "vessel_class": "Class A",
                    "ship_length": 140,
                    "ship_width": 24,
                    "draught": 6.2,
                    "destination": "AVONMOUTH",
                    "eta": "11/11 20:00 UTC",
                    "nav_status_string": "Under way using engine",
                    "latitude": 51.5200,
                    "longitude": -2.7100,
                    "sog": 10.0,
                    "cog": 180.0,
                    "heading": 180.0,
                    "timestamp": datetime(2026, 11, 11, 10, 0, 0, tzinfo=timezone.utc),
                }
                status1 = await tracker.process_normalized_message(msg1)
                self.assertEqual(status1, "entered")
                session = tracker.active_transits[mmsi]
                self.assertEqual(session.ship_width, 24)
                self.assertEqual(session.draught, 6.2)
                self.assertEqual(session.entry_cog, 180.0)
                self.assertEqual(session.exit_cog, 180.0)
                self.assertEqual(session.avg_sog_knots if hasattr(session, "avg_sog_knots") else round(session.sog_sum / session.sog_count, 1), 10.0)
                self.assertEqual(session.min_underway_sog, 10.0)

                # Ping 2: Moving closer, speed bursts to 14 kn, cog turns slightly
                msg2 = {
                    "mmsi": mmsi,
                    "latitude": 51.5100,
                    "longitude": -2.7050,
                    "sog": 14.0,
                    "cog": 185.0,
                    "heading": 185.0,
                    "timestamp": datetime(2026, 11, 11, 10, 5, 0, tzinfo=timezone.utc),
                }
                status2 = await tracker.process_normalized_message(msg2)
                self.assertEqual(status2, "updated")
                self.assertEqual(session.ping_count, 2)
                self.assertGreater(session.distance_travelled_km, 0.5)
                # Average speed: (10 + 14) / 2 = 12.0 kn
                self.assertEqual(round(session.sog_sum / session.sog_count, 1), 12.0)
                self.assertEqual(session.min_underway_sog, 10.0)
                self.assertEqual(session.exit_cog, 185.0)

                # Ping 3: Reaches closest point of approach at 12 kn, turns to 195.0
                msg3 = {
                    "mmsi": mmsi,
                    "latitude": 51.5010,
                    "longitude": -2.7010,
                    "sog": 12.0,
                    "cog": 195.0,
                    "heading": 195.0,
                    "timestamp": datetime(2026, 11, 11, 10, 10, 0, tzinfo=timezone.utc),
                }
                status3 = await tracker.process_normalized_message(msg3)
                self.assertEqual(status3, "updated")
                self.assertEqual(session.ping_count, 3)
                # Average speed: (10 + 14 + 12) / 3 = 12.0 kn
                self.assertEqual(round(session.sog_sum / session.sog_count, 1), 12.0)
                self.assertEqual(session.entry_cog, 180.0)
                self.assertEqual(session.exit_cog, 195.0)
                self.assertIsNotNone(session.cpa_time)
                self.assertEqual(session.cpa_sog, 12.0)
                self.assertAlmostEqual(session.cpa_lat, 51.5010, places=4)

                # Flush session to SQLite
                row_id = await tracker._flush_session(session, reason="test_flush")
                self.assertGreater(row_id, 0)

                # Verify database row contains all Tier 1-3 columns
                transit_row = await db.get_transit_by_id(row_id)
                self.assertIsNotNone(transit_row)
                self.assertEqual(transit_row["ship_width"], 24)
                self.assertEqual(transit_row["draught"], 6.2)
                self.assertEqual(transit_row["eta"], "11/11 20:00 UTC")
                self.assertEqual(transit_row["nav_status_string"], "Under way using engine")
                self.assertEqual(transit_row["ping_count"], 3)
                self.assertEqual(transit_row["avg_sog_knots"], 12.0)
                self.assertEqual(transit_row["min_underway_sog_knots"], 10.0)
                self.assertGreater(transit_row["distance_travelled_km"], 1.0)
                self.assertEqual(transit_row["cpa_sog"], 12.0)
                self.assertEqual(transit_row["entry_cog"], 180.0)
                self.assertEqual(transit_row["exit_cog"], 195.0)
                self.assertIsNotNone(transit_row["cpa_time"])

                # Verify get_latest_transit_by_mmsi includes ship_width and draught
                latest = await db.get_latest_transit_by_mmsi(session.mmsi)
                self.assertIsNotNone(latest)
                self.assertEqual(latest["ship_width"], 24)
                self.assertEqual(latest["draught"], 6.2)

                # Verify get_recent_transits includes ship_width and draught
                recent = await db.get_recent_transits(limit=5)
                self.assertTrue(len(recent) > 0)
                self.assertEqual(recent[0]["ship_width"], 24)
                self.assertEqual(recent[0]["draught"], 6.2)

                # Verify get_daily_report includes ship_width and draught in ships and all_transits
                dreport = await db.get_daily_report(
                    now=datetime(2026, 11, 11, 10, 15, 0, tzinfo=timezone.utc)
                )
                self.assertTrue(len(dreport["ships"]) > 0)
                self.assertEqual(dreport["ships"][0]["ship_width"], 24)
                self.assertEqual(dreport["ships"][0]["draught"], 6.2)
                self.assertTrue(len(dreport["all_transits"]) > 0)
                self.assertEqual(dreport["all_transits"][0]["ship_width"], 24)
                self.assertEqual(dreport["all_transits"][0]["draught"], 6.2)
            finally:
                await db.close()

    async def test_simulator_spawn_and_seed_history_telemetry(self) -> None:
        """Verify simulator spawn and seed_history populate all Tier 1-3 fields with realistic values."""
        try:
            from app.main import create_app
        except ImportError:
            self.skipTest("fastapi is not installed in bare host environment")

        with tempfile.TemporaryDirectory() as tmpdir:
            from httpx import ASGITransport, AsyncClient
            db_path = str(Path(tmpdir) / "sim_test.db")
            cfg = Settings(
                db_path=db_path,
                ingest_mode="NONE",
                mqtt_host="disabled",
                enable_debug=True,
                home_lat=51.45,
                home_lon=-2.6,
            )
            app = create_app(custom_settings=cfg, photos_dir=str(Path(tmpdir) / "photos"))
            transport = ASGITransport(app=app)
            async with app.router.lifespan_context(app), AsyncClient(
                transport=transport, base_url="http://test"
            ) as client:
                # 1. Test Seed History
                seed_resp = await client.post("/api/debug/action", json={"action": "seed_history"})
                self.assertEqual(seed_resp.status_code, 200)
                seed_data = seed_resp.json()
                self.assertEqual(seed_data["status"], "ok")
                self.assertEqual(seed_data["inserted"], 25)

                db: Database = app.state.db
                cur = await db.conn.execute(
                    "SELECT * FROM transits ORDER BY start_time DESC, id DESC LIMIT 50"
                )
                transits = [dict(r) for r in await cur.fetchall()]
                self.assertEqual(len(transits), 25)

                for t in transits:
                    # Tier 1 fields
                    self.assertIsNotNone(t["ship_width"], f"ship_width is None for {t['vessel_name']}")
                    self.assertGreaterEqual(t["ship_width"], 4)
                    self.assertLessEqual(t["ship_width"], 70)

                    self.assertIsNotNone(t["draught"], f"draught is None for {t['vessel_name']}")
                    self.assertGreaterEqual(t["draught"], 1.0)
                    self.assertLessEqual(t["draught"], 20.0)

                    self.assertIsNotNone(t["call_sign"])
                    self.assertTrue(len(t["call_sign"]) >= 3)

                    self.assertIsNotNone(t["destination"])
                    self.assertIsNotNone(t["eta"])

                    # Tier 2 fields
                    self.assertIn(t["nav_status_string"], ("Under way using engine", "Moored", "At anchor"))
                    self.assertGreaterEqual(t["ping_count"], 4)
                    self.assertGreater(t["avg_sog_knots"], 0.0)
                    self.assertLessEqual(t["avg_sog_knots"], t["max_sog_knots"] + 0.1)
                    if t["was_moored"]:
                        self.assertEqual(t["nav_status_string"], "Moored")
                    else:
                        self.assertIsNotNone(t["min_underway_sog_knots"])
                        self.assertLessEqual(t["min_underway_sog_knots"], t["avg_sog_knots"])

                    self.assertGreater(t["distance_travelled_km"], 0.1)

                    # Tier 3 fields
                    self.assertIsNotNone(t["cpa_time"])
                    self.assertIsNotNone(t["cpa_lat"])
                    self.assertIsNotNone(t["cpa_lon"])
                    self.assertIsNotNone(t["cpa_sog"])
                    self.assertIsNotNone(t["entry_cog"])
                    self.assertIsNotNone(t["exit_cog"])
                    self.assertIsNotNone(t["heading"])
                    self.assertIsNotNone(t["cog"])
                    self.assertIsNotNone(t["track_json"])

                    # Verify track_json parses into valid points
                    track = json.loads(t["track_json"])
                    self.assertGreaterEqual(len(track), 4)

                # 2. Test Vessel Spawn
                spawn_resp = await client.post(
                    "/api/debug/action",
                    json={"action": "spawn", "count": 1, "preset": "fast"}
                )
                self.assertEqual(spawn_resp.status_code, 200)
                spawn_data = spawn_resp.json()
                self.assertEqual(spawn_data["status"], "ok")

                tracker: TransitTracker = app.state.tracker
                self.assertEqual(len(tracker.active_transits), 1)
                active_session = list(tracker.active_transits.values())[0]

                self.assertIsNotNone(active_session.ship_width)
                self.assertIsNotNone(active_session.draught)
                self.assertIsNotNone(active_session.call_sign)
                self.assertIsNotNone(active_session.eta)
                self.assertIsNotNone(active_session.entry_cog)
                self.assertIsNotNone(active_session.exit_cog)
                self.assertGreater(active_session.distance_travelled_km, 0.0)
                self.assertGreater(active_session.ping_count, 1)

                # Fast-forward active session
                initial_dist = active_session.distance_travelled_km
                ff_resp = await client.post("/api/debug/action", json={"action": "fast_forward", "minutes": 10})
                self.assertEqual(ff_resp.status_code, 200)
                self.assertGreater(active_session.distance_travelled_km, initial_dist)

                # Flush active session to SQLite
                flush_resp = await client.post("/api/debug/action", json={"action": "flush_active"})
                self.assertEqual(flush_resp.status_code, 200)

                flushed_row = await db.get_transit_by_id(active_session.db_id)
                self.assertIsNotNone(flushed_row)
                self.assertEqual(flushed_row["ship_width"], active_session.ship_width)
                self.assertEqual(flushed_row["draught"], active_session.draught)
                self.assertEqual(flushed_row["call_sign"], active_session.call_sign)
                self.assertEqual(flushed_row["eta"], active_session.eta)
                self.assertGreater(flushed_row["distance_travelled_km"], initial_dist)
                self.assertEqual(flushed_row["is_active"], 0)

    async def test_data_source_settings_and_mqtt_diagnostics(self) -> None:
        """Verify UI data source settings persistence, password masking, hot-reload, and diagnostic endpoints."""
        try:
            from app.main import create_app
            import httpx
        except ImportError:
            self.skipTest("fastapi or httpx is not installed in bare host environment")

        with tempfile.TemporaryDirectory() as td:
            db_path = Path(td) / "test_datasource.db"
            photos_dir = Path(td) / "photos"
            cfg = Settings(db_path=str(db_path), mqtt_host="disabled", ingest_mode="UDP", udp_port=15555)
            app = create_app(custom_settings=cfg, photos_dir=str(photos_dir))

            async with app.router.lifespan_context(app):
                client = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")
                async with client:
                    # 1. Initial GET /api/settings reflects initial stream config
                    res0 = await client.get("/api/settings")
                    self.assertEqual(res0.status_code, 200)
                    c0 = res0.json()["config"]
                    self.assertEqual(c0["effective_ingest_source_preset"], "AISCATCHER")
                    self.assertFalse(c0["has_mqtt_password"])
                    self.assertEqual(c0["mqtt_password"], "")

                    # 2. Save Standalone MQTT broker configuration with password
                    save_res = await client.post(
                        "/api/settings",
                        json={
                            "ingest_source_preset": "MQTT",
                            "ingest_mode": "MQTT",
                            "mqtt_host": "mqtt.internal.lan",
                            "mqtt_port": 8883,
                            "mqtt_username": "nore_user",
                            "mqtt_password": "super_secret_password",
                            "mqtt_topic": "maritime/ais/#",
                            "mqtt_tls": True,
                        },
                    )
                    self.assertEqual(save_res.status_code, 200)
                    c1 = save_res.json()["config"]
                    self.assertEqual(c1["ingest_source_preset"], "MQTT")
                    self.assertEqual(c1["effective_ingest_source_preset"], "MQTT")
                    self.assertEqual(c1["mqtt_host"], "mqtt.internal.lan")
                    self.assertEqual(c1["mqtt_port"], 8883)
                    self.assertEqual(c1["mqtt_username"], "nore_user")
                    self.assertTrue(c1["has_mqtt_password"])
                    self.assertEqual(c1["mqtt_password"], "••••••••")
                    self.assertEqual(c1["mqtt_topic"], "maritime/ais/#")
                    self.assertTrue(c1["mqtt_tls"])
                    self.assertEqual(app.state.settings.mqtt_password, "super_secret_password")

                    # 3. Updating other settings with masked password preserves stored password
                    save_res2 = await client.post(
                        "/api/settings",
                        json={
                            "ingest_source_preset": "HOME_ASSISTANT",
                            "ingest_mode": "AUTO",
                            "mqtt_host": "homeassistant.local",
                            "mqtt_port": 1883,
                            "mqtt_password": "••••••••",
                        },
                    )
                    self.assertEqual(save_res2.status_code, 200)
                    self.assertEqual(app.state.settings.mqtt_password, "super_secret_password")
                    self.assertEqual(save_res2.json()["config"]["effective_ingest_source_preset"], "HOME_ASSISTANT")

                    # 4. Test diagnostic endpoints (graceful failure when host is unreachable)
                    test_res = await client.post(
                        "/api/settings/test-mqtt",
                        json={"mqtt_host": "disabled", "mqtt_port": 1883},
                    )
                    self.assertEqual(test_res.status_code, 200)
                    self.assertFalse(test_res.json()["ok"])

                    disc_res = await client.post(
                        "/api/settings/discover-mqtt",
                        json={"mqtt_port": 65534},
                    )
                    self.assertEqual(disc_res.status_code, 200)
                    self.assertIn("found", disc_res.json())

                    # 5. Reset settings restores initial defaults
                    reset_res = await client.post("/api/settings/reset")
                    self.assertEqual(reset_res.status_code, 200)
                    c_reset = reset_res.json()["config"]
                    self.assertEqual(c_reset["mqtt_host"], "disabled")
                    self.assertFalse(c_reset["has_mqtt_password"])

    async def test_data_source_config_and_database_roundtrip(self) -> None:
        """Verify Settings overrides, Database persistence, and IngestionManager reload in stdlib environment."""
        from app.ingestor import IngestionManager, extract_ais_messages, test_mqtt_connection

        # Verify AIS-catcher /api/ships.json array format parses cleanly
        ships_payload = json.dumps({
            "count": 1,
            "ships": [
                {
                    "mmsi": 235081100,
                    "shipname": "SEVERN SPIRIT",
                    "lat": 51.05,
                    "lon": 1.50,
                    "speed": 12.4,
                    "course": 90.0,
                }
            ],
        })
        parsed = extract_ais_messages(ships_payload)
        self.assertEqual(len(parsed), 1)
        self.assertEqual(parsed[0]["mmsi"], 235081100)
        self.assertEqual(parsed[0]["vessel_name"], "SEVERN SPIRIT")

        with tempfile.TemporaryDirectory() as td:
            db_path = Path(td) / "test_ds_stdlib.db"
            db = Database(str(db_path))
            await db.connect()
            try:
                base_cfg = Settings(db_path=str(db_path), mqtt_host="auto", ingest_mode="AUTO")
                cfg = Settings(db_path=str(db_path), mqtt_host="auto", ingest_mode="AUTO")
                self.assertEqual(cfg.effective_ingest_source_preset, "HOME_ASSISTANT")

                fresh_cfg = Settings(db_path=str(db_path))
                self.assertEqual(fresh_cfg.ingest_source_preset, "NONE")
                self.assertEqual(fresh_cfg.ingest_mode, "NONE")
                self.assertEqual(fresh_cfg.effective_ingest_source_preset, "NONE")
                self.assertFalse(fresh_cfg.has_home_location)
                self.assertIsNone(fresh_cfg.home_lat)
                self.assertIsNone(fresh_cfg.home_lon)

                updates = {
                    "ingest_source_preset": "MQTT",
                    "ingest_mode": "MQTT",
                    "mqtt_host": "192.168.1.99",
                    "mqtt_port": 8883,
                    "mqtt_username": "broker_user",
                    "mqtt_password": "secret_value",
                    "mqtt_topic": "custom/ais/#",
                    "mqtt_tls": True,
                    "udp_port": 10110,
                    "tcp_host": "127.0.0.1",
                    "tcp_port": 5057,
                }
                await db.update_system_settings(updates)
                saved = await db.get_system_settings()
                self.assertEqual(saved["ingest_source_preset"], "MQTT")
                self.assertEqual(saved["mqtt_host"], "192.168.1.99")
                self.assertEqual(saved["mqtt_port"], 8883)
                self.assertTrue(saved["mqtt_tls"])
                self.assertEqual(saved["udp_port"], 10110)

                cfg.apply_overrides(saved)
                self.assertEqual(cfg.effective_ingest_source_preset, "MQTT")
                self.assertEqual(cfg.mqtt_host, "192.168.1.99")
                self.assertEqual(cfg.mqtt_port, 8883)
                self.assertEqual(cfg.mqtt_username, "broker_user")
                self.assertEqual(cfg.mqtt_password, "secret_value")
                self.assertEqual(cfg.mqtt_topics, ["custom/ais/#"])
                self.assertTrue(cfg.mqtt_tls)
                self.assertEqual(cfg.effective_udp_port, 10110)
                self.assertEqual(cfg.effective_tcp_port, 5057)

                # Test IngestionManager.reload()
                geofence = Geofence(cfg)
                tracker = TransitTracker(cfg, geofence, db)
                ingestor = IngestionManager(
                    Settings(db_path=str(db_path), mqtt_host="disabled", ingest_mode="UDP", udp_port=0),
                    tracker,
                )
                await ingestor.start()
                await ingestor.reload(
                    Settings(db_path=str(db_path), mqtt_host="disabled", ingest_mode="UDP", udp_port=0)
                )
                await ingestor.stop()

                # Test test_mqtt_connection diagnostic on disabled host
                diag = await test_mqtt_connection(host="disabled", port=1883)
                self.assertFalse(diag["ok"])

                # Test reset_system_settings and reset_to_defaults
                await db.reset_system_settings()
                cfg.reset_to_defaults(base_settings=base_cfg)
                self.assertEqual(cfg.mqtt_host, "auto")
                self.assertEqual(cfg.effective_ingest_source_preset, "HOME_ASSISTANT")
                self.assertFalse(cfg.mqtt_tls)
            finally:
                await db.close()


class SecurityAndAccessControlTests(unittest.IsolatedAsyncioTestCase):
    """Verify opt-in ADMIN_TOKEN, INGEST_TOKEN, and SSRF guards without breaking open mode."""

    async def test_open_mode_allows_all_routes_without_tokens(self) -> None:
        import httpx
        from app.main import create_app

        with tempfile.TemporaryDirectory() as tmpdir:
            cfg = Settings(
                db_path=str(Path(tmpdir) / "nore.db"),
                ingest_mode="NONE",
                mqtt_host="disabled",
            )
            app = create_app(custom_settings=cfg, photos_dir=str(Path(tmpdir) / "photos"))
            async with app.router.lifespan_context(app):
                async with httpx.AsyncClient(
                    transport=httpx.ASGITransport(app=app),
                    base_url="http://test",
                ) as client:
                    auth_res = await client.get("/api/auth/status")
                    self.assertEqual(auth_res.status_code, 200)
                    self.assertFalse(auth_res.json()["auth_required"])
                    self.assertTrue(auth_res.json()["authenticated"])

                    settings_res = await client.get("/api/settings")
                    self.assertEqual(settings_res.status_code, 200)

                    ingest_res = await client.post("/api/ingest", json={})
                    self.assertEqual(ingest_res.status_code, 200)

                    # Unknown API routes stay 404; unknown browser routes redirect to /
                    self.assertEqual((await client.get("/api/nonexistent")).status_code, 404)
                    fallback_res = await client.get("/some-unknown-page", follow_redirects=False)
                    self.assertEqual(fallback_res.status_code, 302)
                    self.assertEqual(fallback_res.headers.get("location"), "/")

    async def test_protected_mode_gates_admin_and_ingest_routes(self) -> None:
        import httpx
        from app.main import create_app

        with tempfile.TemporaryDirectory() as tmpdir:
            cfg = Settings(
                db_path=str(Path(tmpdir) / "nore.db"),
                ingest_mode="NONE",
                mqtt_host="disabled",
                admin_token="super-secret-admin",
                ingest_token="super-secret-ingest",
            )
            app = create_app(custom_settings=cfg, photos_dir=str(Path(tmpdir) / "photos"))
            async with app.router.lifespan_context(app):
                async with httpx.AsyncClient(
                    transport=httpx.ASGITransport(app=app),
                    base_url="http://test",
                ) as client:
                    # Public endpoints remain accessible
                    health_res = await client.get("/api/health")
                    self.assertEqual(health_res.status_code, 200)
                    self.assertEqual(health_res.json()["database"], "ok")
                    self.assertIn("build_channel", health_res.json())
                    self.assertIn("commit_sha", health_res.json())
                    self.assertEqual((await client.get("/api/live")).status_code, 200)
                    self.assertEqual((await client.get("/api/ui-settings")).status_code, 200)
                    self.assertEqual((await client.get("/api/ha/state")).status_code, 200)

                    auth_res = await client.get("/api/auth/status")
                    self.assertTrue(auth_res.json()["auth_required"])
                    self.assertFalse(auth_res.json()["authenticated"])

                    # Admin endpoints reject missing/wrong token
                    self.assertEqual((await client.get("/api/settings")).status_code, 401)
                    self.assertEqual(
                        (await client.post("/api/system/purge")).status_code,
                        401,
                    )
                    self.assertEqual(
                        (
                            await client.get(
                                "/api/settings",
                                headers={"Authorization": "Bearer wrong-token"},
                            )
                        ).status_code,
                        401,
                    )

                    # Admin endpoints succeed with valid Bearer token
                    ok_res = await client.get(
                        "/api/settings",
                        headers={"Authorization": "Bearer super-secret-admin"},
                    )
                    self.assertEqual(ok_res.status_code, 200)

                    # Ingest endpoint enforces INGEST_TOKEN
                    self.assertEqual((await client.post("/api/ingest", json={})).status_code, 401)
                    self.assertEqual(
                        (
                            await client.post(
                                "/api/ingest?token=super-secret-ingest",
                                json={},
                            )
                        ).status_code,
                        200,
                    )
                    self.assertEqual(
                        (
                            await client.post(
                                "/api/ingest",
                                headers={"X-Ingest-Token": "super-secret-ingest"},
                                json={},
                            )
                        ).status_code,
                        200,
                    )

    async def test_ssrf_guard_blocks_metadata_and_non_http_schemes(self) -> None:
        from app.ingestor import test_aiscatcher_connection

        res_scheme = await test_aiscatcher_connection("file:///etc/passwd")
        self.assertFalse(res_scheme["ok"])
        self.assertIn("http://", res_scheme["message"])

        res_meta = await test_aiscatcher_connection("http://169.254.169.254/latest/meta-data/")
        self.assertFalse(res_meta["ok"])
        self.assertIn("not permitted", res_meta["message"])

    async def test_onboarding_ui_setting_default_update_and_factory_reset(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            db = Database(str(Path(tmpdir) / "onboarding_test.db"))
            await db.connect()
            try:
                initial_ui = await db.get_ui_settings()
                self.assertFalse(initial_ui["onboarding_completed"])

                await db.update_ui_settings({"onboarding_completed": True})
                updated_ui = await db.get_ui_settings()
                self.assertTrue(updated_ui["onboarding_completed"])

                await db.reset_all_app_settings()
                reset_ui = await db.get_ui_settings()
                self.assertFalse(reset_ui["onboarding_completed"])
            finally:
                await db.close()

    async def test_daily_report_story_selection_filters_and_sort_modes(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            db = Database(str(Path(tmpdir) / "daily_selection_test.db"))
            await db.connect()
            try:
                # Verify defaults and persistence of new UI settings
                ui_defaults = await db.get_ui_settings()
                self.assertEqual(ui_defaults["daily_report_priority_types"], [])
                self.assertFalse(ui_defaults["daily_report_include_fastest"])
                self.assertFalse(ui_defaults["daily_report_include_watchlist"])
                self.assertEqual(ui_defaults["daily_report_sort_mode"], "largest")

                await db.update_ui_settings({
                    "daily_report_priority_types": ["Military Ops", "Passenger Ship"],
                    "daily_report_include_fastest": True,
                    "daily_report_include_watchlist": True,
                    "daily_report_sort_mode": "balanced",
                })
                ui_updated = await db.get_ui_settings()
                self.assertEqual(ui_updated["daily_report_priority_types"], ["Military Ops", "Passenger Ship"])
                self.assertTrue(ui_updated["daily_report_include_fastest"])
                self.assertTrue(ui_updated["daily_report_include_watchlist"])
                self.assertEqual(ui_updated["daily_report_sort_mode"], "balanced")

                # Seed vessels for 2026-10-20
                vessels = [
                    # 3 Passenger Ships (to verify cap of 2 longest)
                    {"mmsi": 235000001, "vessel_name": "Ferry Small", "vessel_type": "Passenger Ship", "ship_length": 40, "max_sog_knots": 18.0, "start_time": "2026-10-20T08:00:00Z"},
                    {"mmsi": 235000002, "vessel_name": "Ferry Medium", "vessel_type": "Passenger Ship", "ship_length": 120, "max_sog_knots": 20.0, "start_time": "2026-10-20T09:00:00Z"},
                    {"mmsi": 235000003, "vessel_name": "Cruise Giant", "vessel_type": "Passenger Ship", "ship_length": 280, "max_sog_knots": 19.0, "start_time": "2026-10-20T10:00:00Z"},
                    # 1 Military Ops
                    {"mmsi": 235000004, "vessel_name": "HMS Patrol", "vessel_type": "Military Ops", "ship_length": 90, "max_sog_knots": 26.0, "start_time": "2026-10-20T11:00:00Z"},
                    # 1 Fastest small craft
                    {"mmsi": 235000005, "vessel_name": "Fast Interceptor", "vessel_type": "High-Speed Craft", "ship_length": 25, "max_sog_knots": 42.0, "start_time": "2026-10-20T12:00:00Z"},
                    # 1 Watchlisted tug
                    {"mmsi": 235000006, "vessel_name": "Watchlist Tug", "vessel_type": "Tug", "ship_length": 35, "max_sog_knots": 12.0, "start_time": "2026-10-20T13:00:00Z"},
                    # 2 Large Cargo Ships
                    {"mmsi": 235000007, "vessel_name": "Cargo Alpha", "vessel_type": "Cargo Ship", "ship_length": 300, "max_sog_knots": 14.0, "start_time": "2026-10-20T14:00:00Z"},
                    {"mmsi": 235000008, "vessel_name": "Cargo Beta", "vessel_type": "Cargo Ship", "ship_length": 250, "max_sog_knots": 15.0, "start_time": "2026-10-20T15:00:00Z"},
                ]
                for v in vessels:
                    await db.insert_transit({
                        "mmsi": v["mmsi"],
                        "vessel_name": v["vessel_name"],
                        "vessel_type": v["vessel_type"],
                        "ship_length": v["ship_length"],
                        "max_sog_knots": v["max_sog_knots"],
                        "min_distance_km": 1.5,
                        "start_time": v["start_time"],
                        "end_time": v["start_time"].replace(":00:00Z", ":20:00Z"),
                        "duration_seconds": 1200,
                    })

                # 1. Awards disabled, ship_count=6:
                # Watchlist (235000006) + Fastest (235000005) + Military (235000004)
                # + Top 2 Passenger (235000003, 235000002) + 1 remaining slot (Cargo Alpha 235000007)
                rep = await db.get_daily_report(
                    ship_count=6,
                    target_date="2026-10-20",
                    awards_enabled=False,
                    priority_types=["Military Ops", "Passenger Ship"],
                    include_fastest=True,
                    include_watchlist=True,
                    watchlist_mmsis={235000006},
                    sort_mode="largest",
                )
                selected_mmsis = {s["mmsi"] for s in rep["ships"]}
                self.assertEqual(len(selected_mmsis), 6)
                self.assertIn(235000006, selected_mmsis)  # Watchlist
                self.assertIn(235000005, selected_mmsis)  # Fastest
                self.assertIn(235000004, selected_mmsis)  # Military Ops
                self.assertIn(235000003, selected_mmsis)  # Passenger #1 (280m)
                self.assertIn(235000002, selected_mmsis)  # Passenger #2 (120m)
                self.assertNotIn(235000001, selected_mmsis)  # Passenger #3 capped out
                self.assertIn(235000007, selected_mmsis)  # Largest remaining (300m)

                # 2. Sort mode "fastest" with no promotions, ship_count=2
                rep_fast = await db.get_daily_report(
                    ship_count=2,
                    target_date="2026-10-20",
                    awards_enabled=False,
                    priority_types=[],
                    include_fastest=False,
                    include_watchlist=False,
                    sort_mode="fastest",
                )
                fast_mmsis = {s["mmsi"] for s in rep_fast["ships"]}
                self.assertEqual(fast_mmsis, {235000005, 235000004})  # 42kt, 26kt

                # 3. Sort mode "balanced" with no promotions, ship_count=2
                # Cargo Alpha (300m, 14kt): 0.55*(1.0) + 0.45*(14/42) = 0.700
                # Cruise Giant (280m, 19kt): 0.55*(280/300) + 0.45*(19/42) = 0.717
                # Fast Interceptor (25m, 42kt): 0.55*(25/300) + 0.45*(1.0) = 0.496
                rep_bal = await db.get_daily_report(
                    ship_count=2,
                    target_date="2026-10-20",
                    awards_enabled=False,
                    priority_types=[],
                    include_fastest=False,
                    include_watchlist=False,
                    sort_mode="balanced",
                )
                bal_mmsis = {s["mmsi"] for s in rep_bal["ships"]}
                self.assertEqual(bal_mmsis, {235000003, 235000007})
            finally:
                await db.close()


class UnconfiguredIngestAndGeofenceTests(unittest.IsolatedAsyncioTestCase):
    async def test_unconfigured_home_location_does_not_track_fallback_coords(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            cfg = Settings(
                db_path=str(Path(tmpdir) / "nore.db"),
                ingest_mode="NONE",
                ingest_source_preset="NONE",
                geofence_mode="AUTO",
                home_lat=None,
                home_lon=None,
                lat_min=None,
                lat_max=None,
                lon_min=None,
                lon_max=None,
            )
            self.assertFalse(cfg.has_home_location)
            geo = Geofence(cfg)
            inside, clearly_outside, _ = geo.evaluate(51.05, 1.50)
            self.assertFalse(inside)
            self.assertTrue(clearly_outside)

            db = Database(cfg.db_path)
            await db.connect()
            try:
                tracker = TransitTracker(cfg, db, geo)
                outcome = await tracker.process_normalized_message(
                    {
                        "mmsi": 232003278,
                        "vessel_name": "ARCO DART",
                        "latitude": 51.05,
                        "longitude": 1.50,
                        "sog": 9.4,
                    }
                )
                self.assertEqual(outcome, "dropped_outside")
                self.assertEqual(len(tracker.active_transits), 0)
            finally:
                await db.close()

            # Explicit geofence_mode="NONE" still tracks without a home location
            cfg_no_geo = Settings(
                db_path=str(Path(tmpdir) / "nore_nogeo.db"),
                geofence_mode="NONE",
                home_lat=None,
                home_lon=None,
            )
            geo_none = Geofence(cfg_no_geo)
            inside_none, clearly_outside_none, _ = geo_none.evaluate(51.05, 1.50)
            self.assertTrue(inside_none)
            self.assertFalse(clearly_outside_none)

    async def test_http_ingest_ignored_when_no_source_selected(self) -> None:
        try:
            import httpx
            from app.main import create_app
        except ModuleNotFoundError as err:
            self.skipTest(f"Optional web dependency not installed: {err}")

        with tempfile.TemporaryDirectory() as tmpdir:
            cfg = Settings(
                db_path=str(Path(tmpdir) / "nore.db"),
                ingest_mode="NONE",
                ingest_source_preset="NONE",
                mqtt_host="disabled",
                home_lat=51.05,
                home_lon=1.50,
            )
            app = create_app(custom_settings=cfg, photos_dir=str(Path(tmpdir) / "photos"))
            async with app.router.lifespan_context(app):
                async with httpx.AsyncClient(
                    transport=httpx.ASGITransport(app=app),
                    base_url="http://test",
                ) as client:
                    res = await client.post(
                        "/api/ingest",
                        json={
                            "mmsi": 232003278,
                            "shipname": "ARCO DART",
                            "lat": 51.05,
                            "lon": 1.50,
                            "speed": 9.4,
                        },
                    )
                    self.assertEqual(res.status_code, 200)
                    body = res.json()
                    self.assertEqual(body["status"], "ignored")
                    self.assertEqual(body["reason"], "no_source_selected")
                    self.assertEqual(body["messages_processed"], 0)
                    self.assertEqual(body["active_vessels"], 0)

    async def test_public_root_icons_and_manifest_served(self) -> None:
        try:
            import httpx
            from app.main import FRONTEND_DIST_DIR, create_app
        except ModuleNotFoundError as err:
            self.skipTest(f"Optional web dependency not installed: {err}")

        if not (FRONTEND_DIST_DIR / "favicon.ico").is_file():
            self.skipTest("frontend/dist assets not built")

        with tempfile.TemporaryDirectory() as tmpdir:
            cfg = Settings(
                db_path=str(Path(tmpdir) / "nore.db"),
                ingest_mode="NONE",
                ingest_source_preset="NONE",
                mqtt_host="disabled",
                home_lat=51.05,
                home_lon=1.50,
            )
            app = create_app(custom_settings=cfg, photos_dir=str(Path(tmpdir) / "photos"))
            async with app.router.lifespan_context(app):
                async with httpx.AsyncClient(
                    transport=httpx.ASGITransport(app=app),
                    base_url="http://test",
                    follow_redirects=False,
                ) as client:
                    for path in (
                        "/favicon.svg",
                        "/favicon.ico",
                        "/favicon-16x16.png",
                        "/favicon-32x32.png",
                        "/apple-touch-icon.png",
                        "/icon-192.png",
                        "/icon-512.png",
                        "/og-image.jpg",
                        "/manifest.webmanifest",
                    ):
                        res = await client.get(path)
                        self.assertEqual(res.status_code, 200, f"Expected 200 for {path}")

                    unknown = await client.get("/nonexistent-page")
                    self.assertEqual(unknown.status_code, 302)

    async def test_database_backup_and_restore_roundtrip(self) -> None:
        """Verify downloading a SQLite backup and restoring it into a fresh instance preserves transits."""
        try:
            import httpx
            from app.main import create_app
        except ModuleNotFoundError as err:
            self.skipTest(f"Optional web dependency not installed: {err}")

        with tempfile.TemporaryDirectory() as tmpdir:
            src_cfg = Settings(
                db_path=str(Path(tmpdir) / "source.db"),
                ingest_mode="NONE",
                ingest_source_preset="NONE",
                mqtt_host="disabled",
                home_lat=51.05,
                home_lon=1.50,
            )
            src_app = create_app(custom_settings=src_cfg, photos_dir=str(Path(tmpdir) / "src_photos"))
            async with src_app.router.lifespan_context(src_app):
                db = src_app.state.db
                await db.update_system_settings({"timezone": "Europe/London"})
                await db.conn.execute(
                    """
                    INSERT INTO transits (mmsi, vessel_name, vessel_type, start_time, end_time, duration_seconds, is_active)
                    VALUES (235000111, 'NORE EXPLORER', 'Cargo Ship', '2026-01-01T10:00:00Z', '2026-01-01T10:30:00Z', 1800, 0)
                    """
                )
                await db.conn.commit()

                async with httpx.AsyncClient(
                    transport=httpx.ASGITransport(app=src_app),
                    base_url="http://test",
                ) as client:
                    backup_res = await client.get("/api/system/backup")
                    self.assertEqual(backup_res.status_code, 200)
                    backup_bytes = backup_res.content
                    self.assertTrue(backup_bytes.startswith(b"SQLite format 3\x00"))

            # Restore into a brand-new empty database (simulating fresh Nore deployment)
            dst_cfg = Settings(
                db_path=str(Path(tmpdir) / "nore_fresh.db"),
                ingest_mode="NONE",
                ingest_source_preset="NONE",
                mqtt_host="disabled",
                home_lat=51.05,
                home_lon=1.50,
            )
            dst_app = create_app(custom_settings=dst_cfg, photos_dir=str(Path(tmpdir) / "dst_photos"))
            async with dst_app.router.lifespan_context(dst_app):
                async with httpx.AsyncClient(
                    transport=httpx.ASGITransport(app=dst_app),
                    base_url="http://test",
                ) as client:
                    restore_res = await client.post(
                        "/api/system/restore",
                        content=backup_bytes,
                        headers={"Content-Type": "application/octet-stream"},
                    )
                    self.assertEqual(restore_res.status_code, 200)
                    body = restore_res.json()
                    self.assertEqual(body["status"], "restarting")
                    self.assertEqual(body["transits_count"], 1)

                    # Verify restored data is queryable immediately
                    recent_res = await client.get("/api/transits/recent")
                    self.assertEqual(recent_res.status_code, 200)
                    items = recent_res.json().get("transits", [])
                    self.assertEqual(len(items), 1)
                    self.assertEqual(items[0]["vessel_name"], "NORE EXPLORER")

    async def test_database_restore_rejects_invalid_file(self) -> None:
        """Verify restoring a non-SQLite or unrelated SQLite file returns 400 without corrupting the DB."""
        try:
            import httpx
            from app.main import create_app
        except ModuleNotFoundError as err:
            self.skipTest(f"Optional web dependency not installed: {err}")

        with tempfile.TemporaryDirectory() as tmpdir:
            cfg = Settings(
                db_path=str(Path(tmpdir) / "nore.db"),
                ingest_mode="NONE",
                ingest_source_preset="NONE",
                mqtt_host="disabled",
                home_lat=51.05,
                home_lon=1.50,
            )
            app = create_app(custom_settings=cfg, photos_dir=str(Path(tmpdir) / "photos"))
            async with app.router.lifespan_context(app):
                async with httpx.AsyncClient(
                    transport=httpx.ASGITransport(app=app),
                    base_url="http://test",
                ) as client:
                    bad_res = await client.post(
                        "/api/system/restore",
                        content=b"not a valid sqlite database",
                    )
                    self.assertEqual(bad_res.status_code, 400)

                    # Valid SQLite file but missing transits/settings tables
                    other_db = Path(tmpdir) / "other.db"
                    conn = sqlite3.connect(str(other_db))
                    conn.execute("CREATE TABLE unrelated (id INTEGER PRIMARY KEY);")
                    conn.commit()
                    conn.close()

                    wrong_schema_res = await client.post(
                        "/api/system/restore",
                        content=other_db.read_bytes(),
                    )
                    self.assertEqual(wrong_schema_res.status_code, 400)

    async def test_database_backup_validate_and_replace_unit(self) -> None:
        """Verify Database.create_backup, validate_backup_file, and replace_database_file without HTTP dependencies."""
        with tempfile.TemporaryDirectory() as tmpdir:
            src_db = Database(db_path=str(Path(tmpdir) / "nore_src.db"))
            await src_db.connect()
            try:
                await src_db.update_system_settings({"timezone": "America/New_York"})
                await src_db.conn.execute(
                    """
                    INSERT INTO transits (mmsi, vessel_name, vessel_type, start_time, end_time, duration_seconds, is_active)
                    VALUES (366000999, 'NORE PIONEER', 'Tug', '2026-02-01T12:00:00Z', '2026-02-01T12:20:00Z', 1200, 0)
                    """
                )
                await src_db.conn.commit()
                backup_path = Path(tmpdir) / "backup.db"
                await src_db.create_backup(backup_path)
            finally:
                await src_db.close()

            meta = Database.validate_backup_file(backup_path)
            self.assertEqual(meta["transits_count"], 1)

            bad_file = Path(tmpdir) / "bad.db"
            bad_file.write_bytes(b"not sqlite")
            with self.assertRaises(ValueError):
                Database.validate_backup_file(bad_file)

            dst_db = Database(db_path=str(Path(tmpdir) / "nore_dst.db"))
            await dst_db.connect()
            try:
                await dst_db.replace_database_file(backup_path)
                cur = await dst_db.conn.execute(
                    "SELECT vessel_name FROM transits WHERE mmsi = 366000999"
                )
                row = await cur.fetchone()
                self.assertIsNotNone(row)
                self.assertEqual(row[0], "NORE PIONEER")
                settings_map = await dst_db.get_system_settings()
                self.assertEqual(settings_map.get("timezone"), "America/New_York")
            finally:
                await dst_db.close()


class TestMcpAndAgentSupport(unittest.IsolatedAsyncioTestCase):
    """Unit and integration tests for read-only MCP and agent endpoints."""

    async def _seed_sample_db(self, db_path: Path) -> None:
        db = Database(db_path=str(db_path))
        await db.connect()
        try:
            now = datetime.now(timezone.utc)
            t1_start = (now - timedelta(hours=2)).strftime("%Y-%m-%dT%H:%M:%SZ")
            t1_end = (now - timedelta(hours=1, minutes=30)).strftime("%Y-%m-%dT%H:%M:%SZ")
            t2_start = (now - timedelta(hours=5)).strftime("%Y-%m-%dT%H:%M:%SZ")
            t2_end = (now - timedelta(hours=4, minutes=20)).strftime("%Y-%m-%dT%H:%M:%SZ")

            await db.conn.execute(
                """
                INSERT INTO transits (
                    mmsi, vessel_name, vessel_type, vessel_class, call_sign, imo_number,
                    ship_length, ship_width, draught, destination, start_time, end_time,
                    duration_seconds, max_sog_knots, avg_sog_knots, min_distance_km,
                    distance_travelled_km, was_moored, moored_duration_seconds, ping_count, is_active
                ) VALUES
                    (235081100, 'SEVERN SPIRIT', 'Passenger Ship', 'A', '2HSS4', '9460887',
                     213, 30, 7.2, 'BRISTOL', ?, ?, 1800, 14.5, 13.1, 1.2, 12.0, 0, 0, 20, 0),
                    (235092211, 'AVONMOUTH TRADER', 'Cargo Ship', 'A', '2ATB8', '9811012',
                     294, 44, 13.5, 'AVONMOUTH', ?, ?, 2400, 11.8, 10.5, 0.0, 10.0, 0, 0, 25, 0)
                """,
                (t1_start, t1_end, t2_start, t2_end),
            )
            await db.conn.commit()
        finally:
            await db.close()

    async def test_readonly_query_layer_and_write_protection(self) -> None:
        """Verify read-only MCP query helpers and strict SQLite mode=ro write protection."""
        from app.mcp_server import (
            _open_readonly_db,
            query_period_summary_sync,
            query_recent_activity_sync,
            query_search_vessel_sync,
            query_transits_sync,
        )

        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "mcp_test.db"
            await self._seed_sample_db(db_path)

            # Confirm connection rejects any write attempt
            with _open_readonly_db(db_path) as ro_conn:
                with self.assertRaises(sqlite3.OperationalError):
                    ro_conn.execute("DELETE FROM transits")

            now = datetime.now(timezone.utc)
            start_day = (now - timedelta(days=1)).strftime("%Y-%m-%d")
            end_day = now.strftime("%Y-%m-%d")

            transits_res = query_transits_sync(db_path, start_day, end_day, limit=10)
            self.assertEqual(transits_res["count"], 2)

            summary_res = query_period_summary_sync(db_path, start_day, end_day, top_n=3)
            self.assertEqual(summary_res["total_transits"], 2)
            self.assertEqual(summary_res["unique_vessels"], 2)
            self.assertEqual(summary_res["top_fastest_knots"][0]["vessel_name"], "SEVERN SPIRIT")
            self.assertEqual(summary_res["top_longest_m"][0]["vessel_name"], "AVONMOUTH TRADER")
            # AVONMOUTH TRADER has min_distance_km=0.0, which must be excluded from closest
            self.assertEqual(len(summary_res["top_closest_km"]), 1)
            self.assertEqual(summary_res["top_closest_km"][0]["vessel_name"], "SEVERN SPIRIT")

            search_res = query_search_vessel_sync(db_path, "2HSS4", limit=10)
            self.assertEqual(search_res["vessel_count"], 1)
            self.assertEqual(search_res["vessels"][0]["mmsi"], 235081100)

            recent_res = query_recent_activity_sync(db_path, hours=24, now=now)
            self.assertEqual(recent_res["total_transits"], 2)
            self.assertEqual(recent_res["unique_vessels"], 2)

    def test_mcp_api_key_settings_and_override(self) -> None:
        """Verify NORE_MCP_API_KEY loads into Settings and supports live overrides."""
        s = Settings(NORE_MCP_API_KEY="nore_test_key_123")
        self.assertEqual(s.nore_mcp_api_key, "nore_test_key_123")
        s.apply_overrides({"nore_mcp_api_key": ""})
        self.assertIsNone(s.nore_mcp_api_key)

    async def test_mcp_and_agent_http_auth_and_endpoints(self) -> None:
        """Verify /mcp and /api/v1/agent/summary gating, 401 auth, and tool/summary execution."""
        try:
            import httpx  # noqa: F401
            from app.main import create_app
        except ImportError:
            self.skipTest("fastapi/httpx not installed in current Python environment")

        import httpx
        from app.mcp_server import has_mcp_sdk

        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "mcp_http.db"
            await self._seed_sample_db(db_path)

            # 1. Disabled when NORE_MCP_API_KEY is unset
            disabled_settings = Settings(
                DB_PATH=str(db_path),
                INGEST_MODE="NONE",
                GEOFENCE_MODE="NONE",
                NORE_MCP_API_KEY="",
            )
            disabled_app = create_app(custom_settings=disabled_settings, photos_dir=str(Path(tmpdir) / "photos"))
            async with disabled_app.router.lifespan_context(disabled_app):
                async with httpx.AsyncClient(
                    transport=httpx.ASGITransport(app=disabled_app),
                    base_url="http://test",
                ) as client:
                    r_mcp = await client.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"})
                    self.assertEqual(r_mcp.status_code, 503)
                    r_agent = await client.get("/api/v1/agent/summary")
                    self.assertEqual(r_agent.status_code, 503)

            # 2. Protected with NORE_MCP_API_KEY
            api_key = "nore_super_secret_token_abc"
            enabled_settings = Settings(
                DB_PATH=str(db_path),
                INGEST_MODE="NONE",
                GEOFENCE_MODE="NONE",
                NORE_MCP_API_KEY=api_key,
            )
            enabled_app = create_app(custom_settings=enabled_settings, photos_dir=str(Path(tmpdir) / "photos"))
            async with enabled_app.router.lifespan_context(enabled_app):
                async with httpx.AsyncClient(
                    transport=httpx.ASGITransport(app=enabled_app),
                    base_url="http://test",
                ) as client:
                    # Missing token -> 401
                    r_unauth = await client.get("/api/v1/agent/summary")
                    self.assertEqual(r_unauth.status_code, 401)

                    # Invalid token -> 401
                    r_bad = await client.post(
                        "/mcp",
                        headers={"Authorization": "Bearer wrong_token"},
                        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
                    )
                    self.assertEqual(r_bad.status_code, 401)

                    # Valid token on REST summary -> 200
                    r_ok = await client.get(
                        "/api/v1/agent/summary",
                        headers={"Authorization": f"Bearer {api_key}"},
                    )
                    self.assertEqual(r_ok.status_code, 200)
                    body = r_ok.json()
                    self.assertTrue(body["read_only"])
                    self.assertEqual(body["recent_activity"]["total_transits"], 2)

                    # Valid token on Streamable HTTP /mcp -> initialize, list tools, and call search_vessel
                    if has_mcp_sdk():
                        mcp_headers = {
                            "Authorization": f"Bearer {api_key}",
                            "Accept": "application/json, text/event-stream",
                            "Content-Type": "application/json",
                            "Host": "nore-mcp.example.com",
                        }
                        r_init = await client.post(
                            "/mcp",
                            headers=mcp_headers,
                            json={
                                "jsonrpc": "2.0",
                                "id": 0,
                                "method": "initialize",
                                "params": {
                                    "protocolVersion": "2025-03-26",
                                    "capabilities": {},
                                    "clientInfo": {"name": "test-client", "version": "1.0"},
                                },
                            },
                        )
                        self.assertEqual(r_init.status_code, 200)
                        self.assertEqual(r_init.json()["result"]["serverInfo"]["name"], "Nore")

                        r_list = await client.post(
                            "/mcp/",
                            headers=mcp_headers,
                            json={"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {}},
                        )
                        self.assertEqual(r_list.status_code, 200)
                        tools_payload = r_list.json()
                        tool_names = {t["name"] for t in tools_payload["result"]["tools"]}
                        self.assertEqual(
                            tool_names,
                            {"get_transits", "get_period_summary", "search_vessel", "get_recent_activity"},
                        )

                        r_call = await client.post(
                            "/mcp",
                            headers=mcp_headers,
                            json={
                                "jsonrpc": "2.0",
                                "id": 2,
                                "method": "tools/call",
                                "params": {"name": "search_vessel", "arguments": {"query": "SEVERN"}},
                            },
                        )
                        self.assertEqual(r_call.status_code, 200)
                        self.assertIn("SEVERN SPIRIT", json.dumps(r_call.json()))

                        # Verify in-memory MCP activity telemetry is exposed in /api/settings
                        r_settings = await client.get("/api/settings")
                        self.assertEqual(r_settings.status_code, 200)
                        mcp_activity = r_settings.json()["system"]["mcp_activity"]
                        self.assertEqual(mcp_activity["unauthorized_count"], 2)
                        self.assertEqual(mcp_activity["request_count"], 4)
                        self.assertEqual(mcp_activity["last_client"], "test-client")
                        self.assertEqual(mcp_activity["last_tool"], "search_vessel")
                        self.assertIsNotNone(mcp_activity["last_request_at"])
                        self.assertIsNotNone(mcp_activity["last_unauthorized_at"])


class PerShipTideTrackingTests(unittest.IsolatedAsyncioTestCase):
    """Verify per-transit tide height & rising/falling tracking and disabled-mode gating."""

    async def test_get_tide_at_and_tracker_integration(self) -> None:
        import os
        from app.tides import TideManager
        from app.tracker import TransitTracker

        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = os.path.join(tmpdir, "nore_tide_test.db")
            db = Database(db_path)
            await db.connect()
            try:
                settings = Settings(
                    home_lat=51.4545,
                    home_lon=-2.5879,
                    geofence_radius_km=5.0,
                    tides_enabled=True,
                )
                geofence = Geofence(settings)
                tide_manager = TideManager()

                # Populate prediction cache with deterministic rising & falling events
                t0 = datetime(2026, 12, 17, 10, 0, tzinfo=timezone.utc)
                t1 = datetime(2026, 12, 17, 16, 0, tzinfo=timezone.utc)
                t2 = datetime(2026, 12, 17, 22, 0, tzinfo=timezone.utc)
                cache_key = f"{settings.home_lat:.3f}:{settings.home_lon:.3f}:AUTO:auto:CHART_DATUM"
                tide_manager._prediction_cache[cache_key] = {
                    "expires_at": float("inf"),
                    "data": {
                        "station_id": "test-station",
                        "station_name": "Test Port",
                        "source": "harmonic_model",
                        "events": [
                            {"type": "L", "dt_utc": t0, "height_m": 1.0},
                            {"type": "H", "dt_utc": t1, "height_m": 5.0},
                            {"type": "L", "dt_utc": t2, "height_m": 1.0},
                        ],
                        "series": [],
                    },
                }

                # Rising mid-tide check
                rising_info = await tide_manager.get_tide_at(
                    target_dt=datetime(2026, 12, 17, 13, 0, tzinfo=timezone.utc),
                    lat=settings.home_lat,
                    lon=settings.home_lon,
                    tides_enabled=True,
                    allow_network=False,
                )
                self.assertIsNotNone(rising_info)
                assert rising_info is not None
                self.assertAlmostEqual(rising_info["tide_height_m"], 3.0, places=1)
                self.assertEqual(rising_info["tide_state"], "rising")

                # Falling mid-tide check
                falling_info = await tide_manager.get_tide_at(
                    target_dt=datetime(2026, 12, 17, 19, 0, tzinfo=timezone.utc),
                    lat=settings.home_lat,
                    lon=settings.home_lon,
                    tides_enabled=True,
                    allow_network=False,
                )
                self.assertIsNotNone(falling_info)
                assert falling_info is not None
                self.assertAlmostEqual(falling_info["tide_height_m"], 3.0, places=1)
                self.assertEqual(falling_info["tide_state"], "falling")

                # Disabled check
                disabled_info = await tide_manager.get_tide_at(
                    target_dt=datetime(2026, 12, 17, 13, 0, tzinfo=timezone.utc),
                    lat=settings.home_lat,
                    lon=settings.home_lon,
                    tides_enabled=False,
                    allow_network=False,
                )
                self.assertIsNone(disabled_info)

                # Tracker integration: tides_enabled=True records tide on flush
                tracker = TransitTracker(settings, db, geofence, tide_manager=tide_manager)
                await tracker.process_normalized_message(
                    {
                        "mmsi": 235000111,
                        "vessel_name": "TIDE TESTER",
                        "vessel_type": "Cargo",
                        "vessel_class": "Class A",
                        "latitude": 51.4550,
                        "longitude": -2.5880,
                        "sog": 8.0,
                        "cog": 90.0,
                        "heading": 90.0,
                        "nav_status_string": "Under way using engine",
                        "timestamp": datetime(2026, 12, 17, 13, 0, tzinfo=timezone.utc),
                    }
                )
                session = tracker.active_transits[235000111]
                await tracker._flush_session(session, reason="timeout")

                recent = await db.get_recent_transits(limit=5)
                self.assertEqual(len(recent), 1)
                self.assertAlmostEqual(recent[0]["tide_height_m"], 3.0, places=1)
                self.assertEqual(recent[0]["tide_state"], "rising")

                latest = await db.get_latest_transit_by_mmsi(235000111)
                self.assertIsNotNone(latest)
                assert latest is not None
                self.assertEqual(latest["tide_state"], "rising")

                # Tracker integration: tides_enabled=False leaves tide fields None
                settings.tides_enabled = False
                await tracker.process_normalized_message(
                    {
                        "mmsi": 235000222,
                        "vessel_name": "NO TIDE VESSEL",
                        "vessel_type": "Tanker",
                        "vessel_class": "Class A",
                        "latitude": 51.4550,
                        "longitude": -2.5880,
                        "sog": 7.5,
                        "cog": 180.0,
                        "heading": 180.0,
                        "nav_status_string": "Under way using engine",
                        "timestamp": datetime(2026, 12, 17, 19, 0, tzinfo=timezone.utc),
                    }
                )
                session2 = tracker.active_transits[235000222]
                await tracker._flush_session(session2, reason="timeout")

                latest2 = await db.get_latest_transit_by_mmsi(235000222)
                self.assertIsNotNone(latest2)
                assert latest2 is not None
                self.assertIsNone(latest2["tide_height_m"])
                self.assertIsNone(latest2["tide_state"])
            finally:
                await db.close()


class BuildMetadataTests(unittest.TestCase):
    def test_build_info_file_takes_precedence_over_stale_env_vars(self) -> None:
        from app.main import _get_build_metadata

        with tempfile.TemporaryDirectory() as tmpdir:
            info_path = Path(tmpdir) / "build_info.json"
            info_path.write_text(
                json.dumps({"build_channel": "edge", "commit_sha": "81fa49e9999"}),
                encoding="utf-8",
            )
            with patch.dict(
                os.environ,
                {"NORE_BUILD_CHANNEL": "release", "NORE_COMMIT_SHA": "8a623f01111"},
                clear=False,
            ):
                channel, sha = _get_build_metadata(build_info_paths=[info_path])
                self.assertEqual(channel, "edge")
                self.assertEqual(sha, "81fa49e")

    def test_build_metadata_falls_back_to_env_when_file_missing(self) -> None:
        from app.main import _get_build_metadata

        with tempfile.TemporaryDirectory() as tmpdir:
            missing_path = Path(tmpdir) / "build_info.json"
            with patch.dict(
                os.environ,
                {"NORE_BUILD_CHANNEL": "edge", "NORE_COMMIT_SHA": "abcdef123456"},
                clear=False,
            ):
                channel, sha = _get_build_metadata(build_info_paths=[missing_path])
                self.assertEqual(channel, "edge")
                self.assertEqual(sha, "abcdef1")


class GeminiVesselInsightsTests(unittest.IsolatedAsyncioTestCase):
    """Tests for Gemini vessel insights parsing, caching, usage stats, and API endpoints."""

    def test_prompt_and_response_parsing(self) -> None:
        from app.insights import (
            build_vessel_prompt,
            parse_gemini_response,
            parse_insight_bullets,
        )

        prompt = build_vessel_prompt({
            "mmsi": 235002690,
            "vessel_name": "ARCO DART",
            "imo_number": "8902735",
            "call_sign": "MNSL4",
            "vessel_type": "Dredger",
            "ship_length": 68,
            "ship_width": 13,
        })
        self.assertIn("ARCO DART", prompt)
        self.assertIn("8902735", prompt)
        self.assertIn("do NOT repeat", prompt)

        raw_payload = {
            "candidates": [
                {
                    "content": {
                        "parts": [
                            {
                                "text": (
                                    "- **Dredging & Self-Discharge:** Draws sand and gravel from seabed areas up to 30 m deep and self-discharges dry aggregate at roughly 700 tonnes per hour.\n"
                                    "- **Operating Pattern:** Runs short, frequent cycles between Severn Estuary dredging grounds and wharves at Avonmouth, Newport, and Cardiff."
                                )
                            }
                        ]
                    },
                    "groundingMetadata": {
                        "webSearchQueries": ["ARCO DART IMO 8902735"],
                        "groundingChunks": [
                            {
                                "web": {
                                    "uri": "https://example.com/arco-dart",
                                    "title": "Hanson Aggregates Fleet",
                                }
                            },
                            {
                                "web": {
                                    "uri": "https://example.com/arco-dart",
                                    "title": "Duplicate",
                                }
                            },
                        ],
                    },
                }
            ],
            "usageMetadata": {
                "promptTokenCount": 180,
                "candidatesTokenCount": 95,
                "totalTokenCount": 275,
            },
        }
        parsed = parse_gemini_response(raw_payload)
        self.assertFalse(parsed["no_info"])
        self.assertEqual(len(parsed["bullets"]), 2)
        self.assertEqual(parsed["bullets"][0]["title"], "Dredging & Self-Discharge")
        self.assertEqual(len(parsed["sources"]), 1)
        self.assertEqual(parsed["usage"]["total_tokens"], 275)
        self.assertTrue(parsed["usage"]["grounded"])

        bullets_none, is_no_info = parse_insight_bullets("NO_INFO")
        self.assertEqual(bullets_none, [])
        self.assertTrue(is_no_info)

    async def test_insights_database_cache_and_usage_roundtrip(self) -> None:
        """Verify SQLite vessel_insights cache and vessel_insight_usage stats in stdlib environment."""
        with tempfile.TemporaryDirectory() as tmpdir:
            db = Database(str(Path(tmpdir) / "insights_stdlib.db"))
            await db.connect()
            try:
                self.assertIsNone(await db.get_vessel_insight(235002690))

                saved = await db.save_vessel_insight(
                    mmsi=235002690,
                    vessel_name="ARCO DART",
                    imo_number="8902735",
                    insights={
                        "bullets": [
                            {
                                "title": "Dredging & Self-Discharge",
                                "detail": "Draws sand and gravel up to 30 m deep and self-discharges at 700 t/h.",
                            }
                        ],
                        "no_info": False,
                        "sources": [{"title": "Fleet", "url": "https://example.com/arco-dart"}],
                    },
                    model="gemini-3.5-flash-lite",
                )
                self.assertEqual(saved["mmsi"], 235002690)
                loaded = await db.get_vessel_insight(235002690)
                self.assertIsNotNone(loaded)
                assert loaded is not None
                self.assertEqual(len(loaded["bullets"]), 1)
                self.assertEqual(loaded["bullets"][0]["title"], "Dredging & Self-Discharge")

                await db.record_insight_usage(
                    mmsi=235002690,
                    event_type="api_call",
                    model="gemini-3.5-flash-lite",
                    prompt_tokens=200,
                    output_tokens=100,
                    total_tokens=300,
                    grounded=True,
                )
                await db.record_insight_usage(
                    mmsi=235002690,
                    event_type="cache_hit",
                    model="gemini-3.5-flash-lite",
                )
                stats = await db.get_insight_usage_stats()
                self.assertEqual(stats["cached_vessels"], 1)
                self.assertEqual(stats["lookups_today"], 1)
                self.assertEqual(stats["lookups_30d"], 1)
                self.assertEqual(stats["lookups_total"], 1)
                self.assertEqual(stats["cache_hits_total"], 1)
                self.assertEqual(stats["prompt_tokens_total"], 200)
                self.assertEqual(stats["output_tokens_total"], 100)
                self.assertEqual(stats["total_tokens_total"], 300)
                self.assertEqual(stats["grounded_calls_total"], 1)
                self.assertGreater(stats["estimated_cost_usd"], 0)

                deleted = await db.purge_vessel_insights()
                self.assertEqual(deleted, 1)
                self.assertIsNone(await db.get_vessel_insight(235002690))

                await db.reset_insight_usage_stats()
                stats_after = await db.get_insight_usage_stats()
                self.assertEqual(stats_after["lookups_total"], 0)
                self.assertEqual(stats_after["cache_hits_total"], 0)
            finally:
                await db.close()

    async def test_insights_api_caching_usage_and_disabled_behavior(self) -> None:
        import httpx
        from app.main import create_app

        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = str(Path(tmpdir) / "insights.db")
            cfg = Settings(
                db_path=db_path,
                ingest_mode="NONE",
                mqtt_host="disabled",
            )
            app = create_app(custom_settings=cfg, photos_dir=str(Path(tmpdir) / "photos"))
            async with app.router.lifespan_context(app):
                # Seed a historical transit so vessel 235002690 exists
                now = datetime.now(timezone.utc)
                await app.state.db.insert_transit({
                    "mmsi": 235002690,
                    "vessel_name": "ARCO DART",
                    "vessel_type": "Dredger",
                    "imo_number": "8902735",
                    "call_sign": "MNSL4",
                    "ship_length": 68,
                    "ship_width": 13,
                    "start_time": (now - timedelta(minutes=20)).isoformat(),
                    "end_time": (now - timedelta(minutes=5)).isoformat(),
                    "duration_seconds": 900,
                    "max_sog_knots": 10.5,
                    "min_distance_km": 1.2,
                })

                async with httpx.AsyncClient(
                    transport=httpx.ASGITransport(app=app),
                    base_url="http://test",
                ) as client:
                    # 1. No API key configured -> unavailable, POST blocked
                    res_unavail = await client.get("/api/vessels/235002690/insights")
                    self.assertEqual(res_unavail.status_code, 200)
                    self.assertFalse(res_unavail.json()["available"])
                    self.assertEqual(
                        (await client.post("/api/vessels/235002690/insights")).status_code,
                        400,
                    )

                    # 2. Save Gemini API key via /api/settings and verify secret masking
                    save_res = await client.post(
                        "/api/settings",
                        json={
                            "gemini_insights_enabled": True,
                            "gemini_api_key": "AIzaSyTestKey123456",
                            "gemini_model": "gemini-3.5-flash-lite",
                        },
                    )
                    self.assertEqual(save_res.status_code, 200)
                    cfg_out = save_res.json()["config"]
                    self.assertEqual(cfg_out["gemini_api_key"], "••••••••")
                    self.assertTrue(cfg_out["has_gemini_api_key"])
                    self.assertTrue(cfg_out["gemini_insights_available"])

                    # 3. GET before fetch reports available=True, cached=False (0 API calls)
                    res_pre = await client.get("/api/vessels/235002690/insights")
                    self.assertEqual(res_pre.status_code, 200)
                    self.assertTrue(res_pre.json()["available"])
                    self.assertFalse(res_pre.json()["cached"])

                    # 4. Mock Gemini call and trigger on-demand POST
                    call_count = 0

                    async def _fake_fetch(vessel, api_key, model="gemini-3.5-flash-lite"):
                        nonlocal call_count
                        call_count += 1
                        return {
                            "bullets": [
                                {
                                    "title": "Dredging Gear",
                                    "detail": "Self-discharging aggregate dredger operating in the Severn Estuary.",
                                }
                            ],
                            "no_info": False,
                            "sources": [{"title": "Fleet Info", "url": "https://example.com/fleet"}],
                            "model": model,
                            "usage": {
                                "prompt_tokens": 200,
                                "output_tokens": 80,
                                "total_tokens": 280,
                                "grounded": True,
                            },
                        }

                    with patch.object(app.state.insights, "fetch_vessel_insight", side_effect=_fake_fetch):
                        post1 = await client.post("/api/vessels/235002690/insights")
                        self.assertEqual(post1.status_code, 200)
                        body1 = post1.json()
                        self.assertFalse(body1["cached"])
                        self.assertEqual(len(body1["insight"]["bullets"]), 1)
                        self.assertEqual(call_count, 1)

                        # 5. Second POST serves from SQLite cache (0 extra Gemini calls)
                        post2 = await client.post("/api/vessels/235002690/insights")
                        self.assertEqual(post2.status_code, 200)
                        self.assertTrue(post2.json()["cached"])
                        self.assertEqual(call_count, 1)

                        # 6. Force refresh calls Gemini again
                        post3 = await client.post("/api/vessels/235002690/insights?force=true")
                        self.assertEqual(post3.status_code, 200)
                        self.assertFalse(post3.json()["cached"])
                        self.assertEqual(call_count, 2)

                    # 7. Verify usage stats in /api/settings
                    settings_res = await client.get("/api/settings")
                    usage = settings_res.json()["gemini_usage"]
                    self.assertEqual(usage["cached_vessels"], 1)
                    self.assertEqual(usage["lookups_total"], 2)
                    self.assertEqual(usage["cache_hits_total"], 1)
                    self.assertEqual(usage["total_tokens_total"], 560)

                    # 8. Disabling toggle hides availability while keeping key & cache intact
                    disable_res = await client.post(
                        "/api/settings",
                        json={"gemini_insights_enabled": False, "gemini_api_key": "••••••••"},
                    )
                    self.assertEqual(disable_res.status_code, 200)
                    self.assertFalse(disable_res.json()["config"]["gemini_insights_available"])
                    self.assertTrue(disable_res.json()["config"]["has_gemini_api_key"])
                    res_disabled = await client.get("/api/vessels/235002690/insights")
                    self.assertFalse(res_disabled.json()["available"])

                    # 9. Purge cache and reset usage counters
                    purge_res = await client.delete("/api/insights/purge")
                    self.assertEqual(purge_res.status_code, 200)
                    self.assertEqual(purge_res.json()["deleted"], 1)
                    self.assertEqual(purge_res.json()["gemini_usage"]["cached_vessels"], 0)

                    reset_usage_res = await client.post("/api/insights/usage/reset")
                    self.assertEqual(reset_usage_res.status_code, 200)
                    self.assertEqual(reset_usage_res.json()["gemini_usage"]["lookups_total"], 0)


if __name__ == "__main__":
    unittest.main()



