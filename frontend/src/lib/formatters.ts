export function formatVesselType(typeStr?: string | null): string {
  if (!typeStr) return "Unknown";
  const s = String(typeStr).trim();
  const lower = s.toLowerCase();
  if (lower.startsWith("cargo")) return "Cargo Ship";
  if (lower.startsWith("tanker")) return "Tanker";
  if (lower.startsWith("passenger")) return "Passenger Ship";
  if (
    lower.includes("high speed craft") ||
    lower.includes("high-speed craft") ||
    lower.startsWith("hsc")
  )
    return "High-Speed Craft";
  if (lower.startsWith("fishing")) return "Fishing";
  if (lower.startsWith("sailing")) return "Sailing";
  if (lower.startsWith("pleasure")) return "Pleasure Craft";
  if (lower.startsWith("tug")) return "Tug";
  if (lower.startsWith("towing")) return "Towing";
  if (lower.startsWith("pilot")) return "Pilot Vessel";
  if (lower.includes("search and rescue") || lower.startsWith("sar"))
    return "Search and Rescue";
  if (lower.startsWith("law enforcement")) return "Law Enforcement";
  if (lower.startsWith("military")) return "Military Ops";
  if (lower.startsWith("dredging")) return "Dredging";
  if (lower.startsWith("diving")) return "Diving Ops";
  if (lower.startsWith("port tender")) return "Port Tender";
  if (lower.startsWith("anti-pollution")) return "Anti-pollution Equipment";
  if (lower.includes("wing in ground") || lower.startsWith("wig"))
    return "Wing in ground (WIG)";
  if (lower.startsWith("other")) return "Other";
  if (s.includes(" - ")) return s.split(" - ")[0].trim();
  return s;
}

let _watchlistMmsis = new Set<number>();

export function setWatchlistMmsis(
  mmsis: Array<number | string> | null | undefined
): void {
  const next = new Set<number>();
  for (const m of mmsis || []) {
    const num = Number(m);
    if (Number.isFinite(num) && num > 0) {
      next.add(num);
    }
  }
  _watchlistMmsis = next;
}

export function isWatchlistedMmsi(mmsi?: number | string | null): boolean {
  if (mmsi === null || mmsi === undefined || mmsi === "") return false;
  const num = Number(mmsi);
  return Number.isFinite(num) && _watchlistMmsis.has(num);
}

export function formatVesselName(
  name?: string | null,
  mmsi?: number | string | null
): string {
  const base = name
    ? String(name)
        .replace(/^[@\s\u00A0\u200B]+|[@\s\u00A0\u200B]+$/g, "")
        .trim() || "Unknown Vessel"
    : "Unknown Vessel";
  return isWatchlistedMmsi(mmsi) ? `${base} ⭐` : base;
}

export function formatNavStatus(status?: string | null): string {
  if (!status) return "Under Way";
  const s = String(status).trim();
  const lower = s.toLowerCase();

  if (
    lower === "under way" ||
    lower === "under way using engine" ||
    lower === "under way by engine"
  ) {
    return "Under Way";
  }
  if (lower === "under way sailing") {
    return "Sailing";
  }
  if (lower === "engaged in fishing") {
    return "Fishing";
  }
  if (
    lower.startsWith("restricted manoeuvr") ||
    lower.startsWith("restricted maneuver")
  ) {
    return "Restricted";
  }
  if (lower.startsWith("constrained by")) {
    return "Constrained";
  }
  if (lower.includes("towing astern")) {
    return "Towing Astern";
  }
  if (lower.includes("pushing ahead") || lower.includes("towing alongside")) {
    return "Pushing / Towing";
  }
  if (lower.startsWith("power-driven vessel")) {
    return "Power-Driven";
  }
  if (lower.includes("not under command")) {
    return "No Command";
  }
  if (lower.startsWith("reserved")) {
    return "Reserved";
  }
  if (lower.includes("ais-sart")) {
    return "AIS-SART";
  }
  if (lower === "not defined" || lower === "undefined") {
    return "Under Way";
  }
  if (lower.includes("(regional use)")) {
    return s.replace(/\s*\(regional use\)/gi, "").trim();
  }
  return s;
}

/**
 * Determine whether a vessel is physically moored based on measured SOG.
 * Falls back to AIS navigational status only when SOG is unavailable.
 */
export function isVesselCurrentlyMoored(
  sog: number | null | undefined,
  navStatusString?: string | null,
  mooredThresholdKnots = 0.5
): boolean {
  if (sog !== null && sog !== undefined) {
    return sog < mooredThresholdKnots;
  }
  return navStatusString?.trim().toLowerCase() === "moored";
}

/**
 * Return true when a vessel is moving at or above the moored speed threshold
 * while its AIS navigational status still reports "Moored".
 */
export function hasMooredStatusMismatch(
  sog: number | null | undefined,
  navStatusString?: string | null,
  mooredThresholdKnots = 0.5
): boolean {
  return (
    sog !== null &&
    sog !== undefined &&
    sog >= mooredThresholdKnots &&
    navStatusString?.trim().toLowerCase() === "moored"
  );
}

let activeTimezone = "Europe/London";

export function setActiveTimezone(tz?: string | null): void {
  if (tz && typeof tz === "string" && tz.trim()) {
    activeTimezone = tz.trim();
  }
}

export function getActiveTimezone(): string {
  return activeTimezone;
}

export function formatDuration(seconds?: number | null): string {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (s < 60) return `${s}s`;
  const mins = Math.floor(s / 60);
  const remSec = s % 60;
  if (mins < 60) return `${mins}m ${remSec}s`;
  const hrs = Math.floor(mins / 60);
  const remMin = mins % 60;
  return `${hrs}h ${remMin}m`;
}

export function formatShortTime(isoStr?: string | null, timeZone?: string): string {
  if (!isoStr) return "—";
  const tz = timeZone || activeTimezone;
  try {
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) {
      const clean = String(isoStr).replace("T", " ").replace("Z", "");
      const match = clean.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}(?::\d{2})?)/);
      if (match) {
        return `${match[2]} ${match[1]}`;
      }
      return clean.slice(0, 19);
    }
    const formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
    const parts = formatter.formatToParts(d);
    const get = (type: string) => parts.find((p) => p.type === type)?.value || "";
    return `${get("hour")}:${get("minute")}:${get("second")} ${get("year")}-${get("month")}-${get("day")}`;
  } catch {
    const clean = String(isoStr).replace("T", " ").replace("Z", "");
    const match = clean.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}(?::\d{2})?)/);
    if (match) {
      return `${match[2]} ${match[1]}`;
    }
    return clean.slice(0, 19);
  }
}

export function formatClock(isoStr?: string | null, timeZone?: string): string {
  if (!isoStr) return "--:--";
  const tz = timeZone || activeTimezone;
  try {
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) {
      const clean = String(isoStr).replace("T", " ").replace("Z", "");
      const match = clean.match(/(\d{2}:\d{2})/);
      return match ? match[1] : "--:--";
    }
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(d);
  } catch {
    return "--:--";
  }
}

export function formatShortDate(isoStr?: string | null, timeZone?: string): string {
  if (!isoStr) return "—";
  const tz = timeZone || activeTimezone;
  try {
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) {
      const clean = String(isoStr).replace("T", " ").replace("Z", "");
      const match = clean.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (match) {
        return `${match[3]}/${match[2]}/${match[1].slice(-2)}`;
      }
      return "—";
    }
    const formatter = new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      day: "2-digit",
      month: "2-digit",
      year: "2-digit",
    });
    const parts = formatter.formatToParts(d);
    const get = (type: string) => parts.find((p) => p.type === type)?.value || "";
    return `${get("day")}/${get("month")}/${get("year")}`;
  } catch {
    return "—";
  }
}

// Format time without UTC suffix
export const formatClockUtc = formatClock;

export function formatRelativeTime(isoStr?: string | null): string {
  if (!isoStr) return "";
  const t = new Date(isoStr).getTime();
  if (isNaN(t)) return "";
  const diffMs = Date.now() - t;
  if (diffMs < 0) return "Just now";
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs}h ${remMins}m ago` : `${hrs}h ago`;
}

const MID_MAP: Record<number, [string, string, string]> = {
  // Europe (2xx)
  201: ["Albania", "🇦🇱", "AL"],
  202: ["Andorra", "🇦🇩", "AD"],
  203: ["Austria", "🇦🇹", "AT"],
  204: ["Portugal", "🇵🇹", "PT"],
  205: ["Belgium", "🇧🇪", "BE"],
  206: ["Belarus", "🇧🇾", "BY"],
  207: ["Bulgaria", "🇧🇬", "BG"],
  208: ["Vatican City", "🇻🇦", "VA"],
  209: ["Cyprus", "🇨🇾", "CY"],
  210: ["Cyprus", "🇨🇾", "CY"],
  211: ["Germany", "🇩🇪", "DE"],
  212: ["Cyprus", "🇨🇾", "CY"],
  213: ["Georgia", "🇬🇪", "GE"],
  214: ["Moldova", "🇲🇩", "MD"],
  215: ["Malta", "🇲🇹", "MT"],
  216: ["Armenia", "🇦🇲", "AM"],
  218: ["Germany", "🇩🇪", "DE"],
  219: ["Denmark", "🇩🇰", "DK"],
  220: ["Denmark", "🇩🇰", "DK"],
  224: ["Spain", "🇪🇸", "ES"],
  225: ["Spain", "🇪🇸", "ES"],
  226: ["France", "🇫🇷", "FR"],
  227: ["France", "🇫🇷", "FR"],
  228: ["France", "🇫🇷", "FR"],
  230: ["Finland", "🇫🇮", "FI"],
  231: ["Faroe Islands", "🇫🇴", "FO"],
  232: ["United Kingdom", "🇬🇧", "GB"],
  233: ["United Kingdom", "🇬🇧", "GB"],
  234: ["United Kingdom", "🇬🇧", "GB"],
  235: ["United Kingdom", "🇬🇧", "GB"],
  236: ["Gibraltar", "🇬🇮", "GI"],
  237: ["Greece", "🇬🇷", "GR"],
  238: ["Greece", "🇬🇷", "GR"],
  239: ["Greece", "🇬🇷", "GR"],
  240: ["Greece", "🇬🇷", "GR"],
  241: ["Greece", "🇬🇷", "GR"],
  242: ["Morocco", "🇲🇦", "MA"],
  243: ["Hungary", "🇭🇺", "HU"],
  244: ["Netherlands", "🇳🇱", "NL"],
  245: ["Netherlands", "🇳🇱", "NL"],
  246: ["Netherlands", "🇳🇱", "NL"],
  247: ["Italy", "🇮🇹", "IT"],
  248: ["Malta", "🇲🇹", "MT"],
  249: ["Malta", "🇲🇹", "MT"],
  250: ["Ireland", "🇮🇪", "IE"],
  251: ["Iceland", "🇮🇸", "IS"],
  252: ["Liechtenstein", "🇱🇮", "LI"],
  253: ["Luxembourg", "🇱🇺", "LU"],
  254: ["Monaco", "🇲🇨", "MC"],
  255: ["Portugal", "🇵🇹", "PT"],
  256: ["Malta", "🇲🇹", "MT"],
  257: ["Norway", "🇳🇴", "NO"],
  258: ["Norway", "🇳🇴", "NO"],
  259: ["Norway", "🇳🇴", "NO"],
  261: ["Poland", "🇵🇱", "PL"],
  262: ["Montenegro", "🇲🇪", "ME"],
  263: ["Portugal", "🇵🇹", "PT"],
  264: ["Romania", "🇷🇴", "RO"],
  265: ["Sweden", "🇸🇪", "SE"],
  266: ["Sweden", "🇸🇪", "SE"],
  267: ["Slovakia", "🇸🇰", "SK"],
  268: ["San Marino", "🇸🇲", "SM"],
  269: ["Switzerland", "🇨🇭", "CH"],
  270: ["Czech Republic", "🇨🇿", "CZ"],
  271: ["Turkey", "🇹🇷", "TR"],
  272: ["Ukraine", "🇺🇦", "UA"],
  273: ["Russia", "🇷🇺", "RU"],
  274: ["North Macedonia", "🇲🇰", "MK"],
  275: ["Latvia", "🇱🇻", "LV"],
  276: ["Estonia", "🇪🇪", "EE"],
  277: ["Lithuania", "🇱🇹", "LT"],
  278: ["Slovenia", "🇸🇮", "SI"],
  279: ["Serbia", "🇷🇸", "RS"],
  // North America & Caribbean (3xx)
  301: ["Anguilla", "🇦🇮", "AI"],
  303: ["United States", "🇺🇸", "US"],
  304: ["Antigua and Barbuda", "🇦🇬", "AG"],
  305: ["Antigua and Barbuda", "🇦🇬", "AG"],
  306: ["Curaçao", "🇨🇼", "CW"],
  307: ["Aruba", "🇦🇼", "AW"],
  308: ["Bahamas", "🇧🇸", "BS"],
  309: ["Bahamas", "🇧🇸", "BS"],
  311: ["Bahamas", "🇧🇸", "BS"],
  312: ["Belize", "🇧🇿", "BZ"],
  314: ["Barbados", "🇧🇧", "BB"],
  316: ["Canada", "🇨🇦", "CA"],
  319: ["Cayman Islands", "🇰🇾", "KY"],
  321: ["Costa Rica", "🇨🇷", "CR"],
  323: ["Cuba", "🇨🇺", "CU"],
  325: ["Dominica", "🇩🇲", "DM"],
  327: ["Dominican Republic", "🇩🇴", "DO"],
  329: ["Guadeloupe", "🇬🇵", "GP"],
  330: ["Grenada", "🇬🇩", "GD"],
  331: ["Greenland", "🇬🇱", "GL"],
  332: ["Guatemala", "🇬🇹", "GT"],
  334: ["Honduras", "🇭🇳", "HN"],
  336: ["Haiti", "🇭🇹", "HT"],
  338: ["United States", "🇺🇸", "US"],
  339: ["Jamaica", "🇯🇲", "JM"],
  341: ["Saint Kitts and Nevis", "🇰🇳", "KN"],
  343: ["Saint Lucia", "🇱🇨", "LC"],
  345: ["Mexico", "🇲🇽", "MX"],
  347: ["Martinique", "🇲🇶", "MQ"],
  348: ["Montserrat", "🇲🇸", "MS"],
  350: ["Nicaragua", "🇳🇮", "NI"],
  351: ["Panama", "🇵🇦", "PA"],
  352: ["Panama", "🇵🇦", "PA"],
  353: ["Panama", "🇵🇦", "PA"],
  354: ["Panama", "🇵🇦", "PA"],
  355: ["Panama", "🇵🇦", "PA"],
  356: ["Panama", "🇵🇦", "PA"],
  357: ["Panama", "🇵🇦", "PA"],
  358: ["Puerto Rico", "🇵🇷", "PR"],
  359: ["El Salvador", "🇸🇻", "SV"],
  361: ["Saint Pierre and Miquelon", "🇵🇲", "PM"],
  362: ["Trinidad and Tobago", "🇹🇹", "TT"],
  364: ["Turks and Caicos Islands", "🇹🇨", "TC"],
  366: ["United States", "🇺🇸", "US"],
  367: ["United States", "🇺🇸", "US"],
  368: ["United States", "🇺🇸", "US"],
  369: ["United States", "🇺🇸", "US"],
  370: ["Panama", "🇵🇦", "PA"],
  371: ["Panama", "🇵🇦", "PA"],
  372: ["Panama", "🇵🇦", "PA"],
  373: ["Panama", "🇵🇦", "PA"],
  374: ["Panama", "🇵🇦", "PA"],
  375: ["Saint Vincent and the Grenadines", "🇻🇨", "VC"],
  376: ["Saint Vincent and the Grenadines", "🇻🇨", "VC"],
  377: ["Saint Vincent and the Grenadines", "🇻🇨", "VC"],
  378: ["British Virgin Islands", "🇻🇬", "VG"],
  379: ["United States Virgin Islands", "🇻🇮", "VI"],
  // Asia (4xx)
  401: ["Afghanistan", "🇦🇫", "AF"],
  403: ["Saudi Arabia", "🇸🇦", "SA"],
  405: ["Bangladesh", "🇧🇩", "BD"],
  408: ["Bahrain", "🇧🇭", "BH"],
  412: ["China", "🇨🇳", "CN"],
  413: ["China", "🇨🇳", "CN"],
  414: ["China", "🇨🇳", "CN"],
  416: ["Taiwan", "🇹🇼", "TW"],
  417: ["Sri Lanka", "🇱🇰", "LK"],
  419: ["India", "🇮🇳", "IN"],
  422: ["Iran", "🇮🇷", "IR"],
  423: ["Azerbaijan", "🇦🇿", "AZ"],
  425: ["Iraq", "🇮🇶", "IQ"],
  428: ["Israel", "🇮🇱", "IL"],
  431: ["Japan", "🇯🇵", "JP"],
  432: ["Japan", "🇯🇵", "JP"],
  434: ["Turkmenistan", "🇹🇲", "TM"],
  436: ["Kazakhstan", "🇰🇿", "KZ"],
  437: ["Uzbekistan", "🇺🇿", "UZ"],
  438: ["Jordan", "🇯🇴", "JO"],
  440: ["South Korea", "🇰🇷", "KR"],
  441: ["South Korea", "🇰🇷", "KR"],
  443: ["Palestine", "🇵🇸", "PS"],
  445: ["North Korea", "🇰🇵", "KP"],
  447: ["Kuwait", "🇰🇼", "KW"],
  450: ["Lebanon", "🇱🇧", "LB"],
  451: ["Kyrgyzstan", "🇰🇬", "KG"],
  453: ["Macao", "🇲🇴", "MO"],
  455: ["Maldives", "🇲🇻", "MV"],
  457: ["Mongolia", "🇲🇳", "MN"],
  459: ["Nepal", "🇳🇵", "NP"],
  461: ["Oman", "🇴🇲", "OM"],
  463: ["Pakistan", "🇵🇰", "PK"],
  466: ["Qatar", "🇶🇦", "QA"],
  468: ["Syria", "🇸🇾", "SY"],
  470: ["United Arab Emirates", "🇦🇪", "AE"],
  471: ["Saudi Arabia", "🇸🇦", "SA"],
  472: ["Tajikistan", "🇹🇯", "TJ"],
  473: ["Yemen", "🇾🇪", "YE"],
  475: ["Yemen", "🇾🇪", "YE"],
  477: ["Hong Kong", "🇭🇰", "HK"],
  // Oceania & Pacific (5xx)
  501: ["Adelie Land", "🇫🇷", "TF"],
  503: ["Australia", "🇦🇺", "AU"],
  506: ["Myanmar", "🇲🇲", "MM"],
  508: ["Brunei", "🇧🇳", "BN"],
  510: ["Micronesia", "🇫🇲", "FM"],
  511: ["Palau", "🇵🇼", "PW"],
  512: ["New Zealand", "🇳🇿", "NZ"],
  514: ["Cambodia", "🇰🇭", "KH"],
  515: ["Cambodia", "🇰🇭", "KH"],
  516: ["Christmas Island", "🇨🇽", "CX"],
  518: ["Cook Islands", "🇨🇰", "CK"],
  520: ["Fiji", "🇫🇯", "FJ"],
  523: ["Cocos Islands", "🇨🇨", "CC"],
  525: ["Indonesia", "🇮🇩", "ID"],
  529: ["Kiribati", "🇰🇮", "KI"],
  531: ["Laos", "🇱🇦", "LA"],
  533: ["Malaysia", "🇲🇾", "MY"],
  536: ["Northern Mariana Islands", "🇲🇵", "MP"],
  538: ["Marshall Islands", "🇲🇭", "MH"],
  540: ["New Caledonia", "🇳🇨", "NC"],
  542: ["Niue", "🇳🇺", "NU"],
  544: ["Nauru", "🇳🇷", "NR"],
  546: ["French Polynesia", "🇵🇫", "PF"],
  548: ["Philippines", "🇵🇭", "PH"],
  553: ["Papua New Guinea", "🇵🇬", "PG"],
  555: ["Pitcairn Island", "🇵🇳", "PN"],
  557: ["Solomon Islands", "🇸🇧", "SB"],
  559: ["American Samoa", "🇦🇸", "AS"],
  561: ["Samoa", "🇼🇸", "WS"],
  563: ["Singapore", "🇸🇬", "SG"],
  564: ["Singapore", "🇸🇬", "SG"],
  565: ["Singapore", "🇸🇬", "SG"],
  566: ["Singapore", "🇸🇬", "SG"],
  567: ["Thailand", "🇹🇭", "TH"],
  570: ["Tonga", "🇹🇴", "TO"],
  572: ["Tuvalu", "🇹🇻", "TV"],
  574: ["Vietnam", "🇻🇳", "VN"],
  576: ["Vanuatu", "🇻🇺", "VU"],
  577: ["Vanuatu", "🇻🇺", "VU"],
  578: ["Wallis and Futuna", "🇼🇫", "WF"],
  // Africa (6xx)
  601: ["South Africa", "🇿🇦", "ZA"],
  603: ["Angola", "🇦🇴", "AO"],
  605: ["Algeria", "🇩🇿", "DZ"],
  607: ["Saint Paul and Amsterdam Islands", "🇫🇷", "TF"],
  608: ["Ascension Island", "🇦🇨", "AC"],
  609: ["Burundi", "🇧🇮", "BI"],
  610: ["Benin", "🇧🇯", "BJ"],
  611: ["Botswana", "🇧🇼", "BW"],
  612: ["Central African Republic", "🇨🇫", "CF"],
  613: ["Cameroon", "🇨🇲", "CM"],
  615: ["Congo", "🇨🇬", "CG"],
  616: ["Comoros", "🇰🇲", "KM"],
  617: ["Cape Verde", "🇨🇻", "CV"],
  618: ["Crozet Archipelago", "🇫🇷", "TF"],
  619: ["Ivory Coast", "🇨🇮", "CI"],
  620: ["Comoros", "🇰🇲", "KM"],
  621: ["Djibouti", "🇩🇯", "DJ"],
  622: ["Egypt", "🇪🇬", "EG"],
  624: ["Ethiopia", "🇪🇹", "ET"],
  625: ["Eritrea", "🇪🇷", "ER"],
  626: ["Gabon", "🇬🇦", "GA"],
  627: ["Ghana", "🇬🇭", "GH"],
  629: ["Gambia", "🇬🇲", "GM"],
  630: ["Guinea-Bissau", "🇬🇼", "GW"],
  631: ["Equatorial Guinea", "🇬🇶", "GQ"],
  632: ["Guinea", "🇬🇳", "GN"],
  633: ["Burkina Faso", "🇧🇫", "BF"],
  634: ["Kenya", "🇰🇪", "KE"],
  635: ["Kerguelen Islands", "🇫🇷", "TF"],
  636: ["Liberia", "🇱🇷", "LR"],
  637: ["Liberia", "🇱🇷", "LR"],
  638: ["South Sudan", "🇸🇸", "SS"],
  642: ["Libya", "🇱🇾", "LY"],
  644: ["Lesotho", "🇱🇸", "LS"],
  645: ["Mauritius", "🇲🇺", "MU"],
  647: ["Madagascar", "🇲🇬", "MG"],
  649: ["Mali", "🇲🇱", "ML"],
  650: ["Mozambique", "🇲🇿", "MZ"],
  654: ["Mauritania", "🇲🇷", "MR"],
  655: ["Malawi", "🇲🇼", "MW"],
  656: ["Niger", "🇳🇪", "NE"],
  657: ["Nigeria", "🇳🇬", "NG"],
  659: ["Namibia", "🇳🇦", "NA"],
  660: ["Reunion", "🇫🇷", "RE"],
  661: ["Rwanda", "🇷🇼", "RW"],
  662: ["Sao Tome and Principe", "🇸🇹", "ST"],
  663: ["Senegal", "🇸🇳", "SN"],
  664: ["Seychelles", "🇸🇨", "SC"],
  665: ["Saint Helena", "🇸🇭", "SH"],
  666: ["Somalia", "🇸🇴", "SO"],
  667: ["Sierra Leone", "🇸🇱", "SL"],
  668: ["Eswatini", "🇸🇿", "SZ"],
  669: ["Sudan", "🇸🇩", "SD"],
  670: ["Chad", "🇹🇩", "TD"],
  671: ["Togo", "🇹🇬", "TG"],
  672: ["Tunisia", "🇹🇳", "TN"],
  674: ["Tanzania", "🇹🇿", "TZ"],
  675: ["Uganda", "🇺🇬", "UG"],
  676: ["DR Congo", "🇨🇩", "CD"],
  677: ["Zambia", "🇿🇲", "ZM"],
  678: ["Zimbabwe", "🇿🇼", "ZW"],
  // South America (7xx)
  701: ["Argentina", "🇦🇷", "AR"],
  710: ["Brazil", "🇧🇷", "BR"],
  720: ["Bolivia", "🇧🇴", "BO"],
  725: ["Chile", "🇨🇱", "CL"],
  730: ["Colombia", "🇨🇴", "CO"],
  735: ["Ecuador", "🇪🇨", "EC"],
  740: ["Falkland Islands", "🇫🇰", "FK"],
  745: ["Guyana", "🇬🇾", "GY"],
  750: ["Paraguay", "🇵🇾", "PY"],
  755: ["Peru", "🇵🇪", "PE"],
  760: ["Suriname", "🇸🇷", "SR"],
  765: ["Trinidad and Tobago", "🇹🇹", "TT"],
  770: ["Uruguay", "🇺🇾", "UY"],
  775: ["Venezuela", "🇻🇪", "VE"],
};

export function getFlagForMmsi(mmsi?: number | string | null): {
  country: string;
  flag: string;
  iso: string;
} {
  if (mmsi === null || mmsi === undefined) {
    return { country: "Unknown", flag: "🏳️", iso: "" };
  }
  const s = String(mmsi).trim();
  if (!/^\d+$/.test(s)) {
    return { country: "Unknown", flag: "🏳️", iso: "" };
  }
  let midStr: string;
  if (s.length === 3) {
    midStr = s;
  } else if (s.length === 9) {
    midStr = s.startsWith("0") ? s.slice(1, 4) : s.slice(0, 3);
  } else {
    midStr = s.slice(0, 3);
  }
  const mid = parseInt(midStr, 10);
  if (isNaN(mid)) {
    return { country: "Unknown", flag: "🏳️", iso: "" };
  }
  const entry = MID_MAP[mid];
  if (entry) {
    return { country: entry[0], flag: entry[1], iso: entry[2] };
  }
  return { country: "Unknown", flag: "🏳️", iso: "" };
}

export const COMPASS_POINTS_16 = [
  "N",
  "NNE",
  "NE",
  "ENE",
  "E",
  "ESE",
  "SE",
  "SSE",
  "S",
  "SSW",
  "SW",
  "WSW",
  "W",
  "WNW",
  "NW",
  "NNW",
] as const;

export interface RelativeHeadingConfig {
  enabled: boolean;
  prioritise: boolean;
  facingBearing: number; // 0-359
}

let relativeHeadingConfig: RelativeHeadingConfig = {
  enabled: false,
  prioritise: false,
  facingBearing: 180,
};

export function setRelativeHeadingConfig(
  config?: Partial<RelativeHeadingConfig> | null
): void {
  if (!config) return;
  if (typeof config.enabled === "boolean") {
    relativeHeadingConfig.enabled = config.enabled;
  }
  if (typeof config.prioritise === "boolean") {
    relativeHeadingConfig.prioritise = config.prioritise;
  }
  if (
    typeof config.facingBearing === "number" &&
    !isNaN(config.facingBearing)
  ) {
    relativeHeadingConfig.facingBearing =
      ((Math.round(config.facingBearing) % 360) + 360) % 360;
  }
}

export function getRelativeHeadingConfig(): RelativeHeadingConfig {
  return { ...relativeHeadingConfig };
}

export function computeRelativePassageDirection(
  shipBearing: number,
  facingBearing: number
): { direction: "Left" | "Right" | "Ahead" | "Inbound"; arrow: string; label: string } {
  const rad = ((shipBearing - facingBearing) * Math.PI) / 180;
  const sinVal = Math.sin(rad);
  const cosVal = Math.cos(rad);

  if (Math.abs(sinVal) < 0.08) {
    if (cosVal > 0) {
      return { direction: "Ahead", arrow: "↑", label: "Ahead ↑" };
    }
    return { direction: "Inbound", arrow: "↓", label: "Inbound ↓" };
  }
  if (sinVal > 0) {
    return { direction: "Right", arrow: "→", label: "Right →" };
  }
  return { direction: "Left", arrow: "←", label: "← Left" };
}

export interface HeadingInfo {
  cardinal: string;
  degrees: number;
  label: string;
  relativeDirection?: "Left" | "Right" | "Ahead" | "Inbound" | null;
  relativeArrow?: string | null;
  relativeLabel?: string | null;
  isPrioritised?: boolean;
  relativeEnabled?: boolean;
}

export function parseHeading(
  heading?: number | null,
  cog?: number | null
): HeadingInfo | null {
  let deg: number | null = null;
  // AIS true heading is 0-359. 511 indicates unavailable.
  if (
    heading !== null &&
    heading !== undefined &&
    !isNaN(Number(heading)) &&
    Number(heading) >= 0 &&
    Number(heading) < 360
  ) {
    deg = Number(heading);
  } else if (
    cog !== null &&
    cog !== undefined &&
    !isNaN(Number(cog)) &&
    Number(cog) >= 0 &&
    Number(cog) < 360
  ) {
    deg = Number(cog);
  }

  if (deg === null) return null;

  const normalized = ((deg % 360) + 360) % 360;
  const roundedDeg = Math.round(normalized) % 360;
  const index = Math.round(roundedDeg / 22.5) % 16;
  const cardinal = COMPASS_POINTS_16[index];

  let relativeDirection: "Left" | "Right" | "Ahead" | "Inbound" | null = null;
  let relativeArrow: string | null = null;
  let relativeLabel: string | null = null;

  if (relativeHeadingConfig.enabled) {
    const rel = computeRelativePassageDirection(
      roundedDeg,
      relativeHeadingConfig.facingBearing
    );
    relativeDirection = rel.direction;
    relativeArrow = rel.arrow;
    relativeLabel = rel.label;
  }

  const baseLabel = `${cardinal} (${roundedDeg}°)`;
  const isPrioritised = Boolean(relativeHeadingConfig.enabled && relativeHeadingConfig.prioritise);
  const relativeEnabled = Boolean(relativeHeadingConfig.enabled);
  const fullLabel = relativeLabel
    ? isPrioritised
      ? `${relativeLabel} • ${baseLabel}`
      : `${baseLabel} • ${relativeLabel}`
    : baseLabel;

  return {
    cardinal,
    degrees: roundedDeg,
    label: fullLabel,
    relativeDirection,
    relativeArrow,
    relativeLabel,
    isPrioritised,
    relativeEnabled,
  };
}

export function formatHeading(
  heading?: number | null,
  cog?: number | null
): string {
  const parsed = parseHeading(heading, cog);
  return parsed ? parsed.label : "—";
}

export function formatTidePassage(
  heightM?: number | null,
  state?: string | null,
  unit: string = "m"
): { heightLabel: string; stateLabel: string; arrow: string } | null {
  if (heightM === null || heightM === undefined || Number.isNaN(Number(heightM))) {
    return null;
  }
  const isFeet = unit.toLowerCase() === "ft" || unit.toLowerCase() === "feet";
  const val = isFeet ? Number(heightM) * 3.28084 : Number(heightM);
  const unitSuffix = isFeet ? "ft" : "m";
  const heightLabel = `${val.toFixed(isFeet ? 1 : 2)} ${unitSuffix}`;
  const normalizedState = (state || "").toLowerCase();
  const stateLabel =
    normalizedState === "rising"
      ? "Rising"
      : normalizedState === "falling"
      ? "Falling"
      : "";
  const arrow =
    normalizedState === "rising"
      ? "↑"
      : normalizedState === "falling"
      ? "↓"
      : "";
  return { heightLabel, stateLabel, arrow };
}

