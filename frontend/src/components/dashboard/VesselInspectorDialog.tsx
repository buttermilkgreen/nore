import React, { useState, useEffect, useRef } from "react";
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
  Upload,
  Trash2,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import {
  formatDuration,
  formatShortTime,
  formatVesselName,
  formatVesselType,
  getFlagForMmsi,
} from "@/lib/formatters";
import { apiUrl, resolvePhotoUrl } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { LiveVessel } from "@/types/shipsy";

interface VesselInspectorDialogProps {
  vessel: LiveVessel | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  className?: string;
  overlayClassName?: string;
}

export const VesselInspectorDialog: React.FC<VesselInspectorDialogProps> = ({
  vessel,
  open,
  onOpenChange,
  className,
  overlayClassName,
}) => {
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [failedPhotos, setFailedPhotos] = useState<Record<number, boolean>>({});
  const [customPhotoUrls, setCustomPhotoUrls] = useState<string[] | null>(null);
  const [cacheBuster, setCacheBuster] = useState<number>(0);
  const [photoActionBusy, setPhotoActionBusy] = useState(false);
  const [showPhotoActions, setShowPhotoActions] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setActivePhotoIdx(0);
    setFailedPhotos({});
    setCustomPhotoUrls(null);
    setCacheBuster(0);
    setPhotoActionBusy(false);
    setShowPhotoActions(false);
  }, [vessel?.mmsi, open]);

  const handleSelectPhoto = (idx: number) => {
    setActivePhotoIdx(idx);
  };

  if (!vessel) return null;

  const flagInfo = getFlagForMmsi(vessel.mmsi);

  const basePhotoUrls =
    customPhotoUrls !== null
      ? customPhotoUrls.map(resolvePhotoUrl)
      : vessel.photo_urls && vessel.photo_urls.length > 0
      ? vessel.photo_urls.map(resolvePhotoUrl)
      : [resolvePhotoUrl(`/api/photos/${vessel.mmsi}/1`)];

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
        toast.error(data.detail || "Failed to find alternative photo");
        return;
      }
      const nextUrls: string[] = (data.photo_urls || []).map(resolvePhotoUrl);
      setActivePhotoIdx(0);
      setFailedPhotos({});
      setCacheBuster(Date.now());
      setShowPhotoActions(false);
      if (nextUrls.length > 0) {
        setCustomPhotoUrls(nextUrls);
        toast.success("Loaded alternative ship photo.");
      } else {
        setCustomPhotoUrls([]);
        toast.info("No alternative photo found.");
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
      const nextUrls: string[] = (data.photo_urls || []).map(resolvePhotoUrl);
      setActivePhotoIdx(0);
      setFailedPhotos({});
      setCacheBuster(Date.now());
      setShowPhotoActions(false);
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

  const handleDeletePhotos = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (photoActionBusy) return;
    setPhotoActionBusy(true);
    try {
      const res = await fetch(apiUrl(`/api/photos/${vessel.mmsi}`), {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.detail || "Failed to delete vessel photos");
        return;
      }
      setActivePhotoIdx(0);
      setFailedPhotos({});
      setCustomPhotoUrls([]);
      setCacheBuster(Date.now());
      setShowPhotoActions(false);
      toast.success("Deleted ship photos and reverted to placeholder.");
    } catch (err) {
      toast.error(String(err));
    } finally {
      setPhotoActionBusy(false);
    }
  };

  const handleUploadTrigger = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (photoActionBusy) return;
    fileInputRef.current?.click();
  };

  const handleFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || photoActionBusy) return;

    setPhotoActionBusy(true);
    try {
      const res = await fetch(apiUrl(`/api/photos/${vessel.mmsi}/upload`), {
        method: "POST",
        headers: {
          "Content-Type": file.type || "application/octet-stream",
          "X-Filename": encodeURIComponent(file.name),
        },
        body: file,
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.detail || "Failed to upload ship photo");
        return;
      }
      const nextUrls: string[] = (data.photo_urls || []).map(resolvePhotoUrl);
      setActivePhotoIdx(0);
      setFailedPhotos({});
      setCacheBuster(Date.now());
      setCustomPhotoUrls(
        nextUrls.length > 0
          ? nextUrls
          : [resolvePhotoUrl(`/api/photos/${vessel.mmsi}/1`)]
      );
      setShowPhotoActions(false);
      toast.success("Uploaded replacement ship photo!");
    } catch (err) {
      toast.error(String(err));
    } finally {
      setPhotoActionBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          "max-w-xl p-0 overflow-hidden max-h-[90dvh] sm:max-h-[88dvh] flex flex-col",
          className
        )}
        overlayClassName={overlayClassName}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={handleFileSelected}
        />
        {/* Top Photo Banner (Displays full photo uncropped with vibrant ambient blurred backdrop) */}
        <div className="relative w-full bg-muted/80 border-b border-border overflow-hidden flex items-center justify-center min-h-[170px] p-2.5 sm:p-3">
          {hasValidPhoto ? (
            <>
              {/* Ambient Blurred Background for Pillarboxes/Letterboxes */}
              <div
                className="absolute inset-0 overflow-hidden pointer-events-none select-none"
                aria-hidden="true"
              >
                <img
                  src={photoUrls[activePhotoIdx] || photoUrls[0]}
                  alt=""
                  className="w-full h-full object-cover scale-125 blur-xl opacity-85 dark:opacity-75 saturate-200 contrast-105 transform-gpu"
                />
                <div className="absolute inset-0 bg-black/10 dark:bg-black/35 backdrop-blur-xs" />
              </div>

              <img
                src={photoUrls[activePhotoIdx] || photoUrls[0]}
                alt={vessel.vessel_name}
                className="relative z-[1] max-w-full h-auto max-h-[26dvh] sm:max-h-[340px] object-contain block mx-auto rounded-lg shadow-xl ring-1 ring-black/10 dark:ring-white/15"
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

              {/* Thumbs Down Overlay / 3-Icon Action Menu (Refresh, Upload, Bin) */}
              {!showPhotoActions ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowPhotoActions(true);
                  }}
                  disabled={photoActionBusy}
                  title="Photo options (replace, upload, or delete)"
                  aria-label="Photo options"
                  className="absolute bottom-3 right-3 z-10 flex h-8 w-8 items-center justify-center rounded-full border border-border/80 bg-background/85 text-muted-foreground shadow-md backdrop-blur-md transition-all hover:scale-105 hover:bg-accent hover:text-foreground focus:outline-none disabled:opacity-50"
                >
                  {photoActionBusy ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin text-sky-400" />
                  ) : (
                    <ThumbsDown className="h-3.5 w-3.5" />
                  )}
                </button>
              ) : (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute bottom-3 right-3 z-10 flex items-center gap-1 rounded-full border border-border/80 bg-background/90 p-1 shadow-lg backdrop-blur-md animate-in fade-in zoom-in-95 duration-150"
                >
                  <button
                    type="button"
                    onClick={handleBlacklistPhoto}
                    disabled={photoActionBusy}
                    title="Search for another photo automatically"
                    aria-label="Search for another photo automatically"
                    className="flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition-all hover:scale-105 hover:bg-accent hover:text-sky-400 focus:outline-none disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${
                        photoActionBusy ? "animate-spin text-sky-400" : ""
                      }`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={handleUploadTrigger}
                    disabled={photoActionBusy}
                    title="Upload a photo of this ship"
                    aria-label="Upload a photo of this ship"
                    className="flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition-all hover:scale-105 hover:bg-accent hover:text-emerald-400 focus:outline-none disabled:opacity-50"
                  >
                    <Upload className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleDeletePhotos}
                    disabled={photoActionBusy}
                    title="Delete all photos & revert to placeholder"
                    aria-label="Delete all photos & revert to placeholder"
                    className="flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition-all hover:scale-105 hover:bg-destructive hover:text-destructive-foreground focus:outline-none disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="relative flex h-36 sm:h-52 w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-sky-500/10 via-muted to-emerald-500/10 text-muted-foreground">
              <Ship className="h-10 w-10 text-sky-400/50" />
              <span className="text-xs font-mono">
                MMSI {vessel.mmsi} • Telemetry View
              </span>

              {/* Placeholder Overlay Actions: Refresh & Upload */}
              <div className="absolute bottom-3 right-3 z-10 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleUploadTrigger}
                  disabled={photoActionBusy}
                  title="Upload a photo of this ship"
                  aria-label="Upload a photo of this ship"
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-border/80 bg-background/85 text-muted-foreground shadow-md backdrop-blur-md transition-all hover:scale-105 hover:bg-accent hover:text-emerald-400 focus:outline-none disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleRefreshPhoto}
                  disabled={photoActionBusy}
                  title="Retry photo search"
                  aria-label="Retry photo search"
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-border/80 bg-background/85 text-muted-foreground shadow-md backdrop-blur-md transition-all hover:scale-105 hover:bg-accent hover:text-foreground focus:outline-none disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${
                      photoActionBusy ? "animate-spin text-sky-400" : ""
                    }`}
                  />
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="p-4 sm:p-6 pt-3 sm:pt-4 space-y-3 sm:space-y-4 overflow-y-auto flex-1 text-left min-h-0">
          <DialogHeader className="text-left">
            <div className="flex items-start justify-between gap-2 text-left">
              <div className="text-left min-w-0">
                <DialogTitle className="text-lg sm:text-xl font-bold tracking-tight text-left">
                  {formatVesselName(vessel.vessel_name)}
                </DialogTitle>
                <DialogDescription className="font-mono text-xs mt-0.5 sm:mt-1 text-left">
                  MMSI {String(vessel.mmsi).trim()}
                  {vessel.imo_number ? ` • IMO ${String(vessel.imo_number).trim()}` : ""}
                  {vessel.call_sign ? ` • Callsign ${String(vessel.call_sign).trim()}` : ""}
                </DialogDescription>
              </div>
              <Badge variant="secondary" className="shrink-0">
                {formatVesselType(vessel.vessel_type)}
              </Badge>
            </div>
          </DialogHeader>

          {/* 4-Cell Primary Telemetry Grid */}
          <div className="grid grid-cols-2 gap-2 sm:gap-2.5 sm:grid-cols-4">
            <div className="rounded-lg border border-border bg-background/60 p-2.5 sm:p-3">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <Navigation className="h-3 w-3 text-sky-400" />
                Speed (SOG)
              </div>
              <div className="mt-0.5 sm:mt-1 font-mono text-sm sm:text-base font-bold text-foreground">
                {vessel.sog !== null ? `${vessel.sog.toFixed(1)} kn` : "—"}
              </div>
              <div className="font-mono text-[10px] text-muted-foreground">
                Max {vessel.max_sog_knots.toFixed(1)} kn
              </div>
            </div>

            <div className="rounded-lg border border-border bg-background/60 p-2.5 sm:p-3">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <MapPin className="h-3 w-3 text-emerald-400" />
                Distance
              </div>
              <div className="mt-0.5 sm:mt-1 font-mono text-sm sm:text-base font-bold text-foreground">
                {vessel.current_distance_km.toFixed(2)} km
              </div>
              <div className="font-mono text-[10px] text-muted-foreground">
                Min {vessel.min_distance_km.toFixed(2)} km
              </div>
            </div>

            <div className="rounded-lg border border-border bg-background/60 p-2.5 sm:p-3">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <Ruler className="h-3 w-3 text-purple-400" />
                Dimensions
              </div>
              <div className="mt-0.5 sm:mt-1 font-mono text-sm sm:text-base font-bold text-foreground">
                {vessel.ship_length ? `${vessel.ship_length} m` : "—"}
              </div>
              <div className="font-mono text-[10px] text-muted-foreground">
                {vessel.ping_count} AIS pings
              </div>
            </div>

            <div className="rounded-lg border border-border bg-background/60 p-2.5 sm:p-3">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                <Clock className="h-3 w-3 text-amber-400" />
                Zone Time
              </div>
              <div className="mt-0.5 sm:mt-1 font-mono text-sm sm:text-base font-bold text-foreground">
                {formatDuration(vessel.duration_seconds)}
              </div>
              <div className="font-mono text-[10px] text-muted-foreground">
                Ping {formatDuration(vessel.idle_seconds)} ago
              </div>
            </div>
          </div>

          {/* Secondary Metadata Row */}
          <div className="grid grid-cols-2 gap-2 sm:gap-3 rounded-lg border border-border/60 bg-muted/20 p-2.5 sm:p-3 text-xs font-mono">
            <div>
              <span className="text-muted-foreground">Destination: </span>
              <span className="font-semibold text-foreground">
                {vessel.destination || "Not broadcast"}
              </span>
            </div>
            <div>
              <span className="text-muted-foreground">Flag: </span>
              <span className="font-semibold text-foreground">
                {flagInfo.country !== "Unknown"
                  ? `${flagInfo.flag} ${flagInfo.country}`
                  : "Unknown"}
              </span>
            </div>
            <div>
              <span className="text-muted-foreground">Entered: </span>
              <span className="font-semibold text-foreground">
                {formatShortTime(vessel.first_seen)}
              </span>
            </div>
            <div>
              <span className="text-muted-foreground">Last seen: </span>
              <span className="font-semibold text-foreground">
                {formatShortTime(vessel.last_seen)}
              </span>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
