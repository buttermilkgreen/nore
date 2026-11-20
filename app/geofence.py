"""Geofencing and Haversine distance calculations for Shipsy."""
from __future__ import annotations

import math
from typing import Any

from .config import Settings

EARTH_RADIUS_KM = 6371.0088


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Calculate the great-circle distance in kilometres between two WGS84 points."""
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lon2 - lon1)

    a = (
        math.sin(d_phi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2.0) ** 2
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))
    return EARTH_RADIUS_KM * c


class Geofence:
    """Evaluates whether vessel coordinates fall inside the configured zone."""

    def __init__(self, settings: Settings) -> None:
        """Initialize geofence from application settings."""
        self.reload(settings)

    def reload(self, settings: Settings) -> None:
        """Reload geofence parameters from application settings."""
        self.mode = settings.effective_geofence_mode
        self.has_home_location = settings.has_home_location
        self.home_address = settings.home_address
        self.home_lat, self.home_lon = settings.effective_home_coords
        self.radius_km = float(settings.radius_km)
        self.hysteresis = max(1.0, float(settings.exit_hysteresis_factor))

        if (
            settings.lat_min is not None
            and settings.lat_max is not None
            and settings.lon_min is not None
            and settings.lon_max is not None
        ):
            self.lat_min = min(float(settings.lat_min), float(settings.lat_max))
            self.lat_max = max(float(settings.lat_min), float(settings.lat_max))
            self.lon_min = min(float(settings.lon_min), float(settings.lon_max))
            self.lon_max = max(float(settings.lon_min), float(settings.lon_max))
        else:
            self.lat_min = None
            self.lat_max = None
            self.lon_min = None
            self.lon_max = None

    def evaluate(self, lat: float, lon: float) -> tuple[bool, bool, float]:
        """Evaluate a vessel coordinate against the geofence.

        Returns:
            (is_inside, is_clearly_outside_for_exit, distance_to_home_km)
        """
        dist_km = haversine_km(self.home_lat, self.home_lon, lat, lon)

        if self.mode == "NONE":
            return True, False, dist_km

        if not self.has_home_location:
            # Do not track against the default fallback coordinates when no home location or bbox is set
            return False, True, dist_km

        if (
            self.mode == "BBOX"
            and self.lat_min is not None
            and self.lat_max is not None
            and self.lon_min is not None
            and self.lon_max is not None
        ):
            inside = (self.lat_min <= lat <= self.lat_max) and (
                self.lon_min <= lon <= self.lon_max
            )
            if inside:
                return True, False, dist_km

            # Apply hysteresis margin around bounding box before forcing an exit flush
            lat_margin = (self.lat_max - self.lat_min) * (self.hysteresis - 1.0) * 0.5
            lon_margin = (self.lon_max - self.lon_min) * (self.hysteresis - 1.0) * 0.5
            clearly_outside = not (
                (self.lat_min - lat_margin) <= lat <= (self.lat_max + lat_margin)
                and (self.lon_min - lon_margin) <= lon <= (self.lon_max + lon_margin)
            )
            return False, clearly_outside, dist_km

        # Default: RADIUS mode
        inside = dist_km <= self.radius_km
        clearly_outside = dist_km > (self.radius_km * self.hysteresis)
        return inside, clearly_outside, dist_km

    def get_bbox(self) -> list[float]:
        """Return [lat_min, lon_min, lat_max, lon_max] for the active geofence."""
        if (
            self.mode == "BBOX"
            and self.lat_min is not None
            and self.lat_max is not None
            and self.lon_min is not None
            and self.lon_max is not None
        ):
            return [
                round(self.lat_min, 5),
                round(self.lon_min, 5),
                round(self.lat_max, 5),
                round(self.lon_max, 5),
            ]
        effective_r_km = max(1.0, self.radius_km)
        d_lat = effective_r_km / 111.32
        cos_lat = max(0.1, math.cos(math.radians(self.home_lat)))
        d_lon = effective_r_km / (111.32 * cos_lat)
        return [
            round(self.home_lat - d_lat, 5),
            round(self.home_lon - d_lon, 5),
            round(self.home_lat + d_lat, 5),
            round(self.home_lon + d_lon, 5),
        ]

    def describe(self) -> dict[str, Any]:
        """Return a structured summary of the geofence configuration."""
        bbox = self.get_bbox()
        if self.mode == "BBOX":
            return {
                "mode": "BBOX",
                "has_home_location": self.has_home_location,
                "label": f"Bounding Box ({self.lat_min:.3f}, {self.lon_min:.3f} to {self.lat_max:.3f}, {self.lon_max:.3f})",
                "home_address": self.home_address,
                "home_lat": round(self.home_lat, 5),
                "home_lon": round(self.home_lon, 5),
                "lat_min": self.lat_min,
                "lat_max": self.lat_max,
                "lon_min": self.lon_min,
                "lon_max": self.lon_max,
                "bbox": bbox,
            }
        if self.mode == "NONE":
            return {
                "mode": "NONE",
                "has_home_location": self.has_home_location,
                "label": "Unfiltered (All Local Antenna Hits)",
                "home_address": self.home_address,
                "home_lat": round(self.home_lat, 5),
                "home_lon": round(self.home_lon, 5),
                "radius_km": self.radius_km,
                "bbox": bbox,
            }
        return {
            "mode": "RADIUS",
            "has_home_location": self.has_home_location,
            "label": f"{self.radius_km:.1f} km radius around ({self.home_lat:.4f}, {self.home_lon:.4f})",
            "home_address": self.home_address,
            "home_lat": round(self.home_lat, 5),
            "home_lon": round(self.home_lon, 5),
            "radius_km": self.radius_km,
            "bbox": bbox,
        }

    def sample_point(self, inside: bool = True) -> tuple[float, float]:
        """Generate a random (lat, lon) coordinate inside or clearly outside the active geofence."""
        import random

        if (
            self.mode == "BBOX"
            and self.lat_min is not None
            and self.lat_max is not None
            and self.lon_min is not None
            and self.lon_max is not None
        ):
            lat_span = max(0.002, self.lat_max - self.lat_min)
            lon_span = max(0.002, self.lon_max - self.lon_min)
            if inside:
                lat = self.lat_min + lat_span * random.uniform(0.15, 0.85)
                lon = self.lon_min + lon_span * random.uniform(0.15, 0.85)
                return round(lat, 6), round(lon, 6)
            # Outside bounding box (shifted beyond hysteresis margin)
            lat = self.lat_max + lat_span * random.uniform(0.25, 0.60)
            lon = self.lon_max + lon_span * random.uniform(0.25, 0.60)
            return round(lat, 6), round(lon, 6)

        # RADIUS or NONE mode
        effective_r_km = max(1.0, self.radius_km)
        if inside:
            dist_km = effective_r_km * random.uniform(0.08, 0.75)
        else:
            dist_km = effective_r_km * random.uniform(1.25, 1.75)

        angle = random.uniform(0.0, 2.0 * math.pi)
        d_lat = (dist_km * math.cos(angle)) / 111.32
        cos_lat = max(0.1, math.cos(math.radians(self.home_lat)))
        d_lon = (dist_km * math.sin(angle)) / (111.32 * cos_lat)
        return round(self.home_lat + d_lat, 6), round(self.home_lon + d_lon, 6)

