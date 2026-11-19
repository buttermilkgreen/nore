import type { DashboardTableConfig, DashboardTableId } from "@/types/shipsy";

export const DASHBOARD_LAYOUT_STORAGE_KEY = "shipsy_dashboard_layout";

export interface DashboardTableMeta {
  id: DashboardTableId;
  label: string;
  description: string;
  iconName: string;
  accentColor: string;
}

export const DASHBOARD_TABLE_METADATA: Record<DashboardTableId, DashboardTableMeta> = {
  recent_transits: {
    id: "recent_transits",
    label: "Recent Passings",
    description: "Historical record of vessel transits through the zone",
    iconName: "History",
    accentColor: "text-sky-400",
  },
  frequent: {
    id: "frequent",
    label: "Most Frequent Vessels",
    description: "Vessels with the highest number of recorded transits",
    iconName: "RotateCcw",
    accentColor: "text-sky-400",
  },
  fastest: {
    id: "fastest",
    label: "Fastest Ships",
    description: "Top speeds recorded over ground (SOG)",
    iconName: "Zap",
    accentColor: "text-amber-400",
  },
  longest: {
    id: "longest",
    label: "Longest Ships",
    description: "Largest vessels ranked by overall length",
    iconName: "Ruler",
    accentColor: "text-purple-400",
  },
  widest: {
    id: "widest",
    label: "Widest Ships",
    description: "Largest vessels ranked by beam (ship width)",
    iconName: "ArrowLeftRight",
    accentColor: "text-violet-400",
  },
  deepest_draught: {
    id: "deepest_draught",
    label: "Deepest Draught",
    description: "Vessels with the deepest recorded draught",
    iconName: "Waves",
    accentColor: "text-blue-400",
  },
  closest: {
    id: "closest",
    label: "Closest Distance",
    description: "Vessels passing closest to your home location (CPA)",
    iconName: "Crosshair",
    accentColor: "text-emerald-400",
  },
  time_in_zone: {
    id: "time_in_zone",
    label: "Time in Zone",
    description: "Longest single-transit durations inside the geofence",
    iconName: "Clock",
    accentColor: "text-teal-400",
  },
  longest_moored: {
    id: "longest_moored",
    label: "Longest Moored",
    description: "Vessels spending the most time moored or stationary",
    iconName: "Anchor",
    accentColor: "text-emerald-400",
  },
  flag: {
    id: "flag",
    label: "Flag",
    description: "Breakdown of vessel traffic by country of origin",
    iconName: "Flag",
    accentColor: "text-rose-400",
  },
  category: {
    id: "category",
    label: "Vessel Category",
    description: "Traffic distribution by cargo, tanker, passenger, etc.",
    iconName: "Layers",
    accentColor: "text-cyan-400",
  },
  peak_ships: {
    id: "peak_ships",
    label: "Peak Ships",
    description: "Hours of highest concurrent vessel activity",
    iconName: "TrendingUp",
    accentColor: "text-indigo-400",
  },
  day_of_week: {
    id: "day_of_week",
    label: "Day of the Week",
    description: "Vessel traffic volume grouped by day",
    iconName: "Calendar",
    accentColor: "text-amber-400",
  },
};

export const DEFAULT_DASHBOARD_TABLE_ORDER: DashboardTableId[] = [
  "frequent",
  "fastest",
  "longest",
  "closest",
  "time_in_zone",
  "longest_moored",
  "widest",
  "deepest_draught",
  "flag",
  "category",
  "peak_ships",
  "day_of_week",
  "recent_transits",
];

export function getDefaultDashboardLayout(): DashboardTableConfig[] {
  return DEFAULT_DASHBOARD_TABLE_ORDER.map((id) => ({
    id,
    visible: true,
  }));
}

export function parseDashboardLayout(raw: unknown): DashboardTableConfig[] {
  let items: unknown = raw;
  if (typeof raw === "string") {
    try {
      items = JSON.parse(raw);
    } catch {
      return getDefaultDashboardLayout();
    }
  }

  if (!Array.isArray(items)) {
    return getDefaultDashboardLayout();
  }

  const validIds = new Set<DashboardTableId>(DEFAULT_DASHBOARD_TABLE_ORDER);
  const seenIds = new Set<DashboardTableId>();
  const result: DashboardTableConfig[] = [];

  for (const item of items) {
    if (
      item &&
      typeof item === "object" &&
      "id" in item &&
      typeof (item as { id: unknown }).id === "string"
    ) {
      const id = (item as { id: string }).id as DashboardTableId;
      if (validIds.has(id) && !seenIds.has(id)) {
        seenIds.add(id);
        const visible =
          "visible" in item ? Boolean((item as { visible: unknown }).visible) : true;
        result.push({ id, visible });
      }
    }
  }

  // Ensure any newly added tables are adopted cleanly:
  // If "recent_transits" is currently at the bottom, insert new tables above it.
  // If it is not at the bottom, append new tables to the end.
  const missingIds = DEFAULT_DASHBOARD_TABLE_ORDER.filter((id) => !seenIds.has(id));
  if (missingIds.length > 0) {
    const isRecentTransitsAtBottom =
      result.length > 0 && result[result.length - 1].id === "recent_transits";

    if (isRecentTransitsAtBottom) {
      const recentTransitsItem = result.pop()!;
      for (const id of missingIds) {
        result.push({ id, visible: true });
      }
      result.push(recentTransitsItem);
    } else {
      for (const id of missingIds) {
        result.push({ id, visible: true });
      }
    }
  }

  return result;
}

export function loadInitialDashboardLayout(): DashboardTableConfig[] {
  if (typeof window === "undefined") {
    return getDefaultDashboardLayout();
  }
  try {
    const raw = localStorage.getItem(DASHBOARD_LAYOUT_STORAGE_KEY);
    if (!raw) return getDefaultDashboardLayout();
    return parseDashboardLayout(raw);
  } catch {
    return getDefaultDashboardLayout();
  }
}

export function saveDashboardLayoutToStorage(layout: DashboardTableConfig[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(DASHBOARD_LAYOUT_STORAGE_KEY, JSON.stringify(layout));
    window.dispatchEvent(new CustomEvent("shipsy_dashboard_layout_changed", { detail: layout }));
  } catch (err) {
    console.warn("Failed to persist dashboard layout to localStorage:", err);
  }
}
