import React, { useState, useEffect } from "react";
import { toast } from "sonner";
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
} from "lucide-react";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "@/components/ui/tabs";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
  const [includeClassB, setIncludeClassB] = useState(true);
  const [watchlist, setWatchlist] = useState("");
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
    if (cfg.include_class_b !== undefined) setIncludeClassB(cfg.include_class_b);
    if (cfg.vessel_watchlist !== undefined) setWatchlist(cfg.vessel_watchlist || "");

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
        include_class_b: includeClassB,
        vessel_watchlist: watchlist,
        daily_report_ship_count: dailyShipCount,
        daily_report_largest_pool: dailyLargestPool,
      };

      if (geofenceMode === "BBOX") {
        payload.lat_min = latMin ? parseFloat(latMin) : null;
        payload.lat_max = latMax ? parseFloat(latMax) : null;
        payload.lon_min = lonMin ? parseFloat(lonMin) : null;
        payload.lon_max = lonMax ? parseFloat(lonMax) : null;
      }

      const res = await fetch("/api/settings", {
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
      const res = await fetch("/api/debug/action", {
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
      const res = await fetch("/api/photos/backfill", { method: "POST" });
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
      const res = await fetch("/api/photos/purge", { method: "POST" });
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

  // Restart server
  const handleRestart = async () => {
    setRestarting(true);
    try {
      await fetch("/api/system/restart", { method: "POST" });
      toast.info("Shipsy server is restarting. Automatically reconnecting...");
    } catch {
      toast.info("Restart command sent. Waiting for Shipsy to reconnect...");
    }

    // Wait 2 seconds before beginning health polling to allow old process to exit and restart
    await new Promise((resolve) => setTimeout(resolve, 2000));

    let attempts = 0;
    const maxAttempts = 30;
    const interval = setInterval(async () => {
      attempts++;
      try {
        const res = await fetch("/api/health", { cache: "no-store" });
        if (res.ok) {
          clearInterval(interval);
          toast.success("Shipsy is back online! Refreshing dashboard...");
          setTimeout(() => {
            window.location.reload();
          }, 800);
        }
      } catch {
        // Keep waiting for server to come back up
      }

      if (attempts >= maxAttempts) {
        clearInterval(interval);
        setRestarting(false);
        toast.error("Restart taking longer than expected. Please refresh page manually.");
      }
    }, 1000);
  };

  const photoStats = settingsData?.photo_library;
  const enableDebug = Boolean(settingsData?.config?.enable_debug);

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/80 pb-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-foreground flex items-center gap-2">
            <Sliders className="h-5 w-5 text-sky-400" />
            Shipsy System Settings &amp; Tools
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Configure maritime geofencing parameters, vessel photos, and simulator controls
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={onNavigateDashboard}>
            ← Back to Dashboard
          </Button>
          <Button
            variant="cyan"
            size="sm"
            onClick={handleSaveSettings}
            disabled={saving}
            className="gap-1.5"
          >
            <Save className="h-4 w-4" />
            <span>{saving ? "Saving..." : "Save Settings"}</span>
          </Button>
        </div>
      </div>

      {/* Tabs Navigation */}
      <Tabs defaultValue="geofence" className="w-full">
        <TabsList className="grid w-full grid-cols-2 md:grid-cols-4 h-auto p-1 bg-card border border-border">
          <TabsTrigger value="geofence" className="gap-2 py-2 text-xs">
            <MapPin className="h-3.5 w-3.5 text-sky-400" />
            <span>Geofence &amp; Filters</span>
          </TabsTrigger>
          <TabsTrigger value="photos" className="gap-2 py-2 text-xs">
            <Camera className="h-3.5 w-3.5 text-emerald-400" />
            <span>Photo Library</span>
          </TabsTrigger>
          <TabsTrigger value="simulator" className="gap-2 py-2 text-xs">
            <Cpu className="h-3.5 w-3.5 text-purple-400" />
            <span>Debug Simulator</span>
          </TabsTrigger>
          <TabsTrigger value="system" className="gap-2 py-2 text-xs">
            <Info className="h-3.5 w-3.5 text-amber-400" />
            <span>System &amp; Restart</span>
          </TabsTrigger>
        </TabsList>

        {/* ------------------------------------------------------------------
            TAB 1: GEOFENCE & FILTERS
            ------------------------------------------------------------------ */}
        <TabsContent value="geofence" className="space-y-4 pt-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center justify-between">
                <span>Geofencing Perimeter</span>
                <Badge variant="cyan" className="font-mono text-xs">
                  Active Mode: {geofenceMode}
                </Badge>
              </CardTitle>
              <CardDescription>
                Define the spatial detection boundary for vessel transit recording
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              {/* Geofence Mode */}
              <div className="space-y-1.5">
                <Label htmlFor="geofence-mode">Geofence Mode</Label>
                <Select value={geofenceMode} onValueChange={setGeofenceMode}>
                  <SelectTrigger id="geofence-mode" className="w-full sm:w-72">
                    <SelectValue placeholder="Select Mode" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="RADIUS">Radial Distance (Center + Radius)</SelectItem>
                    <SelectItem value="BBOX">Bounding Box (Lat/Lon Bounds)</SelectItem>
                    <SelectItem value="NONE">None (Track All Ingested Vessels)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Radius Mode Settings */}
              {geofenceMode === "RADIUS" && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 rounded-lg border border-border/80 bg-background/50 p-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="home-lat">Home Latitude</Label>
                    <Input
                      id="home-lat"
                      type="number"
                      step="0.0001"
                      value={homeLat}
                      onChange={(e) => setHomeLat(e.target.value)}
                      className="font-mono"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="home-lon">Home Longitude</Label>
                    <Input
                      id="home-lon"
                      type="number"
                      step="0.0001"
                      value={homeLon}
                      onChange={(e) => setHomeLon(e.target.value)}
                      className="font-mono"
                    />
                  </div>
                  <div className="space-y-2">
                    <div className="flex justify-between items-center text-xs">
                      <Label htmlFor="radius-slider">Radius ({radiusKm} km)</Label>
                    </div>
                    <Slider
                      id="radius-slider"
                      min={1}
                      max={60}
                      step={1}
                      value={[radiusKm]}
                      onValueChange={([val]) => setRadiusKm(val)}
                      className="pt-2"
                    />
                  </div>
                </div>
              )}

              {/* Bounding Box Mode Settings */}
              {geofenceMode === "BBOX" && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 rounded-lg border border-border/80 bg-background/50 p-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="lat-min">Min Latitude</Label>
                    <Input
                      id="lat-min"
                      type="number"
                      step="0.0001"
                      value={latMin}
                      onChange={(e) => setLatMin(e.target.value)}
                      className="font-mono text-xs"
                      placeholder="e.g. 51.4000"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="lat-max">Max Latitude</Label>
                    <Input
                      id="lat-max"
                      type="number"
                      step="0.0001"
                      value={latMax}
                      onChange={(e) => setLatMax(e.target.value)}
                      className="font-mono text-xs"
                      placeholder="e.g. 51.6000"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="lon-min">Min Longitude</Label>
                    <Input
                      id="lon-min"
                      type="number"
                      step="0.0001"
                      value={lonMin}
                      onChange={(e) => setLonMin(e.target.value)}
                      className="font-mono text-xs"
                      placeholder="e.g. -2.9000"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="lon-max">Max Longitude</Label>
                    <Input
                      id="lon-max"
                      type="number"
                      step="0.0001"
                      value={lonMax}
                      onChange={(e) => setLonMax(e.target.value)}
                      className="font-mono text-xs"
                      placeholder="e.g. -2.7000"
                    />
                  </div>
                </div>
              )}

              {/* Session Thresholds */}
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 pt-2">
                <div className="space-y-2.5">
                  <div className="flex justify-between items-center text-xs">
                    <Label>Inactivity Timeout: {sessionTimeout} minutes</Label>
                    <span className="text-muted-foreground font-mono">1 – 60 min</span>
                  </div>
                  <Slider
                    min={1}
                    max={60}
                    step={1}
                    value={[sessionTimeout]}
                    onValueChange={([val]) => setSessionTimeout(val)}
                  />
                  <p className="text-[11px] text-muted-foreground">
                    A vessel is considered to have completed its transit after this period of silence.
                  </p>
                </div>

                <div className="space-y-2.5">
                  <div className="flex justify-between items-center text-xs">
                    <Label>Moored Speed Threshold: {mooredThreshold} kn</Label>
                    <span className="text-muted-foreground font-mono">0.1 – 2.0 kn</span>
                  </div>
                  <Slider
                    min={0.1}
                    max={2.0}
                    step={0.1}
                    value={[mooredThreshold]}
                    onValueChange={([val]) => setMooredThreshold(Math.round(val * 10) / 10)}
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Vessels moving slower than this speed will accumulate moored time.
                  </p>
                </div>
              </div>

              {/* Toggles and Watchlist */}
              <div className="flex flex-col gap-4 border-t border-border/80 pt-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center space-x-2">
                  <Switch
                    id="class-b"
                    checked={includeClassB}
                    onCheckedChange={setIncludeClassB}
                  />
                  <Label htmlFor="class-b" className="cursor-pointer">
                    Include Class B Vessels (Pleasure &amp; Small Craft)
                  </Label>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <Label htmlFor="watchlist" className="whitespace-nowrap text-xs">
                    Watchlist MMSIs:
                  </Label>
                  <Input
                    id="watchlist"
                    value={watchlist}
                    onChange={(e) => setWatchlist(e.target.value)}
                    placeholder="e.g. 235081100, 235092211"
                    className="w-full sm:w-60 font-mono text-xs"
                  />
                </div>
              </div>

              {/* Daily Ship Report Settings */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 border-t border-border/80 pt-4">
                <div className="space-y-1.5">
                  <Label htmlFor="ship-count">Daily Report Story Slides</Label>
                  <Input
                    id="ship-count"
                    type="number"
                    min={1}
                    max={20}
                    value={dailyShipCount}
                    onChange={(e) => setDailyShipCount(parseInt(e.target.value) || 5)}
                    className="font-mono"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Number of featured vessels in the 24-hour Spotify Wrapped-style deck.
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="largest-pool">Largest Vessels Pool</Label>
                  <Input
                    id="largest-pool"
                    type="number"
                    min={1}
                    max={30}
                    value={dailyLargestPool}
                    onChange={(e) => setDailyLargestPool(parseInt(e.target.value) || 7)}
                    className="font-mono"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Pool size of the day's largest ships from which the story slides are picked.
                  </p>
                </div>
              </div>
            </CardContent>
            <CardFooter className="justify-end border-t border-border/60 py-3">
              <Button
                variant="cyan"
                size="sm"
                onClick={handleSaveSettings}
                disabled={saving}
                className="gap-1.5"
              >
                <Save className="h-4 w-4" />
                <span>{saving ? "Saving..." : "Save & Apply Live"}</span>
              </Button>
            </CardFooter>
          </Card>
        </TabsContent>

        {/* ------------------------------------------------------------------
            TAB 2: PHOTO LIBRARY
            ------------------------------------------------------------------ */}
        <TabsContent value="photos" className="space-y-4 pt-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center justify-between">
                <span>Vessel Photo Library</span>
                <Badge variant="emerald" className="font-mono text-xs">
                  {photoStats?.total_images || 0} images cached
                </Badge>
              </CardTitle>
              <CardDescription>
                Shipsy stores a verified photo per vessel locally on disk for zero-latency presentation.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 rounded-lg border border-border/80 bg-background/50 p-4 font-mono text-xs">
                <div>
                  <div className="text-[10px] uppercase text-muted-foreground">
                    Cached Images
                  </div>
                  <div className="text-lg font-bold text-foreground">
                    {photoStats?.total_images || 0}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-muted-foreground">
                    Unique Vessels
                  </div>
                  <div className="text-lg font-bold text-sky-400">
                    {photoStats?.vessels_with_photos || 0}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-muted-foreground">
                    Disk Storage
                  </div>
                  <div className="text-lg font-bold text-emerald-400">
                    {photoStats?.total_size_human || "0 B"}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-muted-foreground">
                    Directory
                  </div>
                  <div className="truncate text-xs text-muted-foreground" title={photoStats?.photos_dir}>
                    {photoStats?.photos_dir || "/data/photos"}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Button
                  variant="outline"
                  onClick={handleBackfillPhotos}
                  disabled={actionBusy}
                  className="gap-1.5 text-xs"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${actionBusy ? "animate-spin" : ""}`} />
                  <span>Backfill 3 Photos for All Recent Ships</span>
                </Button>

                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      variant="destructive"
                      disabled={actionBusy || (photoStats?.total_images || 0) === 0}
                      className="gap-1.5 text-xs"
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
                        from disk ({photoStats?.total_size_human}). Photos will be automatically re-fetched
                        or re-generated as new vessels appear.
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
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ------------------------------------------------------------------
            TAB 3: DEBUG SIMULATOR
            ------------------------------------------------------------------ */}
        <TabsContent value="simulator" className="space-y-4 pt-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center justify-between">
                <span>AIS Fleet Simulator &amp; Test Suite</span>
                <Badge
                  variant={enableDebug ? "cyan" : "outline"}
                  className="font-mono text-xs"
                >
                  {enableDebug ? "ENABLED" : "DISABLED (ENABLE_DEBUG=false)"}
                </Badge>
              </CardTitle>
              <CardDescription>
                Simulate realistic vessel traffic, inject AIS messages, fast-forward dwell times, and test all dashboard states.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              {!enableDebug ? (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
                  Debug simulator is disabled. Set <code>ENABLE_DEBUG=true</code> in your <code>.env</code> file to enable vessel injectors and simulation controls.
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

                  <div className="space-y-2 border-t border-border/80 pt-4">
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

                  <div className="border-t border-border/80 pt-4">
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
            </CardContent>
          </Card>
        </TabsContent>

        {/* ------------------------------------------------------------------
            TAB 4: SYSTEM INFO & RESTART
            ------------------------------------------------------------------ */}
        <TabsContent value="system" className="space-y-4 pt-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center justify-between">
                <span>System Runtime &amp; Server Control</span>
                <Badge variant="outline" className="font-mono text-xs">
                  Shipsy v{settingsData?.system?.version || "1.0.3"}
                </Badge>
              </CardTitle>
              <CardDescription>
                Detailed engine metrics, active ingestion stream configuration, and server process control.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 rounded-lg border border-border/80 bg-background/50 p-4 font-mono text-xs">
                <div>
                  <span className="text-muted-foreground">Version: </span>
                  <span className="font-semibold text-foreground">
                    Shipsy v{settingsData?.system?.version || "1.0.3"}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">Ingest Mode: </span>
                  <span className="font-semibold text-sky-400">
                    {settingsData?.config?.ingest_mode || "AUTO"}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">Geofence Label: </span>
                  <span className="font-semibold text-foreground">
                    {settingsData?.system?.geofence?.label || "Radial Geofence"}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground">Debug Simulator: </span>
                  <span className="font-semibold text-foreground">
                    {settingsData?.config?.enable_debug ? "Enabled" : "Disabled"}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-3 pt-2">
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      variant="destructive"
                      disabled={restarting}
                      className="gap-1.5 text-xs"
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
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
};
