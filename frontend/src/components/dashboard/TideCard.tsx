import React, { useState, useRef, useMemo, useId } from "react";
import { Waves, ArrowUp, ArrowDown, MapPin } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import type { TideData } from "@/types/shipsy";

interface TideCardProps {
  tides: TideData | null;
}

const SVG_WIDTH = 240;
const SVG_HEIGHT = 56;
const PAD_TOP = 8;
const PAD_BOTTOM = 6;

/**
 * Ensures tide times strictly conform to 24-hour HH:MM format.
 * Specifically guarantees midnight (12:xx AM) is rendered with leading double-zero (e.g. 00:23).
 */
export function formatTideTime(rawTime?: string | null, isoTimestamp?: string | null): string {
  if (!rawTime && !isoTimestamp) return "--:--";

  if (rawTime) {
    const clean = rawTime.trim();
    // Match 12-hour AM/PM formats, e.g. "12:23 AM" -> "00:23", "12:45 PM" -> "12:45"
    const matchAmPm = clean.match(/^(\d{1,2}):(\d{2})\s*(am|pm)?$/i);
    if (matchAmPm) {
      let hh = parseInt(matchAmPm[1], 10);
      const mm = matchAmPm[2];
      const meridiem = matchAmPm[3]?.toLowerCase();

      if (meridiem === "am" && hh === 12) {
        hh = 0;
      } else if (meridiem === "pm" && hh < 12) {
        hh += 12;
      } else if (hh === 24) {
        hh = 0;
      }
      return `${String(hh).padStart(2, "0")}:${mm}`;
    }

    // Match single-digit or standard HH:MM e.g. "0:23" -> "00:23", "24:00" -> "00:00"
    const matchSimple = clean.match(/^(\d{1,2}):(\d{2})$/);
    if (matchSimple) {
      let hh = parseInt(matchSimple[1], 10);
      if (hh === 24) hh = 0;
      return `${String(hh).padStart(2, "0")}:${matchSimple[2]}`;
    }
  }

  // Fallback to isoTimestamp if available
  if (isoTimestamp) {
    try {
      const dt = new Date(isoTimestamp);
      if (!isNaN(dt.getTime())) {
        const hh = String(dt.getHours()).padStart(2, "0");
        const mm = String(dt.getMinutes()).padStart(2, "0");
        return `${hh}:${mm}`;
      }
    } catch {
      // ignore
    }
  }

  return rawTime || "--:--";
}

export const TideCard: React.FC<TideCardProps> = ({ tides }) => {
  const uid = useId().replace(/:/g, "");
  const chartRef = useRef<HTMLDivElement | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const unit = tides?.unit || "m";
  const curve = tides?.curve ?? [];

  const geometry = useMemo(() => {
    if (curve.length < 2) {
      return null;
    }

    const usableHeight = SVG_HEIGHT - PAD_TOP - PAD_BOTTOM;
    const coords = curve.map((pt, idx) => {
      const x = (idx / (curve.length - 1)) * SVG_WIDTH;
      const y = PAD_TOP + (1 - pt.norm) * usableHeight;
      return { x, y, pt };
    });

    // Build smooth cubic bezier curve through points
    let linePath = `M ${coords[0].x.toFixed(2)} ${coords[0].y.toFixed(2)}`;
    for (let i = 0; i < coords.length - 1; i++) {
      const p0 = coords[Math.max(0, i - 1)];
      const p1 = coords[i];
      const p2 = coords[i + 1];
      const p3 = coords[Math.min(coords.length - 1, i + 2)];

      const cp1x = p1.x + (p2.x - p0.x) / 6;
      const cp1y = p1.y + (p2.y - p0.y) / 6;
      const cp2x = p2.x - (p3.x - p1.x) / 6;
      const cp2y = p2.y - (p3.y - p1.y) / 6;

      linePath += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(
        2
      )} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
    }

    const areaPath = `${linePath} L ${SVG_WIDTH} ${SVG_HEIGHT} L 0 ${SVG_HEIGHT} Z`;

    return { coords, linePath, areaPath };
  }, [curve]);

  const nowIdx = useMemo(() => {
    if (!curve.length) return 0;
    const prog = tides?.now_progress ?? 0.5;
    return Math.min(
      curve.length - 1,
      Math.max(0, Math.round(prog * (curve.length - 1)))
    );
  }, [curve.length, tides?.now_progress]);

  const activeIdx = hoverIndex !== null ? hoverIndex : nowIdx;
  const activeCoord = geometry?.coords[activeIdx] ?? null;
  const nowCoord = geometry?.coords[nowIdx] ?? null;

  // Determine rising/falling at active scrubbed point
  const isRisingAtActive = useMemo(() => {
    if (!curve.length) return tides?.state !== "falling";
    if (hoverIndex === null) return tides?.state !== "falling";
    const prev = Math.max(0, activeIdx - 1);
    const next = Math.min(curve.length - 1, activeIdx + 1);
    return curve[next].height_m >= curve[prev].height_m;
  }, [curve, hoverIndex, activeIdx, tides?.state]);

  const handlePointerPosition = (clientX: number) => {
    if (!chartRef.current || !curve.length) return;
    const rect = chartRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const idx = Math.round(ratio * (curve.length - 1));
    setHoverIndex(idx);
  };

  // Priority: Strictly upcoming next_low and next_high tides (not ones in the past)
  const nextLowObj = tides?.next_low || tides?.low_tide || tides?.today_low;
  const nextHighObj = tides?.next_high || tides?.high_tide || tides?.today_high;

  const lowTime = formatTideTime(nextLowObj?.time, nextLowObj?.timestamp);
  const highTime = formatTideTime(nextHighObj?.time, nextHighObj?.timestamp);

  const lowHeight = nextLowObj?.height ?? nextLowObj?.height_m;
  const highHeight = nextHighObj?.height ?? nextHighObj?.height_m;

  const rawActiveHeight = activeCoord
    ? (activeCoord.pt.height ?? activeCoord.pt.height_m)
    : (tides?.current_height ?? tides?.current_height_m);
  const activeHeight =
    typeof rawActiveHeight === "number" && Number.isFinite(rawActiveHeight)
      ? `${rawActiveHeight.toFixed(1)}${unit}`
      : "--";

  // Map today's extrema to curve coordinates for crest/trough markers
  const extremaMarkers = useMemo(() => {
    if (!geometry || !tides?.extrema) return [];
    return tides.extrema
      .map((ex) => {
        const parts = ex.time.split(":");
        if (parts.length < 2) return null;
        const mins = parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10);
        if (isNaN(mins)) return null;
        const x = (mins / 1440) * SVG_WIDTH;

        let closest = geometry.coords[0];
        let minDist = Math.abs(closest.x - x);
        for (const coord of geometry.coords) {
          const d = Math.abs(coord.x - x);
          if (d < minDist) {
            minDist = d;
            closest = coord;
          }
        }

        return {
          type: ex.type,
          time: formatTideTime(ex.time, ex.timestamp),
          height_m: ex.height_m,
          x,
          y: closest ? closest.y : PAD_TOP,
        };
      })
      .filter(Boolean) as Array<{
      type: "H" | "L";
      time: string;
      height_m: number;
      x: number;
      y: number;
    }>;
  }, [geometry, tides?.extrema]);

  if (tides?.enabled === false) {
    return null;
  }

  if (tides?.location_configured === false) {
    return (
      <Card className="relative min-w-0 max-w-full overflow-hidden select-none">
        {/* Blurred decorative placeholder content */}
        <CardContent
          aria-hidden="true"
          className="relative flex h-full flex-col justify-between p-2 sm:p-4 blur-[3px] opacity-40 pointer-events-none"
        >
          <div className="flex items-center justify-between gap-1 sm:gap-2 min-w-0">
            <span className="text-[10px] sm:text-xs font-medium text-muted-foreground truncate">
              Tide
            </span>
            <span className="font-mono text-[10px] sm:text-xs font-semibold text-sky-400">
              — m
            </span>
          </div>
          <div className="relative my-0.5 sm:my-1 h-8 sm:h-10 w-full min-w-0">
            <svg
              viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
              preserveAspectRatio="none"
              className="h-full w-full overflow-visible"
            >
              <path
                d="M 0 40 C 40 12, 80 12, 120 34 C 160 50, 200 18, 240 28 L 240 56 L 0 56 Z"
                fill="rgba(56, 189, 248, 0.22)"
              />
              <path
                d="M 0 40 C 40 12, 80 12, 120 34 C 160 50, 200 18, 240 28"
                fill="none"
                stroke="#38bdf8"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
            </svg>
          </div>
          <div className="flex items-center justify-between border-t border-border/60 pt-1.5 sm:pt-2 text-[9px] sm:text-[11px] text-muted-foreground">
            <span>L: --:--</span>
            <span>H: --:--</span>
          </div>
        </CardContent>

        {/* Centered notification overlay */}
        <div className="absolute inset-0 z-10 flex items-center justify-center p-2">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-card/90 px-2.5 py-1 shadow-sm backdrop-blur-md">
            <MapPin className="h-3 w-3 shrink-0 text-sky-400" />
            <span className="text-[10px] sm:text-xs font-medium text-foreground whitespace-nowrap">
              No home location selected
            </span>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card className="relative min-w-0 max-w-full overflow-hidden select-none transition-colors hover:border-sky-500/50">
      <CardContent className="relative z-10 flex h-full flex-col justify-between p-2 sm:p-4">
        {/* Top Row: Station + Scrubbed Time & Height */}
        <div className="flex items-center justify-between gap-1 sm:gap-2 min-w-0">
          <div className="flex items-center gap-1 min-w-0 truncate text-[10px] sm:text-xs font-medium text-muted-foreground">
            <span className="sm:hidden truncate">Tide</span>
            <span className="hidden sm:inline truncate">
              {tides?.station_name ? `Tide · ${tides.station_name}` : "Tide"}
            </span>
          </div>

          {/* Right badge: Shows live or scrubbed height */}
          <span className="inline-flex items-center gap-1 font-mono text-[10px] sm:text-xs font-semibold text-sky-400 shrink-0">
            {hoverIndex !== null && activeCoord ? (
              <span className="text-muted-foreground font-normal text-[9px] sm:text-[10px]">
                {activeCoord.pt.time}
              </span>
            ) : isRisingAtActive ? (
              <ArrowUp className="h-3 w-3 text-sky-400 shrink-0" />
            ) : (
              <ArrowDown className="h-3 w-3 text-sky-400/80 shrink-0" />
            )}
            <span>{activeHeight}</span>
            <Waves className="hidden h-3.5 w-3.5 shrink-0 text-sky-400/80 ml-0.5 lg:block" />
          </span>
        </div>

        {/* Middle Row: Full 24-Hour Continuous Tide Curve (Scrubbing scoped to this chart) */}
        <div
          ref={chartRef}
          onMouseMove={(e) => handlePointerPosition(e.clientX)}
          onMouseLeave={() => setHoverIndex(null)}
          onTouchStart={(e) => {
            if (e.touches[0]) handlePointerPosition(e.touches[0].clientX);
          }}
          onTouchMove={(e) => {
            if (e.touches[0]) handlePointerPosition(e.touches[0].clientX);
          }}
          onTouchEnd={() => setHoverIndex(null)}
          className="relative my-0.5 sm:my-1 h-8 sm:h-10 w-full min-w-0 cursor-crosshair"
        >
          {geometry && activeCoord ? (
            <svg
              viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
              preserveAspectRatio="none"
              className="h-full w-full overflow-visible"
            >
              <defs>
                <linearGradient
                  id={`tide-ocean-${uid}`}
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.38" />
                  <stop offset="50%" stopColor="#0284c7" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="#0284c7" stopOpacity="0.03" />
                </linearGradient>
              </defs>

              {/* Subtle baseline / low water line */}
              <line
                x1="0"
                y1={SVG_HEIGHT - PAD_BOTTOM}
                x2={SVG_WIDTH}
                y2={SVG_HEIGHT - PAD_BOTTOM}
                stroke="currentColor"
                strokeWidth="0.75"
                strokeDasharray="2 4"
                className="text-border/60"
              />

              {/* Water fill under the entire 24h curve */}
              <path d={geometry.areaPath} fill={`url(#tide-ocean-${uid})`} />

              {/* Full continuous 24h solid tide curve line */}
              <path
                d={geometry.linePath}
                fill="none"
                stroke="#38bdf8"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {/* High & Low extrema subtle markers on curve */}
              {extremaMarkers.map((ex, i) => (
                <g key={`extrema-${i}`}>
                  <circle
                    cx={ex.x}
                    cy={ex.y}
                    r="2"
                    fill="currentColor"
                    className={ex.type === "H" ? "text-sky-300" : "text-sky-500/70"}
                  />
                </g>
              ))}

              {/* Vertical timeline marker for current time (Now) or hovered scrubber position */}
              <line
                x1={activeCoord.x}
                y1={activeCoord.y}
                x2={activeCoord.x}
                y2={SVG_HEIGHT}
                stroke="#38bdf8"
                strokeWidth="1.2"
                strokeDasharray={hoverIndex !== null ? "none" : "2 2"}
                strokeOpacity={hoverIndex !== null ? "0.9" : "0.55"}
              />

              {/* Now vertical reference marker when hovering elsewhere */}
              {hoverIndex !== null && nowCoord && (
                <line
                  x1={nowCoord.x}
                  y1={nowCoord.y}
                  x2={nowCoord.x}
                  y2={SVG_HEIGHT}
                  stroke="currentColor"
                  strokeWidth="1"
                  strokeDasharray="2 2"
                  className="text-muted-foreground/40"
                />
              )}
            </svg>
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
              Loading tide…
            </div>
          )}

          {/* Glowing indicator dot at active position */}
          {geometry && activeCoord && (
            <div
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 transition-transform duration-75"
              style={{
                left: `${(activeCoord.x / SVG_WIDTH) * 100}%`,
                top: `${(activeCoord.y / SVG_HEIGHT) * 100}%`,
              }}
            >
              <span className="relative flex h-3 w-3 items-center justify-center">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sky-400 opacity-30" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-sky-400 ring-2 ring-sky-300 shadow-sm" />
              </span>
            </div>
          )}
        </div>

        {/* Bottom Row: L: (time) and H: (time) */}
        <div
          className="flex items-center justify-between border-t border-border/60 pt-1.5 sm:pt-2 text-[9px] sm:text-[11px] text-muted-foreground min-w-0"
          title={
            typeof lowHeight === "number" && typeof highHeight === "number"
              ? `Next Low Tide: ${lowTime}${nextLowObj?.is_tomorrow ? " (Tomorrow)" : ""} (${lowHeight.toFixed(1)}${unit}) · Next High Tide: ${highTime}${nextHighObj?.is_tomorrow ? " (Tomorrow)" : ""} (${highHeight.toFixed(1)}${unit})`
              : undefined
          }
        >
          <span className="truncate">
            L:{" "}
            <span className="font-mono font-semibold text-foreground">
              {lowTime}
            </span>
            {typeof lowHeight === "number" && (
              <span className="hidden xl:inline text-muted-foreground/75 font-mono text-[9px] ml-0.5">
                ({lowHeight.toFixed(1)}{unit})
              </span>
            )}
          </span>

          <span className="truncate ml-auto">
            H:{" "}
            <span className="font-mono font-semibold text-foreground">
              {highTime}
            </span>
            {typeof highHeight === "number" && (
              <span className="hidden xl:inline text-muted-foreground/75 font-mono text-[9px] ml-0.5">
                ({highHeight.toFixed(1)}{unit})
              </span>
            )}
          </span>
        </div>
      </CardContent>
    </Card>
  );
};
