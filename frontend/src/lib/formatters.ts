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

export function formatShortTime(isoStr?: string | null): string {
  if (!isoStr) return "—";
  const clean = String(isoStr).replace("T", " ").replace("Z", "");
  return clean.slice(0, 19);
}

export function formatClockUtc(isoStr?: string | null): string {
  if (!isoStr) return "--:-- UTC";
  const clean = String(isoStr).replace("T", " ").replace("Z", "");
  const parts = clean.split(" ");
  return parts.length > 1 ? `${parts[1].slice(0, 5)} UTC` : clean;
}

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
