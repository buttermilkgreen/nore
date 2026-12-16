import React, { useEffect, useState, useRef } from "react";
import { Ship, Settings, Radio, Sun, Moon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { formatRelativeTime, formatShortTime } from "@/lib/formatters";
import { resolvePhotoUrl } from "@/lib/api";
import noreLogo from "@/assets/nore-logo.png";
import type {
  IngestionStatus,
  StatsCounts,
  WsConnectionStatus,
} from "@/types/shipsy";

interface HeaderProps {
  ingestion?: IngestionStatus | null;
  counts?: StatsCounts | null;
  wsStatus: WsConnectionStatus;
  activeView: "dashboard" | "settings";
  theme: "light" | "dark";
  onToggleTheme: () => void;
  onNavigate: (view: "dashboard" | "settings") => void;
  onOpenDailyReport: () => void;
  onOpenWrapped: () => void;
}

function getFriendlySourceLabel(ingestion?: IngestionStatus | null): string {
  const preset = (ingestion?.source_preset || "").toUpperCase();
  if (preset === "NONE") return "Select a source in settings";
  if (preset === "AISCATCHER") return "AIS-catcher";
  if (preset === "HOME_ASSISTANT") return "Home Assistant Broker";
  if (preset === "MQTT") return "MQTT Broker";
  if (preset === "STREAM") return "AISStream";

  const mode = (ingestion?.mode || "").toUpperCase();
  if (mode === "NONE") return "Select a source in settings";
  if (["AISCATCHER_HTTP", "UDP", "TCP", "TCP_LISTEN", "TCP_CONNECT"].includes(mode)) {
    return "AIS-catcher";
  }
  if (["MQTT", "MOSQUITTO"].includes(mode)) {
    return "MQTT Broker";
  }
  return "AIS Receiver";
}

export const Header: React.FC<HeaderProps> = ({
  ingestion,
  counts,
  wsStatus: _wsStatus,
  activeView,
  theme,
  onToggleTheme,
  onNavigate,
  onOpenDailyReport,
  onOpenWrapped,
}) => {
  const [imgError, setImgError] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [cacheBuster, setCacheBuster] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const retryTimeoutRef = useRef<number | null>(null);

  const sp = counts?.story_preview;
  const rawPhoto = sp?.preview_photo_url || counts?.story_preview_photo || null;
  const photoUrl = resolvePhotoUrl(rawPhoto);
  const hasLive = Boolean(sp?.has_live || (counts?.currently_in_view ?? 0) > 0);
  const latestTime = sp?.latest_time || "";

  useEffect(() => {
    setImgError(false);
    setRetryCount(0);
    setCacheBuster(0);
    if (retryTimeoutRef.current !== null) {
      window.clearTimeout(retryTimeoutRef.current);
      retryTimeoutRef.current = null;
    }
  }, [photoUrl]);

  useEffect(() => {
    return () => {
      if (retryTimeoutRef.current !== null) {
        window.clearTimeout(retryTimeoutRef.current);
      }
    };
  }, []);

  const handleImgError = () => {
    if (retryCount < 3) {
      const delay = (retryCount + 1) * 2000;
      if (retryTimeoutRef.current !== null) {
        window.clearTimeout(retryTimeoutRef.current);
      }
      retryTimeoutRef.current = window.setTimeout(() => {
        setRetryCount((prev) => prev + 1);
        setCacheBuster(Date.now());
      }, delay);
    } else {
      setImgError(true);
    }
  };

  const currentPhotoSrc = cacheBuster
    ? `${photoUrl}${photoUrl.includes("?") ? "&" : "?"}retry=${retryCount}&t=${cacheBuster}`
    : photoUrl;

  const lastViewed =
    typeof window !== "undefined"
      ? localStorage.getItem("shipsy_story_last_viewed")
      : null;
  const isWatched = Boolean(
    !hasLive && lastViewed && latestTime && lastViewed >= latestTime
  );

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const msgCount = Number(ingestion?.total_messages_received || 0);
  const staleMinutes = ingestion?.stale_feed_minutes ?? 60;
  const lastMessageMs = ingestion?.last_message_time
    ? new Date(ingestion.last_message_time).getTime()
    : null;
  const isStale = Boolean(
    staleMinutes > 0 &&
      lastMessageMs !== null &&
      !Number.isNaN(lastMessageMs) &&
      nowMs - lastMessageMs > staleMinutes * 60_000
  );
  const isReceiving = msgCount > 0 && !isStale;
  const hasNoSource =
    !isReceiving &&
    ((ingestion?.source_preset || "").toUpperCase() === "NONE" ||
      (!ingestion?.source_preset && (ingestion?.mode || "").toUpperCase() === "NONE"));
  const sourceLabel = getFriendlySourceLabel(ingestion);
  const lastPacketRelative = ingestion?.last_message_time
    ? formatRelativeTime(ingestion.last_message_time)
    : "None yet";
  const lastPacketExact = ingestion?.last_message_time
    ? formatShortTime(ingestion.last_message_time)
    : undefined;
  const statusLabel = isReceiving
    ? "Receiving AIS Data"
    : hasNoSource
      ? "No Source Selected"
      : isStale
        ? "No Recent Packets"
        : "Waiting for AIS Data";

  return (
    <header className="sticky top-0 z-30 w-full max-w-full overflow-x-hidden border-b border-border/80 bg-background/85 backdrop-blur-md">
      <div className="flex w-full min-w-0 items-center justify-between gap-2 sm:gap-3 px-4 sm:px-6 lg:px-8 py-3">
        {/* Left: Brand Identity (No version badge, no bounding box subtitle) */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate("dashboard")}
            className="flex items-center gap-2.5 text-left transition-opacity hover:opacity-90 focus:outline-none"
          >
            <img
              src={noreLogo}
              alt="Nore logo"
              className="h-9 w-9 shrink-0 select-none rounded-xl object-cover shadow-sm ring-1 ring-border/70 dark:ring-white/15"
            />
            <div>
              <h1 className="font-['Plus_Jakarta_Sans',sans-serif] text-lg font-semibold tracking-tight text-foreground">
                Nore
              </h1>
            </div>
          </button>
        </div>

        {/* Right: Wrapped Ring (when active), Story Ring, Ingest Status (Dot Only), & Settings Cog */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Shipsy Wrapped Trigger (Visible during configured annual window) */}
          {counts?.wrapped_preview?.available && (
            <button
              type="button"
              onClick={onOpenWrapped}
              title={`Open Shipsy Wrapped ${counts.wrapped_preview.year}`}
              className="group flex items-center justify-center rounded-full text-xs font-medium text-foreground transition-all focus:outline-none sm:gap-2.5 sm:border sm:border-amber-500/50 sm:bg-gradient-to-r sm:from-amber-500/15 sm:via-pink-500/10 sm:to-sky-500/15 sm:py-1 sm:pl-1.5 sm:pr-3 sm:shadow-sm sm:hover:border-amber-400"
            >
              <div className="relative flex items-center justify-center">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-tr from-amber-400 via-pink-500 to-sky-400 p-[2px] transition-transform group-hover:scale-105 shadow-[0_0_12px_rgba(245,158,11,0.4)]">
                  <div className="flex h-full w-full items-center justify-center rounded-full bg-background text-sm">
                    🎆
                  </div>
                </div>
              </div>
              <div className="hidden flex-col items-start text-left sm:flex">
                <span className="text-[11px] font-bold leading-tight bg-gradient-to-r from-amber-400 via-pink-400 to-sky-400 bg-clip-text text-transparent">
                  {counts.wrapped_preview.year} Wrapped
                </span>
                <span className="font-mono text-[10px] leading-tight text-muted-foreground">
                  Year in Review
                </span>
              </div>
            </button>
          )}

          {/* 24-Hour Story Trigger */}
          <button
            type="button"
            onClick={onOpenDailyReport}
            title="Open 24-Hour Ship Story"
            className="group flex items-center justify-center rounded-full text-xs font-medium text-foreground transition-all focus:outline-none sm:gap-2.5 sm:border sm:border-border/80 sm:bg-card/90 sm:py-1 sm:pl-1.5 sm:pr-3 sm:shadow-sm sm:hover:border-sky-500/50 sm:hover:bg-accent/60"
          >
            <div className="relative flex items-center justify-center">
              <div
                className={`flex h-8 w-8 items-center justify-center rounded-full p-[2px] transition-transform group-hover:scale-105 ${
                  hasLive
                    ? "story-ring-live"
                    : isWatched
                    ? "story-ring-watched"
                    : "story-ring-gradient"
                }`}
              >
                <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-background">
                  {photoUrl && !imgError ? (
                    <img
                      key={currentPhotoSrc}
                      src={currentPhotoSrc}
                      alt="Story Preview"
                      className="h-full w-full object-cover"
                      onLoad={() => setImgError(false)}
                      onError={handleImgError}
                    />
                  ) : (
                    <Ship className="h-3.5 w-3.5 text-sky-400" />
                  )}
                </div>
              </div>
              {hasLive && (
                <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 rounded bg-emerald-500 px-1 py-[1px] font-mono text-[8px] font-bold uppercase leading-none text-zinc-950 shadow">
                  LIVE
                </span>
              )}
            </div>
            <div className="hidden flex-col items-start text-left sm:flex">
              <span className="text-[11px] font-semibold leading-tight text-foreground">
                24h Ship Story
              </span>
              <span className="font-mono text-[10px] leading-tight text-muted-foreground">
                {sp?.count ? `${sp.count} transits` : "Tap to view"}
              </span>
            </div>
          </button>

          {/* 1. Ingest Status: Only the status dot. No text. */}
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                title={
                  isStale
                    ? `No recent AIS packets — Last packet ${lastPacketRelative}`
                    : `${statusLabel} (${sourceLabel})`
                }
                aria-label="AIS Connection Status"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground shadow-sm transition-colors hover:bg-accent hover:text-foreground focus:outline-none"
              >
                <span className="relative flex h-2.5 w-2.5">
                  {isReceiving && (
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                  )}
                  <span
                    className={`relative inline-flex h-2.5 w-2.5 rounded-full ${
                      isReceiving
                        ? "bg-emerald-500"
                        : hasNoSource
                          ? "bg-red-500"
                          : "bg-amber-500"
                    }`}
                  />
                </span>
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72 p-3.5">
              <div className="space-y-3">
                <div className="flex items-center gap-2 border-b border-border pb-2.5">
                  <Radio
                    className={`h-4 w-4 shrink-0 ${
                      isReceiving
                        ? "text-emerald-400"
                        : hasNoSource
                          ? "text-red-400"
                          : "text-amber-400"
                    }`}
                  />
                  <span className="text-xs font-semibold text-foreground">
                    {statusLabel}
                  </span>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-muted-foreground">Source</span>
                    <span className="font-medium text-foreground">
                      {sourceLabel}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-muted-foreground">Last Packet</span>
                    <span
                      title={lastPacketExact}
                      className={`font-mono text-[11px] ${
                        isStale ? "text-amber-400" : "text-foreground"
                      }`}
                    >
                      {lastPacketRelative}
                    </span>
                  </div>
                </div>
              </div>
            </PopoverContent>
          </Popover>

          {/* Theme Toggle: Icon only across all viewports */}
          <Button
            variant="outline"
            size="icon"
            onClick={onToggleTheme}
            title={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
            aria-label="Toggle light/dark theme"
            className="h-9 w-9 text-muted-foreground hover:text-foreground"
          >
            {theme === "dark" ? (
              <Sun className="h-4 w-4 text-amber-400" />
            ) : (
              <Moon className="h-4 w-4 text-sky-500" />
            )}
          </Button>

          {/* Settings is a clean Cog icon button */}
          <Button
            variant={activeView === "settings" ? "cyan" : "outline"}
            size="icon"
            onClick={() =>
              onNavigate(activeView === "settings" ? "dashboard" : "settings")
            }
            title={activeView === "settings" ? "Back to Dashboard" : "Settings & Simulator"}
            aria-label="Settings"
            className="h-9 w-9"
          >
            <Settings className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </header>
  );
};
