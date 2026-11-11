import React, { useState, useEffect, useCallback, useRef } from "react";
import { toast } from "sonner";
import {
  X,
  ChevronLeft,
  ChevronRight,
  Ship,
  Navigation,
  MapPin,
  Ruler,
  Clock,
  RotateCcw,
  ThumbsDown,
  RefreshCw,
  Upload,
  Trash2,
  Trophy,
  Compass,
  LogIn,
  LogOut,
  Milestone,
  MoveHorizontal,
  Waves,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiUrl, resolvePhotoUrl } from "@/lib/api";
import {
  formatClock,
  formatClockUtc,
  formatDuration,
  formatShortDate,
  formatShortTime,
  formatVesselName,
  formatVesselType,
  getFlagForMmsi,
  parseHeading,
} from "@/lib/formatters";
import { VesselInspectorDialog } from "@/components/dashboard/VesselInspectorDialog";
import type { DailyReportResponse, DailyReportShip, LiveVessel } from "@/types/shipsy";

// Lightweight canvas-based celebratory confetti in two staggered bursts ("pop pop")
const StoryConfetti: React.FC<{ triggerKey: string | number }> = ({ triggerKey }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animId: number;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.parentElement?.clientWidth || 400;
    const height = canvas.parentElement?.clientHeight || 450;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    interface ConfettiParticle {
      x: number;
      y: number;
      vx: number;
      vy: number;
      color: string;
      size: number;
      rotation: number;
      rotSpeed: number;
      opacity: number;
      life: number;
      maxLife: number;
    }

    const colors = ["#f59e0b", "#eab308", "#38bdf8", "#10b981", "#ec4899", "#8b5cf6", "#f97316"];
    const particles: ConfettiParticle[] = [];

    const createBurst = (originXRatio = 0.46, originYRatio = 0.45, count = 48) => {
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = Math.random() * 7.5 + 3.5;
        particles.push({
          x: width * originXRatio + (Math.random() - 0.5) * 50,
          y: height * originYRatio + (Math.random() - 0.5) * 35,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 3.8,
          color: colors[Math.floor(Math.random() * colors.length)],
          size: Math.random() * 6 + 3,
          rotation: Math.random() * 360,
          rotSpeed: (Math.random() - 0.5) * 12,
          opacity: 1,
          life: 0,
          maxLife: Math.random() * 45 + 55,
        });
      }
    };

    // First burst: Pop!
    createBurst(0.42, 0.48, 48);

    // Second staggered burst ~280ms later: Pop!
    timerId = setTimeout(() => {
      createBurst(0.58, 0.42, 52);
    }, 280);

    const render = () => {
      ctx.clearRect(0, 0, width, height);
      let alive = 0;

      for (const p of particles) {
        p.life += 1;
        if (p.life >= p.maxLife) continue;
        alive++;

        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.22; // gravity
        p.vx *= 0.98; // air drag
        p.rotation += p.rotSpeed;
        p.opacity = Math.max(0, 1 - p.life / p.maxLife);

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate((p.rotation * Math.PI) / 180);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = p.opacity;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.65);
        ctx.restore();
      }

      // Keep animation running as long as particles are alive or second burst timer is pending
      if (alive > 0 || timerId !== null) {
        animId = requestAnimationFrame(render);
      }
    };

    animId = requestAnimationFrame(render);
    return () => {
      if (timerId) clearTimeout(timerId);
      cancelAnimationFrame(animId);
    };
  }, [triggerKey]);

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none absolute inset-0 z-30 h-full w-full"
    />
  );
};

interface DailyReportModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const DailyReportModal: React.FC<DailyReportModalProps> = ({
  open,
  onOpenChange,
}) => {
  const [data, setData] = useState<DailyReportResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [slideIdx, setSlideIdx] = useState(0);
  const [failedHeroMmsis, setFailedHeroMmsis] = useState<Record<number, boolean>>({});
  const [cacheBusters, setCacheBusters] = useState<Record<number, number>>({});
  const [photoActionBusy, setPhotoActionBusy] = useState(false);
  const [showPhotoActions, setShowPhotoActions] = useState(false);
  const [uploadTargetMmsi, setUploadTargetMmsi] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [showFullRunningOrder, setShowFullRunningOrder] = useState(false);
  const [inspectedVessel, setInspectedVessel] = useState<LiveVessel | null>(null);

  const handleInspectShip = useCallback((item: DailyReportShip) => {
    const photoUrls =
      item.photo_urls && item.photo_urls.length > 0
        ? item.photo_urls.map(resolvePhotoUrl)
        : [resolvePhotoUrl(`/api/photos/${item.mmsi}/1`)];

    setInspectedVessel({
      mmsi: item.mmsi,
      vessel_name: item.vessel_name,
      vessel_type: item.vessel_type,
      vessel_class: item.vessel_class || "Class A",
      latitude: 0,
      longitude: 0,
      sog: item.is_live ? (item.sog ?? item.max_sog_knots ?? null) : null,
      cog: item.cog ?? null,
      heading: item.heading ?? null,
      nav_status_string: item.is_live ? (item.was_moored ? "Moored" : "Under way") : "",
      icon: "mdi:ferry",
      first_seen: item.start_time || item.first_start_time || "",
      last_seen: item.end_time || item.start_time || "",
      spotted_time: item.end_time || item.start_time || "",
      duration_seconds: item.duration_seconds || 0,
      idle_seconds: 0,
      max_sog_knots: item.max_sog_knots || 0,
      min_distance_km: item.min_distance_km || 0,
      current_distance_km: item.min_distance_km || 0,
      was_moored: Boolean(item.was_moored),
      moored_seconds: item.moored_duration_seconds || 0,
      ping_count: item.transit_count_today || 1,
      destination: item.destination || null,
      call_sign: item.call_sign || null,
      imo_number: item.imo_number || null,
      ship_length: item.ship_length ?? null,
      ship_width: item.ship_width ?? null,
      draught: item.draught ?? null,
      total_transits: item.total_transits || item.transit_count_today || 1,
      is_live: Boolean(item.is_live),
      in_story: true,
      photo_urls: photoUrls,
      awards: item.awards || [],
    });
  }, []);
  const touchState = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    isScrolling: boolean;
  } | null>(null);

  const fetchReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(apiUrl("/api/report/daily"));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as DailyReportResponse;
      setData(json);

      const ships = json.ships || [];
      const lastViewedStr = localStorage.getItem("shipsy_story_last_viewed");
      const lastViewedMs = lastViewedStr ? new Date(lastViewedStr).getTime() : 0;

      let resumeIdx = 0;
      if (lastViewedMs > 0 && ships.length > 0) {
        const firstUnseenIdx = ships.findIndex((s) => {
          const shipStartMs = s.start_time ? new Date(s.start_time).getTime() : 0;
          const shipEndMs = s.end_time ? new Date(s.end_time).getTime() : shipStartMs;
          return shipStartMs > lastViewedMs || (s.is_live && shipEndMs > lastViewedMs);
        });
        if (firstUnseenIdx > 0) {
          resumeIdx = firstUnseenIdx;
        }
      }
      setSlideIdx(resumeIdx);

      // Record newest viewed timestamp
      const latestTime =
        ships.length > 0
          ? ships[ships.length - 1].end_time || ships[ships.length - 1].start_time
          : new Date().toISOString();
      localStorage.setItem(
        "shipsy_story_last_viewed",
        latestTime || new Date().toISOString()
      );
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setShowFullRunningOrder(false);
      fetchReport();
    } else {
      setInspectedVessel(null);
    }
  }, [open, fetchReport]);

  const ships = data?.ships || [];
  // totalSlides = number of ship cards + 1 final summary slide
  const totalSlides = ships.length > 0 ? ships.length + 1 : 0;
  const isSummarySlide = ships.length > 0 && slideIdx === ships.length;
  const currentShip: DailyReportShip | undefined =
    slideIdx < ships.length ? ships[slideIdx] : undefined;
  const flagInfo = currentShip ? getFlagForMmsi(currentShip.mmsi) : null;

  useEffect(() => {
    setPhotoActionBusy(false);
    setShowPhotoActions(false);
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [slideIdx, open]);

  const handleBlacklistHeroPhoto = async (mmsi: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (photoActionBusy) return;
    setPhotoActionBusy(true);
    try {
      const res = await fetch(apiUrl(`/api/photos/${mmsi}/blacklist`), {
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.detail || "Failed to find alternative photo");
        return;
      }
      const nextUrls: string[] = json.photo_urls || [];
      setCacheBusters((prev) => ({ ...prev, [mmsi]: Date.now() }));
      setShowPhotoActions(false);
      if (nextUrls.length > 0) {
        setFailedHeroMmsis((prev) => ({ ...prev, [mmsi]: false }));
        toast.success("Loaded alternative ship photo.");
      } else {
        setFailedHeroMmsis((prev) => ({ ...prev, [mmsi]: true }));
        toast.info("No alternative photo found.");
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setPhotoActionBusy(false);
    }
  };

  const handleRefreshHeroPhoto = async (mmsi: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (photoActionBusy) return;
    setPhotoActionBusy(true);
    try {
      const res = await fetch(apiUrl(`/api/photos/${mmsi}/refresh`), {
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.detail || "Failed to refresh photo");
        return;
      }
      const nextUrls: string[] = json.photo_urls || [];
      setCacheBusters((prev) => ({ ...prev, [mmsi]: Date.now() }));
      setShowPhotoActions(false);
      if (nextUrls.length > 0) {
        setFailedHeroMmsis((prev) => ({ ...prev, [mmsi]: false }));
        toast.success("Found vessel photo!");
      } else {
        setFailedHeroMmsis((prev) => ({ ...prev, [mmsi]: true }));
        toast.info("No photo found for this vessel.");
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setPhotoActionBusy(false);
    }
  };

  const handleDeleteHeroPhotos = async (mmsi: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (photoActionBusy) return;
    setPhotoActionBusy(true);
    try {
      const res = await fetch(apiUrl(`/api/photos/${mmsi}`), {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.detail || "Failed to delete vessel photos");
        return;
      }
      setCacheBusters((prev) => ({ ...prev, [mmsi]: Date.now() }));
      setFailedHeroMmsis((prev) => ({ ...prev, [mmsi]: true }));
      setShowPhotoActions(false);
      toast.success("Deleted ship photos and reverted to placeholder.");
    } catch (err) {
      toast.error(String(err));
    } finally {
      setPhotoActionBusy(false);
    }
  };

  const handleUploadHeroTrigger = (mmsi: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (photoActionBusy) return;
    setUploadTargetMmsi(mmsi);
    fileInputRef.current?.click();
  };

  const handleHeroFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    const targetMmsi = uploadTargetMmsi ?? currentShip?.mmsi;
    if (!file || !targetMmsi || photoActionBusy) return;

    setPhotoActionBusy(true);
    try {
      const res = await fetch(apiUrl(`/api/photos/${targetMmsi}/upload`), {
        method: "POST",
        headers: {
          "Content-Type": file.type || "application/octet-stream",
          "X-Filename": encodeURIComponent(file.name),
        },
        body: file,
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.detail || "Failed to upload ship photo");
        return;
      }
      setCacheBusters((prev) => ({ ...prev, [targetMmsi]: Date.now() }));
      setFailedHeroMmsis((prev) => ({ ...prev, [targetMmsi]: false }));
      setShowPhotoActions(false);
      toast.success("Uploaded replacement ship photo!");
    } catch (err) {
      toast.error(String(err));
    } finally {
      setPhotoActionBusy(false);
    }
  };

  const nextSlide = useCallback(() => {
    if (slideIdx < totalSlides - 1) {
      setSlideIdx((prev) => prev + 1);
    }
  }, [slideIdx, totalSlides]);

  const prevSlide = useCallback(() => {
    if (slideIdx > 0) {
      setSlideIdx((prev) => prev - 1);
    }
  }, [slideIdx]);

  // Keyboard navigation
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (inspectedVessel) return;
      if (e.key === "ArrowRight") nextSlide();
      else if (e.key === "ArrowLeft") prevSlide();
      else if (e.key === "Escape") onOpenChange(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, inspectedVessel, nextSlide, prevSlide, onOpenChange]);

  const summary = data?.summary;
  const allUnique: DailyReportShip[] =
    data?.all_unique_ships || summary?.all_unique_ships || ships;
  const allTransits: DailyReportShip[] =
    data?.all_transits || summary?.all_transits || [];
  const largest = summary?.largest_ship;
  const fastest = summary?.fastest_ship;
  const largestShipItem = largest
    ? allUnique.find((s) => s.mmsi === largest.mmsi) ||
      allTransits.find((s) => s.mmsi === largest.mmsi) ||
      null
    : null;
  const fastestShipItem = fastest
    ? allUnique.find((s) => s.mmsi === fastest.mmsi) ||
      allTransits.find((s) => s.mmsi === fastest.mmsi) ||
      null
    : null;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideClose
        className="max-w-md w-full p-0 overflow-hidden bg-card border-border text-card-foreground shadow-2xl rounded-2xl"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={handleHeroFileSelected}
        />
        {/* Top Story Header & Instagram Progress Segments */}
        <div className="border-b border-border bg-card/95 p-3.5 pb-2.5 backdrop-blur-md">
          {/* Segmented Story Progress Bars */}
          {totalSlides > 0 && (
            <div className="mb-2.5 flex items-center gap-1.5">
              {Array.from({ length: totalSlides }).map((_, i) => (
                <div
                  key={i}
                  className="relative h-1 flex-1 overflow-hidden rounded-full bg-muted"
                >
                  <div
                    className={`h-full transition-all duration-200 ${
                      i <= slideIdx
                        ? "w-full bg-sky-500" +
                          (i === slideIdx
                            ? " shadow-[0_0_8px_rgba(56,189,248,0.8)]"
                            : "")
                        : "w-0 bg-transparent"
                    }`}
                  />
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="text-base">📅</span>
              <DialogTitle className="text-sm font-bold text-foreground">
                Daily Ship Report{" "}
                <span className="font-normal text-muted-foreground text-xs">
                  • {data?.date || "Last 24 Hours"}
                </span>
              </DialogTitle>
              <DialogDescription className="sr-only">
                24-Hour Maritime Story and Highlights
              </DialogDescription>
            </div>

            {/* Prominent circular X close button */}
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-border/80 bg-background/85 text-foreground shadow-md backdrop-blur-md transition-all hover:scale-105 hover:bg-background focus:outline-none"
              aria-label="Close"
            >
              <X className="h-4 w-4 stroke-[2.25]" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div
          ref={scrollRef}
          className="min-h-[440px] max-h-[75vh] overflow-y-auto"
          onTouchStart={(e) => {
            if (e.touches.length !== 1) return;
            touchState.current = {
              startX: e.touches[0].clientX,
              startY: e.touches[0].clientY,
              startTime: Date.now(),
              isScrolling: false,
            };
          }}
          onTouchMove={(e) => {
            if (!touchState.current || e.touches.length !== 1) return;
            const diffX = e.touches[0].clientX - touchState.current.startX;
            const diffY = e.touches[0].clientY - touchState.current.startY;

            // If vertical movement leads horizontal movement, lock as a scroll
            if (
              !touchState.current.isScrolling &&
              Math.abs(diffY) > 8 &&
              Math.abs(diffY) > Math.abs(diffX)
            ) {
              touchState.current.isScrolling = true;
            }
          }}
          onTouchEnd={(e) => {
            const state = touchState.current;
            touchState.current = null;
            if (!state || state.isScrolling || !e.changedTouches.length) return;

            // If the user has scrolled down into the summary list, ignore swipe to prevent accidental page turn
            if (
              isSummarySlide &&
              scrollRef.current &&
              scrollRef.current.scrollTop > 10
            ) {
              return;
            }

            const diffX = e.changedTouches[0].clientX - state.startX;
            const diffY = e.changedTouches[0].clientY - state.startY;
            const duration = Date.now() - state.startTime;

            // Strict requirements to avoid accidental swipes while scrolling:
            // 1. Dominant horizontal movement (at least 2x the vertical drift)
            // 2. Minimum travel distance (65px for ship slides, 85px on summary slide)
            // 3. Quick, intentional swipe gesture (< 450ms)
            const minDistance = isSummarySlide ? 85 : 65;
            const isHorizontal = Math.abs(diffX) > Math.abs(diffY) * 2;
            const isQuickSwipe = duration < 450;

            if (Math.abs(diffX) > minDistance && isHorizontal && isQuickSwipe) {
              if (diffX < 0) nextSlide();
              else prevSlide();
            }
          }}
        >
          {loading ? (
            <div className="flex h-80 flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground">
              <Ship className="h-8 w-8 text-sky-500 animate-bounce" />
              <p className="text-xs font-mono">Compiling 24-Hour Ship Story...</p>
            </div>
          ) : error ? (
            <div className="p-8 text-center text-xs text-rose-500">
              Failed to load report: {error}
            </div>
          ) : isSummarySlide ? (
            /* ============================================================== */
            /* FINAL SLIDE: 24-Hour Maritime Highlights Summary Page          */
            /* ============================================================== */
            <div className="p-4 space-y-3">
              {/* Largest & Fastest Highlight Stat Boxes */}
              <div className="grid grid-cols-2 gap-2.5">
                <div
                  onClick={() => {
                    if (
                      largestShipItem?.in_story &&
                      largestShipItem.story_slide_idx !== null &&
                      largestShipItem.story_slide_idx !== undefined
                    ) {
                      setSlideIdx(largestShipItem.story_slide_idx);
                    } else if (largestShipItem) {
                      handleInspectShip(largestShipItem);
                    }
                  }}
                  className={`rounded-xl border border-border bg-muted/40 p-3 flex flex-col justify-between transition-all ${
                    largestShipItem
                      ? "cursor-pointer hover:border-emerald-500/50 hover:bg-muted/70 hover:shadow-xs"
                      : ""
                  }`}
                >
                  <div className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground flex items-center justify-between">
                    <span className="flex items-center gap-1">
                      <span>🐋</span> LARGEST VESSEL
                    </span>
                  </div>
                  <div
                    className="mt-1 text-xs font-semibold text-foreground truncate"
                    title={largest?.vessel_name}
                  >
                    {largest?.vessel_name || "—"}
                  </div>
                  <div className="mt-0.5 font-mono text-sm sm:text-base font-bold text-emerald-600 dark:text-emerald-400">
                    {largest?.ship_length ? `${largest.ship_length} m` : "—"}
                  </div>
                </div>

                <div
                  onClick={() => {
                    if (
                      fastestShipItem?.in_story &&
                      fastestShipItem.story_slide_idx !== null &&
                      fastestShipItem.story_slide_idx !== undefined
                    ) {
                      setSlideIdx(fastestShipItem.story_slide_idx);
                    } else if (fastestShipItem) {
                      handleInspectShip(fastestShipItem);
                    }
                  }}
                  className={`rounded-xl border border-border bg-muted/40 p-3 flex flex-col justify-between transition-all ${
                    fastestShipItem
                      ? "cursor-pointer hover:border-sky-500/50 hover:bg-muted/70 hover:shadow-xs"
                      : ""
                  }`}
                >
                  <div className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground flex items-center justify-between">
                    <span className="flex items-center gap-1">
                      <span>🚀</span> FASTEST VESSEL
                    </span>
                  </div>
                  <div
                    className="mt-1 text-xs font-semibold text-foreground truncate"
                    title={fastest?.vessel_name}
                  >
                    {fastest?.vessel_name || "—"}
                  </div>
                  <div className="mt-0.5 font-mono text-sm sm:text-base font-bold text-sky-600 dark:text-sky-400">
                    {fastest?.max_sog_knots !== undefined
                      ? `${Number(fastest.max_sog_knots).toFixed(1)} kn`
                      : "—"}
                  </div>
                </div>
              </div>

              {/* Pill Switcher */}
              <div className="pt-1">
                <div className="inline-flex rounded-full border border-border bg-muted/80 p-0.5">
                  <button
                    type="button"
                    onClick={() => setShowFullRunningOrder(false)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition-all ${
                      !showFullRunningOrder
                        ? "bg-sky-500 text-white shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Unique Ships ({allUnique.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowFullRunningOrder(true)}
                    className={`rounded-full px-3 py-1 text-xs font-semibold transition-all ${
                      showFullRunningOrder
                        ? "bg-sky-500 text-white shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    Full Running Order ({allTransits.length})
                  </button>
                </div>
              </div>

              {/* Scrollable Ships List */}
              <div className="flex flex-col gap-2 pt-1 pb-2">
                {(!showFullRunningOrder ? allUnique : allTransits).map(
                  (item: DailyReportShip, idx: number) => {
                    const inStory = Boolean(item.in_story);
                    const photoUrl = resolvePhotoUrl(
                      item.photo_urls?.[0] || `/api/photos/${item.mmsi}/1`
                    );
                    const passCount = item.transit_count_today || 1;
                    const timeStr = formatShortTime(
                      item.first_start_time || item.start_time
                    );

                    return (
                      <div
                        key={`${item.mmsi}-${idx}`}
                        onClick={() => {
                          if (
                            inStory &&
                            item.story_slide_idx !== null &&
                            item.story_slide_idx !== undefined
                          ) {
                            setSlideIdx(item.story_slide_idx);
                          } else {
                            handleInspectShip(item);
                          }
                        }}
                        className={`flex items-center gap-2.5 rounded-xl border p-2 transition-all cursor-pointer ${
                          inStory
                            ? "border-sky-500/40 bg-sky-500/10 hover:border-sky-500 hover:shadow-sm"
                            : "border-border/80 bg-muted/30 hover:border-border hover:bg-muted/60 hover:shadow-sm"
                        }`}
                      >
                        {/* Rank Badge */}
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-muted font-mono text-xs font-bold text-sky-600 dark:text-sky-400">
                          {idx + 1}
                        </div>

                        {/* Thumbnail Image */}
                        <div className="h-10 w-14 shrink-0 overflow-hidden rounded-md border border-border bg-muted">
                          <img
                            src={photoUrl}
                            alt={item.vessel_name}
                            className="h-full w-full object-cover"
                            onError={(e) => {
                              e.currentTarget.style.display = "none";
                            }}
                          />
                        </div>

                        {/* Center Info */}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-xs font-bold text-foreground">
                              {item.vessel_name}
                            </span>
                            {inStory && (
                              <span className="rounded-full border border-sky-500/40 bg-sky-500/15 px-1.5 py-0.2 font-mono text-[9px] font-bold text-sky-600 dark:text-sky-300">
                                ⭐ IN STORY
                              </span>
                            )}
                            {item.awards && item.awards.map((aw) => (
                              <span
                                key={aw.id}
                                className="rounded-full border border-amber-500/50 bg-amber-500/20 px-1.5 py-0.2 font-mono text-[9px] font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1 shadow-xs"
                                title={aw.detail || aw.label}
                              >
                                <span>{aw.emoji}</span>
                                <span>{aw.label}</span>
                              </span>
                            ))}
                            {!showFullRunningOrder && passCount > 1 && (
                              <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.2 font-mono text-[9px] font-bold text-amber-600 dark:text-amber-400">
                                Passed {passCount}×
                              </span>
                            )}
                            {item.is_live && (
                              <span className="rounded-full border border-rose-500/50 bg-rose-500/15 px-1.5 py-0.2 font-mono text-[9px] font-bold text-rose-600 dark:text-rose-400">
                                🔴 LIVE
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-[10px] text-muted-foreground truncate mt-0.5">
                            {showFullRunningOrder ? (
                              <>
                                🕒 {timeStr}
                                {item.duration_seconds > 0
                                  ? ` • ${formatDuration(
                                      item.duration_seconds
                                    )}`
                                  : ""}{" "}
                                • {formatVesselType(item.vessel_type)} •{" "}
                                {item.ship_length ? `${item.ship_length}m` : "N/A"}
                              </>
                            ) : (
                              <>
                                First passed {timeStr} •{" "}
                                {formatVesselType(item.vessel_type)} •{" "}
                                {item.ship_length ? `${item.ship_length}m` : "N/A"}
                              </>
                            )}
                          </div>
                        </div>

                        {/* Right: SOG & Jump to Card / Details Link */}
                        <div className="flex flex-col items-end shrink-0 pl-1">
                          <span className="font-mono text-xs font-bold text-sky-600 dark:text-sky-400">
                            {Number(item.max_sog_knots || 0).toFixed(1)} kn
                          </span>
                          {inStory ? (
                            <span className="text-[10px] font-semibold text-sky-600 dark:text-sky-400 hover:underline">
                              Card #{(item.story_slide_idx ?? 0) + 1} →
                            </span>
                          ) : (
                            <span className="text-[10px] font-semibold text-muted-foreground hover:text-sky-600 dark:hover:text-sky-400 hover:underline">
                              Details →
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  }
                )}
              </div>
            </div>
          ) : currentShip ? (
            /* ============================================================== */
            /* SINGLE FEATURED SHIP SLIDE                                     */
            /* ============================================================== */
            <div className="flex flex-col">
              {/* Ship Hero Photo (Displays full photo uncropped with vibrant ambient blurred backdrop) */}
              <div className="relative w-full bg-muted/80 overflow-hidden border-b border-border flex items-center justify-center">
                {!failedHeroMmsis[currentShip.mmsi] ? (
                  <>
                    {/* Ambient Blurred Background for Pillarboxes/Letterboxes */}
                    <div
                      className="absolute inset-0 overflow-hidden pointer-events-none select-none"
                      aria-hidden="true"
                    >
                      <img
                        src={
                          resolvePhotoUrl(`/api/photos/${currentShip.mmsi}/1`) +
                          (cacheBusters[currentShip.mmsi]
                            ? `?t=${cacheBusters[currentShip.mmsi]}`
                            : "")
                        }
                        alt=""
                        className="w-full h-full object-cover scale-125 blur-xl opacity-85 dark:opacity-75 saturate-200 contrast-105 transform-gpu"
                      />
                      <div className="absolute inset-0 bg-black/10 dark:bg-black/35 backdrop-blur-xs" />
                    </div>

                    <img
                      src={
                        resolvePhotoUrl(`/api/photos/${currentShip.mmsi}/1`) +
                        (cacheBusters[currentShip.mmsi]
                          ? `?t=${cacheBusters[currentShip.mmsi]}`
                          : "")
                      }
                      alt={currentShip.vessel_name}
                      className="relative z-[1] w-full h-auto max-h-[34dvh] sm:max-h-[380px] object-contain block mx-auto drop-shadow-md"
                      onError={() => {
                        setFailedHeroMmsis((prev) => ({
                          ...prev,
                          [currentShip.mmsi]: true,
                        }));
                      }}
                    />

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
                          onClick={(e) =>
                            handleBlacklistHeroPhoto(currentShip.mmsi, e)
                          }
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
                          onClick={(e) =>
                            handleUploadHeroTrigger(currentShip.mmsi, e)
                          }
                          disabled={photoActionBusy}
                          title="Upload a photo of this ship"
                          aria-label="Upload a photo of this ship"
                          className="flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition-all hover:scale-105 hover:bg-accent hover:text-emerald-400 focus:outline-none disabled:opacity-50"
                        >
                          <Upload className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) =>
                            handleDeleteHeroPhotos(currentShip.mmsi, e)
                          }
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
                  <div className="relative flex h-44 sm:h-52 w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-sky-500/10 via-muted to-emerald-500/10 text-muted-foreground">
                    <Ship className="h-10 w-10 text-sky-400/50" />
                    <span className="text-xs font-mono">
                      MMSI {currentShip.mmsi} • Telemetry View
                    </span>

                    {/* Placeholder Overlay Actions: Upload & Refresh */}
                    <div className="absolute bottom-3 right-3 z-10 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) =>
                          handleUploadHeroTrigger(currentShip.mmsi, e)
                        }
                        disabled={photoActionBusy}
                        title="Upload a photo of this ship"
                        aria-label="Upload a photo of this ship"
                        className="flex h-8 w-8 items-center justify-center rounded-full border border-border/80 bg-background/85 text-muted-foreground shadow-md backdrop-blur-md transition-all hover:scale-105 hover:bg-accent hover:text-emerald-400 focus:outline-none disabled:opacity-50"
                      >
                        <Upload className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) =>
                          handleRefreshHeroPhoto(currentShip.mmsi, e)
                        }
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

                {/* Bottom-left Over-Photo Award Pill(s) */}
                {currentShip.awards && currentShip.awards.length > 0 && (
                  <div className="absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-1.5 max-w-[calc(100%-120px)] pointer-events-none">
                    {currentShip.awards.map((aw) => (
                      <div
                        key={aw.id}
                        className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-amber-400/90 bg-amber-500/95 px-2.5 py-1 text-xs font-bold text-slate-950 shadow-lg backdrop-blur-md transition-transform hover:scale-105 animate-in zoom-in-95 fade-in duration-200"
                        title={aw.detail || aw.label}
                      >
                        <span className="text-sm leading-none drop-shadow-xs">{aw.emoji}</span>
                        <span className="font-sans tracking-tight uppercase text-[10px] sm:text-xs">
                          {aw.label}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Confetti Burst when an award-winning card is viewed */}
                {currentShip.awards && currentShip.awards.length > 0 && (
                  <StoryConfetti triggerKey={`${currentShip.mmsi}-${slideIdx}`} />
                )}

                {/* Top-Right Over-Photo Entered Time (24h clock HH:MM, Story Card only) */}
                <div className="absolute right-3 top-3 z-10 pointer-events-none">
                  <Badge
                    variant="secondary"
                    className="shadow-md font-mono text-xs bg-background/90 backdrop-blur-md border border-border/80 text-foreground font-semibold px-2.5 py-1 flex items-center gap-1.5 pointer-events-auto"
                    title={`Entered zone at ${formatClockUtc(currentShip.start_time)}`}
                  >
                    <Clock className="h-3 w-3 text-sky-500 dark:text-sky-400 shrink-0" />
                    <span>{formatClockUtc(currentShip.start_time)}</span>
                  </Badge>
                </div>

                <div className="absolute left-3 top-3 z-10 flex flex-wrap items-center gap-1.5 max-w-[calc(100%-110px)] pointer-events-none">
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
                  {currentShip.is_live && (
                    <Badge
                      variant="secondary"
                      className="shadow-md font-mono text-xs bg-background/90 backdrop-blur-md border border-border/80 text-foreground pointer-events-auto"
                    >
                      <span className="h-2 w-2 rounded-full bg-emerald-500 inline-block mr-1 shrink-0 animate-pulse" />
                      LIVE
                    </Badge>
                  )}
                </div>
              </div>

              {/* Slide Vessel Details */}
              <div className="p-5 space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-xl font-bold tracking-tight text-foreground">
                      {formatVesselName(currentShip.vessel_name)}
                    </h3>
                    <p className="font-mono text-xs text-muted-foreground mt-0.5">
                      MMSI {String(currentShip.mmsi).trim()}
                      {currentShip.imo_number
                        ? ` • IMO ${String(currentShip.imo_number).trim()}`
                        : ""}
                    </p>
                  </div>
                  <Badge variant="secondary">
                    {formatVesselType(currentShip.vessel_type)}
                  </Badge>
                </div>

                {/* Primary Telemetry Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {/* 1. Current Speed (Live only) */}
                  {currentShip.is_live && (
                    <div className="rounded-lg border border-border bg-muted/40 p-2.5">
                      <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-muted-foreground">
                        <Navigation className="h-3 w-3 text-sky-600 dark:text-sky-400" />
                        Current Speed
                      </div>
                      <div className="mt-1 font-mono text-sm font-bold text-sky-600 dark:text-sky-400">
                        {currentShip.sog !== null && currentShip.sog !== undefined
                          ? `${Number(currentShip.sog).toFixed(1)} kn`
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
                      {Number(currentShip.max_sog_knots || 0).toFixed(1)} kn
                    </div>
                  </div>

                  {/* 3. Closest Distance */}
                  <div className="rounded-lg border border-border bg-muted/40 p-2.5">
                    <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-muted-foreground">
                      <MapPin className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                      Closest Distance
                    </div>
                    <div className="mt-1 font-mono text-sm font-bold text-foreground">
                      {currentShip.min_distance_km !== null
                        ? `${Number(currentShip.min_distance_km).toFixed(2)} km`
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
                      {currentShip.ship_length ? `${currentShip.ship_length} m` : "—"}
                    </div>
                  </div>

                  {/* Width */}
                  <div className="rounded-lg border border-border bg-muted/40 p-2.5">
                    <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-muted-foreground">
                      <MoveHorizontal className="h-3 w-3 text-blue-600 dark:text-blue-400" />
                      Width
                    </div>
                    <div className="mt-1 font-mono text-sm font-bold text-foreground">
                      {currentShip.ship_width ? `${currentShip.ship_width} m` : "—"}
                    </div>
                  </div>

                  {/* Draught */}
                  <div className="rounded-lg border border-border bg-muted/40 p-2.5">
                    <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-muted-foreground">
                      <Waves className="h-3 w-3 text-cyan-600 dark:text-cyan-400" />
                      Draught
                    </div>
                    <div className="mt-1 font-mono text-sm font-bold text-foreground">
                      {currentShip.draught && currentShip.draught > 0
                        ? `${Number(currentShip.draught).toFixed(1)} m`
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
                      const hInfo = parseHeading(currentShip.heading, currentShip.cog);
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
                      {currentShip.destination || "Not broadcast"}
                    </div>
                  </div>

                  {/* 6. Transit Duration */}
                  <div className="rounded-lg border border-border bg-muted/40 p-2.5">
                    <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-muted-foreground">
                      <Clock className="h-3 w-3 text-amber-600 dark:text-amber-400" />
                      Transit Duration
                    </div>
                    <div className="mt-1 font-mono text-sm font-bold text-foreground">
                      {formatDuration(currentShip.duration_seconds)}
                    </div>
                  </div>

                  {/* 7. Total Transits */}
                  <div className="rounded-lg border border-border bg-muted/40 p-2.5 min-w-0">
                    <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-muted-foreground">
                      <RotateCcw className="h-3 w-3 text-teal-600 dark:text-teal-400" />
                      Total Transits
                    </div>
                    <div className="mt-1 font-mono text-sm font-bold text-foreground">
                      {currentShip.total_transits || currentShip.transit_count_today || 1}
                    </div>
                  </div>

                  {/* 8. Entered Zone */}
                  <div className="rounded-lg border border-border bg-muted/40 p-2.5 min-w-0">
                    <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-muted-foreground">
                      <LogIn className="h-3 w-3 text-sky-600 dark:text-sky-400" />
                      Entered Zone
                    </div>
                    <div className="mt-1 font-mono text-sm font-bold text-foreground truncate">
                      {formatClock(currentShip.start_time)}
                    </div>
                    <div className="font-mono text-[10px] text-muted-foreground mt-0.5 truncate">
                      {formatShortDate(currentShip.start_time)}
                    </div>
                  </div>

                  {/* 9. Exited Zone (Shown only after vessel has left the zone) */}
                  {!currentShip.is_live && (
                    <div className="rounded-lg border border-border bg-muted/40 p-2.5 min-w-0">
                      <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-muted-foreground">
                        <LogOut className="h-3 w-3 text-rose-600 dark:text-rose-400" />
                        Exited Zone
                      </div>
                      <div className="mt-1 font-mono text-sm font-bold text-foreground truncate">
                        {formatClock(currentShip.end_time)}
                      </div>
                      <div className="font-mono text-[10px] text-muted-foreground mt-0.5 truncate">
                        {formatShortDate(currentShip.end_time)}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex h-80 flex-col items-center justify-center gap-2 p-6 text-center">
              <div className="text-4xl mb-1">🌊</div>
              <div className="text-sm font-semibold text-foreground">
                No ships seen in the last 24 hours
              </div>
            </div>
          )}
        </div>

        {/* Bottom Navigation Toolbar */}
        {totalSlides > 0 && (
          <div className="flex items-center justify-between border-t border-border bg-card p-3">
            <Button
              variant="outline"
              size="sm"
              disabled={slideIdx === 0}
              onClick={prevSlide}
              className="gap-1 text-xs h-8"
            >
              <ChevronLeft className="h-4 w-4" />
              <span>Prev</span>
            </Button>

            <span className="font-mono text-xs text-muted-foreground">
              {isSummarySlide ? null : `Ship ${slideIdx + 1} of ${ships.length}`}
            </span>

            {isSummarySlide ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setShowFullRunningOrder(false);
                  setSlideIdx(0);
                }}
                className="gap-1.5 text-xs h-8 text-sky-600 dark:text-sky-400 hover:text-sky-500"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Replay</span>
              </Button>
            ) : (
              <Button
                variant="cyan"
                size="sm"
                onClick={nextSlide}
                className="gap-1 text-xs h-8"
              >
                <span>{slideIdx === ships.length - 1 ? "Summary" : "Next"}</span>
                <ChevronRight className="h-4 w-4" />
              </Button>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>

      <VesselInspectorDialog
        vessel={inspectedVessel}
        open={Boolean(inspectedVessel)}
        onOpenChange={(isOpen) => {
          if (!isOpen) setInspectedVessel(null);
        }}
        className="z-[60]"
        overlayClassName="z-[60]"
      />
    </>
  );
};
