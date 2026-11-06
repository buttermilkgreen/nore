"""AIS constants, vessel type lookup, and topic/watchlist helpers shared with HA ais_ship_tracker."""
from __future__ import annotations

from typing import Any, Final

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
    9: "Reserved for HSC",
    10: "Reserved for WIG",
    11: "Power-driven vessel towing astern (regional use)",
    12: "Power-driven vessel pushing ahead or towing alongside (regional use)",
    13: "Reserved for future use",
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
    9: "mdi:ferry",
    10: "mdi:ferry",
    11: "mdi:ferry",
    12: "mdi:ferry",
    14: "mdi:lifebuoy",
}


# --- ITU Maritime Identification Digits (MID) to Country / Flag Mapping ---
MID_MAP: Final[dict[int, tuple[str, str, str]]] = {
    # Europe (2xx)
    201: ("Albania", "🇦🇱", "AL"),
    202: ("Andorra", "🇦🇩", "AD"),
    203: ("Austria", "🇦🇹", "AT"),
    204: ("Portugal", "🇵🇹", "PT"),
    205: ("Belgium", "🇧🇪", "BE"),
    206: ("Belarus", "🇧🇾", "BY"),
    207: ("Bulgaria", "🇧🇬", "BG"),
    208: ("Vatican City", "🇻🇦", "VA"),
    209: ("Cyprus", "🇨🇾", "CY"),
    210: ("Cyprus", "🇨🇾", "CY"),
    211: ("Germany", "🇩🇪", "DE"),
    212: ("Cyprus", "🇨🇾", "CY"),
    213: ("Georgia", "🇬🇪", "GE"),
    214: ("Moldova", "🇲🇩", "MD"),
    215: ("Malta", "🇲🇹", "MT"),
    216: ("Armenia", "🇦🇲", "AM"),
    218: ("Germany", "🇩🇪", "DE"),
    219: ("Denmark", "🇩🇰", "DK"),
    220: ("Denmark", "🇩🇰", "DK"),
    224: ("Spain", "🇪🇸", "ES"),
    225: ("Spain", "🇪🇸", "ES"),
    226: ("France", "🇫🇷", "FR"),
    227: ("France", "🇫🇷", "FR"),
    228: ("France", "🇫🇷", "FR"),
    230: ("Finland", "🇫🇮", "FI"),
    231: ("Faroe Islands", "🇫🇴", "FO"),
    232: ("United Kingdom", "🇬🇧", "GB"),
    233: ("United Kingdom", "🇬🇧", "GB"),
    234: ("United Kingdom", "🇬🇧", "GB"),
    235: ("United Kingdom", "🇬🇧", "GB"),
    236: ("Gibraltar", "🇬🇮", "GI"),
    237: ("Greece", "🇬🇷", "GR"),
    238: ("Greece", "🇬🇷", "GR"),
    239: ("Greece", "🇬🇷", "GR"),
    240: ("Greece", "🇬🇷", "GR"),
    241: ("Greece", "🇬🇷", "GR"),
    242: ("Morocco", "🇲🇦", "MA"),
    243: ("Hungary", "🇭🇺", "HU"),
    244: ("Netherlands", "🇳🇱", "NL"),
    245: ("Netherlands", "🇳🇱", "NL"),
    246: ("Netherlands", "🇳🇱", "NL"),
    247: ("Italy", "🇮🇹", "IT"),
    248: ("Malta", "🇲🇹", "MT"),
    249: ("Malta", "🇲🇹", "MT"),
    250: ("Ireland", "🇮🇪", "IE"),
    251: ("Iceland", "🇮🇸", "IS"),
    252: ("Liechtenstein", "🇱🇮", "LI"),
    253: ("Luxembourg", "🇱🇺", "LU"),
    254: ("Monaco", "🇲🇨", "MC"),
    255: ("Portugal", "🇵🇹", "PT"),
    256: ("Malta", "🇲🇹", "MT"),
    257: ("Norway", "🇳🇴", "NO"),
    258: ("Norway", "🇳🇴", "NO"),
    259: ("Norway", "🇳🇴", "NO"),
    261: ("Poland", "🇵🇱", "PL"),
    262: ("Montenegro", "🇲🇪", "ME"),
    263: ("Portugal", "🇵🇹", "PT"),
    264: ("Romania", "🇷🇴", "RO"),
    265: ("Sweden", "🇸🇪", "SE"),
    266: ("Sweden", "🇸🇪", "SE"),
    267: ("Slovakia", "🇸🇰", "SK"),
    268: ("San Marino", "🇸🇲", "SM"),
    269: ("Switzerland", "🇨🇭", "CH"),
    270: ("Czech Republic", "🇨🇿", "CZ"),
    271: ("Turkey", "🇹🇷", "TR"),
    272: ("Ukraine", "🇺🇦", "UA"),
    273: ("Russia", "🇷🇺", "RU"),
    274: ("North Macedonia", "🇲🇰", "MK"),
    275: ("Latvia", "🇱🇻", "LV"),
    276: ("Estonia", "🇪🇪", "EE"),
    277: ("Lithuania", "🇱🇹", "LT"),
    278: ("Slovenia", "🇸🇮", "SI"),
    279: ("Serbia", "🇷🇸", "RS"),
    # North America & Caribbean (3xx)
    301: ("Anguilla", "🇦🇮", "AI"),
    303: ("United States", "🇺🇸", "US"),
    304: ("Antigua and Barbuda", "🇦🇬", "AG"),
    305: ("Antigua and Barbuda", "🇦🇬", "AG"),
    306: ("Curaçao", "🇨🇼", "CW"),
    307: ("Aruba", "🇦🇼", "AW"),
    308: ("Bahamas", "🇧🇸", "BS"),
    309: ("Bahamas", "🇧🇸", "BS"),
    311: ("Bahamas", "🇧🇸", "BS"),
    312: ("Belize", "🇧🇿", "BZ"),
    314: ("Barbados", "🇧🇧", "BB"),
    316: ("Canada", "🇨🇦", "CA"),
    319: ("Cayman Islands", "🇰🇾", "KY"),
    321: ("Costa Rica", "🇨🇷", "CR"),
    323: ("Cuba", "🇨🇺", "CU"),
    325: ("Dominica", "🇩🇲", "DM"),
    327: ("Dominican Republic", "🇩🇴", "DO"),
    329: ("Guadeloupe", "🇬🇵", "GP"),
    330: ("Grenada", "🇬🇩", "GD"),
    331: ("Greenland", "🇬🇱", "GL"),
    332: ("Guatemala", "🇬🇹", "GT"),
    334: ("Honduras", "🇭🇳", "HN"),
    336: ("Haiti", "🇭🇹", "HT"),
    338: ("United States", "🇺🇸", "US"),
    339: ("Jamaica", "🇯🇲", "JM"),
    341: ("Saint Kitts and Nevis", "🇰🇳", "KN"),
    343: ("Saint Lucia", "🇱🇨", "LC"),
    345: ("Mexico", "🇲🇽", "MX"),
    347: ("Martinique", "🇲🇶", "MQ"),
    348: ("Montserrat", "🇲🇸", "MS"),
    350: ("Nicaragua", "🇳🇮", "NI"),
    351: ("Panama", "🇵🇦", "PA"),
    352: ("Panama", "🇵🇦", "PA"),
    353: ("Panama", "🇵🇦", "PA"),
    354: ("Panama", "🇵🇦", "PA"),
    355: ("Panama", "🇵🇦", "PA"),
    356: ("Panama", "🇵🇦", "PA"),
    357: ("Panama", "🇵🇦", "PA"),
    358: ("Puerto Rico", "🇵🇷", "PR"),
    359: ("El Salvador", "🇸🇻", "SV"),
    361: ("Saint Pierre and Miquelon", "🇵🇲", "PM"),
    362: ("Trinidad and Tobago", "🇹🇹", "TT"),
    364: ("Turks and Caicos Islands", "🇹🇨", "TC"),
    366: ("United States", "🇺🇸", "US"),
    367: ("United States", "🇺🇸", "US"),
    368: ("United States", "🇺🇸", "US"),
    369: ("United States", "🇺🇸", "US"),
    370: ("Panama", "🇵🇦", "PA"),
    371: ("Panama", "🇵🇦", "PA"),
    372: ("Panama", "🇵🇦", "PA"),
    373: ("Panama", "🇵🇦", "PA"),
    374: ("Panama", "🇵🇦", "PA"),
    375: ("Saint Vincent and the Grenadines", "🇻🇨", "VC"),
    376: ("Saint Vincent and the Grenadines", "🇻🇨", "VC"),
    377: ("Saint Vincent and the Grenadines", "🇻🇨", "VC"),
    378: ("British Virgin Islands", "🇻🇬", "VG"),
    379: ("United States Virgin Islands", "🇻🇮", "VI"),
    # Asia (4xx)
    401: ("Afghanistan", "🇦🇫", "AF"),
    403: ("Saudi Arabia", "🇸🇦", "SA"),
    405: ("Bangladesh", "🇧🇩", "BD"),
    408: ("Bahrain", "🇧🇭", "BH"),
    412: ("China", "🇨🇳", "CN"),
    413: ("China", "🇨🇳", "CN"),
    414: ("China", "🇨🇳", "CN"),
    416: ("Taiwan", "🇹🇼", "TW"),
    417: ("Sri Lanka", "🇱🇰", "LK"),
    419: ("India", "🇮🇳", "IN"),
    422: ("Iran", "🇮🇷", "IR"),
    423: ("Azerbaijan", "🇦🇿", "AZ"),
    425: ("Iraq", "🇮🇶", "IQ"),
    428: ("Israel", "🇮🇱", "IL"),
    431: ("Japan", "🇯🇵", "JP"),
    432: ("Japan", "🇯🇵", "JP"),
    434: ("Turkmenistan", "🇹🇲", "TM"),
    436: ("Kazakhstan", "🇰🇿", "KZ"),
    437: ("Uzbekistan", "🇺🇿", "UZ"),
    438: ("Jordan", "🇯🇴", "JO"),
    440: ("South Korea", "🇰🇷", "KR"),
    441: ("South Korea", "🇰🇷", "KR"),
    443: ("Palestine", "🇵🇸", "PS"),
    445: ("North Korea", "🇰🇵", "KP"),
    447: ("Kuwait", "🇰🇼", "KW"),
    450: ("Lebanon", "🇱🇧", "LB"),
    451: ("Kyrgyzstan", "🇰🇬", "KG"),
    453: ("Macao", "🇲🇴", "MO"),
    455: ("Maldives", "🇲🇻", "MV"),
    457: ("Mongolia", "🇲🇳", "MN"),
    459: ("Nepal", "🇳🇵", "NP"),
    461: ("Oman", "🇴🇲", "OM"),
    463: ("Pakistan", "🇵🇰", "PK"),
    466: ("Qatar", "🇶🇦", "QA"),
    468: ("Syria", "🇸🇾", "SY"),
    470: ("United Arab Emirates", "🇦🇪", "AE"),
    471: ("Saudi Arabia", "🇸🇦", "SA"),
    472: ("Tajikistan", "🇹🇯", "TJ"),
    473: ("Yemen", "🇾🇪", "YE"),
    475: ("Yemen", "🇾🇪", "YE"),
    477: ("Hong Kong", "🇭🇰", "HK"),
    # Oceania & Pacific (5xx)
    501: ("Adelie Land", "🇫🇷", "TF"),
    503: ("Australia", "🇦🇺", "AU"),
    506: ("Myanmar", "🇲🇲", "MM"),
    508: ("Brunei", "🇧🇳", "BN"),
    510: ("Micronesia", "🇫🇲", "FM"),
    511: ("Palau", "🇵🇼", "PW"),
    512: ("New Zealand", "🇳🇿", "NZ"),
    514: ("Cambodia", "🇰🇭", "KH"),
    515: ("Cambodia", "🇰🇭", "KH"),
    516: ("Christmas Island", "🇨🇽", "CX"),
    518: ("Cook Islands", "🇨🇰", "CK"),
    520: ("Fiji", "🇫🇯", "FJ"),
    523: ("Cocos Islands", "🇨🇨", "CC"),
    525: ("Indonesia", "🇮🇩", "ID"),
    529: ("Kiribati", "🇰🇮", "KI"),
    531: ("Laos", "🇱🇦", "LA"),
    533: ("Malaysia", "🇲🇾", "MY"),
    536: ("Northern Mariana Islands", "🇲🇵", "MP"),
    538: ("Marshall Islands", "🇲🇭", "MH"),
    540: ("New Caledonia", "🇳🇨", "NC"),
    542: ("Niue", "🇳🇺", "NU"),
    544: ("Nauru", "🇳🇷", "NR"),
    546: ("French Polynesia", "🇵🇫", "PF"),
    548: ("Philippines", "🇵🇭", "PH"),
    553: ("Papua New Guinea", "🇵🇬", "PG"),
    555: ("Pitcairn Island", "🇵🇳", "PN"),
    557: ("Solomon Islands", "🇸🇧", "SB"),
    559: ("American Samoa", "🇦🇸", "AS"),
    561: ("Samoa", "🇼🇸", "WS"),
    563: ("Singapore", "🇸🇬", "SG"),
    564: ("Singapore", "🇸🇬", "SG"),
    565: ("Singapore", "🇸🇬", "SG"),
    566: ("Singapore", "🇸🇬", "SG"),
    567: ("Thailand", "🇹🇭", "TH"),
    570: ("Tonga", "🇹🇴", "TO"),
    572: ("Tuvalu", "🇹🇻", "TV"),
    574: ("Vietnam", "🇻🇳", "VN"),
    576: ("Vanuatu", "🇻🇺", "VU"),
    577: ("Vanuatu", "🇻🇺", "VU"),
    578: ("Wallis and Futuna", "🇼🇫", "WF"),
    # Africa (6xx)
    601: ("South Africa", "🇿🇦", "ZA"),
    603: ("Angola", "🇦🇴", "AO"),
    605: ("Algeria", "🇩🇿", "DZ"),
    607: ("Saint Paul and Amsterdam Islands", "🇫🇷", "TF"),
    608: ("Ascension Island", "🇦🇨", "AC"),
    609: ("Burundi", "🇧🇮", "BI"),
    610: ("Benin", "🇧🇯", "BJ"),
    611: ("Botswana", "🇧🇼", "BW"),
    612: ("Central African Republic", "🇨🇫", "CF"),
    613: ("Cameroon", "🇨🇲", "CM"),
    615: ("Congo", "🇨🇬", "CG"),
    616: ("Comoros", "🇰🇲", "KM"),
    617: ("Cape Verde", "🇨🇻", "CV"),
    618: ("Crozet Archipelago", "🇫🇷", "TF"),
    619: ("Ivory Coast", "🇨🇮", "CI"),
    620: ("Comoros", "🇰🇲", "KM"),
    621: ("Djibouti", "🇩🇯", "DJ"),
    622: ("Egypt", "🇪🇬", "EG"),
    624: ("Ethiopia", "🇪🇹", "ET"),
    625: ("Eritrea", "🇪🇷", "ER"),
    626: ("Gabon", "🇬🇦", "GA"),
    627: ("Ghana", "🇬🇭", "GH"),
    629: ("Gambia", "🇬🇲", "GM"),
    630: ("Guinea-Bissau", "🇬🇼", "GW"),
    631: ("Equatorial Guinea", "🇬🇶", "GQ"),
    632: ("Guinea", "🇬🇳", "GN"),
    633: ("Burkina Faso", "🇧🇫", "BF"),
    634: ("Kenya", "🇰🇪", "KE"),
    635: ("Kerguelen Islands", "🇫🇷", "TF"),
    636: ("Liberia", "🇱🇷", "LR"),
    637: ("Liberia", "🇱🇷", "LR"),
    638: ("South Sudan", "🇸🇸", "SS"),
    642: ("Libya", "🇱🇾", "LY"),
    644: ("Lesotho", "🇱🇸", "LS"),
    645: ("Mauritius", "🇲🇺", "MU"),
    647: ("Madagascar", "🇲🇬", "MG"),
    649: ("Mali", "🇲🇱", "ML"),
    650: ("Mozambique", "🇲🇿", "MZ"),
    654: ("Mauritania", "🇲🇷", "MR"),
    655: ("Malawi", "🇲🇼", "MW"),
    656: ("Niger", "🇳🇪", "NE"),
    657: ("Nigeria", "🇳🇬", "NG"),
    659: ("Namibia", "🇳🇦", "NA"),
    660: ("Reunion", "🇫🇷", "RE"),
    661: ("Rwanda", "🇷🇼", "RW"),
    662: ("Sao Tome and Principe", "🇸🇹", "ST"),
    663: ("Senegal", "🇸🇳", "SN"),
    664: ("Seychelles", "🇸🇨", "SC"),
    665: ("Saint Helena", "🇸🇭", "SH"),
    666: ("Somalia", "🇸🇴", "SO"),
    667: ("Sierra Leone", "🇸🇱", "SL"),
    668: ("Eswatini", "🇸🇿", "SZ"),
    669: ("Sudan", "🇸🇩", "SD"),
    670: ("Chad", "🇹🇩", "TD"),
    671: ("Togo", "🇹🇬", "TG"),
    672: ("Tunisia", "🇹🇳", "TN"),
    674: ("Tanzania", "🇹🇿", "TZ"),
    675: ("Uganda", "🇺🇬", "UG"),
    676: ("DR Congo", "🇨🇩", "CD"),
    677: ("Zambia", "🇿🇲", "ZM"),
    678: ("Zimbabwe", "🇿🇼", "ZW"),
    # South America (7xx)
    701: ("Argentina", "🇦🇷", "AR"),
    710: ("Brazil", "🇧🇷", "BR"),
    720: ("Bolivia", "🇧🇴", "BO"),
    725: ("Chile", "🇨🇱", "CL"),
    730: ("Colombia", "🇨🇴", "CO"),
    735: ("Ecuador", "🇪🇨", "EC"),
    740: ("Falkland Islands", "🇫🇰", "FK"),
    745: ("Guyana", "🇬🇾", "GY"),
    750: ("Paraguay", "🇵🇾", "PY"),
    755: ("Peru", "🇵🇪", "PE"),
    760: ("Suriname", "🇸🇷", "SR"),
    765: ("Trinidad and Tobago", "🇹🇹", "TT"),
    770: ("Uruguay", "🇺🇾", "UY"),
    775: ("Venezuela", "🇻🇪", "VE"),
}


def get_flag_for_mmsi(mmsi: int | str | None) -> dict[str, str]:
    """Look up the flag state/country and emoji from an MMSI or 3-digit MID."""
    if mmsi is None:
        return {"country": "Unknown", "flag": "🏳️", "iso": ""}
    s = str(mmsi).strip()
    if not s.isdigit():
        return {"country": "Unknown", "flag": "🏳️", "iso": ""}
    if len(s) == 3:
        mid_str = s
    elif len(s) == 9:
        mid_str = s[1:4] if s.startswith("0") else s[:3]
    else:
        mid_str = s[:3]

    try:
        mid = int(mid_str)
    except ValueError:
        return {"country": "Unknown", "flag": "🏳️", "iso": ""}

    entry = MID_MAP.get(mid)
    if entry:
        return {"country": entry[0], "flag": entry[1], "iso": entry[2]}
    return {"country": "Unknown", "flag": "🏳️", "iso": ""}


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
