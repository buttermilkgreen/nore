import React, { useState, useEffect } from "react";
import { Eye, Ship } from "lucide-react";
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
import { formatDuration, formatVesselType } from "@/lib/formatters";
import { apiUrl } from "@/lib/api";
import type { LiveSnapshot, LiveVessel } from "@/types/shipsy";

interface LiveVesselsPanelProps {
  live: LiveSnapshot | null;
}

const VesselThumbnail: React.FC<{ vessel: LiveVessel }> = ({ vessel }) => {
  const [imgError, setImgError] = useState(false);
  const photoUrl =
    vessel.photo_urls?.[0] || apiUrl(`/api/photos/${vessel.mmsi}/1`);

  useEffect(() => {
    setImgError(false);
  }, [photoUrl]);

  return (
    <div className="flex h-10 w-14 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-muted">
      {!imgError ? (
        <img
          src={photoUrl}
          alt={vessel.vessel_name}
          className="h-full w-full object-cover"
          onError={() => setImgError(true)}
        />
      ) : (
        <Ship className="h-4 w-4 text-sky-400/60" />
      )}
    </div>
  );
};

export const LiveVesselsPanel: React.FC<LiveVesselsPanelProps> = ({ live }) => {
  const [selectedVessel, setSelectedVessel] = useState<LiveVessel | null>(null);

  const vessels = live?.vessels || [];
  const count = live?.count ?? vessels.length;

  if (vessels.length === 0) {
    return null;
  }

  return (
    <>
      <Card className="w-full min-w-0 max-w-full overflow-hidden border-sky-500/35">
        <CardHeader className="border-b border-border/60 pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2.5 text-base sm:text-lg">
                <span>🔭 Currently in View</span>
                <Badge variant="live" className="font-mono text-xs">
                  {count} active
                </Badge>
              </CardTitle>
              <CardDescription>
                Vessels actively transmitting AIS telemetry inside the geofenced
                zone
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {/* Desktop View: Full shadcn/ui Table */}
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Vessel</TableHead>
                  <TableHead>Type / Class</TableHead>
                  <TableHead>Speed (SOG)</TableHead>
                  <TableHead>Length</TableHead>
                  <TableHead>Distance</TableHead>
                  <TableHead>Status / Moored</TableHead>
                  <TableHead>Time in Zone</TableHead>
                  <TableHead className="text-right">Last Ping</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {vessels.map((v) => {
                  const isMoored =
                    (v.sog !== null && v.sog < 0.5) ||
                    v.nav_status_string === "Moored";

                  return (
                    <TableRow
                      key={v.mmsi}
                      onClick={() => setSelectedVessel(v)}
                      className="cursor-pointer"
                    >
                      <TableCell>
                        <div className="flex items-center gap-3 min-w-0">
                          <VesselThumbnail vessel={v} />
                          <div className="min-w-0">
                            <div className="font-semibold text-foreground truncate">
                              {v.vessel_name}
                            </div>
                            <div className="font-mono text-xs text-muted-foreground truncate">
                              MMSI {v.mmsi}
                              {v.destination ? ` • Dest: ${v.destination}` : ""}
                            </div>
                          </div>
                        </div>
                      </TableCell>

                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="secondary">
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

                      <TableCell className="font-mono">
                        <div className="font-semibold text-foreground">
                          {v.sog !== null && v.sog !== undefined
                            ? `${Number(v.sog).toFixed(1)} kn`
                            : "—"}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          max {Number(v.max_sog_knots || 0).toFixed(1)} kn
                        </div>
                      </TableCell>

                      <TableCell className="font-mono font-semibold">
                        {v.ship_length ? `${v.ship_length}m` : "—"}
                      </TableCell>

                      <TableCell className="font-mono">
                        <div className="font-semibold text-foreground">
                          {Number(v.current_distance_km).toFixed(2)} km
                        </div>
                        <div className="text-xs text-muted-foreground">
                          Min: {Number(v.min_distance_km).toFixed(2)} km
                        </div>
                      </TableCell>

                      <TableCell>
                        {isMoored ? (
                          <Badge variant="moored">
                            ⚓ Moored ({formatDuration(v.moored_seconds)})
                          </Badge>
                        ) : (
                          <Badge variant="live">
                            ● {v.nav_status_string || "Under way"}
                          </Badge>
                        )}
                      </TableCell>

                      <TableCell className="font-mono font-medium">
                        {formatDuration(v.duration_seconds)}
                      </TableCell>

                      <TableCell className="text-right font-mono">
                        <div className="flex items-center justify-end gap-2">
                          <span className="text-xs text-muted-foreground">
                            {formatDuration(v.idle_seconds)} ago
                          </span>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs text-sky-400 hover:text-sky-300"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedVessel(v);
                            }}
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          {/* Mobile View: Edge-to-Edge shadcn Card Deck */}
          <div className="flex flex-col gap-3 p-3 md:hidden">
            {vessels.map((v) => {
              const isMoored =
                (v.sog !== null && v.sog < 0.5) ||
                v.nav_status_string === "Moored";

              return (
                <div
                  key={v.mmsi}
                  onClick={() => setSelectedVessel(v)}
                  className="flex flex-col gap-2.5 rounded-lg border border-border bg-background/70 p-3.5 transition-colors hover:border-sky-500/40 active:bg-accent/30 cursor-pointer min-w-0 max-w-full overflow-hidden"
                >
                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <VesselThumbnail vessel={v} />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-foreground truncate">
                          {v.vessel_name}
                        </div>
                        <div className="font-mono text-[11px] text-muted-foreground truncate">
                          MMSI {v.mmsi}
                          {v.destination ? ` • ${v.destination}` : ""}
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0">
                      {isMoored ? (
                        <Badge variant="moored">
                          ⚓ Moored ({formatDuration(v.moored_seconds)})
                        </Badge>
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
                    <div>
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
