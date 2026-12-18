import React, { useState } from "react";
import { History, Download, ChevronLeft, ChevronRight } from "lucide-react";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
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
  formatTidePassage,
  formatVesselName,
  formatVesselType,
  parseHeading,
} from "@/lib/formatters";
import { apiUrl, resolvePhotoUrl } from "@/lib/api";
import type { CompletedTransit, LiveVessel, RecentTransitsResponse } from "@/types/nore";

interface RecentTransitsPanelProps {
  recentTransits: RecentTransitsResponse | null;
  onSelectVessel?: (vessel: LiveVessel) => void;
  tidesEnabled?: boolean;
  tideUnit?: string;
}

export const RecentTransitsPanel: React.FC<RecentTransitsPanelProps> = ({
  recentTransits,
  onSelectVessel,
  tidesEnabled = true,
  tideUnit = "m",
}) => {
  const [internalSelectedVessel, setInternalSelectedVessel] = useState<LiveVessel | null>(null);
  const [currentPage, setCurrentPage] = useState(1);

  const isLoading = recentTransits === null;
  const rawTransits = recentTransits?.transits || [];
  // Cap to the last 50 ships
  const transits = rawTransits.slice(0, 50);
  const count = recentTransits?.count ?? rawTransits.length;

  const PAGE_SIZE = 10;
  const totalPages = Math.max(1, Math.ceil(transits.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (safePage - 1) * PAGE_SIZE;
  const paginatedTransits = transits.slice(startIndex, startIndex + PAGE_SIZE);

  const exportCsv = () => {
    if (!transits.length) return;
    const headers = [
      "ID",
      "MMSI",
      "Vessel Name",
      "Type",
      "Class",
      "Start Time",
      "End Time",
      "Duration (s)",
      "Max SOG (kn)",
      "Distance (km)",
      "Was Moored",
      "Moored Sec",
      ...(tidesEnabled ? ["Tide Height (m)", "Tide State"] : []),
    ];
    const rows = transits.map((t) => [
      t.id,
      t.mmsi,
      `"${(t.vessel_name || "").replace(/"/g, '""')}"`,
      `"${t.vessel_type || ""}"`,
      t.vessel_class || "Class A",
      t.start_time,
      t.end_time,
      t.duration_seconds,
      t.max_sog_knots ?? "",
      t.min_distance_km ?? "",
      t.was_moored ? 1 : 0,
      t.moored_duration_seconds,
      ...(tidesEnabled ? [t.tide_height_m ?? "", t.tide_state ?? ""] : []),
    ]);
    const csvContent =
      "data:text/csv;charset=utf-8," +
      [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute(
      "download",
      `nore_recent_transits_${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const openInspector = (t: CompletedTransit) => {
    const vessel: LiveVessel = {
      mmsi: t.mmsi,
      vessel_name: t.vessel_name,
      vessel_type: t.vessel_type,
      vessel_class: t.vessel_class || "Class A",
      latitude: 0,
      longitude: 0,
      sog: t.is_live ? t.max_sog_knots : null,
      cog: t.cog ?? null,
      heading: t.heading ?? null,
      nav_status_string: t.is_live ? (t.was_moored ? "Moored" : "Under way") : "",
      icon: "mdi:ferry",
      first_seen: t.start_time,
      last_seen: t.end_time,
      spotted_time: t.end_time,
      duration_seconds: t.duration_seconds,
      idle_seconds: 0,
      max_sog_knots: t.max_sog_knots || 0,
      min_distance_km: t.min_distance_km || 0,
      current_distance_km: t.min_distance_km || 0,
      was_moored: Boolean(t.was_moored),
      moored_seconds: t.moored_duration_seconds,
      ping_count: 1,
      destination: t.destination,
      imo_number: t.imo_number,
      call_sign: t.call_sign,
      ship_length: t.ship_length,
      ship_width: t.ship_width,
      draught: t.draught,
      total_transits: t.total_transits || 1,
      is_live: Boolean(t.is_live),
      tide_height_m: t.tide_height_m ?? null,
      tide_state: t.tide_state ?? null,
      photo_urls:
        t.photo_urls && t.photo_urls.length > 0
          ? t.photo_urls.map(resolvePhotoUrl)
          : [resolvePhotoUrl(`/api/photos/${t.mmsi}/1`)],
    };
    if (onSelectVessel) {
      onSelectVessel(vessel);
    } else {
      setInternalSelectedVessel(vessel);
    }
  };

  return (
    <>
      <Card className="w-full min-w-0 max-w-full overflow-hidden">
        <CardHeader className="border-b border-border/60 pb-3 px-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
                <History className="h-4 w-4 text-sky-400" />
                <span>Recent Passings</span>
                {isLoading ? (
                  <span className="inline-block h-5 w-20 animate-pulse rounded-full bg-muted" />
                ) : (
                  <Badge variant="secondary" className="font-mono text-xs">
                    {count} transits
                  </Badge>
                )}
              </CardTitle>
              <CardDescription className="text-xs">
                Historical record of vessel transits
              </CardDescription>
            </div>
            {transits.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={exportCsv}
                className="gap-1.5 text-xs h-8"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export CSV</span>
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="space-y-3 p-4 sm:p-6">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-10 w-full animate-pulse rounded-md bg-muted/60" />
              ))}
            </div>
          ) : transits.length === 0 ? (
            <div className="py-12 px-4 text-center text-xs text-muted-foreground">
              Transits will appear here as vessels are recorded.
            </div>
          ) : (
            <>
              {/* Desktop Table View */}
              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Vessel</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Entered</TableHead>
                      <TableHead>Exited</TableHead>
                      <TableHead>Duration</TableHead>
                      <TableHead>Max SOG</TableHead>
                      <TableHead>Distance</TableHead>
                      {tidesEnabled && <TableHead>Tide</TableHead>}
                      <TableHead>Moored</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paginatedTransits.map((t) => (
                      <TableRow
                        key={t.id}
                        onClick={() => openInspector(t)}
                        className="cursor-pointer hover:bg-muted/40"
                      >
                        <TableCell>
                          <div className="font-semibold text-foreground text-xs">
                            {formatVesselName(t.vessel_name, t.mmsi)}
                          </div>
                          <div className="font-mono text-[10px] text-muted-foreground">
                            MMSI {String(t.mmsi).trim()}
                            {t.ship_length ? ` • ${t.ship_length}m` : ""}
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant="secondary" className="text-[10px]">
                            {formatVesselType(t.vessel_type)}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {formatShortTime(t.start_time)}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {t.is_live ? (
                            <Badge variant="outline" className="text-emerald-500 border-emerald-500/40 text-[10px]">
                              In View
                            </Badge>
                          ) : (
                            formatShortTime(t.end_time)
                          )}
                        </TableCell>
                        <TableCell className="font-mono text-xs font-semibold text-foreground">
                          {formatDuration(t.duration_seconds)}
                        </TableCell>
                        <TableCell className="font-mono text-xs font-semibold text-sky-400">
                          {t.max_sog_knots !== null
                            ? `${Number(t.max_sog_knots).toFixed(1)} kn`
                            : "—"}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {t.min_distance_km !== null
                            ? `${Number(t.min_distance_km).toFixed(2)} km`
                            : "—"}
                        </TableCell>
                        {tidesEnabled && (
                          <TableCell className="font-mono text-xs text-muted-foreground whitespace-nowrap">
                            {(() => {
                              const tideInfo = formatTidePassage(
                                t.tide_height_m,
                                t.tide_state,
                                tideUnit
                              );
                              if (!tideInfo) return "—";
                              return (
                                <span className="inline-flex items-center gap-1">
                                  <span className="text-foreground font-medium">
                                    {tideInfo.heightLabel}
                                  </span>
                                  {tideInfo.stateLabel && (
                                    <span
                                      className={
                                        tideInfo.stateLabel === "Rising"
                                          ? "text-sky-500 dark:text-sky-400"
                                          : "text-amber-500 dark:text-amber-400"
                                      }
                                    >
                                      {tideInfo.arrow} {tideInfo.stateLabel}
                                    </span>
                                  )}
                                </span>
                              );
                            })()}
                          </TableCell>
                        )}
                        <TableCell>
                          {t.was_moored ? (
                            <span className="font-mono text-xs font-medium text-amber-500">
                              {formatDuration(t.moored_duration_seconds)}
                            </span>
                          ) : (
                            <span className="font-mono text-xs text-muted-foreground">
                              No
                            </span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* Mobile Card Deck View */}
              <div className="flex flex-col gap-2.5 p-3 md:hidden">
                {paginatedTransits.map((t) => (
                  <div
                    key={t.id}
                    onClick={() => openInspector(t)}
                    className="flex flex-col gap-2 rounded-lg border border-border bg-background/60 p-3 transition-colors hover:border-sky-500/40 cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-foreground">
                          {formatVesselName(t.vessel_name, t.mmsi)}
                        </div>
                        <div className="font-mono text-[10px] text-muted-foreground">
                          MMSI {String(t.mmsi).trim()} • {t.ship_length ? `${t.ship_length}m` : ""}{t.ship_width ? ` × ${t.ship_width}m` : ""}{t.ship_length || t.ship_width ? " • " : ""}
                          {formatVesselType(t.vessel_type)}
                        </div>
                      </div>
                      {t.was_moored ? (
                        <Badge variant="moored" className="text-[10px]">
                          Moored
                        </Badge>
                      ) : (
                        <Badge variant="secondary" className="text-[10px]">
                          Transit
                        </Badge>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2 rounded-md border border-border/60 bg-card/60 p-2 font-mono text-[11px]">
                      <div>
                        <div className="text-[9px] uppercase text-muted-foreground">
                          Duration
                        </div>
                        <div className="font-semibold text-foreground">
                          {formatDuration(t.duration_seconds)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[9px] uppercase text-muted-foreground">
                          Heading
                        </div>
                        {(() => {
                          const hInfo = parseHeading(t.heading, t.cog);
                          if (!hInfo) {
                            return <div className="font-semibold text-foreground">—</div>;
                          }
                          if (hInfo.isPrioritised && hInfo.relativeLabel) {
                            return (
                              <>
                                <div className="font-semibold text-foreground leading-tight truncate">
                                  {hInfo.relativeLabel}
                                </div>
                                <div className="font-mono text-[10px] text-muted-foreground mt-0.5 truncate">
                                  {hInfo.cardinal} ({hInfo.degrees}°)
                                </div>
                              </>
                            );
                          }
                          if (hInfo.relativeEnabled && hInfo.relativeLabel) {
                            return (
                              <>
                                <div className="font-semibold text-foreground leading-tight truncate">
                                  {hInfo.cardinal}{" "}
                                  <span className="text-[9px] font-normal text-muted-foreground">
                                    ({hInfo.degrees}°)
                                  </span>
                                </div>
                                <div className="font-mono text-[10px] text-muted-foreground mt-0.5 truncate">
                                  {hInfo.relativeLabel}
                                </div>
                              </>
                            );
                          }
                          return (
                            <div className="font-semibold text-foreground leading-tight truncate">
                              {hInfo.cardinal}{" "}
                              <span className="text-[9px] font-normal text-muted-foreground">
                                ({hInfo.degrees}°)
                              </span>
                            </div>
                          );
                        })()}
                      </div>
                      <div>
                        <div className="text-[9px] uppercase text-muted-foreground">
                          Max SOG
                        </div>
                        <div className="font-semibold text-sky-400">
                          {t.max_sog_knots !== null
                            ? `${Number(t.max_sog_knots).toFixed(1)} kn`
                            : "—"}
                        </div>
                      </div>
                      <div>
                        <div className="text-[9px] uppercase text-muted-foreground">
                          Distance
                        </div>
                        <div className="font-semibold text-muted-foreground">
                          {t.min_distance_km !== null
                            ? `${Number(t.min_distance_km).toFixed(2)} km`
                            : "—"}
                        </div>
                      </div>
                      {tidesEnabled && (
                        <div>
                          <div className="text-[9px] uppercase text-muted-foreground">
                            Tide
                          </div>
                          <div className="font-semibold text-foreground truncate">
                            {(() => {
                              const tideInfo = formatTidePassage(
                                t.tide_height_m,
                                t.tide_state,
                                tideUnit
                              );
                              if (!tideInfo) return "—";
                              return (
                                <span>
                                  {tideInfo.heightLabel}{" "}
                                  {tideInfo.stateLabel && (
                                    <span
                                      className={
                                        tideInfo.stateLabel === "Rising"
                                          ? "text-sky-500 dark:text-sky-400"
                                          : "text-amber-500 dark:text-amber-400"
                                      }
                                    >
                                      {tideInfo.arrow} {tideInfo.stateLabel}
                                    </span>
                                  )}
                                </span>
                              );
                            })()}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between font-mono text-[10px] text-muted-foreground pt-0.5">
                      <span>Entered: {formatShortTime(t.start_time)}</span>
                      <span>Exited: {t.is_live ? "In View" : formatShortTime(t.end_time)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </CardContent>

        {transits.length > PAGE_SIZE && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-border/60 px-4 py-3 sm:px-6 bg-muted/5">
            <div className="font-mono text-xs text-muted-foreground">
              Showing <span className="font-semibold text-foreground">{startIndex + 1}</span>–
              <span className="font-semibold text-foreground">
                {Math.min(startIndex + PAGE_SIZE, transits.length)}
              </span> of{" "}
              <span className="font-semibold text-foreground">{transits.length}</span> transits
              {rawTransits.length > 50 && (
                <span className="text-[11px] text-muted-foreground ml-1">(last 50)</span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                className="h-8 gap-1 text-xs"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Previous</span>
              </Button>

              <div className="flex items-center gap-1">
                {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((pageNum) => (
                  <Button
                    key={pageNum}
                    variant={pageNum === safePage ? "default" : "outline"}
                    size="sm"
                    onClick={() => setCurrentPage(pageNum)}
                    className="h-8 w-8 p-0 text-xs font-mono"
                  >
                    {pageNum}
                  </Button>
                ))}
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                className="h-8 gap-1 text-xs"
              >
                <span className="hidden sm:inline">Next</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        )}
      </Card>

      {!onSelectVessel && (
        <VesselInspectorDialog
          vessel={internalSelectedVessel}
          open={Boolean(internalSelectedVessel)}
          tideUnit={tideUnit}
          onOpenChange={(open) => {
            if (!open) setInternalSelectedVessel(null);
          }}
        />
      )}
    </>
  );
};
