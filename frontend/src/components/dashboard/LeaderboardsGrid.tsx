import React, { useState, useEffect } from "react";
import {
  RotateCcw,
  Zap,
  Anchor,
  TrendingUp,
  Ruler,
  ArrowLeftRight,
  Waves,
  Crosshair,
  Flag,
  Layers,
  Calendar,
  ChevronDown,
  ChevronUp,
  Clock,
  LayoutDashboard,
} from "lucide-react";
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
} from "@/components/ui/card";
import { resolvePhotoUrl } from "@/lib/api";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { VesselInspectorDialog } from "@/components/dashboard/VesselInspectorDialog";
import { RecentTransitsPanel } from "@/components/dashboard/RecentTransitsPanel";
import {
  formatDuration,
  formatShortTime,
  formatVesselName,
  formatVesselType,
} from "@/lib/formatters";
import type {
  DashboardTableConfig,
  DashboardTableId,
  LeaderboardsData,
  LiveVessel,
  RecentTransitsResponse,
} from "@/types/shipsy";
import { loadInitialDashboardLayout } from "@/lib/dashboard-layout";

export interface LeaderboardsGridProps {
  leaderboards: LeaderboardsData | null;
  recentTransits?: RecentTransitsResponse | null;
  layout?: DashboardTableConfig[];
  onSelectVessel?: (vessel: LiveVessel) => void;
}

export const LeaderboardsGrid: React.FC<LeaderboardsGridProps> = ({
  leaderboards,
  recentTransits,
  layout,
  onSelectVessel,
}) => {
  const [activeLayout, setActiveLayout] = useState<DashboardTableConfig[]>(() => {
    return layout || loadInitialDashboardLayout();
  });

  useEffect(() => {
    if (layout) {
      setActiveLayout(layout);
    }
  }, [layout]);

  useEffect(() => {
    const handleLayoutChange = (e: Event) => {
      const custom = e as CustomEvent<DashboardTableConfig[]>;
      if (custom.detail) {
        setActiveLayout(custom.detail);
      }
    };
    window.addEventListener(
      "shipsy_dashboard_layout_changed",
      handleLayoutChange
    );
    return () => {
      window.removeEventListener(
        "shipsy_dashboard_layout_changed",
        handleLayoutChange
      );
    };
  }, []);

  const [internalSelectedVessel, setInternalSelectedVessel] = useState<LiveVessel | null>(null);
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});

  const toggleCard = (id: string) => {
    setExpandedCards((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const getRankBadge = (index: number) => {
    if (index === 0) {
      return (
        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-amber-400/20 font-mono text-xs font-bold text-amber-600 dark:text-amber-400 border border-amber-400/40">
          1
        </span>
      );
    }
    if (index === 1) {
      return (
        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-400/20 font-mono text-xs font-bold text-slate-700 dark:text-slate-300 border border-slate-400/40">
          2
        </span>
      );
    }
    if (index === 2) {
      return (
        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-amber-700/20 font-mono text-xs font-bold text-amber-700 dark:text-amber-500 border border-amber-700/40">
          3
        </span>
      );
    }
    return (
      <span className="font-mono text-xs font-medium text-muted-foreground pl-1.5">
        #{index + 1}
      </span>
    );
  };

  const openInspector = (
    mmsi: number,
    name: string,
    type: string,
    length?: number | null,
    sog?: number | null,
    cpa?: number | null,
    firstSeen?: string | null,
    lastSeen?: string | null,
    durationSeconds?: number | null,
    destination?: string | null,
    wasMoored?: boolean,
    mooredSeconds?: number | null,
    totalTransits?: number | null,
    shipWidth?: number | null,
    draught?: number | null
  ) => {
    const fallbackNow = new Date().toISOString();
    const recentMatch = recentTransits?.transits?.find((t) => t.mmsi === mmsi);
    const vessel: LiveVessel = {
      mmsi,
      vessel_name: name || recentMatch?.vessel_name || "Unknown Vessel",
      vessel_type: type || recentMatch?.vessel_type || "Unknown",
      vessel_class: recentMatch?.vessel_class || "Class A",
      latitude: 0,
      longitude: 0,
      sog: null,
      cog: recentMatch?.cog ?? null,
      heading: recentMatch?.heading ?? null,
      nav_status_string: recentMatch?.nav_status_string || "",
      icon: (wasMoored || recentMatch?.was_moored) ? "mdi:anchor" : "mdi:ferry",
      first_seen: firstSeen || recentMatch?.start_time || fallbackNow,
      last_seen: lastSeen || recentMatch?.end_time || fallbackNow,
      spotted_time: lastSeen || recentMatch?.end_time || fallbackNow,
      duration_seconds: durationSeconds ?? recentMatch?.duration_seconds ?? 0,
      idle_seconds: 0,
      max_sog_knots: sog ?? recentMatch?.max_sog_knots ?? 0,
      min_distance_km: cpa ?? recentMatch?.min_distance_km ?? 0,
      current_distance_km: cpa ?? recentMatch?.min_distance_km ?? 0,
      was_moored: wasMoored ?? Boolean(recentMatch?.was_moored),
      moored_seconds: mooredSeconds ?? recentMatch?.moored_duration_seconds ?? 0,
      ping_count: 1,
      destination: destination ?? recentMatch?.destination ?? null,
      call_sign: recentMatch?.call_sign ?? null,
      imo_number: recentMatch?.imo_number ?? null,
      ship_length: length ?? recentMatch?.ship_length ?? null,
      ship_width: shipWidth ?? recentMatch?.ship_width ?? null,
      draught: draught ?? recentMatch?.draught ?? null,
      total_transits: totalTransits ?? recentMatch?.total_transits ?? 1,
      is_live: false,
      photo_urls:
        recentMatch?.photo_urls && recentMatch.photo_urls.length > 0
          ? recentMatch.photo_urls.map(resolvePhotoUrl)
          : [resolvePhotoUrl(`/api/photos/${mmsi}/1`)],
    };
    if (onSelectVessel) {
      onSelectVessel(vessel);
    } else {
      setInternalSelectedVessel(vessel);
    }
  };

  const frequent = leaderboards?.most_frequent_vessels || [];
  const fastest = leaderboards?.fastest_transits || [];
  const longest = leaderboards?.longest_ships || [];
  const widest = leaderboards?.widest_ships || [];
  const deepestDraught = leaderboards?.deepest_draught_ships || [];
  const cpaList = leaderboards?.closest_cpa || leaderboards?.cpa_leaderboard || [];
  const timeInZone = leaderboards?.time_in_zone || leaderboards?.time_in_zone_leaderboard || [];
  const moored = leaderboards?.longest_moored_vessels || [];
  const flags = leaderboards?.top_flags || leaderboards?.flag_leaderboard || [];
  const categories = leaderboards?.top_categories || leaderboards?.category_leaderboard || [];
  const peaks = leaderboards?.peak_concurrency?.hourly_peaks || [];
  const daysOfWeek = leaderboards?.busiest_days_of_week || leaderboards?.day_of_week_leaderboard || [];

  const displayedFrequent = expandedCards["frequent"] ? frequent.slice(0, 10) : frequent.slice(0, 3);
  const displayedFastest = expandedCards["fastest"] ? fastest.slice(0, 10) : fastest.slice(0, 3);
  const displayedLongest = expandedCards["longest"] ? longest.slice(0, 10) : longest.slice(0, 3);
  const displayedWidest = expandedCards["widest"] ? widest.slice(0, 10) : widest.slice(0, 3);
  const displayedDeepestDraught = expandedCards["deepest_draught"]
    ? deepestDraught.slice(0, 10)
    : deepestDraught.slice(0, 3);
  const displayedCpa = expandedCards["cpa"] ? cpaList.slice(0, 10) : cpaList.slice(0, 3);
  const displayedTimeInZone = expandedCards["timeInZone"] ? timeInZone.slice(0, 10) : timeInZone.slice(0, 3);
  const displayedMoored = expandedCards["moored"] ? moored.slice(0, 10) : moored.slice(0, 3);
  const displayedFlags = expandedCards["flags"] ? flags.slice(0, 10) : flags.slice(0, 3);
  const displayedCategories = expandedCards["categories"] ? categories.slice(0, 10) : categories.slice(0, 3);
  const displayedPeaks = expandedCards["peaks"] ? peaks.slice(0, 10) : peaks.slice(0, 3);
  const displayedDays = expandedCards["days"] ? daysOfWeek.slice(0, 10) : daysOfWeek.slice(0, 3);

  const renderShowMoreButton = (id: string, totalCount: number) => {
    if (totalCount <= 3) return null;
    const isExpanded = Boolean(expandedCards[id]);
    return (
      <div className="border-t border-border/40 p-1.5 text-center bg-muted/10">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => toggleCard(id)}
          className="h-7 w-full text-xs text-muted-foreground hover:text-foreground flex items-center justify-center gap-1.5"
        >
          {isExpanded ? (
            <>
              <span>Show less</span>
              <ChevronUp className="h-3.5 w-3.5" />
            </>
          ) : (
            <>
              <span>Show more</span>
              <ChevronDown className="h-3.5 w-3.5" />
            </>
          )}
        </Button>
      </div>
    );
  };

  const renderCardFrequent = () => (
    <Card key="frequent" className="w-full min-w-0 max-w-full overflow-hidden">
          <CardHeader className="border-b border-border/60 py-3 px-4">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <RotateCcw className="h-4 w-4 text-sky-400" />
              Most Frequent Vessels
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table containerClassName="overflow-hidden">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8 sm:w-9 px-1.5 sm:px-2 text-center">#</TableHead>
                  <TableHead className="px-2 sm:px-2.5">Vessel</TableHead>
                  <TableHead className="px-2 sm:px-2.5 text-right">Transits</TableHead>
                  <TableHead className="px-2 sm:px-2.5 text-right hidden sm:table-cell">Duration</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {frequent.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-6 text-center text-xs text-muted-foreground">
                      No completed transits recorded yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  displayedFrequent.map((r, i) => (
                    <TableRow
                      key={r.mmsi}
                      className="cursor-pointer hover:bg-muted/40"
                      onClick={() =>
                        openInspector(
                          r.mmsi,
                          r.vessel_name,
                          r.vessel_type,
                          r.ship_length,
                          r.top_speed_knots,
                          r.closest_approach_km,
                          r.start_time || r.last_seen,
                          r.last_seen,
                          r.total_duration_seconds,
                          r.destination,
                          false,
                          0,
                          r.total_transits || r.transit_count
                        )
                      }
                    >
                      <TableCell className="py-2 sm:py-2.5 px-1.5 sm:px-2 text-center">{getRankBadge(i)}</TableCell>
                      <TableCell className="py-2 sm:py-2.5 px-2 sm:px-2.5 min-w-0 max-w-[130px] sm:max-w-[160px] overflow-hidden">
                        <div className="font-medium text-foreground text-xs leading-snug truncate">
                          {formatVesselName(r.vessel_name)}
                        </div>
                        <div className="flex items-center gap-1 font-mono text-[10px] text-muted-foreground whitespace-nowrap min-w-0">
                          <span className="shrink-0">MMSI {String(r.mmsi).trim()}</span>
                          <span className="shrink-0">•</span>
                          <span className="truncate">{formatVesselType(r.vessel_type)}</span>
                        </div>
                      </TableCell>
                      <TableCell className="py-2 sm:py-2.5 px-2 sm:px-2.5 text-right font-mono text-xs font-semibold text-sky-400 whitespace-nowrap">
                        <div>{r.transit_count}</div>
                        <div className="font-normal text-[10px] text-muted-foreground sm:hidden">
                          {formatDuration(r.total_duration_seconds)}
                        </div>
                      </TableCell>
                      <TableCell className="py-2 sm:py-2.5 px-2 sm:px-2.5 text-right font-mono text-xs text-muted-foreground hidden sm:table-cell whitespace-nowrap">
                        {formatDuration(r.total_duration_seconds)}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
          {renderShowMoreButton("frequent", frequent.length)}
        </Card>
  );

  const renderCardFastest = () => (
    <Card key="fastest" className="w-full min-w-0 max-w-full overflow-hidden">
          <CardHeader className="border-b border-border/60 py-3 px-4">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Zap className="h-4 w-4 text-amber-400" />
              Fastest Ships
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table containerClassName="overflow-hidden">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8 sm:w-9 px-1.5 sm:px-2 text-center">#</TableHead>
                  <TableHead className="px-2 sm:px-2.5">Vessel</TableHead>
                  <TableHead className="px-2 sm:px-2.5 text-right">Speed</TableHead>
                  <TableHead className="px-2 sm:px-2.5 text-right hidden sm:table-cell">Length</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {fastest.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-6 text-center text-xs text-muted-foreground">
                      No speed records recorded yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  displayedFastest.map((r, i) => (
                    <TableRow
                      key={r.id || `${r.mmsi}-${i}`}
                      className="cursor-pointer hover:bg-muted/40"
                      onClick={() =>
                        openInspector(
                          r.mmsi,
                          r.vessel_name,
                          r.vessel_type,
                          r.ship_length,
                          r.max_sog_knots,
                          r.min_distance_km,
                          r.start_time,
                          r.end_time,
                          r.duration_seconds,
                          r.destination,
                          false,
                          0,
                          r.total_transits
                        )
                      }
                    >
                      <TableCell className="py-2 sm:py-2.5 px-1.5 sm:px-2 text-center">{getRankBadge(i)}</TableCell>
                      <TableCell className="py-2 sm:py-2.5 px-2 sm:px-2.5 min-w-0 max-w-[130px] sm:max-w-[160px] overflow-hidden">
                        <div className="font-medium text-foreground text-xs leading-snug truncate">
                          {formatVesselName(r.vessel_name)}
                        </div>
                        <div className="flex items-center gap-1 font-mono text-[10px] text-muted-foreground whitespace-nowrap min-w-0">
                          <span className="shrink-0">MMSI {String(r.mmsi).trim()}</span>
                          <span className="shrink-0">•</span>
                          <span className="truncate">{formatVesselType(r.vessel_type)}</span>
                        </div>
                      </TableCell>
                      <TableCell className="py-2 sm:py-2.5 px-2 sm:px-2.5 text-right font-mono text-xs font-bold text-amber-400 whitespace-nowrap">
                        <div>{Number(r.max_sog_knots).toFixed(1)} kn</div>
                        <div className="font-normal text-[10px] text-muted-foreground sm:hidden">
                          {r.ship_length ? `${r.ship_length} m` : "—"}
                        </div>
                      </TableCell>
                      <TableCell className="py-2 sm:py-2.5 px-2 sm:px-2.5 text-right font-mono text-xs text-muted-foreground hidden sm:table-cell whitespace-nowrap">
                        {r.ship_length ? `${r.ship_length} m` : "—"}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
          {renderShowMoreButton("fastest", fastest.length)}
        </Card>
  );

  interface DimensionRow {
    id: number;
    mmsi: number;
    vessel_name: string;
    vessel_type: string;
    ship_length?: number | null;
    ship_width?: number | null;
    draught?: number | null;
    destination?: string | null;
    max_sog_knots: number | null;
    min_distance_km: number | null;
    duration_seconds: number;
    start_time: string;
    end_time: string;
    total_transits?: number;
  }

  const renderDimensionCard = <T extends DimensionRow>({
    cardKey,
    title,
    icon,
    metricHeader,
    emptyText,
    accentClass,
    rows,
    displayedRows,
    formatMetric,
  }: {
    cardKey: string;
    title: string;
    icon: React.ReactNode;
    metricHeader: string;
    emptyText: string;
    accentClass: string;
    rows: T[];
    displayedRows: T[];
    formatMetric: (row: T) => string;
  }) => (
    <Card key={cardKey} className="w-full min-w-0 max-w-full overflow-hidden">
          <CardHeader className="border-b border-border/60 py-3 px-4">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              {icon}
              {title}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table containerClassName="overflow-hidden">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8 sm:w-9 px-1.5 sm:px-2 text-center">#</TableHead>
                  <TableHead className="px-2 sm:px-2.5">Vessel</TableHead>
                  <TableHead className="px-2 sm:px-2.5 text-right">{metricHeader}</TableHead>
                  <TableHead className="px-2 sm:px-2.5 text-right hidden sm:table-cell">Speed</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-6 text-center text-xs text-muted-foreground">
                      {emptyText}
                    </TableCell>
                  </TableRow>
                ) : (
                  displayedRows.map((r, i) => (
                    <TableRow
                      key={r.id || `${r.mmsi}-${i}`}
                      className="cursor-pointer hover:bg-muted/40"
                      onClick={() =>
                        openInspector(
                          r.mmsi,
                          r.vessel_name,
                          r.vessel_type,
                          r.ship_length,
                          r.max_sog_knots,
                          r.min_distance_km,
                          r.start_time,
                          r.end_time,
                          r.duration_seconds,
                          r.destination,
                          false,
                          0,
                          r.total_transits,
                          r.ship_width,
                          r.draught
                        )
                      }
                    >
                      <TableCell className="py-2 sm:py-2.5 px-1.5 sm:px-2 text-center">{getRankBadge(i)}</TableCell>
                      <TableCell className="py-2 sm:py-2.5 px-2 sm:px-2.5 min-w-0 max-w-[130px] sm:max-w-[160px] overflow-hidden">
                        <div className="font-medium text-foreground text-xs leading-snug truncate">
                          {formatVesselName(r.vessel_name)}
                        </div>
                        <div className="flex items-center gap-1 font-mono text-[10px] text-muted-foreground whitespace-nowrap min-w-0">
                          <span className="shrink-0">MMSI {String(r.mmsi).trim()}</span>
                          <span className="shrink-0">•</span>
                          <span className="truncate">{formatVesselType(r.vessel_type)}</span>
                        </div>
                      </TableCell>
                      <TableCell className={`py-2 sm:py-2.5 px-2 sm:px-2.5 text-right font-mono text-xs font-bold ${accentClass} whitespace-nowrap`}>
                        <div>{formatMetric(r)}</div>
                        <div className="font-normal text-[10px] text-muted-foreground sm:hidden">
                          {r.max_sog_knots !== null ? `${Number(r.max_sog_knots).toFixed(1)} kn` : "—"}
                        </div>
                      </TableCell>
                      <TableCell className="py-2 sm:py-2.5 px-2 sm:px-2.5 text-right font-mono text-xs text-muted-foreground hidden sm:table-cell whitespace-nowrap">
                        {r.max_sog_knots !== null ? `${Number(r.max_sog_knots).toFixed(1)} kn` : "—"}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
          {renderShowMoreButton(cardKey, rows.length)}
        </Card>
  );

  const renderCardLongest = () =>
    renderDimensionCard({
      cardKey: "longest",
      title: "Longest Ships",
      icon: <Ruler className="h-4 w-4 text-purple-400" />,
      metricHeader: "Length",
      emptyText: "No ship length records yet.",
      accentClass: "text-purple-400",
      rows: longest,
      displayedRows: displayedLongest,
      formatMetric: (r) => `${r.ship_length} m`,
    });

  const renderCardWidest = () =>
    renderDimensionCard({
      cardKey: "widest",
      title: "Widest Ships",
      icon: <ArrowLeftRight className="h-4 w-4 text-violet-400" />,
      metricHeader: "Width",
      emptyText: "No ship width records yet.",
      accentClass: "text-violet-400",
      rows: widest,
      displayedRows: displayedWidest,
      formatMetric: (r) => `${r.ship_width} m`,
    });

  const renderCardDeepestDraught = () =>
    renderDimensionCard({
      cardKey: "deepest_draught",
      title: "Deepest Draught",
      icon: <Waves className="h-4 w-4 text-blue-400" />,
      metricHeader: "Draught",
      emptyText: "No draught records yet.",
      accentClass: "text-blue-400",
      rows: deepestDraught,
      displayedRows: displayedDeepestDraught,
      formatMetric: (r) => `${Number(r.draught).toFixed(1)} m`,
    });

  const renderCardClosest = () => (
    <Card key="closest" className="w-full min-w-0 max-w-full overflow-hidden">
          <CardHeader className="border-b border-border/60 py-3 px-4">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Crosshair className="h-4 w-4 text-emerald-400" />
              Closest Distance
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table containerClassName="overflow-hidden">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8 sm:w-9 px-1.5 sm:px-2 text-center">#</TableHead>
                  <TableHead className="px-2 sm:px-2.5">Vessel</TableHead>
                  <TableHead className="px-2 sm:px-2.5 text-right">Distance</TableHead>
                  <TableHead className="px-2 sm:px-2.5 text-right hidden sm:table-cell">Length</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {cpaList.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-6 text-center text-xs text-muted-foreground">
                      No distance records recorded yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  displayedCpa.map((r, i) => (
                    <TableRow
                      key={r.id || `${r.mmsi}-${i}`}
                      className="cursor-pointer hover:bg-muted/40"
                      onClick={() =>
                        openInspector(
                          r.mmsi,
                          r.vessel_name,
                          r.vessel_type,
                          r.ship_length,
                          r.max_sog_knots,
                          r.min_distance_km,
                          r.start_time,
                          r.end_time,
                          r.duration_seconds,
                          r.destination,
                          false,
                          0,
                          r.total_transits
                        )
                      }
                    >
                      <TableCell className="py-2 sm:py-2.5 px-1.5 sm:px-2 text-center">{getRankBadge(i)}</TableCell>
                      <TableCell className="py-2 sm:py-2.5 px-2 sm:px-2.5 min-w-0 max-w-[130px] sm:max-w-[160px] overflow-hidden">
                        <div className="font-medium text-foreground text-xs leading-snug truncate">
                          {formatVesselName(r.vessel_name)}
                        </div>
                        <div className="flex items-center gap-1 font-mono text-[10px] text-muted-foreground whitespace-nowrap min-w-0">
                          <span className="shrink-0">MMSI {String(r.mmsi).trim()}</span>
                          <span className="shrink-0">•</span>
                          <span className="truncate">{formatVesselType(r.vessel_type)}</span>
                        </div>
                      </TableCell>
                      <TableCell className="py-2 sm:py-2.5 px-2 sm:px-2.5 text-right font-mono text-xs font-bold text-emerald-400 whitespace-nowrap">
                        <div>{Number(r.min_distance_km).toFixed(2)} km</div>
                        <div className="font-normal text-[10px] text-muted-foreground sm:hidden">
                          {r.ship_length ? `${r.ship_length} m` : "—"}
                        </div>
                      </TableCell>
                      <TableCell className="py-2 sm:py-2.5 px-2 sm:px-2.5 text-right font-mono text-xs text-muted-foreground hidden sm:table-cell whitespace-nowrap">
                        {r.ship_length ? `${r.ship_length} m` : "—"}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
          {renderShowMoreButton("cpa", cpaList.length)}
        </Card>
  );

  const renderCardTimeInZone = () => (
    <Card key="time_in_zone" className="w-full min-w-0 max-w-full overflow-hidden">
          <CardHeader className="border-b border-border/60 py-3 px-4">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Clock className="h-4 w-4 text-teal-400" />
              Time in Zone
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table containerClassName="overflow-hidden">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8 sm:w-9 px-1.5 sm:px-2 text-center">#</TableHead>
                  <TableHead className="px-2 sm:px-2.5">Vessel</TableHead>
                  <TableHead className="px-2 sm:px-2.5 text-right">Time in Zone</TableHead>
                  <TableHead className="px-2 sm:px-2.5 text-right hidden sm:table-cell">Transits</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {timeInZone.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-6 text-center text-xs text-muted-foreground">
                      No zone duration records recorded yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  displayedTimeInZone.map((r, i) => (
                    <TableRow
                      key={r.id || `${r.mmsi}-${i}`}
                      className="cursor-pointer hover:bg-muted/40"
                      onClick={() =>
                        openInspector(
                          r.mmsi,
                          r.vessel_name,
                          r.vessel_type,
                          r.ship_length,
                          r.top_speed_knots,
                          r.closest_approach_km,
                          r.start_time || r.last_seen,
                          r.last_seen,
                          r.duration_seconds,
                          r.destination,
                          false,
                          0,
                          r.total_transits || r.transit_count
                        )
                      }
                    >
                      <TableCell className="py-2 sm:py-2.5 px-1.5 sm:px-2 text-center">{getRankBadge(i)}</TableCell>
                      <TableCell className="py-2 sm:py-2.5 px-2 sm:px-2.5 min-w-0 max-w-[130px] sm:max-w-[160px] overflow-hidden">
                        <div className="font-medium text-foreground text-xs leading-snug truncate">
                          {formatVesselName(r.vessel_name)}
                        </div>
                        <div className="flex items-center gap-1 font-mono text-[10px] text-muted-foreground whitespace-nowrap min-w-0">
                          <span className="shrink-0">MMSI {String(r.mmsi).trim()}</span>
                          <span className="shrink-0">•</span>
                          <span className="truncate">{formatVesselType(r.vessel_type)}</span>
                        </div>
                      </TableCell>
                      <TableCell className="py-2 sm:py-2.5 px-2 sm:px-2.5 text-right font-mono text-xs font-bold text-teal-400 whitespace-nowrap">
                        <div>{formatDuration(r.duration_seconds)}</div>
                      </TableCell>
                      <TableCell className="py-2 sm:py-2.5 px-2 sm:px-2.5 text-right font-mono text-xs text-muted-foreground hidden sm:table-cell whitespace-nowrap">
                        {r.transit_count}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
          {renderShowMoreButton("timeInZone", timeInZone.length)}
        </Card>
  );

  const renderCardLongestMoored = () => (
    <Card key="longest_moored" className="w-full min-w-0 max-w-full overflow-hidden">
          <CardHeader className="border-b border-border/60 py-3 px-4">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Anchor className="h-4 w-4 text-emerald-400" />
              Longest Moored
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table containerClassName="overflow-hidden">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8 sm:w-9 px-1.5 sm:px-2 text-center">#</TableHead>
                  <TableHead className="px-2 sm:px-2.5">Vessel</TableHead>
                  <TableHead className="px-2 sm:px-2.5 text-right">Moored</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {moored.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={3} className="py-6 text-center text-xs text-muted-foreground">
                      No moored vessels recorded yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  displayedMoored.map((r, i) => (
                    <TableRow
                      key={r.id || `${r.mmsi}-${i}`}
                      className="cursor-pointer hover:bg-muted/40"
                      onClick={() =>
                        openInspector(
                          r.mmsi,
                          r.vessel_name,
                          r.vessel_type,
                          r.ship_length,
                          r.max_sog_knots,
                          r.min_distance_km,
                          r.start_time,
                          r.end_time,
                          r.duration_seconds,
                          r.destination,
                          true,
                          r.moored_duration_seconds,
                          r.total_transits
                        )
                      }
                    >
                      <TableCell className="py-2 sm:py-2.5 px-1.5 sm:px-2 text-center">{getRankBadge(i)}</TableCell>
                      <TableCell className="py-2 sm:py-2.5 px-2 sm:px-2.5 min-w-0 max-w-[160px] sm:max-w-[200px] overflow-hidden">
                        <div className="font-medium text-foreground text-xs leading-snug truncate">
                          {formatVesselName(r.vessel_name)}
                        </div>
                        <div className="flex items-center gap-1 font-mono text-[10px] text-muted-foreground whitespace-nowrap min-w-0">
                          <span className="shrink-0">MMSI {String(r.mmsi).trim()}</span>
                          <span className="shrink-0">•</span>
                          <span className="truncate">{formatVesselType(r.vessel_type)}</span>
                        </div>
                      </TableCell>
                      <TableCell className="py-2 sm:py-2.5 px-2 sm:px-2.5 text-right font-mono text-xs font-semibold text-emerald-400 whitespace-nowrap">
                        <div>{formatDuration(r.moored_duration_seconds)}</div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
          {renderShowMoreButton("moored", moored.length)}
        </Card>
  );

  const renderCardFlag = () => (
    <Card key="flag" className="w-full min-w-0 max-w-full overflow-hidden">
          <CardHeader className="border-b border-border/60 py-3 px-4">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Flag className="h-4 w-4 text-rose-400" />
              Flag
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table containerClassName="overflow-hidden">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8 sm:w-9 px-1.5 sm:px-2 text-center">#</TableHead>
                  <TableHead className="px-2 sm:px-2.5">Flag</TableHead>
                  <TableHead className="px-2 sm:px-2.5 text-right">Transits</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {flags.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={3} className="py-6 text-center text-xs text-muted-foreground">
                      No flag records recorded yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  displayedFlags.map((r, i) => (
                    <TableRow key={r.country_name || i}>
                      <TableCell className="py-2 sm:py-2.5 px-1.5 sm:px-2 text-center">{getRankBadge(i)}</TableCell>
                      <TableCell className="py-2 sm:py-2.5 px-2 sm:px-2.5 min-w-0">
                        <div className="font-medium text-foreground text-xs leading-snug flex items-center gap-1.5 truncate">
                          <span className="text-sm leading-none shrink-0">{r.flag_emoji}</span>
                          <span className="truncate">{r.country_name}</span>
                        </div>
                        <div className="font-mono text-[10px] text-muted-foreground mt-0.5">
                          {r.unique_vessels} ship{r.unique_vessels === 1 ? "" : "s"}
                        </div>
                      </TableCell>
                      <TableCell className="py-2 sm:py-2.5 px-2 sm:px-2.5 text-right font-mono text-xs font-bold text-rose-400 whitespace-nowrap">
                        <div>{r.transit_count}</div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
          {renderShowMoreButton("flags", flags.length)}
        </Card>
  );

  const renderCardCategory = () => (
    <Card key="category" className="w-full min-w-0 max-w-full overflow-hidden">
          <CardHeader className="border-b border-border/60 py-3 px-4">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Layers className="h-4 w-4 text-cyan-400" />
              Vessel Category
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table containerClassName="overflow-hidden">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8 sm:w-9 px-1.5 sm:px-2 text-center">#</TableHead>
                  <TableHead className="px-2 sm:px-2.5">Category</TableHead>
                  <TableHead className="px-2 sm:px-2.5 text-right">Transits</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {categories.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={3} className="py-6 text-center text-xs text-muted-foreground">
                      No category records recorded yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  displayedCategories.map((r, i) => (
                    <TableRow key={r.category || i}>
                      <TableCell className="py-2 sm:py-2.5 px-1.5 sm:px-2 text-center">{getRankBadge(i)}</TableCell>
                      <TableCell className="py-2 sm:py-2.5 px-2 sm:px-2.5 min-w-0">
                        <div className="font-medium text-foreground text-xs leading-snug truncate">
                          {formatVesselType(r.category)}
                        </div>
                        <div className="font-mono text-[10px] text-muted-foreground mt-0.5">
                          {r.unique_vessels} ship{r.unique_vessels === 1 ? "" : "s"}
                        </div>
                      </TableCell>
                      <TableCell className="py-2 sm:py-2.5 px-2 sm:px-2.5 text-right font-mono text-xs font-bold text-cyan-400 whitespace-nowrap">
                        <div>{r.transit_count}</div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
          {renderShowMoreButton("categories", categories.length)}
        </Card>
  );

  const renderCardPeakShips = () => (
    <Card key="peak_ships" className="w-full min-w-0 max-w-full overflow-hidden">
          <CardHeader className="border-b border-border/60 py-3 px-4">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <TrendingUp className="h-4 w-4 text-indigo-400" />
              Peak Ships
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table containerClassName="overflow-hidden">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8 sm:w-9 px-1.5 sm:px-2 text-center">#</TableHead>
                  <TableHead className="px-2 sm:px-2.5">Window</TableHead>
                  <TableHead className="px-2 sm:px-2.5 text-right">Peak</TableHead>
                  <TableHead className="px-2 sm:px-2.5 text-right hidden sm:table-cell">Time</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {peaks.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-6 text-center text-xs text-muted-foreground">
                      No concurrency peaks recorded yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  displayedPeaks.map((r, i) => (
                    <TableRow key={r.hour_start || i}>
                      <TableCell className="py-2 sm:py-2.5 px-1.5 sm:px-2 text-center">{getRankBadge(i)}</TableCell>
                      <TableCell className="py-2 sm:py-2.5 px-2 sm:px-2.5 font-mono text-xs">
                        {formatShortTime(r.hour_start)}
                      </TableCell>
                      <TableCell className="py-2 sm:py-2.5 px-2 sm:px-2.5 text-right font-mono text-xs font-bold text-indigo-400 whitespace-nowrap">
                        <div>{r.max_concurrent} vessels</div>
                        <div className="font-normal text-[10px] text-muted-foreground sm:hidden">
                          at {formatShortTime(r.peak_timestamp)}
                        </div>
                      </TableCell>
                      <TableCell className="py-2 sm:py-2.5 px-2 sm:px-2.5 text-right font-mono text-[10px] text-muted-foreground hidden sm:table-cell whitespace-nowrap">
                        {formatShortTime(r.peak_timestamp)}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
          {renderShowMoreButton("peaks", peaks.length)}
        </Card>
  );

  const renderCardDayOfWeek = () => (
    <Card key="day_of_week" className="w-full min-w-0 max-w-full overflow-hidden">
          <CardHeader className="border-b border-border/60 py-3 px-4">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Calendar className="h-4 w-4 text-amber-400" />
              Day of the Week
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table containerClassName="overflow-hidden">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8 sm:w-9 px-1.5 sm:px-2 text-center">#</TableHead>
                  <TableHead className="px-2 sm:px-2.5">Day</TableHead>
                  <TableHead className="px-2 sm:px-2.5 text-right">Transits</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {daysOfWeek.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={3} className="py-6 text-center text-xs text-muted-foreground">
                      No daily records recorded yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  displayedDays.map((r, i) => (
                    <TableRow key={r.day_name || i}>
                      <TableCell className="py-2 sm:py-2.5 px-1.5 sm:px-2 text-center">{getRankBadge(i)}</TableCell>
                      <TableCell className="py-2 sm:py-2.5 px-2 sm:px-2.5 min-w-0">
                        <div className="font-medium text-foreground text-xs leading-snug truncate">
                          {r.day_name}
                        </div>
                        <div className="font-mono text-[10px] text-muted-foreground mt-0.5">
                          {r.unique_vessels} ship{r.unique_vessels === 1 ? "" : "s"}
                        </div>
                      </TableCell>
                      <TableCell className="py-2 sm:py-2.5 px-2 sm:px-2.5 text-right font-mono text-xs font-bold text-amber-400 whitespace-nowrap">
                        <div>{r.transit_count}</div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
          {renderShowMoreButton("days", daysOfWeek.length)}
        </Card>
  );

  const renderCardRecentTransits = () => (
    <div key="recent_transits" className="col-span-1 md:col-span-2 xl:col-span-3 w-full min-w-0 max-w-full">
      <RecentTransitsPanel recentTransits={recentTransits || null} onSelectVessel={onSelectVessel} />
    </div>
  );

  const renderCard = (id: DashboardTableId) => {
    switch (id) {
      case "recent_transits":
        return renderCardRecentTransits();
      case "frequent":
        return renderCardFrequent();
      case "fastest":
        return renderCardFastest();
      case "longest":
        return renderCardLongest();
      case "widest":
        return renderCardWidest();
      case "deepest_draught":
        return renderCardDeepestDraught();
      case "closest":
        return renderCardClosest();
      case "time_in_zone":
        return renderCardTimeInZone();
      case "longest_moored":
        return renderCardLongestMoored();
      case "flag":
        return renderCardFlag();
      case "category":
        return renderCardCategory();
      case "peak_ships":
        return renderCardPeakShips();
      case "day_of_week":
        return renderCardDayOfWeek();
      default:
        return null;
    }
  };

  const visibleItems = activeLayout.filter((i) => i.visible);

  return (
    <>
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 w-full min-w-0 max-w-full">
        {visibleItems.length === 0 ? (
          <div className="col-span-1 md:col-span-2 xl:col-span-3 rounded-lg border border-dashed border-border/80 bg-card/40 p-8 text-center">
            <LayoutDashboard className="mx-auto h-8 w-8 text-muted-foreground/60 mb-2" />
            <div className="text-sm font-medium text-foreground">All dashboard tables are hidden</div>
            <p className="text-xs text-muted-foreground mt-1">
              You can customize which tables are displayed in Settings &gt; Dashboard Layout.
            </p>
          </div>
        ) : (
          visibleItems.map((item) => renderCard(item.id))
        )}
      </section>

{!onSelectVessel && (
        <VesselInspectorDialog
          vessel={internalSelectedVessel}
          open={Boolean(internalSelectedVessel)}
          onOpenChange={(open) => {
            if (!open) setInternalSelectedVessel(null);
          }}
        />
      )}
    </>
  );
};
