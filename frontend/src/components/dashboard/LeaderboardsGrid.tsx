import React, { useState } from "react";
import {
  RotateCcw,
  Zap,
  Anchor,
  TrendingUp,
  Ruler,
  Crosshair,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
} from "@/components/ui/card";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { VesselInspectorDialog } from "@/components/dashboard/VesselInspectorDialog";
import {
  formatDuration,
  formatShortTime,
  formatVesselType,
} from "@/lib/formatters";
import type { LeaderboardsData, LiveVessel } from "@/types/shipsy";

interface LeaderboardsGridProps {
  leaderboards: LeaderboardsData | null;
}

export const LeaderboardsGrid: React.FC<LeaderboardsGridProps> = ({
  leaderboards,
}) => {
  const [selectedVessel, setSelectedVessel] = useState<LiveVessel | null>(null);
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
    cpa?: number | null
  ) => {
    setSelectedVessel({
      mmsi,
      vessel_name: name,
      vessel_type: type,
      vessel_class: "Class A",
      latitude: 0,
      longitude: 0,
      sog: sog ?? null,
      cog: null,
      heading: null,
      nav_status_string: "Completed Transit",
      icon: "mdi:ferry",
      first_seen: new Date().toISOString(),
      last_seen: new Date().toISOString(),
      spotted_time: new Date().toISOString(),
      duration_seconds: 0,
      idle_seconds: 0,
      max_sog_knots: sog ?? 0,
      min_distance_km: cpa ?? 0,
      current_distance_km: cpa ?? 0,
      was_moored: false,
      moored_seconds: 0,
      ping_count: 1,
      ship_length: length,
      photo_urls: [
        `/api/photos/${mmsi}/1`,
      ],
    });
  };

  const frequent = leaderboards?.most_frequent_vessels || [];
  const fastest = leaderboards?.fastest_transits || [];
  const moored = leaderboards?.longest_moored_vessels || [];
  const peaks = leaderboards?.peak_concurrency?.hourly_peaks || [];
  const longest = leaderboards?.longest_ships || [];
  const cpaList = leaderboards?.closest_cpa || leaderboards?.cpa_leaderboard || [];

  const displayedFrequent = expandedCards["frequent"] ? frequent.slice(0, 10) : frequent.slice(0, 3);
  const displayedFastest = expandedCards["fastest"] ? fastest.slice(0, 10) : fastest.slice(0, 3);
  const displayedMoored = expandedCards["moored"] ? moored.slice(0, 10) : moored.slice(0, 3);
  const displayedPeaks = expandedCards["peaks"] ? peaks.slice(0, 10) : peaks.slice(0, 3);
  const displayedLongest = expandedCards["longest"] ? longest.slice(0, 10) : longest.slice(0, 3);
  const displayedCpa = expandedCards["cpa"] ? cpaList.slice(0, 10) : cpaList.slice(0, 3);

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

  return (
    <>
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 w-full min-w-0 max-w-full">
        {/* 1. Most Frequent Vessels */}
        <Card className="w-full min-w-0 max-w-full overflow-hidden">
          <CardHeader className="border-b border-border/60 py-3 px-4">
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <RotateCcw className="h-4 w-4 text-sky-400" />
                Most Frequent Vessels
              </CardTitle>
              <Badge variant="secondary" className="font-mono text-[10px]">
                Count
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8 sm:w-10">#</TableHead>
                  <TableHead>Vessel</TableHead>
                  <TableHead className="text-right">Transits</TableHead>
                  <TableHead className="text-right hidden sm:table-cell">Total Time</TableHead>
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
                        openInspector(r.mmsi, r.vessel_name, r.vessel_type, null, r.top_speed_knots, r.closest_approach_km)
                      }
                    >
                      <TableCell className="py-2 sm:py-2.5">{getRankBadge(i)}</TableCell>
                      <TableCell className="py-2 sm:py-2.5">
                        <div className="font-medium text-foreground text-xs leading-snug truncate max-w-[120px] sm:max-w-none">
                          {r.vessel_name}
                        </div>
                        <div className="flex items-center gap-1 font-mono text-[10px] text-muted-foreground">
                          <span>MMSI {r.mmsi}</span>
                          <span>•</span>
                          <span>{formatVesselType(r.vessel_type)}</span>
                        </div>
                      </TableCell>
                      <TableCell className="py-2 sm:py-2.5 text-right font-mono text-xs font-semibold text-sky-400">
                        <div>{r.transit_count}</div>
                        <div className="font-normal text-[10px] text-muted-foreground sm:hidden">
                          {formatDuration(r.total_duration_seconds)}
                        </div>
                      </TableCell>
                      <TableCell className="py-2 sm:py-2.5 text-right font-mono text-xs text-muted-foreground hidden sm:table-cell">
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

        {/* 2. Fastest Ships */}
        <Card className="w-full min-w-0 max-w-full overflow-hidden">
          <CardHeader className="border-b border-border/60 py-3 px-4">
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <Zap className="h-4 w-4 text-amber-400" />
                Fastest Ships
              </CardTitle>
              <Badge variant="secondary" className="font-mono text-[10px]">
                Knots
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8 sm:w-10">#</TableHead>
                  <TableHead>Vessel</TableHead>
                  <TableHead className="text-right">Max Speed</TableHead>
                  <TableHead className="text-right hidden sm:table-cell">Distance</TableHead>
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
                        openInspector(r.mmsi, r.vessel_name, r.vessel_type, null, r.max_sog_knots, r.min_distance_km)
                      }
                    >
                      <TableCell className="py-2 sm:py-2.5">{getRankBadge(i)}</TableCell>
                      <TableCell className="py-2 sm:py-2.5">
                        <div className="font-medium text-foreground text-xs leading-snug truncate max-w-[120px] sm:max-w-none">
                          {r.vessel_name}
                        </div>
                        <div className="flex items-center gap-1 font-mono text-[10px] text-muted-foreground">
                          <span>MMSI {r.mmsi}</span>
                          <span>•</span>
                          <span>{formatVesselType(r.vessel_type)}</span>
                        </div>
                      </TableCell>
                      <TableCell className="py-2 sm:py-2.5 text-right font-mono text-xs font-bold text-amber-400">
                        <div>{Number(r.max_sog_knots).toFixed(1)} kn</div>
                        <div className="font-normal text-[10px] text-muted-foreground sm:hidden">
                          {r.min_distance_km !== null ? `${Number(r.min_distance_km).toFixed(2)} km` : "—"}
                        </div>
                      </TableCell>
                      <TableCell className="py-2 sm:py-2.5 text-right font-mono text-xs text-muted-foreground hidden sm:table-cell">
                        {r.min_distance_km !== null ? `${Number(r.min_distance_km).toFixed(2)} km` : "—"}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
          {renderShowMoreButton("fastest", fastest.length)}
        </Card>

        {/* 3. Longest Moored Vessels */}
        <Card className="w-full min-w-0 max-w-full overflow-hidden">
          <CardHeader className="border-b border-border/60 py-3 px-4">
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <Anchor className="h-4 w-4 text-emerald-400" />
                Longest Moored
              </CardTitle>
              <Badge variant="secondary" className="font-mono text-[10px]">
                &lt; 0.5 Knots
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8 sm:w-10">#</TableHead>
                  <TableHead>Vessel</TableHead>
                  <TableHead className="text-right">Moored Time</TableHead>
                  <TableHead className="text-right hidden sm:table-cell">Total Duration</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {moored.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-6 text-center text-xs text-muted-foreground">
                      No moored transits recorded yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  displayedMoored.map((r, i) => (
                    <TableRow
                      key={r.id || `${r.mmsi}-${i}`}
                      className="cursor-pointer hover:bg-muted/40"
                      onClick={() =>
                        openInspector(r.mmsi, r.vessel_name, r.vessel_type, null, null, r.min_distance_km)
                      }
                    >
                      <TableCell className="py-2 sm:py-2.5">{getRankBadge(i)}</TableCell>
                      <TableCell className="py-2 sm:py-2.5">
                        <div className="font-medium text-foreground text-xs leading-snug truncate max-w-[120px] sm:max-w-none">
                          {r.vessel_name}
                        </div>
                        <div className="font-mono text-[10px] text-muted-foreground">
                          MMSI {r.mmsi}
                        </div>
                      </TableCell>
                      <TableCell className="py-2 sm:py-2.5 text-right font-mono text-xs font-semibold text-emerald-400">
                        <div>{formatDuration(r.moored_duration_seconds)}</div>
                        <div className="font-normal text-[10px] text-muted-foreground sm:hidden">
                          tot {formatDuration(r.duration_seconds)}
                        </div>
                      </TableCell>
                      <TableCell className="py-2 sm:py-2.5 text-right font-mono text-xs text-muted-foreground hidden sm:table-cell">
                        {formatDuration(r.duration_seconds)}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
          {renderShowMoreButton("moored", moored.length)}
        </Card>

        {/* 4. Peak Hourly Concurrency */}
        <Card className="w-full min-w-0 max-w-full overflow-hidden">
          <CardHeader className="border-b border-border/60 py-3 px-4">
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <TrendingUp className="h-4 w-4 text-indigo-400" />
                Peak Ships
              </CardTitle>
              <Badge variant="secondary" className="font-mono text-[10px]">
                Hourly Window
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8 sm:w-10">#</TableHead>
                  <TableHead>Hour Window (UTC)</TableHead>
                  <TableHead className="text-right">Peak Vessels</TableHead>
                  <TableHead className="text-right hidden sm:table-cell">Recorded At</TableHead>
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
                      <TableCell className="py-2 sm:py-2.5">{getRankBadge(i)}</TableCell>
                      <TableCell className="py-2 sm:py-2.5 font-mono text-xs">
                        {formatShortTime(r.hour_start)}
                      </TableCell>
                      <TableCell className="py-2 sm:py-2.5 text-right font-mono text-xs font-bold text-indigo-400">
                        <div>{r.max_concurrent} vessels</div>
                        <div className="font-normal text-[10px] text-muted-foreground sm:hidden">
                          at {formatShortTime(r.peak_timestamp)}
                        </div>
                      </TableCell>
                      <TableCell className="py-2 sm:py-2.5 text-right font-mono text-[10px] text-muted-foreground hidden sm:table-cell">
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

        {/* 5. Longest Ships */}
        <Card className="w-full min-w-0 max-w-full overflow-hidden">
          <CardHeader className="border-b border-border/60 py-3 px-4">
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <Ruler className="h-4 w-4 text-purple-400" />
                Longest Ships
              </CardTitle>
              <Badge variant="secondary" className="font-mono text-[10px]">
                Meters
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8 sm:w-10">#</TableHead>
                  <TableHead>Vessel</TableHead>
                  <TableHead className="text-right">Length</TableHead>
                  <TableHead className="text-right hidden sm:table-cell">Max Speed</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {longest.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-6 text-center text-xs text-muted-foreground">
                      No ship length records yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  displayedLongest.map((r, i) => (
                    <TableRow
                      key={r.id || `${r.mmsi}-${i}`}
                      className="cursor-pointer hover:bg-muted/40"
                      onClick={() =>
                        openInspector(r.mmsi, r.vessel_name, r.vessel_type, r.ship_length, r.max_sog_knots, r.min_distance_km)
                      }
                    >
                      <TableCell className="py-2 sm:py-2.5">{getRankBadge(i)}</TableCell>
                      <TableCell className="py-2 sm:py-2.5">
                        <div className="font-medium text-foreground text-xs leading-snug truncate max-w-[120px] sm:max-w-none">
                          {r.vessel_name}
                        </div>
                        <div className="flex items-center gap-1 font-mono text-[10px] text-muted-foreground">
                          <span>MMSI {r.mmsi}</span>
                          <span>•</span>
                          <span>{formatVesselType(r.vessel_type)}</span>
                        </div>
                      </TableCell>
                      <TableCell className="py-2 sm:py-2.5 text-right font-mono text-xs font-bold text-purple-400">
                        <div>{r.ship_length} m</div>
                        <div className="font-normal text-[10px] text-muted-foreground sm:hidden">
                          {r.max_sog_knots !== null ? `${Number(r.max_sog_knots).toFixed(1)} kn` : "—"}
                        </div>
                      </TableCell>
                      <TableCell className="py-2 sm:py-2.5 text-right font-mono text-xs text-muted-foreground hidden sm:table-cell">
                        {r.max_sog_knots !== null ? `${Number(r.max_sog_knots).toFixed(1)} kn` : "—"}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
          {renderShowMoreButton("longest", longest.length)}
        </Card>

        {/* 6. Closest Distance */}
        <Card className="w-full min-w-0 max-w-full overflow-hidden">
          <CardHeader className="border-b border-border/60 py-3 px-4">
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <Crosshair className="h-4 w-4 text-emerald-400" />
                Closest Distance
              </CardTitle>
              <Badge variant="secondary" className="font-mono text-[10px]">
                Distance
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8 sm:w-10">#</TableHead>
                  <TableHead>Vessel</TableHead>
                  <TableHead className="text-right">Closest Distance</TableHead>
                  <TableHead className="text-right hidden sm:table-cell">Length</TableHead>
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
                        openInspector(r.mmsi, r.vessel_name, r.vessel_type, r.ship_length, r.max_sog_knots, r.min_distance_km)
                      }
                    >
                      <TableCell className="py-2 sm:py-2.5">{getRankBadge(i)}</TableCell>
                      <TableCell className="py-2 sm:py-2.5">
                        <div className="font-medium text-foreground text-xs leading-snug truncate max-w-[120px] sm:max-w-none">
                          {r.vessel_name}
                        </div>
                        <div className="flex items-center gap-1 font-mono text-[10px] text-muted-foreground">
                          <span>MMSI {r.mmsi}</span>
                          <span>•</span>
                          <span>{formatVesselType(r.vessel_type)}</span>
                        </div>
                      </TableCell>
                      <TableCell className="py-2 sm:py-2.5 text-right font-mono text-xs font-bold text-emerald-400">
                        <div>{Number(r.min_distance_km).toFixed(2)} km</div>
                        <div className="font-normal text-[10px] text-muted-foreground sm:hidden">
                          {r.ship_length ? `${r.ship_length} m` : "—"}
                        </div>
                      </TableCell>
                      <TableCell className="py-2 sm:py-2.5 text-right font-mono text-xs text-muted-foreground hidden sm:table-cell">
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
      </section>

      <VesselInspectorDialog
        vessel={selectedVessel}
        open={Boolean(selectedVessel)}
        onOpenChange={(open) => {
          if (!open) setSelectedVessel(null);
        }}
      />
    </>
  );
};
