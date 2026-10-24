import React, { useState, useEffect, useCallback } from "react";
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
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  formatDuration,
  formatShortTime,
  formatClockUtc,
  formatRelativeTime,
  formatVesselType,
} from "@/lib/formatters";
import type { DailyReportResponse, DailyReportShip } from "@/types/shipsy";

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
  const [showFullRunningOrder, setShowFullRunningOrder] = useState(false);
  const [touchStartX, setTouchStartX] = useState<number | null>(null);

  const fetchReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/report/daily");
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
    }
  }, [open, fetchReport]);

  const ships = data?.ships || [];
  // totalSlides = number of ship cards + 1 final summary slide
  const totalSlides = ships.length > 0 ? ships.length + 1 : 0;
  const isSummarySlide = ships.length > 0 && slideIdx === ships.length;
  const currentShip: DailyReportShip | undefined =
    slideIdx < ships.length ? ships[slideIdx] : undefined;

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
      if (e.key === "ArrowRight") nextSlide();
      else if (e.key === "ArrowLeft") prevSlide();
      else if (e.key === "Escape") onOpenChange(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, nextSlide, prevSlide, onOpenChange]);

  const summary = data?.summary;
  const allUnique: DailyReportShip[] =
    data?.all_unique_ships || summary?.all_unique_ships || ships;
  const allTransits: DailyReportShip[] =
    data?.all_transits || summary?.all_transits || [];
  const largest = summary?.largest_ship;
  const fastest = summary?.fastest_ship;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideClose
        className="max-w-md w-full p-0 overflow-hidden bg-card border-border text-card-foreground shadow-2xl rounded-2xl"
      >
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

            {/* Exactly ONE round X close icon */}
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-muted hover:bg-muted/80 text-muted-foreground hover:text-foreground transition-colors focus:outline-none"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div
          className="min-h-[440px] max-h-[75vh] overflow-y-auto"
          onTouchStart={(e) => {
            if (e.touches.length === 1) setTouchStartX(e.touches[0].clientX);
          }}
          onTouchEnd={(e) => {
            if (touchStartX === null || !e.changedTouches.length) return;
            const diffX = e.changedTouches[0].clientX - touchStartX;
            setTouchStartX(null);
            if (Math.abs(diffX) > 40) {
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
              {/* Header Titles */}
              <div className="text-center pt-1 pb-1">
                <div className="text-[11px] font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400">
                  24-Hour Maritime Story • {data?.date || "Last 24 Hours"}
                </div>
                <h2 className="text-xl font-extrabold text-foreground tracking-tight mt-0.5">
                  24-Hour Maritime Highlights
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {allUnique.length} unique vessels •{" "}
                  {allTransits.length || allUnique.length} total passages recorded
                </p>
              </div>

              {/* Largest & Fastest Highlight Stat Boxes */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-border bg-muted/40 p-3 flex flex-col justify-between">
                  <div className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground flex items-center gap-1">
                    <span>🐋</span> LARGEST VESSEL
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

                <div className="rounded-xl border border-border bg-muted/40 p-3 flex flex-col justify-between">
                  <div className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground flex items-center gap-1">
                    <span>🚀</span> FASTEST VESSEL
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

              {/* Section Header & Toggle Group */}
              <div className="space-y-2 pt-1">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    {showFullRunningOrder
                      ? "FULL RUNNING ORDER"
                      : "ALL SHIPS (LAST 24H)"}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {showFullRunningOrder
                      ? "Chronological sequence of all passages with timestamps"
                      : "Chronological by first appearance (each ship shown once)"}
                  </div>
                </div>

                {/* Pill Switcher */}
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
                    const photoUrl =
                      item.photo_urls?.[0] || `/api/photos/${item.mmsi}/1`;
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
                          }
                        }}
                        className={`flex items-center gap-2.5 rounded-xl border p-2 transition-all ${
                          inStory
                            ? "border-sky-500/40 bg-sky-500/10 hover:border-sky-500 hover:shadow-sm cursor-pointer"
                            : "border-border/80 bg-muted/30 hover:bg-muted/50"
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
                              const target = e.currentTarget;
                              if (!target.src.endsWith("/2")) {
                                target.src = `/api/photos/${item.mmsi}/2`;
                              }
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
                                First passed {timeStr} UTC •{" "}
                                {formatVesselType(item.vessel_type)} •{" "}
                                {item.ship_length ? `${item.ship_length}m` : "N/A"}
                              </>
                            )}
                          </div>
                        </div>

                        {/* Right: SOG & Jump to Card Link */}
                        <div className="flex flex-col items-end shrink-0 pl-1">
                          <span className="font-mono text-xs font-bold text-sky-600 dark:text-sky-400">
                            {Number(item.max_sog_knots || 0).toFixed(1)} kn
                          </span>
                          {inStory && (
                            <span className="text-[10px] font-semibold text-sky-600 dark:text-sky-400 hover:underline">
                              Card #{(item.story_slide_idx ?? 0) + 1} →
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
              {/* Ship Hero Photo */}
              <div className="relative h-56 w-full bg-muted overflow-hidden border-b border-border">
                <img
                  src={`/api/photos/${currentShip.mmsi}/1`}
                  alt={currentShip.vessel_name}
                  className="h-full w-full object-cover"
                  onError={(e) => {
                    const target = e.currentTarget;
                    if (!target.src.endsWith("/2")) {
                      target.src = `/api/photos/${currentShip.mmsi}/2`;
                    }
                  }}
                />
                <div className="absolute left-3 top-3 flex items-center gap-1.5">
                  {currentShip.is_live ? (
                    <Badge variant="live" className="shadow-lg backdrop-blur-md font-mono text-xs">
                      ● LIVE • {formatClockUtc(currentShip.start_time)}
                    </Badge>
                  ) : (
                    <Badge
                      variant="secondary"
                      className="shadow-lg backdrop-blur-md font-mono text-xs bg-card/90 border-border text-foreground"
                    >
                      Passed {formatClockUtc(currentShip.start_time)}
                      {formatRelativeTime(currentShip.start_time)
                        ? ` (${formatRelativeTime(currentShip.start_time)})`
                        : ""}
                    </Badge>
                  )}
                </div>
              </div>

              {/* Slide Vessel Details */}
              <div className="p-5 space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-xl font-bold tracking-tight text-foreground">
                      {currentShip.vessel_name}
                    </h3>
                    <p className="font-mono text-xs text-muted-foreground mt-0.5">
                      MMSI {currentShip.mmsi}
                      {currentShip.imo_number
                        ? ` • IMO ${currentShip.imo_number}`
                        : ""}
                    </p>
                  </div>
                  <Badge variant="secondary">
                    {formatVesselType(currentShip.vessel_type)}
                  </Badge>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-lg border border-border bg-muted/40 p-2.5">
                    <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-muted-foreground">
                      <Navigation className="h-3 w-3 text-sky-600 dark:text-sky-400" />
                      Max Speed
                    </div>
                    <div className="mt-1 font-mono text-sm font-bold text-sky-600 dark:text-sky-400">
                      {Number(currentShip.max_sog_knots).toFixed(1)} knots
                    </div>
                  </div>

                  <div className="rounded-lg border border-border bg-muted/40 p-2.5">
                    <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-muted-foreground">
                      <MapPin className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                      Closest CPA
                    </div>
                    <div className="mt-1 font-mono text-sm font-bold text-foreground">
                      {currentShip.min_distance_km !== null
                        ? `${Number(currentShip.min_distance_km).toFixed(2)} km`
                        : "—"}
                    </div>
                  </div>

                  <div className="rounded-lg border border-border bg-muted/40 p-2.5">
                    <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-muted-foreground">
                      <Ruler className="h-3 w-3 text-purple-600 dark:text-purple-400" />
                      Vessel Length
                    </div>
                    <div className="mt-1 font-mono text-sm font-bold text-foreground">
                      {currentShip.ship_length} meters
                    </div>
                  </div>

                  <div className="rounded-lg border border-border bg-muted/40 p-2.5">
                    <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase text-muted-foreground">
                      <Clock className="h-3 w-3 text-amber-600 dark:text-amber-400" />
                      Transit Duration
                    </div>
                    <div className="mt-1 font-mono text-sm font-bold text-foreground">
                      {formatDuration(currentShip.duration_seconds)}
                    </div>
                  </div>
                </div>

                <div className="rounded-lg border border-border/80 bg-muted/20 p-2.5 font-mono text-xs text-muted-foreground space-y-1">
                  <div className="flex justify-between">
                    <span>Entered Zone:</span>
                    <span className="text-foreground">
                      {formatShortTime(currentShip.start_time)} UTC
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Exited Zone:</span>
                    <span className="text-foreground">
                      {currentShip.is_live
                        ? "Still Live"
                        : `${formatShortTime(currentShip.end_time)} UTC`}
                    </span>
                  </div>
                  {currentShip.destination && (
                    <div className="flex justify-between">
                      <span>Destination:</span>
                      <span className="text-foreground">
                        {currentShip.destination}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="p-8 text-center text-xs text-muted-foreground">
              No ship records found for this period.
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
              {isSummarySlide
                ? showFullRunningOrder
                  ? `Full Running Order (${allTransits.length} Passages)`
                  : `24-Hour Summary (${allUnique.length} Unique Ships)`
                : `Ship ${slideIdx + 1} of ${ships.length}`}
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
  );
};
