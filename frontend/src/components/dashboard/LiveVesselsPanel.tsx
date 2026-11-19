import React, { useState, useEffect, useRef, useCallback, Suspense } from "react";
import { Ship, MapPin, ArrowRight } from "lucide-react";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { VesselInspectorDialog } from "@/components/dashboard/VesselInspectorDialog";
import { NavStatusBadge } from "@/components/dashboard/NavStatusBadge";

const LiveVesselsMap = React.lazy(() =>
  import("@/components/dashboard/LiveVesselsMap").then((m) => ({ default: m.LiveVesselsMap }))
);
import {
  formatDuration,
  formatNavStatus,
  formatVesselName,
  formatVesselType,
  hasMooredStatusMismatch,
  isVesselCurrentlyMoored,
  parseHeading,
} from "@/lib/formatters";
import { apiUrl, resolvePhotoUrl } from "@/lib/api";
import type { LiveSnapshot, LiveVessel } from "@/types/shipsy";

interface LiveVesselsPanelProps {
  live: LiveSnapshot | null;
  onSelectVessel?: (vessel: LiveVessel) => void;
  onConfigureTrackingArea?: () => void;
}

const MAP_MINIMIZED_STORAGE_KEY = "shipsy_map_minimized";

const VesselThumbnail: React.FC<{ vessel: LiveVessel }> = ({ vessel }) => {
  const [hasError, setHasError] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [cacheBuster, setCacheBuster] = useState<number>(0);
  const retryTimeoutRef = useRef<number | null>(null);

  const rawUrl =
    vessel.photo_urls && vessel.photo_urls.length > 0
      ? vessel.photo_urls[0]
      : `/api/photos/${vessel.mmsi}/1`;
  const basePhotoUrl = resolvePhotoUrl(rawUrl);

  useEffect(() => {
    setHasError(false);
    setIsLoaded(false);
    setRetryCount(0);
    setCacheBuster(0);
    if (retryTimeoutRef.current !== null) {
      window.clearTimeout(retryTimeoutRef.current);
      retryTimeoutRef.current = null;
    }
  }, [vessel.mmsi, vessel.photo_urls?.[0]]);

  useEffect(() => {
    return () => {
      if (retryTimeoutRef.current !== null) {
        window.clearTimeout(retryTimeoutRef.current);
      }
    };
  }, []);

  const handleError = () => {
    setIsLoaded(false);
    setHasError(true);
    if (retryCount < 4) {
      const delay = Math.min(8000, (retryCount + 1) * 2000);
      if (retryTimeoutRef.current !== null) {
        window.clearTimeout(retryTimeoutRef.current);
      }
      retryTimeoutRef.current = window.setTimeout(() => {
        setRetryCount((prev) => prev + 1);
        setCacheBuster(Date.now());
        setHasError(false);
      }, delay);
    }
  };

  const handleLoad = () => {
    setIsLoaded(true);
    setHasError(false);
    if (retryTimeoutRef.current !== null) {
      window.clearTimeout(retryTimeoutRef.current);
      retryTimeoutRef.current = null;
    }
  };

  const currentSrc = cacheBuster
    ? `${basePhotoUrl}${basePhotoUrl.includes("?") ? "&" : "?"}retry=${retryCount}&t=${cacheBuster}`
    : basePhotoUrl;

  return (
    <div className="relative flex h-10 w-14 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-muted">
      {!isLoaded && <Ship className="h-4 w-4 text-sky-400/60" />}
      {!hasError && (
        <img
          key={currentSrc}
          src={currentSrc}
          alt={formatVesselName(vessel.vessel_name)}
          className={
            isLoaded
              ? "h-full w-full object-cover"
              : "absolute inset-0 h-full w-full object-cover opacity-0 pointer-events-none"
          }
          onLoad={handleLoad}
          onError={handleError}
        />
      )}
    </div>
  );
};

export const LiveVesselsPanel: React.FC<LiveVesselsPanelProps> = ({
  live,
  onSelectVessel,
  onConfigureTrackingArea,
}) => {
  const [internalSelectedVessel, setInternalSelectedVessel] = useState<LiveVessel | null>(null);
  const handleVesselClick = useCallback(
    (v: LiveVessel) => {
      const vessel = { ...v, is_live: true };
      if (onSelectVessel) {
        onSelectVessel(vessel);
      } else {
        setInternalSelectedVessel(vessel);
      }
    },
    [onSelectVessel]
  );
  const [mapMinimized, setMapMinimized] = useState<boolean>(() => {
    try {
      return localStorage.getItem(MAP_MINIMIZED_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });

  const handleToggleMinimize = () => {
    setMapMinimized((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(MAP_MINIMIZED_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const vessels = live?.vessels || [];
  const count = live?.count ?? vessels.length;

  const isTrackingAreaUnset =
    live?.geofence?.has_home_location === false &&
    live?.geofence?.mode !== "NONE";
  const droppedCount = live?.ingestion?.outside_geofence_dropped ?? 0;
  const totalMsgs = live?.ingestion?.total_messages_received ?? 0;
  const isReceivingShips = droppedCount > 0 || totalMsgs > 0;

  if (vessels.length === 0) {
    if (isTrackingAreaUnset && isReceivingShips) {
      return (
        <Card className="w-full min-w-0 max-w-full overflow-hidden border-amber-500/40 bg-card">
          <CardContent className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4">
            <div className="flex items-start sm:items-center gap-3 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-500">
                <MapPin className="h-4 w-4" />
              </div>
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse shrink-0" />
                  <span className="text-sm font-semibold text-foreground">
                    Receiving ships — no tracking area selected
                  </span>
                  {droppedCount > 0 && (
                    <Badge variant="outline" className="font-mono text-[11px] border-amber-500/40 text-amber-600 dark:text-amber-400 bg-amber-500/10">
                      {droppedCount.toLocaleString()} filtered
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {droppedCount > 0
                    ? "Incoming AIS vessels are being filtered out until you set a Home Location and Tracking Area."
                    : `AIS data is arriving (${totalMsgs.toLocaleString()} msgs). Set a Home Location and Tracking Area to display ships here.`}
                </p>
              </div>
            </div>
            {onConfigureTrackingArea && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onConfigureTrackingArea}
                className="shrink-0 gap-1.5 self-start sm:self-center"
              >
                <span>Set Tracking Area</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            )}
          </CardContent>
        </Card>
      );
    }
    return null;
  }

  return (
    <>
      <div
        className={
          mapMinimized
            ? "flex flex-col gap-3 w-full min-w-0 max-w-full"
            : "grid grid-cols-1 lg:grid-cols-2 gap-4 items-start lg:items-stretch w-full min-w-0 max-w-full"
        }
      >
        {/* Currently in View Card (Half width on desktop when map is open, full width when map is minimised) */}
        <Card
          className={`w-full min-w-0 max-w-full overflow-hidden border-sky-500/35 flex flex-col ${
            mapMinimized ? "" : "lg:h-full lg:max-h-[580px]"
          }`}
        >
          <CardHeader className="border-b border-border/60 py-3 px-4 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5 min-w-0">
                <CardTitle className="flex items-center gap-2.5 text-base sm:text-lg">
                  <span>🔭 Currently in View</span>
                  <Badge variant="live" className="font-mono text-xs">
                    {count} active
                  </Badge>
                </CardTitle>
                <CardDescription className="text-xs truncate">
                  Vessels actively transmitting AIS telemetry inside the
                  geofenced zone
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent className="p-0 flex-1 flex flex-col min-h-0">
            {/* Desktop View: shadcn/ui Table */}
            <div className="hidden md:flex flex-col flex-1 min-h-0 overflow-hidden">
              <Table
                className="w-full table-fixed"
                containerClassName="flex-1 min-h-0 overflow-y-auto"
              >
                <TableHeader className="sticky top-0 z-10 bg-card/95 backdrop-blur-sm shadow-[0_1px_0_0_hsl(var(--border))]">
                  <TableRow>
                    <TableHead className={mapMinimized ? "w-[30%]" : "w-[40%]"}>Vessel</TableHead>
                    {mapMinimized && <TableHead className="w-[18%]">Type / Class</TableHead>}
                    <TableHead className={mapMinimized ? "w-[14%]" : "w-[20%]"}>Speed (SOG)</TableHead>
                    {mapMinimized && <TableHead className="w-[10%]">Length</TableHead>}
                    <TableHead className={mapMinimized ? "w-[14%]" : "w-[20%]"}>Distance</TableHead>
                    <TableHead className={mapMinimized ? "w-[14%]" : "w-[20%]"}>Status</TableHead>
                    {mapMinimized && <TableHead className="w-[14%]">Time in Zone</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {vessels.map((v) => {
                    const isMoored = isVesselCurrentlyMoored(
                      v.sog,
                      v.nav_status_string
                    );
                    const statusMismatch = hasMooredStatusMismatch(
                      v.sog,
                      v.nav_status_string
                    );

                    return (
                      <TableRow
                        key={v.mmsi}
                        onClick={() => handleVesselClick(v)}
                        className="cursor-pointer"
                      >
                        <TableCell className="overflow-hidden">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <VesselThumbnail vessel={v} />
                            <div className="min-w-0 flex-1">
                              <div className="font-semibold text-foreground truncate">
                                {formatVesselName(v.vessel_name)}
                              </div>
                              <div className="font-mono text-xs text-muted-foreground truncate">
                                MMSI {String(v.mmsi).trim()}
                                {!mapMinimized && v.ship_length
                                  ? ` • ${v.ship_length}m`
                                  : ""}
                                {v.destination ? ` • ${v.destination.trim()}` : ""}
                              </div>
                              {!mapMinimized && (
                                <div className="mt-0.5 flex flex-wrap items-center gap-1">
                                  <Badge
                                    variant="secondary"
                                    className="text-[10px] px-1 py-0 leading-tight truncate max-w-full"
                                  >
                                    {formatVesselType(v.vessel_type)}
                                  </Badge>
                                </div>
                              )}
                            </div>
                          </div>
                        </TableCell>

                        {mapMinimized && (
                          <TableCell className="overflow-hidden">
                            <div className="flex flex-wrap items-center gap-1">
                              <Badge variant="secondary" className="truncate max-w-full">
                                {formatVesselType(v.vessel_type)}
                              </Badge>
                              <Badge
                                variant={
                                  v.vessel_class === "Class B"
                                    ? "purple"
                                    : "outline"
                                }
                              >
                                {v.vessel_class || "Class A"}
                              </Badge>
                            </div>
                          </TableCell>
                        )}

                        <TableCell className="font-mono whitespace-nowrap overflow-hidden">
                          <div className="font-semibold text-foreground">
                            {v.sog !== null && v.sog !== undefined
                              ? `${Number(v.sog).toFixed(1)} kn`
                              : "—"}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            max {Number(v.max_sog_knots || 0).toFixed(1)} kn
                          </div>
                        </TableCell>

                        {mapMinimized && (
                          <TableCell className="font-mono font-semibold whitespace-nowrap overflow-hidden">
                            {v.ship_length ? `${v.ship_length}m` : "—"}
                          </TableCell>
                        )}

                        <TableCell className="font-mono whitespace-nowrap overflow-hidden">
                          <div className="font-semibold text-foreground">
                            {Number(v.current_distance_km).toFixed(2)} km
                          </div>
                          <div className="text-xs text-muted-foreground">
                            Min: {Number(v.min_distance_km).toFixed(2)} km
                          </div>
                        </TableCell>

                        <TableCell className="whitespace-nowrap overflow-hidden">
                          <NavStatusBadge
                            navStatusString={v.nav_status_string}
                            isMoored={isMoored}
                            mooredSeconds={v.moored_seconds}
                            sog={v.sog}
                            statusMismatch={statusMismatch}
                          />
                        </TableCell>

                        {mapMinimized && (
                          <TableCell className="font-mono font-medium whitespace-nowrap overflow-hidden">
                            {formatDuration(v.duration_seconds)}
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            {/* Mobile View: Edge-to-Edge shadcn Card Deck */}
            <div className="flex flex-col gap-3 p-3 md:hidden">
              {vessels.map((v) => {
                const isMoored = isVesselCurrentlyMoored(
                  v.sog,
                  v.nav_status_string
                );
                const statusMismatch = hasMooredStatusMismatch(
                  v.sog,
                  v.nav_status_string
                );

                return (
                  <div
                    key={v.mmsi}
                    onClick={() => handleVesselClick(v)}
                    className="flex flex-col gap-2.5 rounded-lg border border-border bg-background/70 p-3.5 transition-colors hover:border-sky-500/40 active:bg-accent/30 cursor-pointer min-w-0 max-w-full overflow-hidden"
                  >
                    <div className="flex items-start justify-between gap-2 min-w-0">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <VesselThumbnail vessel={v} />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-foreground truncate">
                            {formatVesselName(v.vessel_name)}
                          </div>
                          <div className="font-mono text-[11px] text-muted-foreground truncate">
                            MMSI {String(v.mmsi).trim()}
                            {v.destination ? ` • ${v.destination.trim()}` : ""}
                          </div>
                        </div>
                      </div>
                      <div className="shrink-0">
                        {isMoored || statusMismatch ? (
                          <NavStatusBadge
                            navStatusString={v.nav_status_string}
                            isMoored={isMoored}
                            mooredSeconds={v.moored_seconds}
                            sog={v.sog}
                            statusMismatch={statusMismatch}
                          />
                        ) : (
                          <Badge variant="live">
                            ●{" "}
                            {v.sog !== null
                              ? `${Number(v.sog).toFixed(1)} kn`
                              : "Live"}
                          </Badge>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="secondary">
                        {formatVesselType(v.vessel_type)}
                      </Badge>
                      <Badge
                        variant={
                          v.vessel_class === "Class B" ? "purple" : "outline"
                        }
                      >
                        {v.vessel_class || "Class A"}
                      </Badge>
                      {v.ship_length && (
                        <Badge variant="outline" className="font-mono">
                          {v.ship_length}m
                        </Badge>
                      )}
                      {v.ship_width && (
                        <Badge variant="outline" className="font-mono" title={`Width: ${v.ship_width}m`}>
                          ↔ {v.ship_width}m
                        </Badge>
                      )}
                      {v.draught && v.draught > 0 && (
                        <Badge variant="outline" className="font-mono" title={`Draught: ${Number(v.draught).toFixed(1)}m`}>
                          ⚓ {Number(v.draught).toFixed(1)}m
                        </Badge>
                      )}
                      {!isMoored &&
                        v.nav_status_string &&
                        v.nav_status_string !== "Not defined" &&
                        formatNavStatus(v.nav_status_string) !== "Under Way" && (
                          <NavStatusBadge
                            navStatusString={v.nav_status_string}
                            isMoored={false}
                          />
                        )}
                    </div>

                    <div className="grid grid-cols-2 gap-2 rounded-md border border-border/60 bg-card p-2.5 font-mono text-xs">
                      <div>
                        <div className="text-[10px] uppercase text-muted-foreground">
                          Speed (SOG)
                        </div>
                        <div className="font-semibold text-foreground">
                          {v.sog !== null
                            ? `${Number(v.sog).toFixed(1)} kn`
                            : "—"}{" "}
                          <span className="text-[10px] font-normal text-muted-foreground">
                            (max {Number(v.max_sog_knots || 0).toFixed(1)})
                          </span>
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-muted-foreground">
                          Heading
                        </div>
                        {(() => {
                          const hInfo = parseHeading(v.heading, v.cog);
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
                                  <span className="text-[10px] font-normal text-muted-foreground">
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
                              <span className="text-[10px] font-normal text-muted-foreground">
                                ({hInfo.degrees}°)
                              </span>
                            </div>
                          );
                        })()}
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-muted-foreground">
                          Distance
                        </div>
                        <div className="font-semibold text-foreground">
                          {Number(v.current_distance_km).toFixed(2)} km{" "}
                          <span className="text-[10px] font-normal text-muted-foreground">
                            (Min {Number(v.min_distance_km).toFixed(2)})
                          </span>
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase text-muted-foreground">
                          Zone Time
                        </div>
                        <div className="font-semibold text-foreground">
                          {formatDuration(v.duration_seconds)}
                        </div>
                      </div>
                      <div className="col-span-2">
                        <div className="text-[10px] uppercase text-muted-foreground">
                          Last Ping
                        </div>
                        <div className="font-semibold text-muted-foreground">
                          {formatDuration(v.idle_seconds)} ago
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        {/* Live Bounding Box Map (Right of table on desktop, below on mobile; or thin accordion strip when minimised) */}
        <Suspense fallback={<div className="h-[440px] rounded-xl border border-border bg-card animate-pulse" />}>
          <LiveVesselsMap
            vessels={vessels}
            geofence={live?.geofence}
            minimized={mapMinimized}
            onToggleMinimize={handleToggleMinimize}
            onSelectVessel={handleVesselClick}
          />
        </Suspense>
      </div>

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
