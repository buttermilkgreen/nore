"""Asynchronous AIS ingestion workers (MQTT, UDP, TCP) and JSON normalizer."""
from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import json
import logging
from typing import Any

try:
    import aiomqtt
except ImportError:  # pragma: no cover - optional on bare host when running UDP/TCP/tests
    aiomqtt = None  # type: ignore[assignment]

from .ais_constants import (
    ICON_MAP,
    NAV_STATUS_MAP,
    get_vessel_type_string,
    normalize_vessel_type,
)
from .config import Settings
from .tracker import TransitTracker

_LOGGER = logging.getLogger("shipsy.ingestor")

HA_MQTT_DISCOVERY_CANDIDATES = (
    "homeassistant.local",
    "homeassistant",
    "mosquitto",
    "core-mosquitto",
    "127.0.0.1",
    "localhost",
)


def parse_ais_timestamp(raw_ts: Any) -> datetime:
    """Parse an AIS timestamp from ISO-8601, AIS-catcher rxtime (YYYYMMDDHHMMSS), or epoch."""
    if isinstance(raw_ts, datetime):
        return (
            raw_ts.astimezone(timezone.utc)
            if raw_ts.tzinfo
            else raw_ts.replace(tzinfo=timezone.utc)
        )

    if isinstance(raw_ts, (int, float)) and not isinstance(raw_ts, bool):
        ts_val = float(raw_ts)
        if ts_val > 1e11:
            ts_val /= 1000.0
        try:
            return datetime.fromtimestamp(ts_val, tz=timezone.utc)
        except (ValueError, OSError, OverflowError):
            return datetime.now(timezone.utc)

    if isinstance(raw_ts, str):
        s = raw_ts.strip()
        if not s:
            return datetime.now(timezone.utc)

        if len(s) == 14 and s.isdigit():
            try:
                return datetime.strptime(s, "%Y%m%d%H%M%S").replace(
                    tzinfo=timezone.utc
                )
            except ValueError:
                pass

        iso_candidate = s.replace("Z", "+00:00")
        try:
            dt = datetime.fromisoformat(iso_candidate)
            return (
                dt.astimezone(timezone.utc)
                if dt.tzinfo
                else dt.replace(tzinfo=timezone.utc)
            )
        except ValueError:
            pass

        try:
            return parse_ais_timestamp(float(s))
        except ValueError:
            pass

    return datetime.now(timezone.utc)


def _normalize_single_item(item: dict[str, Any]) -> dict[str, Any] | None:
    """Normalize a single AIS JSON dictionary (AIS-catcher, standard, or AISStream format)."""
    if "MessageType" in item and "MetaData" in item:
        return _normalize_aisstream_item(item)

    raw_mmsi = item.get("mmsi") if item.get("mmsi") is not None else item.get("MMSI")
    if raw_mmsi is None:
        return None
    try:
        mmsi = int(raw_mmsi)
    except (ValueError, TypeError):
        return None
    if mmsi <= 0:
        return None

    raw_class = str(item.get("class") or item.get("vessel_class") or "").upper()
    msg_type = item.get("type")
    is_class_b = ("B" in raw_class) or (msg_type in (18, 19, 24))
    vessel_class = "Class B" if is_class_b else "Class A"

    raw_name = (
        item.get("shipname")
        or item.get("vessel_name")
        or item.get("name")
        or item.get("ShipName")
    )
    vessel_name: str | None = None
    if isinstance(raw_name, str):
        cleaned_name = raw_name.strip().strip("@")
        if cleaned_name and cleaned_name.lower() not in (
            "unknown",
            "unknown ship",
            "unknown ship name",
        ):
            vessel_name = cleaned_name

    raw_type = (
        item.get("vessel_type")
        or item.get("shiptype_text")
        or item.get("type_text")
        or item.get("shiptype")
    )
    if isinstance(raw_type, dict):
        raw_type = (
            raw_type.get("text") or raw_type.get("name") or raw_type.get("code")
        )

    vessel_type: str | None = normalize_vessel_type(raw_type)

    dest = item.get("destination")
    destination = (
        str(dest).strip().strip("@")
        if isinstance(dest, str) and dest.strip()
        else None
    )

    call_sign_raw = (
        item.get("callsign") or item.get("call_sign") or item.get("CallSign")
    )
    call_sign = (
        str(call_sign_raw).strip().strip("@")
        if isinstance(call_sign_raw, str) and call_sign_raw.strip()
        else None
    )

    raw_imo = item.get("imo") or item.get("imo_number") or item.get("ImoNumber")
    imo_number = (
        str(raw_imo)
        if raw_imo is not None and str(raw_imo).isdigit() and int(str(raw_imo)) > 0
        else None
    )

    ship_length = item.get("length") or item.get("ship_length")
    if ship_length is None and ("to_bow" in item or "to_stern" in item):
        try:
            bow = int(item.get("to_bow") or 0)
            stern = int(item.get("to_stern") or 0)
            if bow + stern > 0:
                ship_length = bow + stern
        except (ValueError, TypeError):
            ship_length = None

    ship_width = item.get("width") or item.get("ship_width") or item.get("beam")
    if ship_width is None and ("to_port" in item or "to_starboard" in item):
        try:
            port = int(item.get("to_port") or 0)
            starboard = int(item.get("to_starboard") or 0)
            if port + starboard > 0:
                ship_width = port + starboard
        except (ValueError, TypeError):
            ship_width = None
    if ship_width is not None:
        try:
            ship_width = int(ship_width)
            if ship_width <= 0:
                ship_width = None
        except (ValueError, TypeError):
            ship_width = None

    raw_draught = item.get("draught") if item.get("draught") is not None else item.get("draft")
    draught: float | None = None
    if raw_draught is not None:
        try:
            d_f = float(raw_draught)
            # AIS decimetre check: if draught > 30, it is reported in decimetres (e.g. 74 dm = 7.4 m)
            if d_f > 30.0:
                d_f /= 10.0
            if 0.0 < d_f <= 30.0:
                draught = round(d_f, 1)
        except (ValueError, TypeError):
            draught = None

    raw_eta = item.get("eta")
    eta: str | None = None
    if isinstance(raw_eta, dict):
        month = int(raw_eta.get("Month", 0) or 0)
        day = int(raw_eta.get("Day", 0) or 0)
        hour = int(raw_eta.get("Hour", 0) or 0)
        minute = int(raw_eta.get("Minute", 0) or 0)
        if month > 0 and day > 0:
            eta = f"{day:02d}/{month:02d} {hour:02d}:{minute:02d} UTC"
    elif isinstance(raw_eta, str) and raw_eta.strip():
        eta = raw_eta.strip()

    lat_raw = (
        item.get("latitude") if item.get("latitude") is not None else item.get("lat")
    )
    lon_raw = (
        item.get("longitude") if item.get("longitude") is not None else item.get("lon")
    )

    latitude: float | None = None
    longitude: float | None = None
    if lat_raw is not None and lon_raw is not None:
        try:
            lat_f = float(lat_raw)
            lon_f = float(lon_raw)
            if -90.0 <= lat_f <= 90.0 and -180.0 <= lon_f <= 180.0:
                latitude = lat_f
                longitude = lon_f
        except (ValueError, TypeError):
            pass

    sog_raw = item.get("sog") if item.get("sog") is not None else item.get("speed")
    sog: float | None = None
    if sog_raw is not None:
        try:
            sog_f = float(sog_raw)
            if 0.0 <= sog_f < 102.2:
                sog = sog_f
        except (ValueError, TypeError):
            pass

    cog_raw = item.get("cog") if item.get("cog") is not None else item.get("course")
    cog: float | None = None
    if cog_raw is not None:
        try:
            cog_f = float(cog_raw)
            if 0.0 <= cog_f < 360.0:
                cog = cog_f
        except (ValueError, TypeError):
            pass

    heading_raw = item.get("heading")
    heading: float | None = None
    if heading_raw is not None:
        try:
            h_f = float(heading_raw)
            if 0.0 <= h_f < 360.0:
                heading = h_f
        except (ValueError, TypeError):
            pass

    nav_status_int = item.get("status")
    nav_status_string = (
        item.get("status_text")
        or item.get("nav_status_string")
        or item.get("navigational_status")
    )
    if not nav_status_string and isinstance(nav_status_int, int):
        nav_status_string = NAV_STATUS_MAP.get(nav_status_int, "Not defined")
    elif not nav_status_string:
        nav_status_string = "Not defined"

    icon = (
        ICON_MAP.get(nav_status_int, "mdi:ferry")
        if isinstance(nav_status_int, int)
        else (item.get("icon") or "mdi:ferry")
    )

    ts_raw = (
        item.get("timestamp")
        or item.get("rxtime")
        or item.get("time_utc")
        or item.get("spotted_time")
    )
    timestamp = parse_ais_timestamp(ts_raw)

    return {
        "mmsi": mmsi,
        "vessel_name": vessel_name,
        "vessel_type": vessel_type,
        "vessel_class": vessel_class,
        "latitude": latitude,
        "longitude": longitude,
        "sog": sog,
        "cog": cog,
        "heading": heading,
        "nav_status_string": nav_status_string,
        "icon": icon,
        "destination": destination,
        "eta": eta,
        "call_sign": call_sign,
        "imo_number": imo_number,
        "ship_length": ship_length,
        "ship_width": ship_width,
        "draught": draught,
        "timestamp": timestamp,
    }


def _normalize_aisstream_item(message: dict[str, Any]) -> dict[str, Any] | None:
    """Normalize an AISStream.io / Open Waters formatted JSON message."""
    meta = message.get("MetaData") or {}
    raw_mmsi = meta.get("MMSI") or meta.get("mmsi")
    if raw_mmsi is None:
        return None
    try:
        mmsi = int(raw_mmsi)
    except (ValueError, TypeError):
        return None

    msg_type = message.get("MessageType", "")
    raw_name = str(meta.get("ShipName", "")).strip().strip("@")
    vessel_name = raw_name if raw_name else None
    timestamp = parse_ais_timestamp(meta.get("time_utc"))

    if msg_type == "ShipStaticData":
        static_msg = message.get("Message", {}).get("ShipStaticData", {})
        dim = static_msg.get("Dimension") or {}
        ship_length = None
        if dim.get("A") is not None and dim.get("B") is not None:
            l_val = int(dim["A"]) + int(dim["B"])
            if l_val > 0:
                ship_length = l_val
        ship_width = None
        if dim.get("C") is not None and dim.get("D") is not None:
            w_val = int(dim["C"]) + int(dim["D"])
            if w_val > 0:
                ship_width = w_val

        raw_draught = (
            static_msg.get("MaximumStaticDraught")
            if static_msg.get("MaximumStaticDraught") is not None
            else static_msg.get("Draught")
        )
        draught: float | None = None
        if raw_draught is not None:
            try:
                d_f = float(raw_draught)
                if d_f > 30.0:
                    d_f /= 10.0
                if 0.0 < d_f <= 30.0:
                    draught = round(d_f, 1)
            except (ValueError, TypeError):
                draught = None

        raw_eta = static_msg.get("Eta")
        eta: str | None = None
        if isinstance(raw_eta, dict):
            month = int(raw_eta.get("Month", 0) or 0)
            day = int(raw_eta.get("Day", 0) or 0)
            hour = int(raw_eta.get("Hour", 0) or 0)
            minute = int(raw_eta.get("Minute", 0) or 0)
            if month > 0 and day > 0:
                eta = f"{day:02d}/{month:02d} {hour:02d}:{minute:02d} UTC"
        elif isinstance(raw_eta, str) and raw_eta.strip():
            eta = raw_eta.strip()

        raw_imo = static_msg.get("ImoNumber")
        imo_number = str(raw_imo) if isinstance(raw_imo, int) and raw_imo > 0 else None
        raw_cs = static_msg.get("CallSign")
        call_sign = (
            raw_cs.strip() if isinstance(raw_cs, str) and raw_cs.strip() else None
        )
        dest = static_msg.get("Destination")
        destination = (
            dest.strip().strip("@") if isinstance(dest, str) and dest.strip() else None
        )
        vessel_type = normalize_vessel_type(static_msg.get("Type"))

        return {
            "mmsi": mmsi,
            "vessel_name": vessel_name,
            "vessel_type": vessel_type,
            "vessel_class": "Class A",
            "latitude": None,
            "longitude": None,
            "sog": None,
            "cog": None,
            "heading": None,
            "nav_status_string": "Not defined",
            "icon": "mdi:ferry",
            "destination": destination,
            "eta": eta,
            "call_sign": call_sign,
            "imo_number": imo_number,
            "ship_length": ship_length,
            "ship_width": ship_width,
            "draught": draught,
            "timestamp": timestamp,
        }

    vessel_class = (
        "Class B"
        if msg_type in ("StandardClassBPositionReport", "ExtendedClassBPositionReport")
        else "Class A"
    )
    pos_report = message.get("Message", {}).get(msg_type, {})
    lat = pos_report.get("Latitude", meta.get("latitude"))
    lon = pos_report.get("Longitude", meta.get("longitude"))
    nav_status_int = pos_report.get("NavigationalStatus")

    return _normalize_single_item(
        {
            "mmsi": mmsi,
            "vessel_name": vessel_name,
            "vessel_class": vessel_class,
            "latitude": lat,
            "longitude": lon,
            "sog": pos_report.get("Sog"),
            "cog": pos_report.get("Cog"),
            "heading": pos_report.get("TrueHeading"),
            "status": nav_status_int,
            "timestamp": timestamp,
        }
    )


def extract_ais_messages(raw_payload: str | bytes) -> list[dict[str, Any]]:
    """Decode raw JSON / NDJSON payload from MQTT, UDP, TCP, or HTTP into normalized messages."""
    if isinstance(raw_payload, (bytes, bytearray)):
        text = raw_payload.decode("utf-8", errors="ignore").strip()
    else:
        text = str(raw_payload).strip()

    if not text:
        return []

    parsed_objects: list[Any] = []
    try:
        parsed_objects.append(json.loads(text))
    except json.JSONDecodeError:
        for line in text.splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                parsed_objects.append(json.loads(line))
            except json.JSONDecodeError:
                continue

    results: list[dict[str, Any]] = []
    for obj in parsed_objects:
        if isinstance(obj, list):
            for elem in obj:
                if isinstance(elem, dict):
                    norm = _normalize_single_item(elem)
                    if norm:
                        results.append(norm)
        elif isinstance(obj, dict):
            if isinstance(obj.get("msgs"), list):
                for elem in obj["msgs"]:
                    if isinstance(elem, dict):
                        norm = _normalize_single_item(elem)
                        if norm:
                            results.append(norm)
            else:
                norm = _normalize_single_item(obj)
                if norm:
                    results.append(norm)

    return results


class _UDPStreamProtocol(asyncio.DatagramProtocol):
    """Asyncio UDP datagram listener for AIS-catcher (-u <host> <port>)."""

    def __init__(self, manager: IngestionManager) -> None:
        self.manager = manager

    def datagram_received(self, data: bytes, addr: tuple[str, int]) -> None:
        self.manager.schedule_payload(data, source=f"UDP:{addr[0]}")


MAX_PENDING_PAYLOAD_TASKS = 500


class IngestionManager:
    """Orchestrates background MQTT, UDP, and TCP ingestion tasks."""

    def __init__(self, settings: Settings, tracker: TransitTracker) -> None:
        """Initialize the ingestion manager."""
        self.settings = settings
        self.tracker = tracker
        self._shutdown = False
        self._tasks: list[asyncio.Task[Any]] = []
        self._payload_tasks: set[asyncio.Task[Any]] = set()
        self._tcp_client_tasks: set[asyncio.Task[Any]] = set()
        self._tcp_writers: set[asyncio.StreamWriter] = set()
        self._udp_transport: asyncio.BaseTransport | None = None
        self._tcp_server: asyncio.AbstractServer | None = None
        self.active_listeners: list[str] = []

    def schedule_payload(self, raw_payload: str | bytes, source: str = "stream") -> None:
        """Parse and dispatch a payload to the tracker asynchronously."""
        if self._shutdown:
            return
        if len(self._payload_tasks) >= MAX_PENDING_PAYLOAD_TASKS:
            _LOGGER.debug(
                "Dropping incoming %s payload: pending queue saturated (%d tasks)",
                source,
                len(self._payload_tasks),
            )
            return
        task = asyncio.create_task(self.ingest_raw_payload(raw_payload, source=source))
        self._payload_tasks.add(task)

        def _on_done(t: asyncio.Task[Any]) -> None:
            self._payload_tasks.discard(t)
            if not t.cancelled():
                exc = t.exception()
                if exc is not None:
                    _LOGGER.warning("Error processing %s AIS payload: %s", source, exc)

        task.add_done_callback(_on_done)

    async def ingest_raw_payload(
        self, raw_payload: str | bytes, source: str = "stream"
    ) -> int:
        """Extract all AIS messages from raw_payload and feed them to the tracker."""
        messages = extract_ais_messages(raw_payload)
        for msg in messages:
            await self.tracker.process_normalized_message(msg)
        if messages and self.tracker.ingestor_status != "Receiving Data":
            self.tracker.ingestor_status = "Receiving Data"
        return len(messages)

    async def start(self) -> None:
        """Start configured background ingestion workers."""
        self._shutdown = False
        mode = self.settings.ingest_mode.upper().strip()
        self.active_listeners.clear()

        if mode in ("UDP", "AUTO"):
            await self._start_udp_listener()

        if mode in ("TCP", "TCP_LISTEN", "AUTO"):
            await self._start_tcp_listener()

        if mode == "TCP_CONNECT":
            self._tasks.append(
                asyncio.create_task(
                    self._run_tcp_client_loop(), name="shipsy_tcp_client"
                )
            )

        if mode in ("MQTT", "AUTO", "MOSQUITTO", "MOSQUITO"):
            self._tasks.append(
                asyncio.create_task(self._run_mqtt_loop(), name="shipsy_mqtt_worker")
            )

        self.active_listeners.append(f"HTTP POST /api/ingest (:{self.settings.port})")
        self._refresh_status_summary()

    async def stop(self) -> None:
        """Stop all active listeners and background tasks."""
        self._shutdown = True
        if self._udp_transport is not None:
            self._udp_transport.close()
            self._udp_transport = None

        if self._tcp_server is not None:
            self._tcp_server.close()
            await self._tcp_server.wait_closed()
            self._tcp_server = None

        for writer in list(self._tcp_writers):
            try:
                writer.close()
            except Exception:  # noqa: BLE001
                pass
        self._tcp_writers.clear()

        all_pending: list[asyncio.Task[Any]] = [
            *self._tasks,
            *self._tcp_client_tasks,
            *self._payload_tasks,
        ]
        for task in all_pending:
            if not task.done():
                task.cancel()
        if all_pending:
            await asyncio.gather(*all_pending, return_exceptions=True)
        self._tasks.clear()
        self._tcp_client_tasks.clear()
        self._payload_tasks.clear()

    def _refresh_status_summary(self, mqtt_note: str | None = None) -> None:
        """Update tracker ingestion status text for API & UI."""
        parts = list(self.active_listeners)
        if mqtt_note:
            parts.insert(0, mqtt_note)
        self.tracker.ingestor_details = " | ".join(parts)
        if self.tracker.total_messages_received > 0:
            self.tracker.ingestor_status = "Receiving Data"
        elif parts:
            self.tracker.ingestor_status = "Listening"

    async def _start_udp_listener(self) -> None:
        """Bind UDP datagram listener for standalone AIS-catcher (-u)."""
        loop = asyncio.get_running_loop()
        port = self.settings.effective_udp_port
        try:
            transport, _ = await loop.create_datagram_endpoint(
                lambda: _UDPStreamProtocol(self),
                local_addr=(self.settings.stream_host, port),
            )
            self._udp_transport = transport
            label = f"UDP :{port}"
            self.active_listeners.append(label)
            _LOGGER.info(
                "📡 Listening for AIS-catcher UDP JSON packets on %s:%d",
                self.settings.stream_host,
                port,
            )
        except OSError as err:
            _LOGGER.warning("Could not bind UDP listener on port %d: %s", port, err)

    async def _start_tcp_listener(self) -> None:
        """Bind TCP server for standalone AIS-catcher (-P)."""
        host = self.settings.effective_tcp_host
        port = self.settings.effective_tcp_port
        try:
            self._tcp_server = await asyncio.start_server(
                self._handle_tcp_client_stream, host=host, port=port
            )
            label = f"TCP :{port}"
            self.active_listeners.append(label)
            _LOGGER.info(
                "📡 Listening for AIS-catcher TCP JSON streams on %s:%d", host, port
            )
        except OSError as err:
            _LOGGER.warning("Could not bind TCP listener on port %d: %s", port, err)

    async def _handle_tcp_client_stream(
        self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter
    ) -> None:
        """Read newline-delimited JSON messages from an incoming TCP connection."""
        peer = writer.get_extra_info("peername")
        _LOGGER.info("TCP AIS source connected from %s", peer)
        current_task = asyncio.current_task()
        if current_task is not None:
            self._tcp_client_tasks.add(current_task)
        self._tcp_writers.add(writer)
        try:
            while not self._shutdown:
                line = await reader.readline()
                if not line:
                    break
                await self.ingest_raw_payload(line, source=f"TCP:{peer}")
        except asyncio.CancelledError:
            raise
        except Exception as err:  # noqa: BLE001
            _LOGGER.debug("TCP client stream ended (%s): %s", peer, err)
        finally:
            self._tcp_writers.discard(writer)
            if current_task is not None:
                self._tcp_client_tasks.discard(current_task)
            writer.close()
            try:
                await asyncio.wait_for(writer.wait_closed(), timeout=2.0)
            except Exception:  # noqa: BLE001
                pass

    async def _run_tcp_client_loop(self) -> None:
        """Connect outbound to an AIS-catcher TCP server (-S) with automatic reconnect."""
        host = self.settings.effective_tcp_host
        port = self.settings.effective_tcp_port
        delay = 5
        while not self._shutdown:
            writer: asyncio.StreamWriter | None = None
            try:
                _LOGGER.info(
                    "Connecting to outbound TCP AIS stream at %s:%d...", host, port
                )
                reader, writer = await asyncio.wait_for(
                    asyncio.open_connection(host, port),
                    timeout=5.0,
                )
                self._refresh_status_summary(f"TCP Connected ({host}:{port})")
                delay = 5
                while not self._shutdown:
                    line = await reader.readline()
                    if not line:
                        break
                    await self.ingest_raw_payload(line, source=f"TCP:{host}:{port}")
            except asyncio.CancelledError:
                raise
            except Exception as err:  # noqa: BLE001
                _LOGGER.warning(
                    "TCP outbound connection to %s:%d failed: %s", host, port, err
                )
                self._refresh_status_summary(f"TCP Reconnecting ({host}:{port})")
            finally:
                if writer is not None:
                    writer.close()
                    try:
                        await asyncio.wait_for(writer.wait_closed(), timeout=2.0)
                    except Exception:  # noqa: BLE001
                        pass
            if not self._shutdown:
                await asyncio.sleep(delay)
                delay = min(delay * 2, 60)

    async def _discover_mqtt_broker(self) -> str | None:
        """Resolve MQTT broker host, auto-probing Home Assistant Mosquitto when MQTT_HOST=auto."""
        configured = (self.settings.mqtt_host or "").strip()
        if not configured or configured.lower() in ("none", "disabled", "false"):
            return None

        if configured.lower() != "auto":
            return configured

        port = self.settings.mqtt_port
        for candidate in HA_MQTT_DISCOVERY_CANDIDATES:
            try:
                _, writer = await asyncio.wait_for(
                    asyncio.open_connection(candidate, port), timeout=1.2
                )
                writer.close()
                try:
                    await writer.wait_closed()
                except Exception:  # noqa: BLE001
                    pass
                _LOGGER.info(
                    "🟢 Auto-discovered MQTT broker (Home Assistant / Mosquitto) at %s:%d",
                    candidate,
                    port,
                )
                return candidate
            except Exception:  # noqa: BLE001
                continue
        return None

    async def _run_mqtt_loop(self) -> None:
        """Subscribe to MQTT JSON topics with auto-discovery and exponential backoff."""
        if aiomqtt is None:
            _LOGGER.warning("aiomqtt is not installed; MQTT worker disabled.")
            return

        delay = 5
        topics = self.settings.mqtt_topics
        is_auto_mode = self.settings.ingest_mode.upper() == "AUTO"

        while not self._shutdown:
            broker_host = await self._discover_mqtt_broker()
            if not broker_host:
                if is_auto_mode:
                    self._refresh_status_summary("MQTT: Standby (No Broker Found)")
                    await asyncio.sleep(30)
                    continue
                self._refresh_status_summary("MQTT: Waiting for Broker")
                await asyncio.sleep(10)
                continue

            try:
                _LOGGER.info(
                    "Connecting to MQTT broker at %s:%d (topics: %s)...",
                    broker_host,
                    self.settings.mqtt_port,
                    ", ".join(topics),
                )
                async with aiomqtt.Client(
                    hostname=broker_host,
                    port=self.settings.mqtt_port,
                    username=self.settings.mqtt_username or None,
                    password=self.settings.mqtt_password or None,
                    keepalive=60,
                ) as client:
                    for topic in topics:
                        await client.subscribe(topic)
                    _LOGGER.info(
                        "🟢 Connected to MQTT (%s:%d)! Subscribed to: %s",
                        broker_host,
                        self.settings.mqtt_port,
                        ", ".join(topics),
                    )
                    self._refresh_status_summary(
                        f"MQTT Connected ({broker_host}:{self.settings.mqtt_port})"
                    )
                    delay = 5

                    async for message in client.messages:
                        if self._shutdown:
                            break
                        await self.ingest_raw_payload(
                            message.payload, source=f"MQTT:{message.topic}"
                        )
            except asyncio.CancelledError:
                raise
            except Exception as err:  # noqa: BLE001
                if self._shutdown:
                    break
                _LOGGER.warning(
                    "MQTT connection lost or failed (%s:%d): %s. Retrying in %ds...",
                    broker_host,
                    self.settings.mqtt_port,
                    err,
                    delay,
                )
                self._refresh_status_summary(f"MQTT Reconnecting ({broker_host})")
                await asyncio.sleep(delay)
                delay = min(delay * 2, 60)
