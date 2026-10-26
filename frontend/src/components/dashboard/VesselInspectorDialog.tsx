import React, { useState, useEffect } from "react";
import {
  Ship,
  Compass,
  Navigation,
  Ruler,
  Clock,
  MapPin,
  Anchor,
  Camera,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  formatDuration,
  formatShortTime,
  formatVesselType,
} from "@/lib/formatters";
import type { LiveVessel } from "@/types/shipsy";

interface VesselInspectorDialogProps {
  vessel: LiveVessel | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const VesselInspectorDialog: React.FC<VesselInspectorDialogProps> = ({
  vessel,
  open,
  onOpenChange,
}) => {
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [failedPhotos, setFailedPhotos] = useState<Record<number, boolean>>({});
  const [naturalHeight, setNaturalHeight] = useState<number | null>(null);

  useEffect(() => {
    setActivePhotoIdx(0);
    setFailedPhotos({});
    setNaturalHeight(null);
  }, [vessel?.mmsi]);

  const handleSelectPhoto = (idx: number) => {
    setActivePhotoIdx(idx);
    setNaturalHeight(null);
  };

  if (!vessel) return null;

  const isMoored =
    (vessel.sog !== null && vessel.sog < 0.5) ||
    vessel.nav_status_string === "Moored";

  const photoUrls =
    vessel.photo_urls && vessel.photo_urls.length > 0
      ? vessel.photo_urls
      : [`/api/photos/${vessel.mmsi}/1`];

  const validPhotoUrls = photoUrls.filter((_, idx) => !failedPhotos[idx]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl p-0 overflow-hidden max-h-[92vh] flex flex-col">
        {/* Top Photo Banner (Expanded dynamic height, never exceeding natural image height or 384px) */}
        <div
          className="relative w-full bg-zinc-900 border-b border-border overflow-hidden flex items-center justify-center transition-all duration-200"
          style={{
            height: naturalHeight
              ? `${Math.min(naturalHeight, 384)}px`
              : "280px",
            maxHeight: naturalHeight
              ? `${Math.min(naturalHeight, 384)}px`
              : "384px",
          }}
        >
          {validPhotoUrls.length > 0 ? (
            <>
              <img
                src={photoUrls[activePhotoIdx] || photoUrls[0]}
                alt={vessel.vessel_name}
                className="w-full h-full object-cover object-center"
                style={{
                  maxHeight: naturalHeight
                    ? `${Math.min(naturalHeight, 384)}px`
                    : "384px",
                }}
                onLoad={(e) => {
                  const h = e.currentTarget.naturalHeight;
                  if (h > 0) setNaturalHeight(h);
                }}
                onError={() =>
                  setFailedPhotos((prev) => ({
                    ...prev,
                    [activePhotoIdx]: true,
                  }))
                }
              />
              {photoUrls.length > 1 && (
                <div className="absolute bottom-3 right-3 flex items-center gap-1.5 rounded-full bg-black/75 px-2.5 py-1 backdrop-blur-md border border-white/10">
                  <Camera className="h-3 w-3 text-sky-400 mr-0.5" />
                  {photoUrls.map((_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleSelectPhoto(idx)}
                      className={`h-2 w-2 rounded-full transition-all ${
                        activePhotoIdx === idx
                          ? "bg-sky-400 w-4"
                          : "bg-white/40 hover:bg-white/70"
                      }`}
                      title={`Photo ${idx + 1}`}
                    />
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="flex h-56 w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-sky-500/10 via-zinc-900 to-emerald-500/10 text-muted-foreground">
              <Ship className="h-10 w-10 text-sky-400/50" />
              <span className="text-xs font-mono">
                MMSI {vessel.mmsi} • Telemetry View
              </span>
            </div>
          )}

          {/* Overlay Status Pill */}
          <div className="absolute left-4 top-4 flex items-center gap-2">
            {isMoored ? (
              <Badge variant="moored" className="shadow-md backdrop-blur-md">
                ⚓ Moored ({formatDuration(vessel.moored_seconds)})
              </Badge>
            ) : (
              <Badge variant="live" className="shadow-md backdrop-blur-md">
                ● {vessel.nav_status_string || "Under way"}
              </Badge>
            )}
            <Badge
              variant={vessel.vessel_class === "Class B" ? "purple" : "secondary"}
              className="shadow-md"
            >
              {vessel.vessel_class || "Class A"}
            </Badge>
          </div>
        </div>

        <div className="p-6 pt-4 space-y-4 overflow-y-auto flex-1">
          <DialogHeader>
            <div className="flex items-start justify-between gap-2">
              <div>
                <DialogTitle className="text-xl font-bold tracking-tight">
                  {vessel.vessel_name}
                </DialogTitle>
                <DialogDescription className="font-mono text-xs mt-1">
                  MMSI {vessel.mmsi}
                  {vessel.imo_number ? ` • IMO ${vessel.imo_number}` : ""}
                  {vessel.call_sign ? ` • Callsign ${vessel.call_sign}` : ""}
                </DialogDescription>
              </div>
              <Badge variant="secondary">
                {formatVesselType(vessel.vessel_type)}
              </Badge>
            </div>
          </DialogHeader>

          {/* 4-Cell Primary Telemetry Grid */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-lg border border-border bg-background/60 p-3">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <Navigation className="h-3 w-3 text-sky-400" />
                Speed (SOG)
              </div>
              <div className="mt-1 font-mono text-base font-bold text-foreground">
                {vessel.sog !== null ? `${vessel.sog.toFixed(1)} kn` : "—"}
              </div>
              <div className="font-mono text-[10px] text-muted-foreground">
                Max {vessel.max_sog_knots.toFixed(1)} kn
              </div>
            </div>

            <div className="rounded-lg border border-border bg-background/60 p-3">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <MapPin className="h-3 w-3 text-emerald-400" />
                Distance
              </div>
              <div className="mt-1 font-mono text-base font-bold text-foreground">
                {vessel.current_distance_km.toFixed(2)} km
              </div>
              <div className="font-mono text-[10px] text-muted-foreground">
                Min Distance {vessel.min_distance_km.toFixed(2)} km
              </div>
            </div>

            <div className="rounded-lg border border-border bg-background/60 p-3">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <Ruler className="h-3 w-3 text-purple-400" />
                Dimensions
              </div>
              <div className="mt-1 font-mono text-base font-bold text-foreground">
                {vessel.ship_length ? `${vessel.ship_length} m` : "—"}
              </div>
              <div className="font-mono text-[10px] text-muted-foreground">
                {vessel.ping_count} AIS pings
              </div>
            </div>

            <div className="rounded-lg border border-border bg-background/60 p-3">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <Clock className="h-3 w-3 text-amber-400" />
                Zone Time
              </div>
              <div className="mt-1 font-mono text-base font-bold text-foreground">
                {formatDuration(vessel.duration_seconds)}
              </div>
              <div className="font-mono text-[10px] text-muted-foreground">
                Ping {formatDuration(vessel.idle_seconds)} ago
              </div>
            </div>
          </div>

          {/* Secondary Metadata Row */}
          <div className="grid grid-cols-2 gap-3 rounded-lg border border-border/60 bg-muted/20 p-3 text-xs font-mono">
            <div>
              <span className="text-muted-foreground">Destination: </span>
              <span className="font-semibold text-foreground">
                {vessel.destination || "Not broadcast"}
              </span>
            </div>
            <div>
              <span className="text-muted-foreground">Course / Hdg: </span>
              <span className="font-semibold text-foreground">
                {vessel.cog !== null ? `${vessel.cog.toFixed(0)}°` : "—"} /{" "}
                {vessel.heading !== null ? `${vessel.heading}°` : "—"}
              </span>
            </div>
            <div>
              <span className="text-muted-foreground">Position: </span>
              <span className="font-semibold text-foreground">
                {vessel.latitude.toFixed(4)}, {vessel.longitude.toFixed(4)}
              </span>
            </div>
            <div>
              <span className="text-muted-foreground">Entered: </span>
              <span className="font-semibold text-foreground">
                {formatShortTime(vessel.first_seen)}
              </span>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Close
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
};
