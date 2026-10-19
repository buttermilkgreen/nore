"""AIS constants, vessel type lookup, and topic/watchlist helpers shared with HA ais_ship_tracker."""
from __future__ import annotations

from typing import Final

DEFAULT_MQTT_TOPICS: Final[list[str]] = ["ais/#", "aiscatcher/#"]
DEFAULT_MQTT_TOPIC_STR: Final[str] = "ais/#, aiscatcher/#"

# --- AIS Navigational Status Mapping ---
NAV_STATUS_MAP: Final[dict[int, str]] = {
    0: "Under way using engine",
    1: "At anchor",
    2: "Not under command",
    3: "Restricted manoeuvrability",
    4: "Constrained by her draught",
    5: "Moored",
    6: "Aground",
    7: "Engaged in fishing",
    8: "Under way sailing",
    14: "AIS-SART active",
    15: "Not defined",
}

# --- AIS Navigational Status to MDI Icon Mapping (for HA compatibility) ---
ICON_MAP: Final[dict[int, str]] = {
    0: "mdi:ferry",
    1: "mdi:anchor",
    2: "mdi:lifebuoy",
    3: "mdi:lifebuoy",
    4: "mdi:lifebuoy",
    5: "mdi:pier",
    6: "mdi:lifebuoy",
    7: "mdi:fish",
    8: "mdi:sail-boat",
    14: "mdi:lifebuoy",
}


def get_vessel_type_string(type_int: int | None) -> str | None:
    """Convert an AIS integer ship type code into a human-readable string."""
    if not isinstance(type_int, int) or isinstance(type_int, bool):
        return None
    if 20 <= type_int <= 29:
        return "Wing in ground (WIG)"
    if type_int == 30:
        return "Fishing"
    if type_int in (31, 32):
        return "Towing"
    if type_int == 33:
        return "Dredging"
    if type_int == 34:
        return "Diving Ops"
    if type_int == 35:
        return "Military Ops"
    if type_int == 36:
        return "Sailing"
    if type_int == 37:
        return "Pleasure Craft"
    if 40 <= type_int <= 49:
        return "High-Speed Craft"
    if type_int == 50:
        return "Pilot Vessel"
    if type_int == 51:
        return "Search and Rescue"
    if type_int == 52:
        return "Tug"
    if type_int == 53:
        return "Port Tender"
    if type_int == 54:
        return "Anti-pollution Equipment"
    if type_int == 55:
        return "Law Enforcement"
    if 60 <= type_int <= 69:
        return "Passenger Ship"
    if 70 <= type_int <= 79:
        return "Cargo Ship"
    if 80 <= type_int <= 89:
        return "Tanker"
    if 90 <= type_int <= 99:
        return "Other"
    return None


def normalize_vessel_type(vessel_type: Any) -> str | None:
    """Normalize and shorten vessel type descriptions into clean, standard labels.

    Converts verbose AIS-catcher strings such as 'Cargo ships - No additional information' or
    'Tanker(s) - all ships of this type' to 'Cargo Ship', 'Tanker', 'Passenger Ship', etc.
    """
    if vessel_type is None:
        return None

    if isinstance(vessel_type, int) and not isinstance(vessel_type, bool):
        return get_vessel_type_string(vessel_type)

    if isinstance(vessel_type, dict):
        raw_val = (
            vessel_type.get("text")
            or vessel_type.get("name")
            or vessel_type.get("code")
        )
        return normalize_vessel_type(raw_val)

    s = str(vessel_type).strip()
    if not s or s.lower() in ("unknown", "none", "null"):
        return None

    if s.isdigit():
        return get_vessel_type_string(int(s)) or s

    lower = s.lower()

    # Match standard vessel categories
    if lower.startswith("cargo"):
        return "Cargo Ship"
    if lower.startswith("tanker"):
        return "Tanker"
    if lower.startswith("passenger"):
        return "Passenger Ship"
    if (
        "high speed craft" in lower
        or "high-speed craft" in lower
        or lower.startswith("hsc")
    ):
        return "High-Speed Craft"
    if lower.startswith("fishing"):
        return "Fishing"
    if lower.startswith("sailing"):
        return "Sailing"
    if lower.startswith("pleasure"):
        return "Pleasure Craft"
    if lower.startswith("tug"):
        return "Tug"
    if lower.startswith("towing"):
        return "Towing"
    if lower.startswith("pilot"):
        return "Pilot Vessel"
    if "search and rescue" in lower or lower.startswith("sar"):
        return "Search and Rescue"
    if lower.startswith("law enforcement"):
        return "Law Enforcement"
    if lower.startswith("military"):
        return "Military Ops"
    if lower.startswith("dredging"):
        return "Dredging"
    if lower.startswith("diving"):
        return "Diving Ops"
    if lower.startswith("port tender"):
        return "Port Tender"
    if lower.startswith("anti-pollution"):
        return "Anti-pollution Equipment"
    if "wing in ground" in lower or lower.startswith("wig"):
        return "Wing in ground (WIG)"
    if lower.startswith("other"):
        return "Other"

    # If it has a separator (e.g. ' - ', ' -- ', ' / ', ' ('), strip off descriptive suffix
    for sep in (" - ", " -- ", " / ", " ("):
        if sep in s:
            part = s.split(sep)[0].strip()
            if part:
                return part

    return s



def parse_watchlist_mmsis(raw_watchlist: str | None) -> tuple[list[str], list[str]]:
    """Sanitize and validate a comma-separated string of 9-digit MMSI numbers.

    Returns a tuple of (valid_mmsis, invalid_items).
    """
    valid: list[str] = []
    invalid: list[str] = []
    if not raw_watchlist:
        return valid, invalid

    for item in str(raw_watchlist).split(","):
        if not item.strip():
            continue
        cleaned = "".join(item.split())
        numeric_only = "".join(c for c in cleaned if c.isdigit())
        if len(numeric_only) == 9:
            if numeric_only not in valid:
                valid.append(numeric_only)
        else:
            invalid.append(item.strip())

    return valid, invalid


def parse_mqtt_topics(raw_topic: str | None) -> list[str]:
    """Parse a custom MQTT topic string (comma-separated or single) into a list of topics."""
    if not raw_topic or not str(raw_topic).strip():
        return list(DEFAULT_MQTT_TOPICS)
    topics = [t.strip() for t in str(raw_topic).split(",") if t.strip()]
    return topics if topics else list(DEFAULT_MQTT_TOPICS)
