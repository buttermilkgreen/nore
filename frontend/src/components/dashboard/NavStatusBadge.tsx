import React, { useState, useRef, useEffect } from "react";
import { AlertTriangle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@/components/ui/popover";
import { formatDuration, formatNavStatus } from "@/lib/formatters";
import { cn } from "@/lib/utils";

interface NavStatusBadgeProps {
  navStatusString?: string | null;
  isMoored?: boolean;
  mooredSeconds?: number | null;
  sog?: number | null;
  statusMismatch?: boolean;
  className?: string;
  badgeClassName?: string;
}

export const NavStatusBadge: React.FC<NavStatusBadgeProps> = ({
  navStatusString,
  isMoored = false,
  mooredSeconds,
  sog,
  statusMismatch = false,
  className,
  badgeClassName,
}) => {
  const [open, setOpen] = useState(false);
  const timeoutRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timeoutRef.current !== null) {
        window.clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  const handleMouseEnter = () => {
    if (timeoutRef.current !== null) {
      window.clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    setOpen(true);
  };

  const handleMouseLeave = () => {
    if (timeoutRef.current !== null) {
      window.clearTimeout(timeoutRef.current);
    }
    timeoutRef.current = window.setTimeout(() => {
      setOpen(false);
    }, 120);
  };

  const rawStatus = navStatusString?.trim() || "Under Way";
  const hasSog = sog !== null && sog !== undefined;
  const fullName = isMoored
    ? `Moored: ${formatDuration(mooredSeconds)}`
    : statusMismatch
    ? `Under Way${hasSog ? ` (${Number(sog).toFixed(1)} kn)` : ""}`
    : rawStatus;

  const shortName = isMoored
    ? "Moored"
    : statusMismatch
    ? "Under Way"
    : formatNavStatus(rawStatus);

  const hasDetail =
    fullName.toLowerCase() !== shortName.toLowerCase() || statusMismatch;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setOpen((prev) => !prev);
          }}
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
          title={
            statusMismatch
              ? `${fullName} — AIS reports "${rawStatus}"`
              : fullName
          }
          aria-label={`Status: ${fullName}`}
          className={cn(
            "group inline-flex max-w-full items-center rounded-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer select-none min-w-0",
            className
          )}
        >
          <Badge
            variant={isMoored ? "moored" : "live"}
            className={cn(
              "max-w-full truncate font-medium transition-all group-hover:brightness-110",
              badgeClassName
            )}
          >
            <span className="shrink-0">{isMoored ? "⚓" : "●"}</span>
            <span className="truncate">{shortName}</span>
            {statusMismatch && (
              <AlertTriangle
                className="h-3 w-3 shrink-0 text-amber-500"
                aria-hidden="true"
              />
            )}
          </Badge>
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="center"
        sideOffset={6}
        className="w-auto max-w-[280px] p-2.5 shadow-xl rounded-lg border border-border bg-popover text-popover-foreground z-50 pointer-events-auto"
        onClick={(e) => e.stopPropagation()}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
      >
        <div className="flex items-start gap-2">
          <span
            className={cn(
              "shrink-0 mt-0.5 text-xs",
              isMoored ? "text-amber-500" : "text-emerald-500"
            )}
          >
            {isMoored ? "⚓" : "●"}
          </span>
          <div className="space-y-0.5 min-w-0">
            <p className="font-semibold text-foreground text-xs leading-snug break-words">
              {fullName}
            </p>
            {statusMismatch ? (
              <div className="pt-1 mt-1 border-t border-border/60 space-y-0.5">
                <p className="flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                  <AlertTriangle className="h-3 w-3 shrink-0" />
                  <span>AIS reported: {rawStatus}</span>
                </p>
                <p className="text-[10px] text-muted-foreground leading-snug">
                  Vessel is moving — AIS status may be stale
                </p>
              </div>
            ) : (
              hasDetail && (
                <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-mono">
                  AIS Navigational Status
                </p>
              )
            )}
            {isMoored && (
              <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-mono">
                Moored Duration
              </p>
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
};
