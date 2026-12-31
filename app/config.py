"""Environment configuration for Nore."""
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

    ingest_source_preset: str
    ingest_mode: str
    mqtt_host: str
    mqtt_port: int
    mqtt_username: str | None
    mqtt_password: str | None
    mqtt_topic: str
    mqtt_tls: bool
    stream_host: str
    stream_port: int
    udp_port: int | None
    tcp_host: str | None
    tcp_port: int | None
    aiscatcher_url: str | None
    geofence_mode: str
    home_address: str | None
    home_lat: float | None
    home_lon: float | None
    radius_km: float
    lat_min: float | None
    lat_max: float | None
    lon_min: float | None
    lon_max: float | None
    exit_hysteresis_factor: float
    session_timeout_minutes: float
    stale_feed_minutes: int
    moored_sog_threshold_knots: float
    moored_time_threshold_minutes: float
    include_class_b: bool
    vessel_watchlist: str
    vessel_blacklist: str
    timezone: str
    db_path: str
    host: str
    port: int
    log_level: str
    enable_debug: bool
    enable_wrapped: bool
    tides_enabled: bool
    tide_provider: str
    tide_station_id: str | None
    tide_station_name: str | None
    tide_time_offset_min: int
    tide_datum: str
    tide_unit: str
    ukho_api_key: str | None
    worldtides_api_key: str | None
    gemini_insights_enabled: bool
    gemini_api_key: str | None
    gemini_model: str
    admin_token: str | None
    ingest_token: str | None
    nore_mcp_api_key: str | None
    cors_origins: str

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
    def has_home_location(self) -> bool:
        """Return True when a home location (or bounding box) has been explicitly configured."""
        if self.home_lat is not None and self.home_lon is not None:
            return True
        if (
            self.effective_geofence_mode == "BBOX"
            and all(v is not None for v in (self.lat_min, self.lat_max, self.lon_min, self.lon_max))
        ):
            return True
        return False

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

    @property
    def blacklist_mmsis(self) -> list[str]:
        """Return validated list of 9-digit MMSI strings to exclude from tracking."""
        valid, _ = parse_watchlist_mmsis(self.vessel_blacklist)
        return valid

    @property
    def effective_ingest_source_preset(self) -> Literal["NONE", "AISCATCHER", "HOME_ASSISTANT", "MQTT", "STREAM"]:
        """Return the active UI source preset, inferred from ingest_mode/mqtt_host if AUTO or unset."""
        preset = (self.ingest_source_preset or "NONE").strip().upper()
        if preset in ("AISCATCHER", "HOME_ASSISTANT", "MQTT", "STREAM"):
            if preset == "STREAM":
                return "AISCATCHER"
            return preset  # type: ignore[return-value]
        mode = (self.ingest_mode or "NONE").strip().upper()
        if mode == "NONE":
            return "NONE"
        if mode in ("AISCATCHER_HTTP", "UDP", "TCP", "TCP_LISTEN", "TCP_CONNECT"):
            return "AISCATCHER"
        host = (self.mqtt_host or "").strip().lower()
        if host in ("", "none", "disabled", "false"):
            return "AISCATCHER"
        if host in ("auto", "homeassistant.local", "homeassistant", "core-mosquitto", "mosquitto"):
            return "HOME_ASSISTANT"
        return "MQTT"

    CONFIGURABLE_FIELDS: tuple[str, ...] = (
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
        "session_timeout_minutes",
        "stale_feed_minutes",
        "moored_sog_threshold_knots",
        "moored_time_threshold_minutes",
        "include_class_b",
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
    )

    def reset_to_defaults(self, base_settings: _SettingsMixin | None = None) -> None:
        """Reset configurable attributes back to initial environment or default values."""
        target = base_settings
        if target is None:
            cls = self.__class__
            target = cls()
        for field in self.CONFIGURABLE_FIELDS:
            if hasattr(target, field):
                setattr(self, field, getattr(target, field))

    def apply_overrides(self, overrides: dict[str, Any]) -> None:
        """Apply runtime configuration overrides from database or API."""
        float_fields = {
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
        for k, v in overrides.items():
            k_lower = k.lower()
            if not hasattr(self, k_lower):
                continue
            if k_lower in float_fields:
                val = _parse_optional_float(v)
                if val is None and k_lower in (
                    "radius_km",
                    "exit_hysteresis_factor",
                    "moored_sog_threshold_knots",
                    "moored_time_threshold_minutes",
                    "session_timeout_minutes",
                ):
                    continue
                setattr(self, k_lower, val)
            elif k_lower == "ingest_source_preset":
                preset = str(v or "NONE").strip().upper()
                if preset in ("NONE", "AUTO", "AISCATCHER", "HOME_ASSISTANT", "MQTT", "STREAM"):
                    setattr(self, k_lower, preset)
            elif k_lower == "ingest_mode":
                mode = str(v or "NONE").strip().upper()
                if mode in ("NONE", "AUTO", "AISCATCHER_HTTP", "MQTT", "MOSQUITTO", "UDP", "TCP", "TCP_LISTEN", "TCP_CONNECT"):
                    setattr(self, k_lower, mode)
            elif k_lower == "aiscatcher_url":
                val = str(v).strip() if v is not None and str(v).strip() not in ("", "none", "null") else None
                setattr(self, k_lower, val)
            elif k_lower == "mqtt_host":
                val = str(v).strip() if v is not None else "auto"
                setattr(self, k_lower, val or "auto")
            elif k_lower == "mqtt_port":
                parsed_port = _parse_optional_int(v)
                if parsed_port is not None and 1 <= parsed_port <= 65535:
                    setattr(self, k_lower, parsed_port)
            elif k_lower == "mqtt_username":
                val = str(v).strip() if v is not None and str(v).strip() not in ("", "none", "null") else None
                setattr(self, k_lower, val)
            elif k_lower == "mqtt_password":
                val = str(v) if v is not None and str(v) not in ("", "none", "null") else None
                setattr(self, k_lower, val)
            elif k_lower == "mqtt_topic":
                val = str(v or DEFAULT_MQTT_TOPIC_STR).strip()
                setattr(self, k_lower, val or DEFAULT_MQTT_TOPIC_STR)
            elif k_lower == "mqtt_tls":
                setattr(self, k_lower, _parse_bool(v, default=False))
            elif k_lower in ("udp_port", "tcp_port"):
                parsed_port = _parse_optional_int(v)
                if parsed_port is None or (1 <= parsed_port <= 65535):
                    setattr(self, k_lower, parsed_port)
            elif k_lower == "tcp_host":
                val = str(v).strip() if v is not None and str(v).strip() not in ("", "none", "null") else None
                setattr(self, k_lower, val)
            elif k_lower == "include_class_b":
                setattr(self, k_lower, _parse_bool(v, default=True))
            elif k_lower == "vessel_watchlist":
                setattr(self, k_lower, str(v or "").strip())
            elif k_lower == "vessel_blacklist":
                setattr(self, k_lower, str(v or "").strip())
            elif k_lower == "timezone":
                setattr(self, k_lower, str(v or "Europe/London").strip())
            elif k_lower == "home_address":
                val = str(v).strip() if v is not None and str(v).strip() not in ("", "none", "null") else None
                setattr(self, k_lower, val)
            elif k_lower == "geofence_mode":
                mode = str(v or "AUTO").strip().upper()
                if mode in ("AUTO", "RADIUS", "BBOX", "NONE"):
                    setattr(self, k_lower, mode)
            elif k_lower == "tides_enabled":
                setattr(self, k_lower, _parse_bool(v, default=True))
            elif k_lower == "tide_provider":
                setattr(self, k_lower, str(v or "AUTO").strip().upper())
            elif k_lower == "tide_station_id":
                val = str(v).strip() if v is not None and str(v).strip() not in ("", "none", "null") else None
                setattr(self, k_lower, val)
            elif k_lower == "tide_station_name":
                val = str(v).strip() if v is not None and str(v).strip() not in ("", "none", "null") else None
                setattr(self, k_lower, val)
            elif k_lower == "tide_time_offset_min":
                try:
                    setattr(self, k_lower, int(v))
                except (ValueError, TypeError):
                    setattr(self, k_lower, 0)
            elif k_lower == "stale_feed_minutes":
                parsed_stale = _parse_optional_int(v)
                if parsed_stale is not None and parsed_stale >= 0:
                    setattr(self, k_lower, parsed_stale)
            elif k_lower == "tide_datum":
                setattr(self, k_lower, str(v or "CHART_DATUM").strip().upper())
            elif k_lower == "tide_unit":
                setattr(self, k_lower, str(v or "METRES").strip().upper())
            elif k_lower == "ukho_api_key":
                val = str(v).strip() if v is not None and str(v).strip() not in ("", "none", "null") else None
                setattr(self, k_lower, val)
            elif k_lower == "worldtides_api_key":
                val = str(v).strip() if v is not None and str(v).strip() not in ("", "none", "null") else None
                setattr(self, k_lower, val)
            elif k_lower == "gemini_insights_enabled":
                setattr(self, k_lower, _parse_bool(v, True))
            elif k_lower == "gemini_api_key":
                val = str(v).strip() if v is not None and str(v).strip() not in ("", "none", "null") else None
                setattr(self, k_lower, val)
            elif k_lower == "gemini_model":
                val = str(v or "gemini-3.5-flash-lite").strip() or "gemini-3.5-flash-lite"
                if val in ("gemini-2.5-flash", "gemini-2.5-flash-lite"):
                    val = "gemini-3.5-flash-lite"
                setattr(self, k_lower, val)
            elif k_lower == "nore_mcp_api_key":
                val = str(v).strip() if v is not None and str(v).strip() not in ("", "none", "null") else None
                setattr(self, k_lower, val)


def sync_to_env_file(updates: dict[str, Any], env_path: Path | str = ".env") -> bool:
    """Synchronize configuration key-value pairs back to .env file on disk if it exists."""
    p = Path(env_path)
    if not p.is_file():
        return False

    key_map = {
        "ingest_source_preset": "INGEST_SOURCE_PRESET",
        "ingest_mode": "INGEST_MODE",
        "aiscatcher_url": "AISCATCHER_URL",
        "mqtt_host": "MQTT_HOST",
        "mqtt_port": "MQTT_PORT",
        "mqtt_username": "MQTT_USERNAME",
        "mqtt_password": "MQTT_PASSWORD",
        "mqtt_topic": "MQTT_TOPIC",
        "mqtt_tls": "MQTT_TLS",
        "udp_port": "UDP_PORT",
        "tcp_host": "TCP_HOST",
        "tcp_port": "TCP_PORT",
        "geofence_mode": "GEOFENCE_MODE",
        "home_address": "HOME_ADDRESS",
        "home_lat": "HOME_LAT",
        "home_lon": "HOME_LON",
        "radius_km": "RADIUS_KM",
        "lat_min": "LAT_MIN",
        "lat_max": "LAT_MAX",
        "lon_min": "LON_MIN",
        "lon_max": "LON_MAX",
        "exit_hysteresis_factor": "EXIT_HYSTERESIS_FACTOR",
        "moored_sog_threshold_knots": "MOORED_SOG_THRESHOLD_KNOTS",
        "moored_time_threshold_minutes": "MOORED_TIME_THRESHOLD_MINUTES",
        "include_class_b": "INCLUDE_CLASS_B",
        "session_timeout_minutes": "SESSION_TIMEOUT_MINUTES",
        "stale_feed_minutes": "STALE_FEED_MINUTES",
        "vessel_watchlist": "VESSEL_WATCHLIST",
        "vessel_blacklist": "VESSEL_BLACKLIST",
        "timezone": "TIMEZONE",
        "tides_enabled": "TIDES_ENABLED",
        "tide_provider": "TIDE_PROVIDER",
        "tide_station_id": "TIDE_STATION_ID",
        "tide_station_name": "TIDE_STATION_NAME",
        "tide_time_offset_min": "TIDE_TIME_OFFSET_MIN",
        "tide_datum": "TIDE_DATUM",
        "tide_unit": "TIDE_UNIT",
        "ukho_api_key": "UKHO_API_KEY",
        "worldtides_api_key": "WORLDTIDES_API_KEY",
        "gemini_insights_enabled": "GEMINI_INSIGHTS_ENABLED",
        "gemini_api_key": "GEMINI_API_KEY",
        "gemini_model": "GEMINI_MODEL",
        "nore_mcp_api_key": "NORE_MCP_API_KEY",
    }

    try:
        content = p.read_text(encoding="utf-8")
        lines = content.splitlines()
        found_keys: set[str] = set()
        new_lines: list[str] = []

        env_updates: dict[str, str] = {}
        for k, v in updates.items():
            env_k = key_map.get(k.lower(), k.upper())
            if env_k not in key_map.values():
                continue
            if v is None:
                val_str = ""
            elif isinstance(v, bool):
                val_str = "true" if v else "false"
            else:
                val_str = str(v)
            env_updates[env_k] = val_str

        for line in lines:
            stripped = line.strip()
            if not stripped or stripped.startswith("#") or "=" not in stripped:
                new_lines.append(line)
                continue
            current_k, _ = stripped.split("=", 1)
            current_k = current_k.strip()
            if current_k in env_updates:
                new_lines.append(f"{current_k}={env_updates[current_k]}")
                found_keys.add(current_k)
            else:
                new_lines.append(line)

        for env_k, val_str in env_updates.items():
            if env_k not in found_keys:
                new_lines.append(f"{env_k}={val_str}")

        p.write_text("\n".join(new_lines) + "\n", encoding="utf-8")
        return True
    except Exception:
        return False


if _HAS_PYDANTIC_SETTINGS:

    class Settings(BaseSettings, _SettingsMixin):
        """Application settings loaded from environment variables or .env file."""

        model_config = SettingsConfigDict(
            env_file=".env",
            env_file_encoding="utf-8",
            case_sensitive=False,
            extra="ignore",
        )

        ingest_source_preset: str = Field(default="NONE", validation_alias="INGEST_SOURCE_PRESET")
        ingest_mode: str = Field(default="NONE", validation_alias="INGEST_MODE")

        mqtt_host: str = Field(default="auto", validation_alias="MQTT_HOST")
        mqtt_port: int = Field(default=1883, validation_alias="MQTT_PORT")
        mqtt_username: str | None = Field(default=None, validation_alias="MQTT_USERNAME")
        mqtt_password: str | None = Field(default=None, validation_alias="MQTT_PASSWORD")
        mqtt_topic: str = Field(default=DEFAULT_MQTT_TOPIC_STR, validation_alias="MQTT_TOPIC")
        mqtt_tls: bool = Field(default=False, validation_alias="MQTT_TLS")

        stream_host: str = Field(default="0.0.0.0", validation_alias="STREAM_HOST")
        stream_port: int = Field(default=5001, validation_alias="STREAM_PORT")
        udp_port: int | None = Field(default=None, validation_alias="UDP_PORT")
        tcp_host: str | None = Field(default=None, validation_alias="TCP_HOST")
        tcp_port: int | None = Field(default=None, validation_alias="TCP_PORT")
        aiscatcher_url: str | None = Field(default=None, validation_alias="AISCATCHER_URL")

        geofence_mode: Literal["AUTO", "RADIUS", "BBOX", "NONE"] = Field(
            default="AUTO", validation_alias="GEOFENCE_MODE"
        )
        home_address: str | None = Field(default=None, validation_alias="HOME_ADDRESS")
        home_lat: float | None = Field(default=None, validation_alias="HOME_LAT")
        home_lon: float | None = Field(default=None, validation_alias="HOME_LON")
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
        stale_feed_minutes: int = Field(
            default=60, validation_alias="STALE_FEED_MINUTES"
        )
        moored_sog_threshold_knots: float = Field(
            default=0.5, validation_alias="MOORED_SOG_THRESHOLD_KNOTS"
        )
        moored_time_threshold_minutes: float = Field(
            default=5.0, validation_alias="MOORED_TIME_THRESHOLD_MINUTES"
        )
        include_class_b: bool = Field(default=True, validation_alias="INCLUDE_CLASS_B")
        vessel_watchlist: str = Field(default="", validation_alias="VESSEL_WATCHLIST")
        vessel_blacklist: str = Field(default="", validation_alias="VESSEL_BLACKLIST")
        timezone: str = Field(default="Europe/London", validation_alias="TIMEZONE")

        tides_enabled: bool = Field(default=True, validation_alias="TIDES_ENABLED")
        tide_provider: str = Field(default="AUTO", validation_alias="TIDE_PROVIDER")
        tide_station_id: str | None = Field(default=None, validation_alias="TIDE_STATION_ID")
        tide_station_name: str | None = Field(default=None, validation_alias="TIDE_STATION_NAME")
        tide_time_offset_min: int = Field(default=0, validation_alias="TIDE_TIME_OFFSET_MIN")
        tide_datum: str = Field(default="CHART_DATUM", validation_alias="TIDE_DATUM")
        tide_unit: str = Field(default="METRES", validation_alias="TIDE_UNIT")
        ukho_api_key: str | None = Field(default=None, validation_alias="UKHO_API_KEY")
        worldtides_api_key: str | None = Field(default=None, validation_alias="WORLDTIDES_API_KEY")
        gemini_insights_enabled: bool = Field(default=True, validation_alias="GEMINI_INSIGHTS_ENABLED")
        gemini_api_key: str | None = Field(default=None, validation_alias="GEMINI_API_KEY")
        gemini_model: str = Field(default="gemini-3.5-flash-lite", validation_alias="GEMINI_MODEL")

        db_path: str = Field(default="/data/ais_records.db", validation_alias="DB_PATH")
        host: str = Field(default="0.0.0.0", validation_alias="HOST")
        port: int = Field(default=8000, validation_alias="PORT")
        log_level: str = Field(default="INFO", validation_alias="LOG_LEVEL")
        enable_debug: bool = Field(default=False, validation_alias="ENABLE_DEBUG")
        enable_wrapped: bool = Field(default=True, validation_alias="ENABLE_WRAPPED")
        admin_token: str | None = Field(default=None, validation_alias="ADMIN_TOKEN")
        ingest_token: str | None = Field(default=None, validation_alias="INGEST_TOKEN")
        nore_mcp_api_key: str | None = Field(default=None, validation_alias="NORE_MCP_API_KEY")
        cors_origins: str = Field(default="", validation_alias="CORS_ORIGINS")

        @field_validator(
            "mqtt_username",
            "mqtt_password",
            "udp_port",
            "tcp_host",
            "tcp_port",
            "aiscatcher_url",
            "home_address",
            "home_lat",
            "home_lon",
            "lat_min",
            "lat_max",
            "lon_min",
            "lon_max",
            "tide_station_id",
            "tide_station_name",
            "ukho_api_key",
            "worldtides_api_key",
            "gemini_api_key",
            "admin_token",
            "ingest_token",
            "nore_mcp_api_key",
            mode="before",
        )
        @classmethod
        def _empty_str_to_none(cls, v: Any) -> Any:
            if isinstance(v, str) and v.strip() == "":
                return None
            return v

        @field_validator("vessel_watchlist", "vessel_blacklist", mode="before")
        @classmethod
        def _normalize_watchlist(cls, v: Any) -> str:
            if v is None:
                return ""
            return str(v).strip()

        @field_validator("include_class_b", "enable_debug", "enable_wrapped", "tides_enabled", "mqtt_tls", "gemini_insights_enabled", mode="before")
        @classmethod
        def _normalize_bools(cls, v: Any, info: Any) -> bool:
            default = True if info.field_name in ("include_class_b", "tides_enabled", "enable_wrapped", "gemini_insights_enabled") else False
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

            self.ingest_source_preset = str(_get("ingest_source_preset", "INGEST_SOURCE_PRESET", "NONE"))
            self.ingest_mode = str(_get("ingest_mode", "INGEST_MODE", "NONE"))
            self.mqtt_host = str(_get("mqtt_host", "MQTT_HOST", "auto"))
            self.mqtt_port = int(_get("mqtt_port", "MQTT_PORT", 1883))
            self.mqtt_username = _get("mqtt_username", "MQTT_USERNAME", None)
            self.mqtt_password = _get("mqtt_password", "MQTT_PASSWORD", None)
            self.mqtt_topic = str(
                _get("mqtt_topic", "MQTT_TOPIC", DEFAULT_MQTT_TOPIC_STR)
            )
            self.mqtt_tls = _parse_bool(
                _get("mqtt_tls", "MQTT_TLS", False), False
            )
            self.stream_host = str(_get("stream_host", "STREAM_HOST", "0.0.0.0"))
            self.stream_port = int(_get("stream_port", "STREAM_PORT", 5001))
            self.udp_port = _parse_optional_int(_get("udp_port", "UDP_PORT", None))
            self.tcp_host = _get("tcp_host", "TCP_HOST", None)
            self.tcp_port = _parse_optional_int(_get("tcp_port", "TCP_PORT", None))
            self.aiscatcher_url = _get("aiscatcher_url", "AISCATCHER_URL", None)
            self.geofence_mode = str(_get("geofence_mode", "GEOFENCE_MODE", "AUTO"))
            raw_addr = _get("home_address", "HOME_ADDRESS", None)
            self.home_address = str(raw_addr).strip() if raw_addr is not None and str(raw_addr).strip() not in ("", "none", "null") else None
            self.home_lat = _parse_optional_float(_get("home_lat", "HOME_LAT", None))
            self.home_lon = _parse_optional_float(_get("home_lon", "HOME_LON", None))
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
            self.stale_feed_minutes = int(
                _get("stale_feed_minutes", "STALE_FEED_MINUTES", 60)
            )
            self.moored_sog_threshold_knots = float(
                _get("moored_sog_threshold_knots", "MOORED_SOG_THRESHOLD_KNOTS", 0.5)
            )
            self.moored_time_threshold_minutes = float(
                _get("moored_time_threshold_minutes", "MOORED_TIME_THRESHOLD_MINUTES", 5.0)
            )
            self.include_class_b = _parse_bool(
                _get("include_class_b", "INCLUDE_CLASS_B", True), True
            )
            self.vessel_watchlist = str(
                _get("vessel_watchlist", "VESSEL_WATCHLIST", "")
            )
            self.vessel_blacklist = str(
                _get("vessel_blacklist", "VESSEL_BLACKLIST", "")
            )
            self.timezone = str(
                _get("timezone", "TIMEZONE", "Europe/London")
            )
            self.tides_enabled = _parse_bool(
                _get("tides_enabled", "TIDES_ENABLED", True), True
            )
            self.tide_provider = str(_get("tide_provider", "TIDE_PROVIDER", "AUTO")).upper()
            self.tide_station_id = _get("tide_station_id", "TIDE_STATION_ID", None)
            self.tide_station_name = _get("tide_station_name", "TIDE_STATION_NAME", None)
            self.tide_time_offset_min = int(_get("tide_time_offset_min", "TIDE_TIME_OFFSET_MIN", 0))
            self.tide_datum = str(_get("tide_datum", "TIDE_DATUM", "CHART_DATUM")).upper()
            self.tide_unit = str(_get("tide_unit", "TIDE_UNIT", "METRES")).upper()
            self.ukho_api_key = _get("ukho_api_key", "UKHO_API_KEY", None)
            self.worldtides_api_key = _get("worldtides_api_key", "WORLDTIDES_API_KEY", None)
            self.gemini_insights_enabled = _parse_bool(
                _get("gemini_insights_enabled", "GEMINI_INSIGHTS_ENABLED", True), True
            )
            raw_gemini_key = _get("gemini_api_key", "GEMINI_API_KEY", None)
            self.gemini_api_key = str(raw_gemini_key).strip() or None if raw_gemini_key else None
            self.gemini_model = str(_get("gemini_model", "GEMINI_MODEL", "gemini-3.5-flash-lite") or "gemini-3.5-flash-lite").strip()
            self.db_path = str(_get("db_path", "DB_PATH", "/data/ais_records.db"))
            self.host = str(_get("host", "HOST", "0.0.0.0"))
            self.port = int(_get("port", "PORT", 8000))
            self.log_level = str(_get("log_level", "LOG_LEVEL", "INFO"))
            self.enable_debug = _parse_bool(
                _get("enable_debug", "ENABLE_DEBUG", False), False
            )
            self.enable_wrapped = _parse_bool(
                _get("enable_wrapped", "ENABLE_WRAPPED", True), True
            )
            raw_admin_token = _get("admin_token", "ADMIN_TOKEN", None)
            self.admin_token = str(raw_admin_token).strip() or None if raw_admin_token else None
            raw_ingest_token = _get("ingest_token", "INGEST_TOKEN", None)
            self.ingest_token = str(raw_ingest_token).strip() or None if raw_ingest_token else None
            raw_mcp_key = _get("nore_mcp_api_key", "NORE_MCP_API_KEY", None)
            self.nore_mcp_api_key = str(raw_mcp_key).strip() or None if raw_mcp_key else None
            self.cors_origins = str(_get("cors_origins", "CORS_ORIGINS", "") or "").strip()
