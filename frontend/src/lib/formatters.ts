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
    if (isNaN(d.getTime())) return "--:--";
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
