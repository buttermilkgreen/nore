import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  X,
  ChevronLeft,
  ChevronRight,
  Ship,
  RotateCcw,
  Sparkles,
  CheckCircle2,
  XCircle,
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
  formatDuration,
  formatVesselName,
  formatVesselType,
  setWatchlistMmsis,
} from "@/lib/formatters";
import { VesselInspectorDialog } from "@/components/dashboard/VesselInspectorDialog";
import type {
  LiveVessel,
  WrappedQuizQuestion,
  WrappedReportResponse,
  WrappedShipCard,
  WrappedSingleAward,
} from "@/types/nore";

// Celebratory Fireworks + Confetti Canvas
const WrappedCelebrationCanvas: React.FC<{
  triggerKey: string | number;
  mode?: "fireworks" | "confetti";
}> = ({ triggerKey, mode = "fireworks" }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animId: number;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const dpr = window.devicePixelRatio || 1;
    const width = canvas.parentElement?.clientWidth || 420;
    const height = canvas.parentElement?.clientHeight || 520;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    interface Particle {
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
      isSpark: boolean;
    }

    const palette = [
      "#38bdf8",
      "#f59e0b",
      "#10b981",
      "#ec4899",
      "#a855f7",
      "#eab308",
      "#f97316",
    ];
    const particles: Particle[] = [];

    const spawnFireworkBurst = (cxRatio: number, cyRatio: number) => {
      const cx = width * cxRatio;
      const cy = height * cyRatio;
      const baseColor = palette[Math.floor(Math.random() * palette.length)];
      const accentColor = palette[Math.floor(Math.random() * palette.length)];
      const count = 56;
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.15;
        const ringSpeed = (i % 2 === 0 ? 5.8 : 3.4) + Math.random() * 2.2;
        particles.push({
          x: cx,
          y: cy,
          vx: Math.cos(angle) * ringSpeed,
          vy: Math.sin(angle) * ringSpeed - 1.2,
          color: i % 3 === 0 ? accentColor : baseColor,
          size: Math.random() * 3.5 + 2.2,
          rotation: Math.random() * 360,
          rotSpeed: (Math.random() - 0.5) * 10,
          opacity: 1,
          life: 0,
          maxLife: 48 + Math.random() * 32,
          isSpark: mode === "fireworks" && i % 4 !== 0,
        });
      }
    };

    // Staggered firework bursts
    spawnFireworkBurst(0.32, 0.32);
    timers.push(setTimeout(() => spawnFireworkBurst(0.68, 0.28), 220));
    if (mode === "fireworks") {
      timers.push(setTimeout(() => spawnFireworkBurst(0.5, 0.22), 460));
    }

    const render = () => {
      ctx.clearRect(0, 0, width, height);
      let alive = 0;

      for (const p of particles) {
        p.life += 1;
        if (p.life >= p.maxLife) continue;
        alive++;

        p.x += p.vx;
        p.y += p.vy;
        p.vy += p.isSpark ? 0.11 : 0.2;
        p.vx *= 0.97;
        p.vy *= 0.98;
        p.rotation += p.rotSpeed;
        p.opacity = Math.max(0, 1 - Math.pow(p.life / p.maxLife, 1.4));

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.globalAlpha = p.opacity;
        ctx.fillStyle = p.color;

        if (p.isSpark) {
          ctx.shadowColor = p.color;
          ctx.shadowBlur = 6;
          ctx.beginPath();
          ctx.arc(0, 0, p.size * 0.65, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.rotate((p.rotation * Math.PI) / 180);
          ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.65);
        }
        ctx.restore();
      }

      if (alive > 0 || timers.length > 0) {
        animId = requestAnimationFrame(render);
      }
    };

    animId = requestAnimationFrame(render);
    return () => {
      timers.forEach(clearTimeout);
      cancelAnimationFrame(animId);
    };
  }, [triggerKey, mode]);

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none absolute inset-0 z-30 h-full w-full"
    />
  );
};

// Compact semicircular speedometer gauge for Fast vs Slow awards
const SpeedometerGauge: React.FC<{ level: "low" | "high" }> = ({ level }) => {
  const isHigh = level === "high";
  // Needle angle in degrees where -90 is far left (0%) and +90 is far right (100%)
  const angleDeg = isHigh ? 74 : -72;
  const arcColor = isHigh ? "#f97316" : "#38bdf8";
  const needleColor = isHigh ? "#ef4444" : "#38bdf8";
  // Semicircle path length for radius 16 is pi * 16 ~= 50.27
  const arcLength = 50.27;
  const fillLength = isHigh ? arcLength * 0.92 : arcLength * 0.14;

  return (
    <div
      className="flex flex-col items-center justify-center shrink-0"
      aria-label={isHigh ? "Full speed gauge" : "Low speed gauge"}
    >
      <svg
        viewBox="0 0 44 28"
        className="w-11 h-7 overflow-visible"
        role="img"
        aria-hidden="true"
      >
        {/* Background track */}
        <path
          d="M 6 24 A 16 16 0 0 1 38 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinecap="round"
          className="text-muted-foreground/25"
        />
        {/* Active speed fill */}
        <path
          d="M 6 24 A 16 16 0 0 1 38 24"
          fill="none"
          stroke={arcColor}
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={`${fillLength} ${arcLength}`}
        />
        {/* Needle */}
        <g transform={`translate(22 24) rotate(${angleDeg})`}>
          <line
            x1="0"
            y1="0"
            x2="0"
            y2="-12.5"
            stroke={needleColor}
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle cx="0" cy="0" r="2.2" fill={needleColor} />
        </g>
      </svg>
    </div>
  );
};

interface WrappedModalProps {
  open: boolean;
  simulate?: boolean;
  onOpenChange: (open: boolean) => void;
}

type SlideDescriptor =
  | { kind: "intro" }
  | { kind: "watch_and_rush" }
  | { kind: "quiz"; quizIdx: number }
  | { kind: "single_award"; award: WrappedSingleAward }
  | { kind: "lineup_and_size" }
  | { kind: "speed_awards" }
  | { kind: "passport_and_dest" }
  | { kind: "dimension_awards" }
  | { kind: "stealth_awards" }
  | { kind: "vip_tribute" }
  | { kind: "summary" };

const CHEEKY_WRONG_LINES = [
  "Not quite! Your radar might need recalibrating.",
  "Swing and a miss on the high seas!",
  "Close, but no cigar, deckhand!",
];

const SINGLE_AWARD_VERDICTS: Record<string, string> = {
  hardest_worker: "Basically paying council tax in your channel.",
  couch_potato: "Paid rent in mooring lines this year.",
};

function formatShortMonthDay(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function parseStatDisplay(
  statBadge: string,
  fallbackLabel?: string
): { label: string | null; value: string } {
  const colonIdx = statBadge.indexOf(":");
  if (colonIdx > 0) {
    return {
      label: statBadge.slice(0, colonIdx).trim(),
      value: statBadge.slice(colonIdx + 1).trim(),
    };
  }
  return {
    label: fallbackLabel || null,
    value: statBadge.trim(),
  };
}

export const WrappedModal: React.FC<WrappedModalProps> = ({
  open,
  simulate = false,
  onOpenChange,
}) => {
  const [data, setData] = useState<WrappedReportResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [slideIdx, setSlideIdx] = useState(0);
  const [activeQuizzes, setActiveQuizzes] = useState<
    Array<WrappedQuizQuestion | null>
  >([null, null, null]);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, string>>({});
  const [celebrationBurst, setCelebrationBurst] = useState<number>(0);
  const [inspectedVessel, setInspectedVessel] = useState<LiveVessel | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const scrollRef = useRef<HTMLDivElement>(null);

  const touchState = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    isScrolling: boolean;
  } | null>(null);

  const pickThreeQuizzes = useCallback(
    (pool: WrappedQuizQuestion[]): Array<WrappedQuizQuestion | null> => {
      // Map each quiz slot strictly to questions whose reveal slides come AFTER that slot
      // Slot 0: before Hardest Worker, Couch Potato, and Bow-to-Stern/Size
      // Slot 1: before Speed, Passport/Destination, and Wide Load/Bottom Scraper
      // Slot 2: before Nosey Bird and 3AM Creep
      const slotGroups: string[][] = [
        ["quiz_hardest_worker", "quiz_couch_potato", "quiz_ship_length"],
        [
          "quiz_call_me_colin",
          "quiz_top_destination",
          "quiz_wide_load",
          "quiz_deepest_draught",
        ],
        ["quiz_nosey_bird", "quiz_3am_creep"],
      ];

      const usedIds = new Set<string>();
      const pickRandomFrom = (
        candidates: WrappedQuizQuestion[]
      ): WrappedQuizQuestion | null => {
        if (candidates.length === 0) return null;
        const chosen =
          candidates[Math.floor(Math.random() * candidates.length)];
        usedIds.add(chosen.id);
        return chosen;
      };

      const picked: Array<WrappedQuizQuestion | null> = [null, null, null];
      for (let slot = 0; slot < 3; slot++) {
        const preferredIds = new Set(slotGroups[slot]);
        const preferred = pool.filter(
          (q) => preferredIds.has(q.id) && !usedIds.has(q.id)
        );
        if (preferred.length > 0) {
          picked[slot] = pickRandomFrom(preferred);
          continue;
        }
        // Fallback only to questions from LATER slots (never earlier, already-revealed ones)
        const laterIds = new Set(slotGroups.slice(slot + 1).flat());
        const laterCandidates = pool.filter(
          (q) => laterIds.has(q.id) && !usedIds.has(q.id)
        );
        picked[slot] = pickRandomFrom(laterCandidates);
      }

      return picked;
    },
    []
  );

  const fetchWrapped = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const url = apiUrl(`/api/report/wrapped${simulate ? "?simulate=true" : ""}`);
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as WrappedReportResponse;
      if (Array.isArray(json.watchlist_mmsis)) {
        setWatchlistMmsis(json.watchlist_mmsis);
      }
      setData(json);
      setActiveQuizzes(pickThreeQuizzes(json.quiz_pool || []));
      setQuizAnswers({});
      setSlideIdx(0);
      setCelebrationBurst((prev) => prev + 1);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, [simulate, pickThreeQuizzes]);

  useEffect(() => {
    if (open) {
      fetchWrapped();
    } else {
      setInspectedVessel(null);
    }
  }, [open, fetchWrapped]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [slideIdx, open]);

  const handleInspectShip = useCallback((ship: WrappedShipCard) => {
    setInspectedVessel({
      mmsi: ship.mmsi,
      vessel_name: ship.vessel_name,
      vessel_type: ship.vessel_type,
      vessel_class: ship.vessel_class || "Class A",
      latitude: 0,
      longitude: 0,
      sog: null,
      cog: ship.cog ?? null,
      heading: ship.heading ?? null,
      nav_status_string: "",
      icon: "mdi:ferry",
      first_seen: ship.start_time,
      last_seen: ship.end_time || ship.start_time,
      spotted_time: ship.end_time || ship.start_time,
      duration_seconds: ship.duration_seconds || 0,
      idle_seconds: 0,
      max_sog_knots: ship.max_sog_knots || 0,
      min_distance_km: ship.min_distance_km || 0,
      current_distance_km: ship.min_distance_km || 0,
      was_moored: ship.moored_duration_seconds > 0,
      moored_seconds: ship.moored_duration_seconds || 0,
      ping_count: ship.transit_count || 1,
      destination: ship.destination || null,
      call_sign: ship.call_sign || null,
      imo_number: ship.imo_number || null,
      ship_length: ship.ship_length || null,
      ship_width: ship.ship_width ?? null,
      draught: ship.draught ?? null,
      is_live: false,
      photo_urls: [resolvePhotoUrl(ship.photo_url)],
    });
  }, []);

  // Build dynamic slide deck
  const slides: SlideDescriptor[] = React.useMemo(() => {
    if (!data || data.totals.total_transits === 0) return [];
    const list: SlideDescriptor[] = [{ kind: "intro" }, { kind: "watch_and_rush" }];

    if (activeQuizzes[0]) list.push({ kind: "quiz", quizIdx: 0 });
    if (data.awards.hardest_worker) {
      list.push({ kind: "single_award", award: data.awards.hardest_worker });
    }
    if (data.awards.couch_potato) {
      list.push({ kind: "single_award", award: data.awards.couch_potato });
    }

    list.push({ kind: "lineup_and_size" });
    if (activeQuizzes[1]) list.push({ kind: "quiz", quizIdx: 1 });

    if (data.awards.slowpoke || data.awards.call_me_colin) {
      list.push({ kind: "speed_awards" });
    }

    list.push({ kind: "passport_and_dest" });
    if (data.awards.wide_load || data.awards.deepest_draught) {
      list.push({ kind: "dimension_awards" });
    }
    if (activeQuizzes[2]) list.push({ kind: "quiz", quizIdx: 2 });

    if (data.awards.nosey_bird || data.awards.three_am_creep) {
      list.push({ kind: "stealth_awards" });
    }

    if (data.vip_sightings && data.vip_sightings.ships.length > 0) {
      list.push({ kind: "vip_tribute" });
    }

    list.push({ kind: "summary" });
    return list;
  }, [data, activeQuizzes]);

  const totalSlides = slides.length;
  const currentSlide = slides[slideIdx];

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

  // Quiz score & Below Deck rank calculation
  const presentQuizzes = activeQuizzes.filter(
    (q): q is WrappedQuizQuestion => Boolean(q)
  );
  const totalQuizzes = presentQuizzes.length;
  const correctQuizCount = presentQuizzes.reduce((acc, q) => {
    return acc + (quizAnswers[q.id] === q.correct_id ? 1 : 0);
  }, 0);

  const getQuizRank = (score: number, total: number) => {
    if (total === 0 || score >= 3 || (total > 0 && score === total)) {
      return {
        emoji: "🫡",
        title: "Captain Sandy",
        tagline: "Flawless bridge command — 100% spot-on!",
        badgeClass: "border-amber-500/60 bg-amber-500/15 text-amber-500",
      };
    }
    if (score === 2) {
      return {
        emoji: "⚓",
        title: "Bosun Eddie",
        tagline: "Solid deckhand work on the bow.",
        badgeClass: "border-sky-500/60 bg-sky-500/15 text-sky-400",
      };
    }
    if (score === 1) {
      return {
        emoji: "🥩",
        title: "Chef Leon",
        tagline: "Serving beef cheeks in the galley.",
        badgeClass: "border-purple-500/60 bg-purple-500/15 text-purple-400",
      };
    }
    return {
      emoji: "🐟",
      title: "Wet Fish",
      tagline: "Did you even look out the window?",
      badgeClass: "border-rose-500/60 bg-rose-500/15 text-rose-400",
    };
  };

  const renderShipHeroBanner = (
    ship: WrappedShipCard,
    awardEmoji: string,
    awardTitle: string,
    statBadge: string,
    options?: {
      compact?: boolean;
      statLabelHint?: string;
      rightAccessory?: React.ReactNode;
    }
  ) => {
    const compact = Boolean(options?.compact);
    const rightAccessory = options?.rightAccessory;
    const imgKey = `${ship.mmsi}-${compact ? "sm" : "lg"}`;
    const photoSrc = resolvePhotoUrl(ship.photo_url);
    const parsedStat = parseStatDisplay(statBadge, options?.statLabelHint);

    return (
      <div
        onClick={() => handleInspectShip(ship)}
        className="group relative w-full overflow-hidden rounded-xl border border-border bg-muted/60 cursor-pointer transition-all hover:border-sky-500/50"
      >
        {!failedImages[imgKey] ? (
          <div
            className={`relative w-full flex items-center justify-center overflow-hidden ${
              compact ? "h-32 sm:h-36" : "h-48 sm:h-56"
            }`}
          >
            <img
              src={photoSrc}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 h-full w-full object-cover scale-125 blur-xl opacity-80 dark:opacity-70 saturate-150"
            />
            <div className="absolute inset-0 bg-black/15 dark:bg-black/35" />
            <img
              src={photoSrc}
              alt={ship.vessel_name}
              className={`relative z-[1] w-full h-full object-contain drop-shadow-md transition-transform duration-300 group-hover:scale-[1.02]`}
              onError={() =>
                setFailedImages((prev) => ({ ...prev, [imgKey]: true }))
              }
            />
          </div>
        ) : (
          <div
            className={`flex flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-sky-500/10 via-muted to-emerald-500/10 text-muted-foreground ${
              compact ? "h-32" : "h-48"
            }`}
          >
            <Ship className="h-8 w-8 text-sky-400/60" />
            <span className="font-mono text-xs">{ship.vessel_name}</span>
          </div>
        )}

        {/* Top-left flag pill */}
        {ship.flag_country && ship.flag_country !== "Unknown" && (
          <div className="absolute left-2.5 top-2.5 z-10 max-w-[75%]">
            <Badge
              variant="secondary"
              className="bg-background/90 backdrop-blur-md border border-border/80 text-foreground text-[11px] px-2 py-0.5 flex items-center gap-1 shadow-sm"
            >
              <span>{ship.flag_emoji}</span>
              <span className="truncate font-semibold">
                {ship.flag_country}
              </span>
            </Badge>
          </div>
        )}

        {/* Bottom bar with ship name, award label, and dedicated stat strip */}
        <div className="border-t border-border/80 bg-card/95 px-3.5 py-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-sm">{awardEmoji}</span>
                <span className="text-[11px] font-bold uppercase tracking-wider text-amber-500">
                  {awardTitle}
                </span>
              </div>
              <div className="truncate text-sm sm:text-base font-bold text-foreground mt-0.5">
                {formatVesselName(ship.vessel_name, ship.mmsi)}
              </div>
            </div>
            <div className="shrink-0 flex items-center gap-2.5">
              {rightAccessory}
              <div className="text-right">
                <Badge variant="secondary" className="text-[10px]">
                  {formatVesselType(ship.vessel_type)}
                </Badge>
              </div>
            </div>
          </div>

          {/* Dedicated full-width headline stat strip (no pill collisions) */}
          <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5">
            {parsedStat.label ? (
              <>
                <span className="text-[11px] font-medium text-muted-foreground truncate">
                  {parsedStat.label}
                </span>
                <span className="font-mono text-xs sm:text-sm font-extrabold text-amber-500 dark:text-amber-400 shrink-0">
                  {parsedStat.value}
                </span>
              </>
            ) : (
              <span className="w-full text-center font-mono text-xs sm:text-sm font-extrabold text-amber-500 dark:text-amber-400">
                {parsedStat.value}
              </span>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          hideClose
          className="max-w-md w-full p-0 gap-0 overflow-hidden bg-card border-border text-card-foreground shadow-2xl rounded-2xl"
        >
          {/* Top Story Progress Bars & Header */}
          <div className="border-b border-border bg-card/95 p-3.5 pb-2.5 backdrop-blur-md">
            {totalSlides > 0 && (
              <div className="mb-2.5 flex items-center gap-1">
                {slides.map((_, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setSlideIdx(i)}
                    aria-label={`Go to slide ${i + 1}`}
                    className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-muted cursor-pointer"
                  >
                    <div
                      className={`h-full transition-all duration-200 ${
                        i <= slideIdx
                          ? "w-full bg-gradient-to-r from-amber-500 via-pink-500 to-sky-500"
                          : "w-0 bg-transparent"
                      }`}
                    />
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-base">🎆</span>
                <DialogTitle className="text-sm font-bold text-foreground truncate">
                  Nore Wrapped{" "}
                  <span className="font-mono font-normal text-muted-foreground text-xs">
                    • {data?.period_label || new Date().getFullYear()}
                  </span>
                </DialogTitle>
                {data?.is_simulated && (
                  <Badge
                    variant="outline"
                    className="text-[9px] font-mono border-amber-500/40 text-amber-500 px-1.5 py-0"
                  >
                    SIMULATED
                  </Badge>
                )}
                <DialogDescription className="sr-only">
                  Nore Year in Review, Awards, Fun Facts, and Quiz
                </DialogDescription>
              </div>

              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border/80 bg-background/85 text-foreground shadow-md backdrop-blur-md transition-all hover:scale-105 hover:bg-background focus:outline-none"
                aria-label="Close"
              >
                <X className="h-4 w-4 stroke-[2.25]" />
              </button>
            </div>
          </div>

          {/* Slide Body */}
          <div
            ref={scrollRef}
            className="relative min-h-[450px] max-h-[76vh] overflow-y-auto overflow-x-hidden"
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
              const diffX = e.changedTouches[0].clientX - state.startX;
              const diffY = e.changedTouches[0].clientY - state.startY;
              const duration = Date.now() - state.startTime;
              if (
                Math.abs(diffX) > 65 &&
                Math.abs(diffX) > Math.abs(diffY) * 2 &&
                duration < 450
              ) {
                if (diffX < 0) nextSlide();
                else prevSlide();
              }
            }}
          >
            {loading ? (
              <div className="flex h-96 flex-col items-center justify-center gap-3 p-6 text-center text-muted-foreground">
                <Sparkles className="h-9 w-9 text-amber-400 animate-spin" />
                <p className="text-xs font-mono">Launching Nore Wrapped...</p>
              </div>
            ) : error ? (
              <div className="p-8 text-center text-xs text-rose-500">
                Failed to load Wrapped: {error}
              </div>
            ) : !data || !currentSlide ? (
              <div className="flex h-96 flex-col items-center justify-center gap-2 p-6 text-center">
                <div className="text-4xl mb-1">🌊</div>
                <div className="text-sm font-semibold text-foreground">
                  No vessel transits recorded yet for this period
                </div>
              </div>
            ) : currentSlide.kind === "intro" ? (
              /* ============================================================
                 SLIDE 1: INTRO / YEAR IN NUMBERS
                 ============================================================ */
              <div className="relative flex flex-col items-center justify-between px-6 pt-4 pb-6 text-center min-h-[440px]">
                <WrappedCelebrationCanvas
                  triggerKey={`intro-${celebrationBurst}`}
                  mode="fireworks"
                />

                <div className="space-y-2">
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-3 py-1 font-mono text-xs font-semibold text-amber-500">
                    <span>✨</span>
                    <span>{data.timeframe.subtitle}</span>
                  </div>
                  <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground pt-2">
                    Your {data.period_label}
                    <span className="block bg-gradient-to-r from-amber-400 via-pink-500 to-sky-400 bg-clip-text text-transparent">
                      At Sea
                    </span>
                  </h2>
                </div>

                {data.waters_personality && (
                  <div className="w-full rounded-2xl border border-amber-500/30 bg-gradient-to-br from-amber-500/10 via-card to-sky-500/10 px-4 py-3 mt-4 text-center space-y-1">
                    <div className="inline-flex items-center gap-1.5 text-sm font-extrabold tracking-tight text-foreground">
                      <span>{data.waters_personality.emoji}</span>
                      <span>{data.waters_personality.title}</span>
                    </div>
                    <p className="text-xs italic text-muted-foreground leading-snug">
                      “{data.waters_personality.tagline}”
                    </p>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3 w-full my-4">
                  <div className="rounded-2xl border border-border bg-muted/40 p-4 text-center">
                    <div className="text-2xl mb-1">🚢</div>
                    <div className="font-mono text-2xl sm:text-3xl font-extrabold text-sky-400">
                      {data.totals.total_transits.toLocaleString()}
                    </div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mt-1">
                      Total Passages
                    </div>
                  </div>

                  <div className="rounded-2xl border border-border bg-muted/40 p-4 text-center">
                    <div className="text-2xl mb-1">🔭</div>
                    <div className="font-mono text-2xl sm:text-3xl font-extrabold text-emerald-400">
                      {data.totals.unique_vessels.toLocaleString()}
                    </div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mt-1">
                      Unique Ships
                    </div>
                  </div>
                </div>

                <div className="w-full rounded-xl border border-border/70 bg-muted/25 px-4 py-3 flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">
                    ⚡ Daily Tempo
                  </span>
                  <span className="font-mono text-sm font-bold text-foreground">
                    {data.totals.avg_transits_per_day} ships / day
                  </span>
                </div>
              </div>
            ) : currentSlide.kind === "watch_and_rush" ? (
              /* ============================================================
                 SLIDE 2: NON-STOP WATCH & PEAK RUSH HOUR
                 ============================================================ */
              <div className="px-5 pt-4 pb-5 space-y-4">
                <div className="rounded-2xl border border-sky-500/30 bg-gradient-to-br from-sky-500/10 via-card to-emerald-500/10 p-5 text-center space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-sky-400">
                    ⏱️ Non-Stop Watch ({data.facts.non_stop_watch.tracked_days} Days Tracked)
                  </div>
                  <div className="font-mono text-4xl sm:text-5xl font-extrabold text-foreground">
                    {data.facts.non_stop_watch.coverage_pct}%
                  </div>
                  <p className="text-xs text-muted-foreground">
                    of your tracked timeframe had at least one ship in view (
                    <span className="font-mono font-semibold text-foreground">
                      {data.facts.non_stop_watch.total_ship_days}
                    </span>{" "}
                    combined ship-days)
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground px-1">
                    🚦 Peak Rush Hour
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-xl border border-border bg-muted/40 p-3 text-center">
                      <div className="text-lg">🌊</div>
                      <div className="font-mono text-lg font-extrabold text-amber-400 mt-0.5">
                        {data.facts.rush_hour.peak_concurrent}
                      </div>
                      <div className="text-[10px] font-semibold uppercase text-muted-foreground mt-0.5">
                        Max At Once
                      </div>
                    </div>

                    <div className="rounded-xl border border-border bg-muted/40 p-3 text-center">
                      <div className="text-lg">📅</div>
                      <div className="font-mono text-sm sm:text-base font-extrabold text-emerald-400 mt-1 truncate">
                        {data.facts.rush_hour.busiest_day_date}
                      </div>
                      <div className="text-[10px] font-semibold uppercase text-muted-foreground mt-0.5">
                        Busiest Date • {data.facts.rush_hour.busiest_day_count}{" "}
                        Ships
                      </div>
                    </div>

                    <div className="rounded-xl border border-border bg-muted/40 p-3 text-center">
                      <div className="text-lg">📆</div>
                      <div className="font-mono text-sm sm:text-base font-extrabold text-purple-400 mt-1 truncate">
                        {data.facts.rush_hour.busiest_day_of_week}s
                      </div>
                      <div className="text-[10px] font-semibold uppercase text-muted-foreground mt-0.5">
                        Busiest Weekday
                      </div>
                    </div>

                    <div className="rounded-xl border border-border bg-muted/40 p-3 text-center">
                      <div className="text-lg">🕒</div>
                      <div className="font-mono text-xs sm:text-sm font-extrabold text-sky-400 mt-1.5">
                        {data.facts.rush_hour.busiest_hour_label}
                      </div>
                      <div className="text-[10px] font-semibold uppercase text-muted-foreground mt-0.5">
                        Peak Hour of Day
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ) : currentSlide.kind === "quiz" ? (
              /* ============================================================
                 QUIZ SLIDES (#1, #2, #3)
                 ============================================================ */
              (() => {
                const quiz = activeQuizzes[currentSlide.quizIdx];
                if (!quiz) return null;
                const displayQuizNum =
                  presentQuizzes.findIndex((q) => q.id === quiz.id) + 1;
                const selectedId = quizAnswers[quiz.id];
                const isAnswered = Boolean(selectedId);
                const isCorrect = selectedId === quiz.correct_id;

                return (
                  <div className="relative px-5 pt-4 pb-5">
                    {isAnswered && isCorrect && (
                      <WrappedCelebrationCanvas
                        triggerKey={`quiz-${quiz.id}-${selectedId}`}
                        mode="fireworks"
                      />
                    )}
                    <div className="space-y-4">

                    <div className="flex items-center justify-between">
                      <Badge
                        variant="outline"
                        className="font-mono text-xs border-amber-500/40 text-amber-500"
                      >
                        🧠 QUIZ {displayQuizNum} OF {totalQuizzes}
                      </Badge>
                      <span className="text-xl">{quiz.emoji}</span>
                    </div>

                    <h3 className="text-base sm:text-lg font-bold text-foreground leading-snug">
                      {quiz.question}
                    </h3>

                    {/* Hero Ship Image if this question asks about a specific ship */}
                    {quiz.hero_ship && (
                      <div className="relative h-36 w-full overflow-hidden rounded-xl border border-border bg-muted/60 flex items-center justify-center">
                        <img
                          src={resolvePhotoUrl(quiz.hero_ship.photo_url)}
                          alt=""
                          aria-hidden="true"
                          className="absolute inset-0 h-full w-full object-cover scale-125 blur-xl opacity-75"
                        />
                        <img
                          src={resolvePhotoUrl(quiz.hero_ship.photo_url)}
                          alt={quiz.hero_ship.vessel_name}
                          className="relative z-[1] h-full w-full object-contain"
                        />
                      </div>
                    )}

                    {/* Options Grid */}
                    <div
                      className={
                        quiz.type === "ship_options"
                          ? "grid grid-cols-2 gap-2.5"
                          : "flex flex-col gap-2.5"
                      }
                    >
                      {quiz.options.map((opt) => {
                        const isThisSelected = selectedId === opt.id;
                        const isThisCorrect = opt.id === quiz.correct_id;

                        let cardStyle =
                          "border-border bg-muted/35 hover:border-sky-500/50 hover:bg-muted/65";
                        if (isAnswered) {
                          if (isThisCorrect) {
                            cardStyle =
                              "border-emerald-500 bg-emerald-500/15 ring-1 ring-emerald-500/50";
                          } else if (isThisSelected) {
                            cardStyle =
                              "border-rose-500 bg-rose-500/15 ring-1 ring-rose-500/50 opacity-90";
                          } else {
                            cardStyle = "border-border/50 bg-muted/20 opacity-55";
                          }
                        }

                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={isAnswered}
                            onClick={() => {
                              setQuizAnswers((prev) => ({
                                ...prev,
                                [quiz.id]: opt.id,
                              }));
                            }}
                            className={`group relative flex ${
                              quiz.type === "ship_options"
                                ? "flex-col overflow-hidden rounded-xl border text-left"
                                : "items-center justify-between rounded-xl border p-3.5 text-left"
                            } transition-all cursor-pointer ${cardStyle}`}
                          >
                            {quiz.type === "ship_options" ? (
                              <>
                                <div className="relative h-24 w-full bg-muted overflow-hidden">
                                  {opt.photo_url &&
                                  !failedImages[`quiz-${opt.id}`] ? (
                                    <img
                                      src={resolvePhotoUrl(opt.photo_url)}
                                      alt={opt.label}
                                      className="h-full w-full object-cover transition-transform group-hover:scale-105"
                                      onError={() =>
                                        setFailedImages((prev) => ({
                                          ...prev,
                                          [`quiz-${opt.id}`]: true,
                                        }))
                                      }
                                    />
                                  ) : (
                                    <div className="flex h-full w-full items-center justify-center">
                                      <Ship className="h-6 w-6 text-muted-foreground" />
                                    </div>
                                  )}
                                  {opt.flag_emoji && (
                                    <span className="absolute top-1.5 left-1.5 rounded bg-background/85 px-1.5 py-0.5 text-xs shadow">
                                      {opt.flag_emoji}
                                    </span>
                                  )}
                                  {isAnswered && isThisCorrect && (
                                    <span className="absolute top-1.5 right-1.5 rounded-full bg-emerald-500 p-0.5 text-slate-950 shadow">
                                      <CheckCircle2 className="h-4 w-4" />
                                    </span>
                                  )}
                                  {isAnswered &&
                                    isThisSelected &&
                                    !isThisCorrect && (
                                      <span className="absolute top-1.5 right-1.5 rounded-full bg-rose-500 p-0.5 text-white shadow">
                                        <XCircle className="h-4 w-4" />
                                      </span>
                                    )}
                                </div>
                                <div className="p-2.5 min-w-0 w-full">
                                  <div className="truncate text-xs font-bold text-foreground">
                                    {formatVesselName(opt.label, opt.id)}
                                  </div>
                                  {opt.sublabel && (
                                    <div className="truncate text-[10px] text-muted-foreground">
                                      {formatVesselType(opt.sublabel)}
                                    </div>
                                  )}
                                </div>
                              </>
                            ) : (
                              <>
                                <span className="text-xs sm:text-sm font-bold text-foreground">
                                  {opt.label}
                                </span>
                                {isAnswered && isThisCorrect && (
                                  <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                                )}
                                {isAnswered &&
                                  isThisSelected &&
                                  !isThisCorrect && (
                                    <XCircle className="h-4 w-4 text-rose-500 shrink-0" />
                                  )}
                              </>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {/* Instant Answer Feedback */}
                    {isAnswered && (
                      <div
                        className={`rounded-xl border p-3 text-xs animate-in fade-in zoom-in-95 duration-200 ${
                          isCorrect
                            ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"
                            : "border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-300"
                        }`}
                      >
                        <div className="font-bold">
                          {isCorrect
                            ? "🎯 Boom! Spot on!"
                            : `❌ ${
                                CHEEKY_WRONG_LINES[
                                  currentSlide.quizIdx % CHEEKY_WRONG_LINES.length
                                ]
                              }`}
                        </div>
                        <div className="mt-0.5 text-foreground/90">
                          {quiz.reveal_fact}
                        </div>
                      </div>
                    )}
                    </div>
                  </div>
                );
              })()
            ) : currentSlide.kind === "single_award" ? (
              /* ============================================================
                 HERO SINGLE AWARD SLIDE (HARDEST WORKER / COUCH POTATO)
                 ============================================================ */
              (() => {
                const aw = currentSlide.award;
                const verdict =
                  SINGLE_AWARD_VERDICTS[aw.id] ||
                  "A standout performer in your waters this year.";
                const statLabelHint =
                  aw.id === "hardest_worker"
                    ? "Total passages"
                    : aw.id === "couch_potato"
                    ? "Cumulative time parked"
                    : undefined;
                return (
                  <div className="relative px-5 pt-3.5 pb-5">
                    <WrappedCelebrationCanvas
                      triggerKey={`award-${aw.id}-${slideIdx}`}
                      mode="confetti"
                    />
                    <div className="space-y-3.5">
                      <div className="text-center space-y-0.5">
                        <div className="text-3xl leading-none">{aw.emoji}</div>
                        <h3 className="text-xl font-extrabold tracking-tight text-foreground pt-1">
                          {aw.title}
                        </h3>
                        <p className="text-xs text-muted-foreground">
                          {aw.subtitle}
                        </p>
                      </div>

                      {renderShipHeroBanner(
                        aw.ship,
                        aw.emoji,
                        aw.title,
                        aw.stat_label,
                        { compact: false, statLabelHint }
                      )}

                      <div className="rounded-xl border border-border bg-muted/40 px-3.5 py-2.5 flex items-center justify-between gap-3">
                        <span className="text-xs italic text-foreground/90">
                          “{verdict}”
                        </span>
                        <Badge
                          variant="secondary"
                          className="font-mono text-[11px] text-sky-400 shrink-0"
                        >
                          {aw.substat_label}
                        </Badge>
                      </div>
                    </div>
                  </div>
                );
              })()
            ) : currentSlide.kind === "lineup_and_size" ? (
              /* ============================================================
                 BOW-TO-STERN LINEUP & 🐋 SNAIL VS WHALE
                 ============================================================ */
              <div className="px-5 pt-4 pb-5 space-y-4">
                <div className="rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-emerald-500/10 via-card to-sky-500/10 p-4 text-center space-y-2">
                  <div className="space-y-0.5">
                    <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                      📏 Bow-to-Stern Lineup
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-snug">
                      Every passing ship lined up end-to-end across{" "}
                      {data.timeframe.tracked_days} day
                      {data.timeframe.tracked_days !== 1 ? "s" : ""} (
                      {data.timeframe.first_date_label} –{" "}
                      {data.timeframe.last_date_label})
                    </p>
                  </div>
                  <div className="font-mono text-3xl font-extrabold text-foreground">
                    {data.facts.bow_to_stern.total_length_km.toLocaleString()} km
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <div className="rounded-lg bg-background/60 p-2 border border-border/60">
                      <div className="text-sm">⚽</div>
                      <div className="font-mono text-xs font-bold text-foreground">
                        {data.facts.bow_to_stern.football_pitches.toLocaleString()}
                      </div>
                      <div className="text-[9px] text-muted-foreground uppercase">
                        Pitches
                      </div>
                    </div>
                    <div className="rounded-lg bg-background/60 p-2 border border-border/60">
                      <div className="text-sm">🗼</div>
                      <div className="font-mono text-xs font-bold text-foreground">
                        {data.facts.bow_to_stern.eiffel_towers.toLocaleString()}
                      </div>
                      <div className="text-[9px] text-muted-foreground uppercase">
                        Eiffels
                      </div>
                    </div>
                    <div className="rounded-lg bg-background/60 p-2 border border-border/60">
                      <div className="text-sm">🐋</div>
                      <div className="font-mono text-xs font-bold text-foreground">
                        {data.facts.bow_to_stern.blue_whales.toLocaleString()}
                      </div>
                      <div className="text-[9px] text-muted-foreground uppercase">
                        Blue Whales
                      </div>
                    </div>
                  </div>
                </div>

                {data.awards.snail_vs_whale && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between px-1">
                      <span className="text-xs font-bold uppercase tracking-wider text-amber-400">
                        🐋 Snail vs Whale Award
                      </span>
                      <Badge variant="secondary" className="font-mono text-[10px]">
                        {data.awards.snail_vs_whale.ratio}× Size Gap
                      </Badge>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      {[
                        {
                          role: "🦐 Shortest",
                          ship: data.awards.snail_vs_whale.shortest_ship,
                          accent: "text-sky-400",
                        },
                        {
                          role: "🐋 Largest",
                          ship: data.awards.snail_vs_whale.largest_ship,
                          accent: "text-emerald-400",
                        },
                      ].map(({ role, ship, accent }) => (
                        <div
                          key={`${role}-${ship.mmsi}`}
                          onClick={() => handleInspectShip(ship)}
                          className="rounded-xl border border-border bg-muted/40 overflow-hidden cursor-pointer hover:border-sky-500/50 transition-all"
                        >
                          <div className="h-24 w-full bg-muted relative">
                            <img
                              src={resolvePhotoUrl(ship.photo_url)}
                              alt={ship.vessel_name}
                              className="h-full w-full object-cover"
                              onError={(e) => {
                                e.currentTarget.style.display = "none";
                              }}
                            />
                            <span className="absolute top-1.5 left-1.5 rounded bg-background/90 px-1.5 py-0.5 text-[10px] font-bold">
                              {role}
                            </span>
                          </div>
                          <div className="p-2.5">
                            <div className="truncate text-xs font-bold text-foreground">
                              {formatVesselName(ship.vessel_name, ship.mmsi)}
                            </div>
                            <div className={`font-mono text-sm font-extrabold mt-0.5 ${accent}`}>
                              {ship.ship_length} metres
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : currentSlide.kind === "speed_awards" ? (
              /* ============================================================
                 🐌 THE SLOWPOKE AWARD & 🏎️ CALL ME COLIN
                 ============================================================ */
              <div className="relative px-5 pt-4 pb-5">
                <WrappedCelebrationCanvas
                  triggerKey={`speed-${slideIdx}`}
                  mode="confetti"
                />
                <div className="space-y-3.5">
                  {data.awards.slowpoke &&
                    renderShipHeroBanner(
                      data.awards.slowpoke.ship,
                      data.awards.slowpoke.emoji,
                      data.awards.slowpoke.title,
                      data.awards.slowpoke.stat_label,
                      {
                        compact: true,
                        rightAccessory: <SpeedometerGauge level="low" />,
                      }
                    )}
                  {data.awards.call_me_colin &&
                    renderShipHeroBanner(
                      data.awards.call_me_colin.ship,
                      data.awards.call_me_colin.emoji,
                      data.awards.call_me_colin.title,
                      data.awards.call_me_colin.stat_label,
                      {
                        compact: true,
                        rightAccessory: <SpeedometerGauge level="high" />,
                      }
                    )}
                </div>
              </div>
            ) : currentSlide.kind === "passport_and_dest" ? (
              /* ============================================================
                 🌍 PASSPORT CONTROL & 🧭 DESTINATION ROULETTE
                 ============================================================ */
              <div className="px-5 pt-4 pb-5 space-y-4">
                <div className="rounded-2xl border border-border bg-muted/35 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-sky-400">
                      🌍 Passport Control
                    </span>
                    <Badge variant="secondary" className="font-mono text-xs">
                      {data.facts.passport_control.total_countries} Countries
                    </Badge>
                  </div>

                  {/* Top Flags Pills */}
                  <div className="flex flex-wrap gap-1.5">
                    {data.facts.passport_control.top_flags.map((fl) => (
                      <div
                        key={fl.country_name}
                        className="flex items-center gap-1.5 rounded-full border border-border bg-background/80 px-2.5 py-1 text-xs"
                      >
                        <span>{fl.flag_emoji}</span>
                        <span className="font-semibold text-foreground">
                          {fl.country_name}
                        </span>
                        <span className="font-mono text-[10px] text-muted-foreground">
                          {fl.unique_vessels} ship
                          {fl.unique_vessels !== 1 ? "s" : ""}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Rarest Flag Spotlight */}
                  {data.facts.passport_control.rarest_flag && (
                    <div
                      onClick={() =>
                        data.facts.passport_control.rarest_flag &&
                        handleInspectShip(
                          data.facts.passport_control.rarest_flag.sample_ship
                        )
                      }
                      className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 p-2.5 cursor-pointer hover:border-amber-500"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="text-2xl">
                          {data.facts.passport_control.rarest_flag.flag_emoji}
                        </span>
                        <div className="min-w-0">
                          <div className="text-[10px] font-bold uppercase text-amber-500">
                            🦄 Rarest Flag Spotted
                          </div>
                          <div className="truncate text-xs font-bold text-foreground">
                            {data.facts.passport_control.rarest_flag.country_name}{" "}
                            •{" "}
                            {formatVesselName(
                              data.facts.passport_control.rarest_flag.sample_ship
                                .vessel_name,
                              data.facts.passport_control.rarest_flag.sample_ship
                                .mmsi
                            )}
                          </div>
                        </div>
                      </div>
                      <Badge variant="outline" className="font-mono text-[10px] shrink-0">
                        {data.facts.passport_control.rarest_flag.unique_vessels}{" "}
                        ship
                        {data.facts.passport_control.rarest_flag.unique_vessels !==
                        1
                          ? "s"
                          : ""}
                      </Badge>
                    </div>
                  )}
                </div>

                {/* Destination Roulette */}
                <div className="rounded-2xl border border-border bg-muted/35 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                      🧭 Destination Roulette
                    </span>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      Top 3 of {data.facts.destination_roulette.unique_destinations} ports
                    </span>
                  </div>
                  {(() => {
                    const topThree =
                      data.facts.destination_roulette.top_list &&
                      data.facts.destination_roulette.top_list.length > 0
                        ? data.facts.destination_roulette.top_list.slice(0, 3)
                        : [
                            {
                              destination:
                                data.facts.destination_roulette.top_destination,
                              count:
                                data.facts.destination_roulette
                                  .top_destination_count,
                            },
                          ];
                    const medals = ["🥇", "🥈", "🥉"];
                    return (
                      <div className="space-y-1.5">
                        {topThree.map((dest, idx) => (
                          <div
                            key={`${dest.destination}-${idx}`}
                            className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
                              idx === 0
                                ? "border-emerald-500/40 bg-emerald-500/10"
                                : "border-border/70 bg-background/60"
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-base shrink-0">
                                {medals[idx] || `#${idx + 1}`}
                              </span>
                              <span
                                className={`font-mono truncate ${
                                  idx === 0
                                    ? "text-sm sm:text-base font-extrabold text-foreground"
                                    : "text-xs sm:text-sm font-bold text-foreground/90"
                                }`}
                              >
                                {dest.destination}
                              </span>
                            </div>
                            {dest.count > 0 && (
                              <Badge
                                variant={idx === 0 ? "default" : "secondary"}
                                className={
                                  idx === 0
                                    ? "bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/20 border border-emerald-500/40 font-mono text-[11px] shrink-0"
                                    : "font-mono text-[11px] shrink-0"
                                }
                              >
                                {dest.count} ship{dest.count !== 1 ? "s" : ""}
                              </Badge>
                            )}
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              </div>
            ) : currentSlide.kind === "dimension_awards" ? (
              /* ============================================================
                 🚧 WIDE LOAD & 🤿 BOTTOM SCRAPER (DEEPEST DRAUGHT)
                 ============================================================ */
              <div className="relative px-5 pt-4 pb-5">
                <WrappedCelebrationCanvas
                  triggerKey={`dimensions-${slideIdx}`}
                  mode="confetti"
                />
                <div className="space-y-3.5">
                  {data.awards.wide_load &&
                    renderShipHeroBanner(
                      data.awards.wide_load.ship,
                      data.awards.wide_load.emoji,
                      data.awards.wide_load.title,
                      data.awards.wide_load.stat_label,
                      { compact: true }
                    )}
                  {data.awards.deepest_draught &&
                    renderShipHeroBanner(
                      data.awards.deepest_draught.ship,
                      data.awards.deepest_draught.emoji,
                      data.awards.deepest_draught.title,
                      data.awards.deepest_draught.stat_label,
                      { compact: true }
                    )}
                </div>
              </div>
            ) : currentSlide.kind === "stealth_awards" ? (
              /* ============================================================
                 🦜 NOSEY BIRD & 👀 THE 3AM CREEP
                 ============================================================ */
              <div className="relative px-5 pt-4 pb-5">
                <WrappedCelebrationCanvas
                  triggerKey={`stealth-${slideIdx}`}
                  mode="confetti"
                />
                <div className="space-y-3.5">
                  {data.awards.nosey_bird &&
                    renderShipHeroBanner(
                      data.awards.nosey_bird.ship,
                      data.awards.nosey_bird.emoji,
                      data.awards.nosey_bird.title,
                      data.awards.nosey_bird.stat_label,
                      { compact: true }
                    )}
                  {data.awards.three_am_creep &&
                    renderShipHeroBanner(
                      data.awards.three_am_creep.ship,
                      data.awards.three_am_creep.emoji,
                      data.awards.three_am_creep.title,
                      data.awards.three_am_creep.stat_label,
                      { compact: true, statLabelHint: "Midnight – 5 AM" }
                    )}
                </div>
              </div>
            ) : currentSlide.kind === "vip_tribute" && data.vip_sightings ? (
              /* ============================================================
                 ⭐ VIP SIGHTINGS (GILDED WATCHLIST TRIBUTE — MAX 3 SHIPS)
                 ============================================================ */
              (() => {
                const vipShips = data.vip_sightings.ships.slice(0, 3);
                const totalSpotted = data.vip_sightings.total_vip_ships_spotted;
                const isSingle = vipShips.length === 1;
                const subtitle =
                  totalSpotted > 3
                    ? `Top 3 of your ${totalSpotted} watchlisted favourites`
                    : isSingle
                    ? "Your watchlisted favourite — always a treat to spot"
                    : `${vipShips.length} of your watchlisted favourites spotted`;

                const formatClosest = (km: number | null) => {
                  if (km == null || km <= 0) return "—";
                  return km < 1
                    ? `${Math.round(km * 1000)} m`
                    : `${km.toFixed(2)} km`;
                };

                return (
                  <div className="relative px-4 pt-3 pb-4">
                    {/* Subtle warm gold ambient wash */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 top-0 h-44 bg-gradient-to-b from-amber-500/15 via-yellow-500/5 to-transparent"
                    />
                    <WrappedCelebrationCanvas
                      triggerKey={`vip-${slideIdx}`}
                      mode="fireworks"
                    />

                    <div className="relative z-[1] space-y-3">
                      {/* Compact gilded header */}
                      <div className="text-center space-y-1">
                        <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/50 bg-gradient-to-r from-amber-500/20 via-yellow-400/20 to-amber-500/20 px-3 py-0.5 text-[10px] font-extrabold uppercase tracking-widest text-amber-500 dark:text-amber-300 shadow-sm">
                          <span>✨</span>
                          <span>VIP Sightings</span>
                          <span>✨</span>
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          {subtitle}
                        </p>
                      </div>

                      {isSingle ? (
                        (() => {
                          const vip = vipShips[0];
                          const imgKey = `vip-hero-${vip.mmsi}`;
                          const photoSrc = resolvePhotoUrl(vip.photo_url);
                          const avgSeconds = Math.round(
                            (vip.duration_seconds || 0) /
                              Math.max(1, vip.transit_count || 1)
                          );
                          const lastSeenLabel =
                            formatShortMonthDay(vip.end_time || vip.start_time) ||
                            "—";
                          const firstSeenLabel = formatShortMonthDay(
                            vip.start_time
                          );
                          const showSeasonSpan =
                            firstSeenLabel &&
                            lastSeenLabel !== "—" &&
                            firstSeenLabel !== lastSeenLabel;

                          const statBoxes = [
                            {
                              label: "Sightings",
                              value: `${vip.transit_count} pass${
                                vip.transit_count !== 1 ? "es" : ""
                              }`,
                              accent: "text-amber-500 dark:text-amber-400",
                            },
                            {
                              label: "Time in View",
                              value: formatDuration(vip.duration_seconds),
                              accent: "text-sky-500 dark:text-sky-400",
                            },
                            {
                              label: "Avg Visit",
                              value: formatDuration(avgSeconds),
                              accent: "text-emerald-500 dark:text-emerald-400",
                            },
                            {
                              label: "Closest Pass",
                              value: formatClosest(vip.min_distance_km),
                              accent: "text-rose-500 dark:text-rose-400",
                            },
                            {
                              label: "Top Speed",
                              value:
                                vip.max_sog_knots > 0
                                  ? `${vip.max_sog_knots.toFixed(1)} kn`
                                  : "—",
                              accent: "text-amber-500 dark:text-amber-300",
                            },
                            {
                              label: "Last Seen",
                              value: lastSeenLabel,
                              accent: "text-purple-500 dark:text-purple-400",
                            },
                          ];

                          return (
                            <div
                              onClick={() => handleInspectShip(vip)}
                              className="group overflow-hidden rounded-2xl border border-amber-400/55 bg-gradient-to-b from-amber-500/10 via-card to-card shadow-[0_0_28px_-8px_rgba(245,158,11,0.45)] cursor-pointer transition-all hover:border-amber-400"
                            >
                              {/* Gilded Hero Photo */}
                              <div className="relative h-40 sm:h-44 w-full flex items-center justify-center overflow-hidden bg-muted/60">
                                {!failedImages[imgKey] ? (
                                  <>
                                    <img
                                      src={photoSrc}
                                      alt=""
                                      aria-hidden="true"
                                      className="absolute inset-0 h-full w-full object-cover scale-125 blur-xl opacity-80 dark:opacity-70 saturate-150"
                                    />
                                    <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-black/10 to-transparent" />
                                    <img
                                      src={photoSrc}
                                      alt={vip.vessel_name}
                                      className="relative z-[1] h-full w-full object-contain drop-shadow-lg transition-transform duration-300 group-hover:scale-[1.03]"
                                      onError={() =>
                                        setFailedImages((prev) => ({
                                          ...prev,
                                          [imgKey]: true,
                                        }))
                                      }
                                    />
                                  </>
                                ) : (
                                  <div className="flex flex-col items-center justify-center gap-1.5 text-muted-foreground">
                                    <Ship className="h-8 w-8 text-amber-400/70" />
                                    <span className="font-mono text-xs">
                                      {vip.vessel_name}
                                    </span>
                                  </div>
                                )}

                                {vip.flag_country &&
                                  vip.flag_country !== "Unknown" && (
                                    <div className="absolute left-2.5 top-2.5 z-10">
                                      <Badge
                                        variant="secondary"
                                        className="bg-background/90 backdrop-blur-md border border-border/80 text-foreground text-[11px] px-2 py-0.5 flex items-center gap-1 shadow-sm"
                                      >
                                        <span>{vip.flag_emoji}</span>
                                        <span className="truncate max-w-[120px] font-semibold">
                                          {vip.flag_country}
                                        </span>
                                      </Badge>
                                    </div>
                                  )}

                                <div className="absolute right-2.5 top-2.5 z-10">
                                  <Badge className="bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-500 text-slate-950 hover:from-amber-400 hover:to-amber-500 border border-yellow-200/80 font-mono text-[10px] font-extrabold px-2 py-0.5 shadow-md">
                                    ⭐ WATCHLIST VIP
                                  </Badge>
                                </div>
                              </div>

                              {/* Ship Name & 6-Box Pass Stats */}
                              <div className="p-3 space-y-2.5 border-t border-amber-400/30">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="truncate text-base font-extrabold tracking-tight text-foreground">
                                      {formatVesselName(
                                        vip.vessel_name,
                                        vip.mmsi
                                      )}
                                    </div>
                                    <div className="text-[11px] text-muted-foreground truncate">
                                      {showSeasonSpan
                                        ? `Spotted ${firstSeenLabel} – ${lastSeenLabel}`
                                        : vip.destination
                                        ? `Bound for ${vip.destination}`
                                        : "Tap for full ship profile"}
                                    </div>
                                  </div>
                                  <Badge
                                    variant="secondary"
                                    className="text-[10px] shrink-0 border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-300"
                                  >
                                    {formatVesselType(vip.vessel_type)}
                                  </Badge>
                                </div>

                                <div className="grid grid-cols-3 gap-1.5">
                                  {statBoxes.map((box) => (
                                    <div
                                      key={box.label}
                                      className="rounded-xl border border-amber-500/20 bg-muted/45 px-2 py-1.5 text-center min-w-0"
                                    >
                                      <div className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground truncate">
                                        {box.label}
                                      </div>
                                      <div
                                        className={`font-mono text-xs font-extrabold mt-0.5 truncate ${box.accent}`}
                                      >
                                        {box.value}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            </div>
                          );
                        })()
                      ) : (
                        <div className="space-y-2">
                          {vipShips.map((vip) => {
                            const passLabel = `${vip.transit_count} pass${
                              vip.transit_count !== 1 ? "es" : ""
                            }`;
                            const imgKey = `vip-${vip.mmsi}`;
                            const lastSeen =
                              formatShortMonthDay(
                                vip.end_time || vip.start_time
                              ) || "—";
                            return (
                              <div
                                key={vip.mmsi}
                                onClick={() => handleInspectShip(vip)}
                                className="rounded-xl border border-amber-400/45 bg-gradient-to-br from-amber-500/10 via-card to-yellow-500/5 p-2.5 space-y-2 shadow-sm cursor-pointer hover:border-amber-400 transition-all min-w-0"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div className="relative h-12 w-[72px] shrink-0 overflow-hidden rounded-lg border border-amber-400/35 bg-muted">
                                    {!failedImages[imgKey] ? (
                                      <img
                                        src={resolvePhotoUrl(vip.photo_url)}
                                        alt={vip.vessel_name}
                                        className="h-full w-full object-cover"
                                        onError={() =>
                                          setFailedImages((prev) => ({
                                            ...prev,
                                            [imgKey]: true,
                                          }))
                                        }
                                      />
                                    ) : (
                                      <div className="flex h-full w-full items-center justify-center">
                                        <Ship className="h-4 w-4 text-amber-400/70" />
                                      </div>
                                    )}
                                    {vip.flag_emoji && (
                                      <span className="absolute top-0.5 left-0.5 rounded bg-background/85 px-1 py-0.5 text-[9px] leading-none shadow">
                                        {vip.flag_emoji}
                                      </span>
                                    )}
                                  </div>

                                  <div className="min-w-0 flex-1">
                                    <div className="truncate text-sm font-extrabold text-foreground">
                                      {formatVesselName(
                                        vip.vessel_name,
                                        vip.mmsi
                                      )}
                                    </div>
                                    <div className="text-[10px] text-muted-foreground truncate">
                                      {formatVesselType(vip.vessel_type)}
                                    </div>
                                  </div>

                                  <Badge className="bg-gradient-to-r from-amber-400 to-yellow-400 text-slate-950 hover:from-amber-400 hover:to-yellow-400 border border-yellow-200/70 font-mono text-[10px] font-extrabold shrink-0">
                                    {passLabel}
                                  </Badge>
                                </div>

                                <div className="grid grid-cols-4 gap-1 text-center">
                                  <div className="rounded-lg border border-amber-500/20 bg-background/60 px-1.5 py-1 min-w-0">
                                    <div className="text-[8px] uppercase text-muted-foreground truncate">
                                      In View
                                    </div>
                                    <div className="font-mono text-[10px] font-bold text-sky-400 truncate">
                                      {formatDuration(vip.duration_seconds)}
                                    </div>
                                  </div>
                                  <div className="rounded-lg border border-amber-500/20 bg-background/60 px-1.5 py-1 min-w-0">
                                    <div className="text-[8px] uppercase text-muted-foreground truncate">
                                      Closest
                                    </div>
                                    <div className="font-mono text-[10px] font-bold text-rose-400 truncate">
                                      {formatClosest(vip.min_distance_km)}
                                    </div>
                                  </div>
                                  <div className="rounded-lg border border-amber-500/20 bg-background/60 px-1.5 py-1 min-w-0">
                                    <div className="text-[8px] uppercase text-muted-foreground truncate">
                                      Top Spd
                                    </div>
                                    <div className="font-mono text-[10px] font-bold text-amber-400 truncate">
                                      {vip.max_sog_knots > 0
                                        ? `${vip.max_sog_knots.toFixed(1)} kn`
                                        : "—"}
                                    </div>
                                  </div>
                                  <div className="rounded-lg border border-amber-500/20 bg-background/60 px-1.5 py-1 min-w-0">
                                    <div className="text-[8px] uppercase text-muted-foreground truncate">
                                      Last Seen
                                    </div>
                                    <div className="font-mono text-[10px] font-bold text-purple-400 truncate">
                                      {lastSeen}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()
            ) : (
              /* ============================================================
                 FINAL SLIDE: BENTO RECAP & BELOW DECK QUIZ RANK
                 ============================================================ */
              (() => {
                const rank = getQuizRank(correctQuizCount, totalQuizzes);
                const awardCards = [
                  data.awards.hardest_worker,
                  data.awards.couch_potato,
                  data.awards.slowpoke,
                  data.awards.call_me_colin,
                  data.awards.wide_load,
                  data.awards.deepest_draught,
                  data.awards.nosey_bird,
                  data.awards.three_am_creep,
                ].filter((a): a is WrappedSingleAward => Boolean(a));

                return (
                  <div className="relative px-4 pt-3.5 pb-4">
                    <WrappedCelebrationCanvas
                      triggerKey={`finale-${slideIdx}-${correctQuizCount}`}
                      mode="fireworks"
                    />
                    <div className="space-y-3.5">

                    {/* Below Deck Quiz Score Rank */}
                    <div
                      className={`rounded-2xl border p-3.5 flex items-center justify-between gap-3 ${rank.badgeClass}`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="text-3xl shrink-0">{rank.emoji}</span>
                        <div className="min-w-0">
                          <div className="text-[10px] font-bold uppercase tracking-wider opacity-85">
                            Quiz Rank • {correctQuizCount}/{totalQuizzes} Correct
                          </div>
                          <div className="text-base font-extrabold text-foreground truncate">
                            {rank.title}
                          </div>
                          <div className="text-[11px] text-muted-foreground truncate">
                            {rank.tagline}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Headline Mini KPI Row */}
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-xl border border-border bg-muted/35 p-2">
                        <div className="font-mono text-sm font-extrabold text-sky-400">
                          {data.totals.total_transits.toLocaleString()}
                        </div>
                        <div className="text-[9px] uppercase text-muted-foreground">
                          Passages
                        </div>
                      </div>
                      <div className="rounded-xl border border-border bg-muted/35 p-2">
                        <div className="font-mono text-sm font-extrabold text-emerald-400">
                          {data.facts.bow_to_stern.total_length_km} km
                        </div>
                        <div className="text-[9px] uppercase text-muted-foreground">
                          Ship Lineup
                        </div>
                      </div>
                      <div className="rounded-xl border border-border bg-muted/35 p-2">
                        <div className="font-mono text-sm font-extrabold text-amber-400">
                          {data.facts.passport_control.total_countries}
                        </div>
                        <div className="text-[9px] uppercase text-muted-foreground">
                          Flags
                        </div>
                      </div>
                    </div>

                    {/* Hall of Fame Awards Grid */}
                    <div className="grid grid-cols-2 gap-2">
                      {awardCards.map((aw) => (
                        <div
                          key={aw.id}
                          onClick={() => handleInspectShip(aw.ship)}
                          className="flex items-center gap-2 rounded-xl border border-border bg-muted/30 p-2 cursor-pointer hover:border-sky-500/50 hover:bg-muted/60 transition-all min-w-0"
                        >
                          <div className="h-10 w-12 shrink-0 overflow-hidden rounded-lg border border-border bg-muted">
                            <img
                              src={resolvePhotoUrl(aw.ship.photo_url)}
                              alt={aw.ship.vessel_name}
                              className="h-full w-full object-cover"
                              onError={(e) => {
                                e.currentTarget.style.display = "none";
                              }}
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1 text-[10px] font-bold text-amber-500 truncate">
                              <span>{aw.emoji}</span>
                              <span className="truncate">{aw.title}</span>
                            </div>
                            <div className="truncate text-xs font-bold text-foreground">
                              {formatVesselName(aw.ship.vessel_name, aw.ship.mmsi)}
                            </div>
                            <div className="font-mono text-[10px] text-muted-foreground truncate">
                              {aw.stat_label}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                    </div>
                  </div>
                );
              })()
            )}
          </div>

          {/* Bottom Navigation Bar */}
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
                {slideIdx + 1} / {totalSlides}
              </span>

              {slideIdx === totalSlides - 1 ? (
                <Button
                  variant="cyan"
                  size="sm"
                  onClick={() => {
                    if (data) {
                      setActiveQuizzes(pickThreeQuizzes(data.quiz_pool || []));
                      setQuizAnswers({});
                      setSlideIdx(0);
                      setCelebrationBurst((prev) => prev + 1);
                    }
                  }}
                  className="gap-1.5 text-xs h-8"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>New Quiz Replay</span>
                </Button>
              ) : (
                <Button
                  variant="cyan"
                  size="sm"
                  onClick={nextSlide}
                  className="gap-1 text-xs h-8"
                >
                  <span>Next</span>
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
