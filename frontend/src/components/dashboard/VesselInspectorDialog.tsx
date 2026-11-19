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
  Compass,
  LogIn,
  LogOut,
  RotateCcw,
  Milestone,
  MoveHorizontal,
  Waves,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { NavStatusBadge } from "@/components/dashboard/NavStatusBadge";
import {
  formatClock,
  formatClockUtc,
  formatDuration,
  formatShortDate,
  formatVesselName,
  formatVesselType,
  getFlagForMmsi,
  hasMooredStatusMismatch,
  isVesselCurrentlyMoored,
  parseHeading,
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
  vessel: rawVessel,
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
  const [enrichedDetails, setEnrichedDetails] = useState<Partial<LiveVessel> | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setActivePhotoIdx(0);
    setFailedPhotos({});
    setCustomPhotoUrls(null);
    setCacheBuster(0);
    setPhotoActionBusy(false);
    setShowPhotoActions(false);
    setEnrichedDetails(null);

    if (!open || !rawVessel?.mmsi) return;

    let cancelled = false;
    // Immediately fetch full vessel profile from backend to ensure all telemetry fields (width, draught, heading, etc.) are populated
    fetch(apiUrl(`/api/vessels/${rawVessel.mmsi}`))
      .then((res) => (res.ok ? res.json() : null))
      .then((data: LiveVessel | null) => {
        if (!cancelled && data) {
          setEnrichedDetails(data);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [rawVessel?.mmsi, open]);

  const handleSelectPhoto = (idx: number) => {
    setActivePhotoIdx(idx);
  };

  if (!rawVessel) return null;

  const vessel: LiveVessel = enrichedDetails
    ? {
        ...enrichedDetails,
        ...rawVessel,
        heading: (rawVessel.heading ?? enrichedDetails.heading) ?? null,
        cog: (rawVessel.cog ?? enrichedDetails.cog) ?? null,
        ship_width: rawVessel.ship_width ?? enrichedDetails.ship_width ?? null,
        draught: rawVessel.draught ?? enrichedDetails.draught ?? null,
        call_sign: rawVessel.call_sign ?? enrichedDetails.call_sign ?? null,
        destination: rawVessel.destination ?? enrichedDetails.destination ?? null,
      }
    : rawVessel;

  const flagInfo = getFlagForMmsi(vessel.mmsi);
  const isLiveOrRecent24h =
    Boolean(vessel.is_live) ||
    Boolean(vessel.in_story) ||
    (() => {
      const candidates = [vessel.first_seen, vessel.last_seen, vessel.spotted_time].filter(Boolean);
      for (const ts of candidates) {
        const ms = new Date(ts as string).getTime();
        if (!isNaN(ms) && Date.now() - ms <= 24 * 60 * 60 * 1000) {
          return true;
        }
      }
      return false;
    })();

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
        <div className="relative w-full bg-muted/80 border-b border-border overflow-hidden flex items-center justify-center">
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
                className="relative z-[1] w-full h-auto max-h-[34dvh] sm:max-h-[380px] object-contain block mx-auto drop-shadow-md"
                onError={() =>
                  setFailedPhotos((prev) => ({
                    ...prev,
                    [activePhotoIdx]: true,
                  }))
                }
              />
              {photoUrls.length > 1 && (
                <div
                  className={`absolute ${
                    vessel.awards && vessel.awards.length > 0
                      ? "bottom-12"
                      : "bottom-3"
                  } left-3 z-10 flex items-center gap-1.5 rounded-full bg-background/85 px-2.5 py-1 backdrop-blur-md border border-border/80 shadow-md`}
                >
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

              {/* Bottom-left Over-Photo Award Pill(s) */}
              {vessel.awards && vessel.awards.length > 0 && (
                <div className="absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-1.5 max-w-[calc(100%-120px)] pointer-events-none">
                  {vessel.awards.map((aw) => (
                    <div
                      key={aw.id}
                      className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-amber-400/90 bg-amber-500/95 px-2.5 py-1 text-xs font-bold text-slate-950 shadow-lg backdrop-blur-md transition-transform hover:scale-105 animate-in zoom-in-95 fade-in duration-200"
                      title={aw.detail || aw.label}
                    >
                      <span className="text-sm leading-none drop-shadow-xs">
                        {aw.emoji}
                      </span>
                      <span className="font-sans tracking-tight uppercase text-[10px] sm:text-xs">
                        {aw.label}
                      </span>
                    </div>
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

          {/* Top-left Over-Photo Badges: Flag, Entered Time (Live or 24h/Story), and Live Status */}
          <div className="absolute left-3 top-3 z-10 flex flex-wrap items-center gap-1.5 max-w-[calc(100%-60px)] pointer-events-none">
            {flagInfo && flagInfo.country !== "Unknown" && (
              <Badge
                variant="secondary"
                className="shadow-md text-xs bg-background/90 backdrop-blur-md border border-border/80 text-foreground font-medium px-2.5 py-1 flex items-center gap-1.5 pointer-events-auto"
                title={`Flag state: ${flagInfo.country}`}
              >
                {flagInfo.iso ? (
                  <img
                    src={`https://flagcdn.com/w40/${flagInfo.iso.toLowerCase()}.png`}
                    srcSet={`https://flagcdn.com/w80/${flagInfo.iso.toLowerCase()}.png 2x`}
                    alt={flagInfo.country}
                    className="h-3.5 w-auto rounded-[2px] object-contain shadow-xs border border-black/10 dark:border-white/15 shrink-0"
                    onError={(e) => {
                      e.currentTarget.style.display = "none";
                      const fallback = e.currentTarget.nextElementSibling as HTMLElement;
                      if (fallback) fallback.style.display = "inline";
                    }}
                  />
                ) : null}
                <span
                  className={`${flagInfo.iso ? "hidden" : "inline"} text-sm leading-none shrink-0`}
                >
                  {flagInfo.flag}
                </span>
                <span className="truncate max-w-[150px] font-semibold text-foreground">
                  {flagInfo.country}
                </span>
              </Badge>
            )}

            {/* Over-Photo Entered Time Badge (Live, Last 24h, or Story) */}
            {isLiveOrRecent24h && vessel.first_seen && (
              <Badge
                variant="secondary"
                className="shadow-md font-mono text-xs bg-background/90 backdrop-blur-md border border-border/80 text-foreground font-semibold px-2.5 py-1 flex items-center gap-1.5 pointer-events-auto"
                title={`Entered zone at ${formatClockUtc(vessel.first_seen)}`}
              >
                <Clock className="h-3 w-3 text-sky-500 dark:text-sky-400 shrink-0" />
                <span>{formatClockUtc(vessel.first_seen)}</span>
              </Badge>
            )}
            {vessel.is_live && (
              isVesselCurrentlyMoored(vessel.sog, vessel.nav_status_string) ? (
                <Badge
                  variant="secondary"
                  className="shadow-md font-mono text-xs bg-background/90 backdrop-blur-md border border-border/80 text-foreground pointer-events-auto"
                >
                  <span className="mr-1">⚓</span>
                  Moored
                </Badge>
              ) : (
                <Badge
                  variant="secondary"
                  className="shadow-md font-mono text-xs bg-background/90 backdrop-blur-md border border-border/80 text-foreground pointer-events-auto"
                >
                  <span className="h-2 w-2 rounded-full bg-emerald-500 inline-block mr-1 shrink-0 animate-pulse" />
                  LIVE
                </Badge>
              )
            )}
          </div>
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
              <div className="flex flex-wrap items-center gap-1.5 shrink-0 justify-end">
                <Badge variant="secondary">
                  {formatVesselType(vessel.vessel_type)}
                </Badge>
                {vessel.is_live &&
                  vessel.nav_status_string &&
                  vessel.nav_status_string !== "Not defined" && (
                    <NavStatusBadge
                      navStatusString={vessel.nav_status_string}
                      isMoored={isVesselCurrentlyMoored(
                        vessel.sog,
                        vessel.nav_status_string
                      )}
                      mooredSeconds={vessel.moored_seconds}
                      sog={vessel.sog}
                      statusMismatch={hasMooredStatusMismatch(
                        vessel.sog,
                        vessel.nav_status_string
                      )}
                    />
                  )}
              </div>
            </div>
          </DialogHeader>

          {/* Primary Telemetry Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {/* 1. Current Speed (Live only) */}
            {vessel.is_live && (
              <div className="rounded-lg border border-border bg-muted/40 p-2.5">
                <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-muted-foreground">
                  <Navigation className="h-3 w-3 text-sky-600 dark:text-sky-400" />
                  Current Speed
                </div>
                <div className="mt-1 font-mono text-sm font-bold text-sky-600 dark:text-sky-400">
                  {vessel.sog !== null && vessel.sog !== undefined
                    ? `${Number(vessel.sog).toFixed(1)} kn`
                    : "—"}
                </div>
              </div>
            )}

            {/* 2. Max Speed */}
            <div className="rounded-lg border border-border bg-muted/40 p-2.5">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-muted-foreground">
                <Navigation className="h-3 w-3 text-sky-600 dark:text-sky-400" />
                Max Speed
              </div>
              <div className="mt-1 font-mono text-sm font-bold text-foreground">
                {Number(vessel.max_sog_knots || 0).toFixed(1)} kn
              </div>
            </div>

            {/* 3. Closest Distance */}
            <div className="rounded-lg border border-border bg-muted/40 p-2.5">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-muted-foreground">
                <MapPin className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                Closest Distance
              </div>
              <div className="mt-1 font-mono text-sm font-bold text-foreground">
                {vessel.min_distance_km !== null && vessel.min_distance_km !== undefined
                  ? `${Number(vessel.min_distance_km).toFixed(2)} km`
                  : "—"}
              </div>
            </div>

            {/* 4. Length */}
            <div className="rounded-lg border border-border bg-muted/40 p-2.5">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-muted-foreground">
                <Ruler className="h-3 w-3 text-purple-600 dark:text-purple-400" />
                Length
              </div>
              <div className="mt-1 font-mono text-sm font-bold text-foreground">
                {vessel.ship_length ? `${vessel.ship_length} m` : "—"}
              </div>
            </div>

            {/* Width */}
            <div className="rounded-lg border border-border bg-muted/40 p-2.5">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-muted-foreground">
                <MoveHorizontal className="h-3 w-3 text-blue-600 dark:text-blue-400" />
                Width
              </div>
              <div className="mt-1 font-mono text-sm font-bold text-foreground">
                {vessel.ship_width ? `${vessel.ship_width} m` : "—"}
              </div>
            </div>

            {/* Draught */}
            <div className="rounded-lg border border-border bg-muted/40 p-2.5">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-muted-foreground">
                <Waves className="h-3 w-3 text-cyan-600 dark:text-cyan-400" />
                Draught
              </div>
              <div className="mt-1 font-mono text-sm font-bold text-foreground">
                {vessel.draught && vessel.draught > 0
                  ? `${Number(vessel.draught).toFixed(1)} m`
                  : "—"}
              </div>
            </div>

            {/* 5. Heading */}
            <div className="rounded-lg border border-border bg-muted/40 p-2.5 min-w-0">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-muted-foreground">
                <Compass className="h-3 w-3 text-sky-600 dark:text-sky-400" />
                Heading
              </div>
              {(() => {
                const hInfo = parseHeading(vessel.heading, vessel.cog);
                if (!hInfo) {
                  return (
                    <div className="mt-1 font-mono text-sm font-bold text-foreground truncate">
                      —
                    </div>
                  );
                }
                if (hInfo.isPrioritised && hInfo.relativeLabel) {
                  return (
                    <>
                      <div className="mt-1 font-mono text-sm font-bold text-foreground truncate">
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
                      <div className="mt-1 font-mono text-sm font-bold text-foreground truncate">
                        {hInfo.cardinal} ({hInfo.degrees}°)
                      </div>
                      <div className="font-mono text-[10px] text-muted-foreground mt-0.5 truncate">
                        {hInfo.relativeLabel}
                      </div>
                    </>
                  );
                }
                return (
                  <div className="mt-1 font-mono text-sm font-bold text-foreground truncate">
                    {hInfo.cardinal} ({hInfo.degrees}°)
                  </div>
                );
              })()}
            </div>

            {/* 6. Destination */}
            <div className="rounded-lg border border-border bg-muted/40 p-2.5 min-w-0">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-muted-foreground">
                <Milestone className="h-3 w-3 text-indigo-600 dark:text-indigo-400" />
                Destination
              </div>
              <div className="mt-1 font-mono text-xs font-bold text-foreground leading-snug break-words">
                {vessel.destination || "Not broadcast"}
              </div>
            </div>

            {/* 6. Transit Duration */}
            <div className="rounded-lg border border-border bg-muted/40 p-2.5">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-muted-foreground">
                <Clock className="h-3 w-3 text-amber-600 dark:text-amber-400" />
                Transit Duration
              </div>
              <div className="mt-1 font-mono text-sm font-bold text-foreground">
                {formatDuration(vessel.duration_seconds)}
              </div>
            </div>

            {/* 7. Total Transits */}
            <div className="rounded-lg border border-border bg-muted/40 p-2.5 min-w-0">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-muted-foreground">
                <RotateCcw className="h-3 w-3 text-teal-600 dark:text-teal-400" />
                Total Transits
              </div>
              <div className="mt-1 font-mono text-sm font-bold text-foreground">
                {vessel.total_transits || 1}
              </div>
            </div>

            {/* 8. Entered Zone */}
            <div className="rounded-lg border border-border bg-muted/40 p-2.5 min-w-0">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-muted-foreground">
                <LogIn className="h-3 w-3 text-sky-600 dark:text-sky-400" />
                Entered Zone
              </div>
              <div className="mt-1 font-mono text-sm font-bold text-foreground truncate">
                {formatClock(vessel.first_seen)}
              </div>
              <div className="font-mono text-[10px] text-muted-foreground mt-0.5 truncate">
                {formatShortDate(vessel.first_seen)}
              </div>
            </div>

            {/* 9. Exited Zone (Shown only after vessel has left the zone) */}
            {!vessel.is_live && (
              <div className="rounded-lg border border-border bg-muted/40 p-2.5 min-w-0">
                <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-muted-foreground">
                  <LogOut className="h-3 w-3 text-rose-600 dark:text-rose-400" />
                  Exited Zone
                </div>
                <div className="mt-1 font-mono text-sm font-bold text-foreground truncate">
                  {formatClock(vessel.last_seen)}
                </div>
                <div className="font-mono text-[10px] text-muted-foreground mt-0.5 truncate">
                  {formatShortDate(vessel.last_seen)}
                </div>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
