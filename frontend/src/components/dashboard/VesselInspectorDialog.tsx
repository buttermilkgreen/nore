import React, { useState, useEffect } from "react";
import { toast } from "sonner";
import {
  Ship,
  Navigation,
  Ruler,
  Clock,
  MapPin,
  Camera,
  ThumbsDown,
  RefreshCw,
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
import { apiUrl } from "@/lib/api";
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
  const [customPhotoUrls, setCustomPhotoUrls] = useState<string[] | null>(null);
  const [cacheBuster, setCacheBuster] = useState<number>(0);
  const [photoActionBusy, setPhotoActionBusy] = useState(false);

  useEffect(() => {
    setActivePhotoIdx(0);
    setFailedPhotos({});
    setCustomPhotoUrls(null);
    setCacheBuster(0);
    setPhotoActionBusy(false);
  }, [vessel?.mmsi, open]);

  const handleSelectPhoto = (idx: number) => {
    setActivePhotoIdx(idx);
  };

  if (!vessel) return null;

  const isMoored =
    (vessel.sog !== null && vessel.sog < 0.5) ||
    vessel.nav_status_string === "Moored";

  const basePhotoUrls =
    customPhotoUrls !== null
      ? customPhotoUrls
      : vessel.photo_urls && vessel.photo_urls.length > 0
      ? vessel.photo_urls.map((u) => (u.startsWith("http") ? u : apiUrl(u)))
      : [apiUrl(`/api/photos/${vessel.mmsi}/1`)];

  const photoUrls = basePhotoUrls.map((u) =>
    cacheBuster
      ? `${u}${u.includes("?") ? "&" : "?"}t=${cacheBuster}`
      : u
  );

  const hasValidPhoto =
    photoUrls.length > 0 && !failedPhotos[activePhotoIdx];

  const handleBlacklistPhoto = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (photoActionBusy) return;
    setPhotoActionBusy(true);
    try {
      const res = await fetch(
        apiUrl(`/api/photos/${vessel.mmsi}/blacklist`),
        { method: "POST" }
      );
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.detail || "Failed to blacklist photo");
        return;
      }
      const nextUrls: string[] = (data.photo_urls || []).map((u: string) =>
        u.startsWith("http") ? u : apiUrl(u)
      );
      setActivePhotoIdx(0);
      setFailedPhotos({});
      setCacheBuster(Date.now());
      if (nextUrls.length > 0) {
        setCustomPhotoUrls(nextUrls);
        toast.success("Photo blacklisted. Loaded alternative photo.");
      } else {
        setCustomPhotoUrls([]);
        toast.info("Photo blacklisted. No alternative photo found.");
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setPhotoActionBusy(false);
    }
  };

  const handleRefreshPhoto = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (photoActionBusy) return;
    setPhotoActionBusy(true);
    try {
      const res = await fetch(
        apiUrl(`/api/photos/${vessel.mmsi}/refresh`),
        { method: "POST" }
      );
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.detail || "Failed to refresh photo");
        return;
      }
      const nextUrls: string[] = (data.photo_urls || []).map((u: string) =>
        u.startsWith("http") ? u : apiUrl(u)
      );
      setActivePhotoIdx(0);
      setFailedPhotos({});
      setCacheBuster(Date.now());
      if (nextUrls.length > 0) {
        setCustomPhotoUrls(nextUrls);
        toast.success("Found vessel photo!");
      } else {
        setCustomPhotoUrls([]);
        toast.info("No photo found for this vessel.");
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setPhotoActionBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl p-0 overflow-hidden max-h-[92vh] flex flex-col">
        {/* Top Photo Banner (Adapts naturally to image aspect ratio without truncating width or showing black bars) */}
        <div className="relative w-full bg-muted border-b border-border overflow-hidden flex items-center justify-center">
          {hasValidPhoto ? (
            <>
              <img
                src={photoUrls[activePhotoIdx] || photoUrls[0]}
                alt={vessel.vessel_name}
                className="w-full h-auto max-h-[52vh] sm:max-h-[400px] object-cover block"
                onError={() =>
                  setFailedPhotos((prev) => ({
                    ...prev,
                    [activePhotoIdx]: true,
                  }))
                }
              />
              {photoUrls.length > 1 && (
                <div className="absolute bottom-3 left-3 flex items-center gap-1.5 rounded-full bg-background/85 px-2.5 py-1 backdrop-blur-md border border-border/80 shadow-md">
                  <Camera className="h-3 w-3 text-sky-400 mr-0.5" />
                  {photoUrls.map((_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleSelectPhoto(idx)}
                      className={`h-2 w-2 rounded-full transition-all ${
                        activePhotoIdx === idx
                          ? "bg-sky-400 w-4"
                          : "bg-muted-foreground/40 hover:bg-muted-foreground/70"
                      }`}
                      title={`Photo ${idx + 1}`}
                    />
                  ))}
                </div>
              )}

              {/* Thumbs Down Overlay Button to Blacklist & Replace Photo */}
              <button
                type="button"
                onClick={handleBlacklistPhoto}
                disabled={photoActionBusy}
                title="Flag wrong or non-ship photo & try another"
                aria-label="Flag wrong or non-ship photo"
                className="absolute bottom-3 right-3 z-10 flex h-8 w-8 items-center justify-center rounded-full border border-border/80 bg-background/85 text-muted-foreground shadow-md backdrop-blur-md transition-all hover:scale-105 hover:bg-destructive hover:text-destructive-foreground hover:border-destructive focus:outline-none disabled:opacity-50"
              >
                {photoActionBusy ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ThumbsDown className="h-3.5 w-3.5" />
                )}
              </button>
            </>
          ) : (
            <div className="relative flex h-48 sm:h-56 w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-sky-500/10 via-muted to-emerald-500/10 text-muted-foreground">
              <Ship className="h-10 w-10 text-sky-400/50" />
              <span className="text-xs font-mono">
                MMSI {vessel.mmsi} • Telemetry View
              </span>

              {/* Refresh Overlay Button to Re-attempt Photo Search */}
              <button
                type="button"
                onClick={handleRefreshPhoto}
                disabled={photoActionBusy}
                title="Retry photo search"
                aria-label="Retry photo search"
                className="absolute bottom-3 right-3 z-10 flex h-8 w-8 items-center justify-center rounded-full border border-border/80 bg-background/85 text-muted-foreground shadow-md backdrop-blur-md transition-all hover:scale-105 hover:bg-accent hover:text-foreground focus:outline-none disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${photoActionBusy ? "animate-spin text-sky-400" : ""}`}
                />
              </button>
            </div>
          )}

          {/* Overlay Status Pill */}
          <div className="absolute left-3.5 top-3.5 pr-12 flex flex-wrap items-center gap-1.5">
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
