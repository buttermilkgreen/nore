"""Environment configuration for Shipsy."""
from __future__ import annotations

import os
from pathlib import Path
from typing import Any, Literal

from .ais_constants import DEFAULT_MQTT_TOPIC_STR, parse_mqtt_topics, parse_watchlist_mmsis

try:
    from pydantic import Field, field_validator
    from pydantic_settings import BaseSettings, SettingsConfigDict

    _HAS_PYDANTIC_SETTINGS = True
except ImportError:  # pragma: no cover - fallback for bare host environments without pip packages
    _HAS_PYDANTIC_SETTINGS = False


def _parse_bool(val: Any, default: bool = True) -> bool:
    if isinstance(val, bool):
        return val
    if val is None:
        return default
    s = str(val).strip().lower()
    if s in ("1", "true", "yes", "on"):
        return True
    if s in ("0", "false", "no", "off"):
        return False
    return default


def _parse_optional_float(val: Any) -> float | None:
    if val is None or str(val).strip() == "":
        return None
    return float(val)


def _parse_optional_int(val: Any) -> int | None:
    if val is None or str(val).strip() == "":
        return None
    return int(val)


class _SettingsMixin:
    """Shared computed properties for Settings."""

    ingest_mode: str
    mqtt_host: str
    mqtt_port: int
    mqtt_username: str | None
    mqtt_password: str | None
    mqtt_topic: str
    stream_host: str
    stream_port: int
    udp_port: int | None
    tcp_host: str | None
    tcp_port: int | None
    geofence_mode: str
    home_lat: float | None
    home_lon: float | None
    radius_km: float
    lat_min: float | None
    lat_max: float | None
    lon_min: float | None
    lon_max: float | None
    exit_hysteresis_factor: float
    session_timeout_minutes: float
    moored_sog_threshold_knots: float
    include_class_b: bool
    vessel_watchlist: str
    db_path: str
    host: str
    port: int
    log_level: str
    enable_debug: bool

    @property
    def effective_geofence_mode(self) -> Literal["RADIUS", "BBOX", "NONE"]:
        """Determine active geofence mode based on explicit setting or provided coordinates."""
        mode = self.geofence_mode.upper()
        if mode in ("RADIUS", "BBOX", "NONE"):
            if mode == "BBOX" and all(
                v is not None for v in (self.lat_min, self.lat_max, self.lon_min, self.lon_max)
            ):
                return "BBOX"
            if mode == "NONE":
                return "NONE"
            if mode == "BBOX":
                return "RADIUS"
            return "RADIUS"

        if all(
            v is not None for v in (self.lat_min, self.lat_max, self.lon_min, self.lon_max)
        ):
            return "BBOX"
        return "RADIUS"

    @property
    def effective_home_coords(self) -> tuple[float, float]:
        """Return (home_lat, home_lon), defaulting to bounding box centre if needed."""
        if (
            self.effective_geofence_mode == "BBOX"
            and self.lat_min is not None
            and self.lat_max is not None
            and self.lon_min is not None
            and self.lon_max is not None
        ):
            l_min, l_max = min(self.lat_min, self.lat_max), max(self.lat_min, self.lat_max)
            o_min, o_max = min(self.lon_min, self.lon_max), max(self.lon_min, self.lon_max)
            if (
                self.home_lat is None
                or self.home_lon is None
                or not (l_min <= self.home_lat <= l_max and o_min <= self.home_lon <= o_max)
            ):
                return ((l_min + l_max) / 2.0, (o_min + o_max) / 2.0)
        return (
            self.home_lat if self.home_lat is not None else 51.05,
            self.home_lon if self.home_lon is not None else 1.50,
        )

    @property
    def effective_udp_port(self) -> int:
        """Return the UDP listen port."""
        return self.udp_port if self.udp_port is not None else self.stream_port

    @property
    def effective_tcp_host(self) -> str:
        """Return the TCP host."""
        return self.tcp_host if self.tcp_host is not None else self.stream_host

    @property
    def effective_tcp_port(self) -> int:
        """Return the TCP port."""
        return self.tcp_port if self.tcp_port is not None else self.stream_port

    @property
    def mqtt_topics(self) -> list[str]:
        """Return parsed list of MQTT topics."""
        return parse_mqtt_topics(self.mqtt_topic)

    @property
    def watchlist_mmsis(self) -> list[str]:
        """Return validated list of 9-digit MMSI strings."""
        valid, _ = parse_watchlist_mmsis(self.vessel_watchlist)
        return valid


if _HAS_PYDANTIC_SETTINGS:

    class Settings(BaseSettings, _SettingsMixin):
        """Application settings loaded from environment variables or .env file."""

        model_config = SettingsConfigDict(
            env_file=".env",
            env_file_encoding="utf-8",
            case_sensitive=False,
            extra="ignore",
        )

        ingest_mode: str = Field(default="AUTO", validation_alias="INGEST_MODE")

        mqtt_host: str = Field(default="auto", validation_alias="MQTT_HOST")
        mqtt_port: int = Field(default=1883, validation_alias="MQTT_PORT")
        mqtt_username: str | None = Field(default=None, validation_alias="MQTT_USERNAME")
        mqtt_password: str | None = Field(default=None, validation_alias="MQTT_PASSWORD")
        mqtt_topic: str = Field(default=DEFAULT_MQTT_TOPIC_STR, validation_alias="MQTT_TOPIC")

        stream_host: str = Field(default="0.0.0.0", validation_alias="STREAM_HOST")
        stream_port: int = Field(default=5001, validation_alias="STREAM_PORT")
        udp_port: int | None = Field(default=None, validation_alias="UDP_PORT")
        tcp_host: str | None = Field(default=None, validation_alias="TCP_HOST")
        tcp_port: int | None = Field(default=None, validation_alias="TCP_PORT")

        geofence_mode: Literal["AUTO", "RADIUS", "BBOX", "NONE"] = Field(
            default="AUTO", validation_alias="GEOFENCE_MODE"
        )
        home_lat: float | None = Field(default=51.05, validation_alias="HOME_LAT")
        home_lon: float | None = Field(default=1.50, validation_alias="HOME_LON")
        radius_km: float = Field(default=15.0, validation_alias="RADIUS_KM")

        lat_min: float | None = Field(default=None, validation_alias="LAT_MIN")
        lat_max: float | None = Field(default=None, validation_alias="LAT_MAX")
        lon_min: float | None = Field(default=None, validation_alias="LON_MIN")
        lon_max: float | None = Field(default=None, validation_alias="LON_MAX")

        exit_hysteresis_factor: float = Field(
            default=1.05, validation_alias="EXIT_HYSTERESIS_FACTOR"
        )

        session_timeout_minutes: float = Field(
            default=15.0, validation_alias="SESSION_TIMEOUT_MINUTES"
        )
        moored_sog_threshold_knots: float = Field(
            default=0.5, validation_alias="MOORED_SOG_THRESHOLD_KNOTS"
        )
        include_class_b: bool = Field(default=True, validation_alias="INCLUDE_CLASS_B")
        vessel_watchlist: str = Field(default="", validation_alias="VESSEL_WATCHLIST")

        db_path: str = Field(default="/data/ais_records.db", validation_alias="DB_PATH")
        host: str = Field(default="0.0.0.0", validation_alias="HOST")
        port: int = Field(default=8000, validation_alias="PORT")
        log_level: str = Field(default="INFO", validation_alias="LOG_LEVEL")
        enable_debug: bool = Field(default=False, validation_alias="ENABLE_DEBUG")

        @field_validator(
            "mqtt_username",
            "mqtt_password",
            "udp_port",
            "tcp_host",
            "tcp_port",
            "home_lat",
            "home_lon",
            "lat_min",
            "lat_max",
            "lon_min",
            "lon_max",
            mode="before",
        )
        @classmethod
        def _empty_str_to_none(cls, v: Any) -> Any:
            if isinstance(v, str) and v.strip() == "":
                return None
            return v

        @field_validator("vessel_watchlist", mode="before")
        @classmethod
        def _normalize_watchlist(cls, v: Any) -> str:
            if v is None:
                return ""
            return str(v).strip()

        @field_validator("include_class_b", "enable_debug", mode="before")
        @classmethod
        def _normalize_bools(cls, v: Any, info: Any) -> bool:
            default = True if info.field_name == "include_class_b" else False
            return _parse_bool(v, default=default)

else:

    class Settings(_SettingsMixin):  # type: ignore[no-redef]
        """Standard-library fallback Settings loader when pydantic-settings is not installed."""

        def __init__(self, **kwargs: Any) -> None:
            env = dict(os.environ)
            dotenv_path = Path(".env")
            if dotenv_path.is_file():
                for line in dotenv_path.read_text(encoding="utf-8").splitlines():
                    line = line.strip()
                    if not line or line.startswith("#") or "=" not in line:
                        continue
                    k, v = line.split("=", 1)
                    env.setdefault(k.strip(), v.strip())

            def _get(field: str, alias: str, default: Any) -> Any:
                if field in kwargs:
                    return kwargs[field]
                if alias in kwargs:
                    return kwargs[alias]
                if alias in env and env[alias] != "":
                    return env[alias]
                return default

            self.ingest_mode = str(_get("ingest_mode", "INGEST_MODE", "AUTO"))
            self.mqtt_host = str(_get("mqtt_host", "MQTT_HOST", "auto"))
            self.mqtt_port = int(_get("mqtt_port", "MQTT_PORT", 1883))
            self.mqtt_username = _get("mqtt_username", "MQTT_USERNAME", None)
            self.mqtt_password = _get("mqtt_password", "MQTT_PASSWORD", None)
            self.mqtt_topic = str(
                _get("mqtt_topic", "MQTT_TOPIC", DEFAULT_MQTT_TOPIC_STR)
            )
            self.stream_host = str(_get("stream_host", "STREAM_HOST", "0.0.0.0"))
            self.stream_port = int(_get("stream_port", "STREAM_PORT", 5001))
            self.udp_port = _parse_optional_int(_get("udp_port", "UDP_PORT", None))
            self.tcp_host = _get("tcp_host", "TCP_HOST", None)
            self.tcp_port = _parse_optional_int(_get("tcp_port", "TCP_PORT", None))
            self.geofence_mode = str(_get("geofence_mode", "GEOFENCE_MODE", "AUTO"))
            self.home_lat = _parse_optional_float(_get("home_lat", "HOME_LAT", 51.05))
            self.home_lon = _parse_optional_float(_get("home_lon", "HOME_LON", 1.50))
            self.radius_km = float(_get("radius_km", "RADIUS_KM", 15.0))
            self.lat_min = _parse_optional_float(_get("lat_min", "LAT_MIN", None))
            self.lat_max = _parse_optional_float(_get("lat_max", "LAT_MAX", None))
            self.lon_min = _parse_optional_float(_get("lon_min", "LON_MIN", None))
            self.lon_max = _parse_optional_float(_get("lon_max", "LON_MAX", None))
            self.exit_hysteresis_factor = float(
                _get("exit_hysteresis_factor", "EXIT_HYSTERESIS_FACTOR", 1.05)
            )
            self.session_timeout_minutes = float(
                _get("session_timeout_minutes", "SESSION_TIMEOUT_MINUTES", 15.0)
            )
            self.moored_sog_threshold_knots = float(
                _get("moored_sog_threshold_knots", "MOORED_SOG_THRESHOLD_KNOTS", 0.5)
            )
            self.include_class_b = _parse_bool(
                _get("include_class_b", "INCLUDE_CLASS_B", True), True
            )
            self.vessel_watchlist = str(
                _get("vessel_watchlist", "VESSEL_WATCHLIST", "")
            )
            self.db_path = str(_get("db_path", "DB_PATH", "/data/ais_records.db"))
            self.host = str(_get("host", "HOST", "0.0.0.0"))
            self.port = int(_get("port", "PORT", 8000))
            self.log_level = str(_get("log_level", "LOG_LEVEL", "INFO"))
            self.enable_debug = _parse_bool(
                _get("enable_debug", "ENABLE_DEBUG", False), False
            )
