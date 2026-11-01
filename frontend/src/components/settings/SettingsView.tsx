import React, { useState, useEffect } from "react";
import { toast } from "sonner";
import { apiUrl } from "@/lib/api";
import {
  MapPin,
  Camera,
  Cpu,
  Info,
  Save,
  RotateCcw,
  Trash2,
  FastForward,
  PlusCircle,
  AlertTriangle,
  RefreshCw,
  Sliders,
  Timer,
  Filter,
  Sparkles,
  ArrowLeft,
  Database,
  HardDrive,
  Clock,
} from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@/components/ui/accordion";
import { RadioGroup } from "@/components/ui/radio-group";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { SettingsResponse } from "@/types/shipsy";

interface SettingsViewProps {
  settingsData: SettingsResponse | null;
  onRefresh: () => void;
  onNavigateDashboard: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settingsData,
  onRefresh,
  onNavigateDashboard,
}) => {
  // Accordion state: All closed by default
  const [openSections, setOpenSections] = useState<string[]>([]);

  // Form State
  const [geofenceMode, setGeofenceMode] = useState("RADIUS");
  const [homeLat, setHomeLat] = useState("51.0500");
  const [homeLon, setHomeLon] = useState("1.5000");
  const [radiusKm, setRadiusKm] = useState(15);
  const [latMin, setLatMin] = useState("");
  const [latMax, setLatMax] = useState("");
  const [lonMin, setLonMin] = useState("");
  const [lonMax, setLonMax] = useState("");
  const [sessionTimeout, setSessionTimeout] = useState(15);
  const [mooredThreshold, setMooredThreshold] = useState(0.5);
  const [mooredTimeThreshold, setMooredTimeThreshold] = useState(5);
  const [includeClassB, setIncludeClassB] = useState(true);
  const [watchlist, setWatchlist] = useState("");
  const [blacklist, setBlacklist] = useState("");
  const [timezone, setTimezone] = useState("Europe/London");
  const [dailyShipCount, setDailyShipCount] = useState(5);
  const [dailyLargestPool, setDailyLargestPool] = useState(7);

  const [saving, setSaving] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [restarting, setRestarting] = useState(false);

  // Sync state with incoming server configuration
  useEffect(() => {
    if (!settingsData) return;
    const cfg = settingsData.config;
    const ui = settingsData.ui_settings;

    if (cfg.geofence_mode) setGeofenceMode(cfg.geofence_mode);
    if (cfg.home_lat !== undefined) setHomeLat(String(cfg.home_lat));
    if (cfg.home_lon !== undefined) setHomeLon(String(cfg.home_lon));
    if (cfg.radius_km !== undefined) setRadiusKm(cfg.radius_km);
    if (cfg.lat_min !== undefined) setLatMin(cfg.lat_min ? String(cfg.lat_min) : "");
    if (cfg.lat_max !== undefined) setLatMax(cfg.lat_max ? String(cfg.lat_max) : "");
    if (cfg.lon_min !== undefined) setLonMin(cfg.lon_min ? String(cfg.lon_min) : "");
    if (cfg.lon_max !== undefined) setLonMax(cfg.lon_max ? String(cfg.lon_max) : "");
    if (cfg.session_timeout_minutes !== undefined)
      setSessionTimeout(cfg.session_timeout_minutes);
    if (cfg.moored_sog_threshold_knots !== undefined)
      setMooredThreshold(cfg.moored_sog_threshold_knots);
    if (cfg.moored_time_threshold_minutes !== undefined)
      setMooredTimeThreshold(cfg.moored_time_threshold_minutes);
    if (cfg.include_class_b !== undefined) setIncludeClassB(cfg.include_class_b);
    if (cfg.vessel_watchlist !== undefined) setWatchlist(cfg.vessel_watchlist || "");
    if (cfg.vessel_blacklist !== undefined) setBlacklist(cfg.vessel_blacklist || "");
    if (cfg.timezone || ui.timezone)
      setTimezone(cfg.timezone || (ui.timezone as string) || "Europe/London");

    if (ui.daily_report_ship_count !== undefined)
      setDailyShipCount(ui.daily_report_ship_count);
    if (ui.daily_report_largest_pool !== undefined)
      setDailyLargestPool(ui.daily_report_largest_pool);
  }, [settingsData]);

  // Save Settings handler
  const handleSaveSettings = async () => {
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        geofence_mode: geofenceMode,
        home_lat: parseFloat(homeLat) || 51.05,
        home_lon: parseFloat(homeLon) || 1.5,
        radius_km: radiusKm,
        session_timeout_minutes: sessionTimeout,
        moored_sog_threshold_knots: mooredThreshold,
        moored_time_threshold_minutes: mooredTimeThreshold,
        include_class_b: includeClassB,
        vessel_watchlist: watchlist,
        vessel_blacklist: blacklist,
        timezone: timezone,
        daily_report_ship_count: dailyShipCount,
        daily_report_largest_pool: dailyLargestPool,
      };

      if (geofenceMode === "BBOX") {
        payload.lat_min = latMin ? parseFloat(latMin) : null;
        payload.lat_max = latMax ? parseFloat(latMax) : null;
        payload.lon_min = lonMin ? parseFloat(lonMin) : null;
        payload.lon_max = lonMax ? parseFloat(lonMax) : null;
      }

      const res = await fetch(apiUrl("/api/settings"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        toast.error(data.detail || "Failed to update settings");
      } else {
        toast.success("Settings saved and applied live!");
        onRefresh();
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setSaving(false);
    }
  };

  // Generic debug action runner
  const runDebugAction = async (action: string, extra: Record<string, unknown> = {}) => {
    setActionBusy(true);
    try {
      const res = await fetch(apiUrl("/api/debug/action"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...extra }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.detail || "Action failed");
      } else {
        toast.success(data.message || "Action executed");
        onRefresh();
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setActionBusy(false);
    }
  };

  // Backfill photos
  const handleBackfillPhotos = async () => {
    setActionBusy(true);
    try {
      const res = await fetch(apiUrl("/api/photos/backfill"), { method: "POST" });
      const data = await res.json();
      if (!res.ok) toast.error(data.detail || "Backfill failed");
      else {
        toast.success(data.message || "Photos backfilled");
        onRefresh();
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setActionBusy(false);
    }
  };

  // Purge photos
  const handlePurgePhotos = async () => {
    setActionBusy(true);
    try {
      const res = await fetch(apiUrl("/api/photos/purge"), { method: "POST" });
      const data = await res.json();
      if (!res.ok) toast.error(data.detail || "Purge failed");
      else {
        toast.success(data.message || "Photo library purged");
        onRefresh();
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setActionBusy(false);
    }
  };

  // Clear photo blacklist
  const handleClearPhotoBlacklist = async () => {
    setActionBusy(true);
    try {
      const res = await fetch(apiUrl("/api/photos/blacklist/clear"), {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) toast.error(data.detail || "Failed to clear photo blacklist");
      else {
        toast.success(data.message || "Cleared blacklisted ship photos");
        onRefresh();
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setActionBusy(false);
    }
  };

  // Restart server
  const handleRestart = async () => {
    setRestarting(true);
    try {
      await fetch(apiUrl("/api/system/restart"), { method: "POST" });
      toast.info("Shipsy server is restarting. Automatically reconnecting...");
    } catch {
      toast.info("Restart command sent. Waiting for Shipsy to reconnect...");
    }

    await new Promise((resolve) => setTimeout(resolve, 2000));

    let attempts = 0;
    const maxAttempts = 30;
    const interval = setInterval(async () => {
      attempts++;
      try {
        const res = await fetch(apiUrl("/api/health"), { cache: "no-store" });
        if (res.ok) {
          clearInterval(interval);
          toast.success("Shipsy is back online! Refreshing dashboard...");
          setTimeout(() => {
            window.location.reload();
          }, 800);
        }
      } catch {
        // Keep waiting
      }

      if (attempts >= maxAttempts) {
        clearInterval(interval);
        setRestarting(false);
        toast.error("Restart taking longer than expected. Please refresh page manually.");
      }
    }, 1000);
  };

  const photoStats = settingsData?.photo_library;
  const dbStats = settingsData?.database;
  const enableDebug = Boolean(settingsData?.config?.enable_debug);

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-12">
      {/* Top Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border/80 pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2.5">
            <Sliders className="h-6 w-6 text-sky-400" />
            <span>Settings</span>
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1">
            Manage your geofencing perimeter, vessel filters, system storage, and simulator controls
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Button variant="outline" size="sm" onClick={onNavigateDashboard} className="gap-1.5">
            <ArrowLeft className="h-4 w-4" />
            <span>Dashboard</span>
          </Button>
          <Button
            variant="cyan"
            size="sm"
            onClick={handleSaveSettings}
            disabled={saving}
            className="gap-1.5 shadow-sm"
          >
            <Save className="h-4 w-4" />
            <span>{saving ? "Saving..." : "Save Settings"}</span>
          </Button>
        </div>
      </div>

      {/* Accordion Settings List */}
      <div className="rounded-xl border border-border/80 bg-card/60 backdrop-blur-sm divide-y divide-border/60 shadow-sm overflow-hidden">
        <Accordion
          type="multiple"
          value={openSections}
          onValueChange={setOpenSections}
          className="divide-y divide-border/60"
        >
          {/* ================================================================
              SECTION 1: GEOFENCING PERIMETER
              ================================================================ */}
          <AccordionItem value="geofence">
            <AccordionTrigger>
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-0.5 text-left">
                  <div className="flex items-center gap-2 text-sm sm:text-base font-semibold text-foreground">
                    <MapPin className="h-4 w-4 text-sky-400 shrink-0" />
                    <span>Geofence</span>
                  </div>
                </div>
              </div>
            </AccordionTrigger>
            <AccordionContent className="space-y-5 px-3 sm:px-6 pt-2 pb-6 border-t border-border/40 bg-background/30">
              {/* Radio Button Selector for Geofence Mode */}
              <div className="space-y-2">
                <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Detection Mode
                </Label>
                <RadioGroup
                  name="geofence-mode"
                  value={geofenceMode}
                  onValueChange={setGeofenceMode}
                  options={[
                    {
                      value: "RADIUS",
                      title: "Radial Distance (Center + Radius)",
                      description:
                        "Detects any vessel passing within a specified circular radius around your home coordinates.",
                    },
                    {
                      value: "BBOX",
                      title: "Bounding Box (Latitude & Longitude Bounds)",
                      description:
                        "Restricts recording strictly to vessels within min/max latitude and longitude boundaries.",
                    },
                    {
                      value: "NONE",
                      title: "None (Unrestricted Tracking)",
                      description:
                        "Records transits for all received AIS vessels regardless of location.",
                    },
                  ]}
                />
              </div>

              {/* Radial Mode Settings */}
              {geofenceMode === "RADIUS" && (
                <div className="space-y-4 rounded-lg border border-border/70 bg-card p-4">
                  <div className="text-xs font-medium text-foreground">Radial Parameters</div>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="home-lat" className="text-xs">Home Latitude</Label>
                      <Input
                        id="home-lat"
                        type="number"
                        step="0.0001"
                        value={homeLat}
                        onChange={(e) => setHomeLat(e.target.value)}
                        className="font-mono text-xs"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="home-lon" className="text-xs">Home Longitude</Label>
                      <Input
                        id="home-lon"
                        type="number"
                        step="0.0001"
                        value={homeLon}
                        onChange={(e) => setHomeLon(e.target.value)}
                        className="font-mono text-xs"
                      />
                    </div>
                  </div>

                  <div className="space-y-2 pt-1">
                    <div className="flex justify-between items-center text-xs">
                      <Label htmlFor="radius-slider" className="text-xs">Detection Radius</Label>
                      <span className="font-mono font-medium text-sky-400">{radiusKm} km</span>
                    </div>
                    <Slider
                      id="radius-slider"
                      min={1}
                      max={60}
                      step={1}
                      value={[radiusKm]}
                      onValueChange={([val]) => setRadiusKm(val)}
                      className="pt-1"
                    />
                    <div className="flex justify-between text-[10px] text-muted-foreground font-mono">
                      <span>1 km</span>
                      <span>30 km</span>
                      <span>60 km</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Bounding Box Mode Settings */}
              {geofenceMode === "BBOX" && (
                <div className="space-y-3 rounded-lg border border-border/70 bg-card p-4">
                  <div className="text-xs font-medium text-foreground">Bounding Box Coordinates</div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 font-mono">
                    <div className="space-y-1.5">
                      <Label htmlFor="lat-min" className="text-xs font-sans">Min Latitude</Label>
                      <Input
                        id="lat-min"
                        type="number"
                        step="0.0001"
                        value={latMin}
                        onChange={(e) => setLatMin(e.target.value)}
                        className="font-mono text-xs"
                        placeholder="51.4000"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="lat-max" className="text-xs font-sans">Max Latitude</Label>
                      <Input
                        id="lat-max"
                        type="number"
                        step="0.0001"
                        value={latMax}
                        onChange={(e) => setLatMax(e.target.value)}
                        className="font-mono text-xs"
                        placeholder="51.6000"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="lon-min" className="text-xs font-sans">Min Longitude</Label>
                      <Input
                        id="lon-min"
                        type="number"
                        step="0.0001"
                        value={lonMin}
                        onChange={(e) => setLonMin(e.target.value)}
                        className="font-mono text-xs"
                        placeholder="-2.9000"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="lon-max" className="text-xs font-sans">Max Longitude</Label>
                      <Input
                        id="lon-max"
                        type="number"
                        step="0.0001"
                        value={lonMax}
                        onChange={(e) => setLonMax(e.target.value)}
                        className="font-mono text-xs"
                        placeholder="-2.7000"
                      />
                    </div>
                  </div>
                </div>
              )}
            </AccordionContent>
          </AccordionItem>

          {/* ================================================================
              SECTION 2: TRACKING & INACTIVITY THRESHOLDS
              ================================================================ */}
          <AccordionItem value="thresholds">
            <AccordionTrigger>
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-0.5 text-left">
                  <div className="flex items-center gap-2 text-sm sm:text-base font-semibold text-foreground">
                    <Timer className="h-4 w-4 text-emerald-400 shrink-0" />
                    <span>Tracking Thresholds</span>
                  </div>
                </div>
              </div>
            </AccordionTrigger>
            <AccordionContent className="space-y-6 px-3 sm:px-6 pt-2 pb-6 border-t border-border/40 bg-background/30">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-3 rounded-lg border border-border/70 bg-card p-4">
                  <div className="flex justify-between items-center text-xs">
                    <Label className="font-medium text-foreground">Inactivity Timeout</Label>
                    <span className="font-mono font-medium text-sky-400">{sessionTimeout} minutes</span>
                  </div>
                  <Slider
                    min={1}
                    max={60}
                    step={1}
                    value={[sessionTimeout]}
                    onValueChange={([val]) => setSessionTimeout(val)}
                  />
                  <div className="flex justify-between text-[10px] text-muted-foreground font-mono">
                    <span>1 min</span>
                    <span>30 min</span>
                    <span>60 min</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-relaxed pt-1">
                    A vessel session is completed and saved to history when no new AIS position is received for this duration.
                  </p>
                </div>

                <div className="space-y-3 rounded-lg border border-border/70 bg-card p-4">
                  <div className="flex justify-between items-center text-xs">
                    <Label className="font-medium text-foreground">Moored Speed Threshold</Label>
                    <span className="font-mono font-medium text-emerald-400">{mooredThreshold} kn</span>
                  </div>
                  <Slider
                    min={0.1}
                    max={2.0}
                    step={0.1}
                    value={[mooredThreshold]}
                    onValueChange={([val]) => setMooredThreshold(Math.round(val * 10) / 10)}
                  />
                  <div className="flex justify-between text-[10px] text-muted-foreground font-mono">
                    <span>0.1 kn</span>
                    <span>1.0 kn</span>
                    <span>2.0 kn</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-relaxed pt-1">
                    Vessels traveling below this speed accumulate low-speed time towards being classified as moored.
                  </p>
                </div>

                <div className="space-y-3 rounded-lg border border-border/70 bg-card p-4">
                  <div className="flex justify-between items-center text-xs">
                    <Label className="font-medium text-foreground">Mooring Classification Delay</Label>
                    <span className="font-mono font-medium text-amber-400">{mooredTimeThreshold} minutes</span>
                  </div>
                  <Slider
                    min={0}
                    max={60}
                    step={1}
                    value={[mooredTimeThreshold]}
                    onValueChange={([val]) => setMooredTimeThreshold(val)}
                  />
                  <div className="flex justify-between text-[10px] text-muted-foreground font-mono">
                    <span>0 min</span>
                    <span>30 min</span>
                    <span>60 min</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-relaxed pt-1">
                    Minimum time spent at low speed before a vessel is counted as moored (0 = immediate).
                  </p>
                </div>
              </div>
            </AccordionContent>
          </AccordionItem>

          {/* ================================================================
              SECTION 3: VESSEL FILTERS & WATCHLIST
              ================================================================ */}
          <AccordionItem value="filters">
            <AccordionTrigger>
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-0.5 text-left">
                  <div className="flex items-center gap-2 text-sm sm:text-base font-semibold text-foreground">
                    <Filter className="h-4 w-4 text-purple-400 shrink-0" />
                    <span>Filters &amp; Watchlist</span>
                  </div>
                </div>
                <Badge variant="outline" className="font-mono text-[11px] shrink-0 hidden sm:inline-flex">
                  {includeClassB ? "Class B Included" : "Class A Only"}
                </Badge>
              </div>
            </AccordionTrigger>
            <AccordionContent className="space-y-4 px-3 sm:px-6 pt-2 pb-6 border-t border-border/40 bg-background/30">
              {/* Google Photos-style Toggle Row */}
              <div className="flex items-center justify-between gap-4 p-4 rounded-lg border border-border/70 bg-card">
                <div className="space-y-0.5">
                  <Label htmlFor="class-b" className="text-sm font-medium text-foreground cursor-pointer">
                    Include Class B Vessels
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Track smaller pleasure craft, sailing yachts, and auxiliary boats in addition to commercial vessels
                  </p>
                </div>
                <Switch
                  id="class-b"
                  checked={includeClassB}
                  onCheckedChange={setIncludeClassB}
                />
              </div>

              {/* Watchlist Input */}
              <div className="space-y-2 p-4 rounded-lg border border-border/70 bg-card">
                <Label htmlFor="watchlist" className="text-sm font-medium text-foreground">
                  Priority MMSI Watchlist
                </Label>
                <Input
                  id="watchlist"
                  value={watchlist}
                  onChange={(e) => setWatchlist(e.target.value)}
                  placeholder="e.g. 235081100, 235092211, 235014455"
                  className="font-mono text-xs"
                />
                <p className="text-[11px] text-muted-foreground">
                  Comma-separated MMSI identifiers. Watchlist vessels receive highlight badges and priority notifications.
                </p>
              </div>

              {/* Blacklist Input */}
              <div className="space-y-2 p-4 rounded-lg border border-border/70 bg-card">
                <Label htmlFor="blacklist" className="text-sm font-medium text-foreground">
                  MMSI Blacklist (Excluded Vessels)
                </Label>
                <Input
                  id="blacklist"
                  value={blacklist}
                  onChange={(e) => setBlacklist(e.target.value)}
                  placeholder="e.g. 235999000, 235999111"
                  className="font-mono text-xs"
                />
                <p className="text-[11px] text-muted-foreground">
                  Comma-separated MMSI identifiers. Excludes recording and logging transits for any listed vessels.
                </p>
              </div>
            </AccordionContent>
          </AccordionItem>

          {/* ================================================================
              SECTION 4: DAILY WRAPPED SUMMARY DECK
              ================================================================ */}
          <AccordionItem value="wrapped">
            <AccordionTrigger>
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-0.5 text-left">
                  <div className="flex items-center gap-2 text-sm sm:text-base font-semibold text-foreground">
                    <Sparkles className="h-4 w-4 text-amber-400 shrink-0" />
                    <span>Daily Summary</span>
                  </div>
                </div>

              </div>
            </AccordionTrigger>
            <AccordionContent className="space-y-4 px-3 sm:px-6 pt-2 pb-6 border-t border-border/40 bg-background/30">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2 p-4 rounded-lg border border-border/70 bg-card">
                  <Label htmlFor="ship-count" className="text-sm font-medium text-foreground">
                    Featured Story Slides
                  </Label>
                  <Input
                    id="ship-count"
                    type="number"
                    min={1}
                    max={20}
                    value={dailyShipCount}
                    onChange={(e) => setDailyShipCount(parseInt(e.target.value) || 5)}
                    className="font-mono text-xs"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Total number of featured ship cards presented in the daily recap story.
                  </p>
                </div>

                <div className="space-y-2 p-4 rounded-lg border border-border/70 bg-card">
                  <Label htmlFor="largest-pool" className="text-sm font-medium text-foreground">
                    Largest Vessels Pool Size
                  </Label>
                  <Input
                    id="largest-pool"
                    type="number"
                    min={1}
                    max={30}
                    value={dailyLargestPool}
                    onChange={(e) => setDailyLargestPool(parseInt(e.target.value) || 7)}
                    className="font-mono text-xs"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Pool of the day's longest ships from which the story cards are selected.
                  </p>
                </div>
              </div>
            </AccordionContent>
          </AccordionItem>

          {/* ================================================================
              SECTION 5: FLEET SIMULATOR & TESTING
              ================================================================ */}
          <AccordionItem value="simulator">
            <AccordionTrigger>
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-0.5 text-left">
                  <div className="flex items-center gap-2 text-sm sm:text-base font-semibold text-foreground">
                    <Cpu className="h-4 w-4 text-sky-400 shrink-0" />
                    <span>Simulator</span>
                  </div>
                </div>
                <Badge
                  variant={enableDebug ? "cyan" : "outline"}
                  className="font-mono text-[11px] shrink-0"
                >
                  {enableDebug ? "ENABLED" : "DISABLED"}
                </Badge>
              </div>
            </AccordionTrigger>
            <AccordionContent className="space-y-5 px-3 sm:px-6 pt-2 pb-6 border-t border-border/40 bg-background/30">
              {!enableDebug ? (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
                  Debug simulator is disabled. Set <code className="font-mono text-amber-100">ENABLE_DEBUG=true</code> in your environment file to enable vessel injectors and simulation controls.
                </div>
              ) : (
                <>
                  <div className="space-y-2">
                    <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      Vessel Spawners (Inside Geofence)
                    </span>
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      <Button
                        variant="cyan"
                        size="sm"
                        disabled={actionBusy}
                        onClick={() => runDebugAction("spawn", { preset: "random", count: 1 })}
                        className="gap-1.5 text-xs h-9"
                      >
                        <PlusCircle className="h-3.5 w-3.5" />
                        <span>Spawn Random Ship</span>
                      </Button>

                      <Button
                        variant="outline"
                        size="sm"
                        disabled={actionBusy}
                        onClick={() => runDebugAction("spawn", { preset: "fast", count: 1 })}
                        className="gap-1.5 text-xs h-9"
                      >
                        <span>⚡ Spawn HSC (35+ kn)</span>
                      </Button>

                      <Button
                        variant="outline"
                        size="sm"
                        disabled={actionBusy}
                        onClick={() => runDebugAction("spawn", { preset: "moored", count: 1 })}
                        className="gap-1.5 text-xs h-9"
                      >
                        <span>⚓ Spawn Moored Ship</span>
                      </Button>

                      <Button
                        variant="emerald"
                        size="sm"
                        disabled={actionBusy}
                        onClick={() => runDebugAction("spawn", { preset: "burst", count: 3 })}
                        className="gap-1.5 text-xs h-9"
                      >
                        <span>🌊 Spawn 3 Vessels</span>
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-2 border-t border-border/60 pt-4">
                    <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      Time &amp; Session Controls
                    </span>
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={actionBusy}
                        onClick={() => runDebugAction("fast_forward", { minutes: 5 })}
                        className="gap-1.5 text-xs h-9"
                      >
                        <FastForward className="h-3.5 w-3.5 text-sky-400" />
                        <span>Fast-Forward +5m</span>
                      </Button>

                      <Button
                        variant="outline"
                        size="sm"
                        disabled={actionBusy}
                        onClick={() => runDebugAction("fast_forward", { minutes: 15 })}
                        className="gap-1.5 text-xs h-9"
                      >
                        <FastForward className="h-3.5 w-3.5 text-sky-400" />
                        <span>Fast-Forward +15m</span>
                      </Button>

                      <Button
                        variant="outline"
                        size="sm"
                        disabled={actionBusy}
                        onClick={() => runDebugAction("flush_active")}
                        className="gap-1.5 text-xs h-9"
                      >
                        <RotateCcw className="h-3.5 w-3.5 text-emerald-400" />
                        <span>Flush to Database</span>
                      </Button>

                      <Button
                        variant="outline"
                        size="sm"
                        disabled={actionBusy}
                        onClick={() => runDebugAction("seed_history")}
                        className="gap-1.5 text-xs h-9"
                      >
                        <span>📚 Seed 25 Past Transits</span>
                      </Button>
                    </div>
                  </div>

                  {/* Simulator & Photo Tools */}
                  <div className="space-y-2 border-t border-border/60 pt-4">
                    <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      Data &amp; Imagery Tools
                    </span>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={actionBusy}
                        onClick={handleBackfillPhotos}
                        className="gap-1.5 text-xs h-9"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 text-emerald-400 ${actionBusy ? "animate-spin" : ""}`} />
                        <span>Backfill Photos</span>
                      </Button>
                    </div>
                  </div>

                  <div className="border-t border-border/60 pt-4">
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          variant="destructive"
                          disabled={actionBusy}
                          className="gap-1.5 text-xs"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Factory Reset: Purge DB &amp; Sessions</span>
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle className="flex items-center gap-2 text-rose-400">
                            <AlertTriangle className="h-5 w-5" />
                            Purge All Shipsy Data?
                          </AlertDialogTitle>
                          <AlertDialogDescription>
                            This will wipe all active in-memory sessions, clear all historical SQLite transit records,
                            and reset all leaderboards. This cannot be undone.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={() => runDebugAction("purge")}
                            className="bg-destructive hover:bg-destructive/90"
                          >
                            Yes, Purge Everything
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </>
              )}
            </AccordionContent>
          </AccordionItem>

          {/* ================================================================
              SECTION 6: SYSTEM
              ================================================================ */}
          <AccordionItem value="system">
            <AccordionTrigger>
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-0.5 text-left">
                  <div className="flex items-center gap-2 text-sm sm:text-base font-semibold text-foreground">
                    <Info className="h-4 w-4 text-amber-400 shrink-0" />
                    <span>System</span>
                  </div>
                </div>
                <Badge variant="outline" className="font-mono text-[11px] shrink-0">
                  {timezone === "Europe/London" ? "London (GMT)" : timezone.split("/").pop()} • Shipsy v{settingsData?.system?.version || "1.0.5"}
                </Badge>
              </div>
            </AccordionTrigger>
            <AccordionContent className="space-y-5 px-3 sm:px-6 pt-2 pb-6 border-t border-border/40 bg-background/30">
              {/* System Diagnostics & Database Metrics Grid */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  <Database className="h-3.5 w-3.5 text-sky-400" />
                  <span>Runtime &amp; Database Diagnostics</span>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 rounded-lg border border-border/70 bg-card p-4 font-mono text-xs">
                  <div>
                    <div className="text-[10px] uppercase text-muted-foreground">Version</div>
                    <div className="text-sm sm:text-base font-bold text-foreground mt-0.5">
                      v{settingsData?.system?.version || "1.0.5"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-muted-foreground">Ingest Mode</div>
                    <div className="text-sm sm:text-base font-bold text-sky-400 mt-0.5">
                      {settingsData?.config?.ingest_mode || "AUTO"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-muted-foreground">Database Size</div>
                    <div className="text-sm sm:text-base font-bold text-emerald-400 mt-0.5">
                      {dbStats?.total_size_human || "0 B"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-muted-foreground">Transit Records</div>
                    <div className="text-sm sm:text-base font-bold text-foreground mt-0.5">
                      {dbStats?.total_records !== undefined
                        ? dbStats.total_records.toLocaleString()
                        : "0"}
                    </div>
                  </div>
                </div>
              </div>

              {/* Photo Library Information & Storage Grid */}
              <div className="space-y-3 border-t border-border/60 pt-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    <Camera className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Photo Library &amp; Cache</span>
                  </div>
                  <span className="text-[11px] font-mono text-emerald-400">
                    {photoStats?.total_images || 0} images stored
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 rounded-lg border border-border/70 bg-card p-4 font-mono text-xs">
                  <div>
                    <div className="text-[10px] uppercase text-muted-foreground">Cached Images</div>
                    <div className="text-sm sm:text-base font-bold text-foreground mt-0.5">
                      {photoStats?.total_images || 0}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-muted-foreground">Unique Vessels</div>
                    <div className="text-sm sm:text-base font-bold text-sky-400 mt-0.5">
                      {photoStats?.vessels_with_photos || 0}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-muted-foreground">Blacklisted Photos</div>
                    <div className="text-sm sm:text-base font-bold text-amber-400 mt-0.5">
                      {photoStats?.blacklisted_count || 0}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-muted-foreground">Photo Storage</div>
                    <div className="text-sm sm:text-base font-bold text-emerald-400 mt-0.5">
                      {photoStats?.total_size_human || "0 B"}
                    </div>
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <div className="text-[10px] uppercase text-muted-foreground">Directory</div>
                    <div className="truncate text-xs text-muted-foreground mt-1" title={photoStats?.photos_dir}>
                      {photoStats?.photos_dir || "/data/photos"}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-card/60 px-3.5 py-2.5">
                  <div className="text-xs text-muted-foreground">
                    Blacklisted ship photos are excluded when searching for replacement images. Clear the blacklist if a photo was flagged in error.
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={actionBusy || (photoStats?.blacklisted_count || 0) === 0}
                    onClick={handleClearPhotoBlacklist}
                    className="gap-1.5 text-xs h-8 shrink-0"
                  >
                    <RotateCcw className="h-3.5 w-3.5 text-amber-400" />
                    <span>
                      Clear Blacklist ({photoStats?.blacklisted_count || 0})
                    </span>
                  </Button>
                </div>
              </div>

              {/* System Timezone Configuration */}
              <div className="space-y-2 border-t border-border/60 pt-4">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  <Clock className="h-3.5 w-3.5 text-amber-400" />
                  <span>Timezone</span>
                </div>
                <div className="rounded-lg border border-border/70 bg-card p-4 space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <Label htmlFor="system-timezone" className="text-sm font-medium text-foreground">
                        Display Timezone
                      </Label>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Defaults to GMT London time. Used across all timestamps, transits, and daily recaps.
                      </p>
                    </div>
                    <Select value={timezone} onValueChange={setTimezone}>
                      <SelectTrigger id="system-timezone" className="w-full sm:w-72 font-mono text-xs">
                        <SelectValue placeholder="Select Timezone" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Europe/London">Europe/London (GMT / BST) • Default</SelectItem>
                        <SelectItem value="Europe/Dublin">Europe/Dublin</SelectItem>
                        <SelectItem value="Europe/Paris">Europe/Paris (CET)</SelectItem>
                        <SelectItem value="Europe/Amsterdam">Europe/Amsterdam</SelectItem>
                        <SelectItem value="Europe/Brussels">Europe/Brussels</SelectItem>
                        <SelectItem value="Europe/Berlin">Europe/Berlin</SelectItem>
                        <SelectItem value="Europe/Rome">Europe/Rome</SelectItem>
                        <SelectItem value="Europe/Madrid">Europe/Madrid</SelectItem>
                        <SelectItem value="Europe/Oslo">Europe/Oslo</SelectItem>
                        <SelectItem value="Europe/Stockholm">Europe/Stockholm</SelectItem>
                        <SelectItem value="Europe/Helsinki">Europe/Helsinki</SelectItem>
                        <SelectItem value="Europe/Athens">Europe/Athens (EET)</SelectItem>
                        <SelectItem value="America/New_York">America/New_York (Eastern)</SelectItem>
                        <SelectItem value="America/Chicago">America/Chicago (Central)</SelectItem>
                        <SelectItem value="America/Denver">America/Denver (Mountain)</SelectItem>
                        <SelectItem value="America/Los_Angeles">America/Los_Angeles (Pacific)</SelectItem>
                        <SelectItem value="Asia/Dubai">Asia/Dubai (GST)</SelectItem>
                        <SelectItem value="Asia/Singapore">Asia/Singapore (SGT)</SelectItem>
                        <SelectItem value="Asia/Tokyo">Asia/Tokyo (JST)</SelectItem>
                        <SelectItem value="Australia/Sydney">Australia/Sydney (AEST)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>

              {/* Actions & Process Control */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-4">
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={actionBusy || (photoStats?.total_images || 0) === 0}
                      className="gap-1.5 text-xs h-9 text-rose-400 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Purge Photo Library</span>
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle className="flex items-center gap-2 text-rose-400">
                        <AlertTriangle className="h-5 w-5" />
                        Purge All Cached Photos?
                      </AlertDialogTitle>
                      <AlertDialogDescription>
                        This will permanently delete all {photoStats?.total_images || 0} cached vessel images
                        from disk ({photoStats?.total_size_human}). Images will be automatically re-fetched
                        or generated as new vessels appear.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={handlePurgePhotos}
                        className="bg-destructive hover:bg-destructive/90"
                      >
                        Yes, Purge Photos
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>

                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      variant="destructive"
                      size="sm"
                      disabled={restarting}
                      className="gap-1.5 text-xs h-9"
                    >
                      <RotateCcw className={`h-3.5 w-3.5 ${restarting ? "animate-spin" : ""}`} />
                      <span>{restarting ? "Restarting..." : "Restart Shipsy Server"}</span>
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle className="flex items-center gap-2 text-rose-400">
                        <AlertTriangle className="h-5 w-5" />
                        Restart Shipsy Server?
                      </AlertDialogTitle>
                      <AlertDialogDescription>
                        Active vessel sessions will be gracefully flushed to SQLite before the server process restarts.
                        The dashboard will automatically reconnect once Uvicorn is back online.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={handleRestart}
                        className="bg-destructive hover:bg-destructive/90"
                      >
                        Restart Server
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </div>

      {/* Floating / Bottom Save Bar */}
      <div className="flex items-center justify-between p-4 rounded-xl border border-border/80 bg-card/80 backdrop-blur-sm shadow-sm">
        <div className="text-xs text-muted-foreground">
          Changes take effect immediately upon saving and apply live without restarting the stream.
        </div>
        <Button
          variant="cyan"
          size="sm"
          onClick={handleSaveSettings}
          disabled={saving}
          className="gap-1.5 shadow-sm shrink-0"
        >
          <Save className="h-4 w-4" />
          <span>{saving ? "Saving..." : "Save Settings"}</span>
        </Button>
      </div>
    </div>
  );
};
