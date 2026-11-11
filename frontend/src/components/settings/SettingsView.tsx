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
  Waves,
  Zap,
  Search,
  Crosshair,
  ChevronDown,
  ChevronUp,
  Loader2,
  X,
  Navigation,
  GitMerge,
  CheckCircle2,
  LayoutDashboard,
  Compass,
} from "lucide-react";
import { ReleaseNotesDialog } from "./ReleaseNotesDialog";
import { DashboardLayoutSettings } from "./DashboardLayoutSettings";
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
import type { GeocodeResult, SettingsResponse, TideStationCandidate } from "@/types/shipsy";

interface SettingsViewProps {
  settingsData: SettingsResponse | null;
  onRefresh: () => void;
  onNavigateDashboard: () => void;
  onLaunchSimulatedWrapped?: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settingsData,
  onRefresh,
  onNavigateDashboard,
  onLaunchSimulatedWrapped,
}) => {
  // Accordion state: All closed by default
  const [openSections, setOpenSections] = useState<string[]>([]);

  // Form State
  const [geofenceMode, setGeofenceMode] = useState("RADIUS");
  const [homeAddress, setHomeAddress] = useState("");
  const [homeLat, setHomeLat] = useState("51.0500");
  const [homeLon, setHomeLon] = useState("1.5000");
  const [addressSearchInput, setAddressSearchInput] = useState("");
  const [searchingAddress, setSearchingAddress] = useState(false);
  const [detectingLocation, setDetectingLocation] = useState(false);
  const [geocodeCandidates, setGeocodeCandidates] = useState<GeocodeResult[]>([]);
  const [showManualCoords, setShowManualCoords] = useState(false);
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
  const [dailyAwardsEnabled, setDailyAwardsEnabled] = useState(true);
  const [wrappedEnabled, setWrappedEnabled] = useState(true);
  const [wrappedStartMonth, setWrappedStartMonth] = useState(12);
  const [wrappedStartDay, setWrappedStartDay] = useState(20);
  const [wrappedDurationDays, setWrappedDurationDays] = useState(14);
  const [relativeHeadingEnabled, setRelativeHeadingEnabled] = useState(false);
  const [relativeHeadingPrioritised, setRelativeHeadingPrioritised] = useState(false);
  const [observerFacingBearing, setObserverFacingBearing] = useState(180);

  // Tide Configuration State
  const [tidesEnabled, setTidesEnabled] = useState(true);
  const [tideProvider, setTideProvider] = useState("AUTO");
  const [tideStationId, setTideStationId] = useState("");
  const [tideStationName, setTideStationName] = useState("");
  const [tideTimeOffsetMin, setTideTimeOffsetMin] = useState(0);
  const [tideDatum, setTideDatum] = useState("CHART_DATUM");
  const [tideUnit, setTideUnit] = useState("METRES");
  const [ukhoApiKey, setUkhoApiKey] = useState("");
  const [worldtidesApiKey, setWorldtidesApiKey] = useState("");

  const [stationCandidates, setStationCandidates] = useState<TideStationCandidate[]>([]);
  const [loadingStations, setLoadingStations] = useState(false);
  const [autoCalculatingOffset, setAutoCalculatingOffset] = useState(false);

  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [releaseNotesOpen, setReleaseNotesOpen] = useState(false);

  // Transit Deduplication & Culling State
  const [cullScanning, setCullScanning] = useState(false);
  const [cullExecuting, setCullExecuting] = useState(false);
  const [cullResult, setCullResult] = useState<{
    duplicates_found: number;
    merged_transits: number;
    total_records_before: number;
    total_records_after: number;
    details: Array<{
      mmsi: number;
      vessel_name: string;
      kept_id: number;
      culled_id: number;
      gap_seconds: number;
      original_starts: string[];
      merged_duration_seconds: number;
    }>;
    dry_run: boolean;
  } | null>(null);

  // Sync state with incoming server configuration
  useEffect(() => {
    if (!settingsData) return;
    const cfg = settingsData.config;
    const ui = settingsData.ui_settings;

    if (cfg.geofence_mode) setGeofenceMode(cfg.geofence_mode);
    if (cfg.home_address !== undefined) {
      setHomeAddress(cfg.home_address || "");
      setAddressSearchInput(cfg.home_address || "");
    }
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

    if (cfg.tides_enabled !== undefined) setTidesEnabled(cfg.tides_enabled);
    if (cfg.tide_provider) setTideProvider(cfg.tide_provider);
    if (cfg.tide_station_id !== undefined) setTideStationId(cfg.tide_station_id || "");
    if (cfg.tide_station_name !== undefined) setTideStationName(cfg.tide_station_name || "");
    if (cfg.tide_time_offset_min !== undefined) setTideTimeOffsetMin(cfg.tide_time_offset_min);
    if (cfg.tide_datum) setTideDatum(cfg.tide_datum);
    if (cfg.tide_unit) setTideUnit(cfg.tide_unit);
    if (cfg.ukho_api_key !== undefined) setUkhoApiKey(cfg.ukho_api_key || "");
    if (cfg.worldtides_api_key !== undefined) setWorldtidesApiKey(cfg.worldtides_api_key || "");

    if (ui.daily_report_ship_count !== undefined)
      setDailyShipCount(ui.daily_report_ship_count);
    if (ui.daily_report_largest_pool !== undefined)
      setDailyLargestPool(ui.daily_report_largest_pool);
    if (ui.daily_report_awards_enabled !== undefined)
      setDailyAwardsEnabled(Boolean(ui.daily_report_awards_enabled));
    if (ui.wrapped_enabled !== undefined)
      setWrappedEnabled(Boolean(ui.wrapped_enabled));
    if (ui.wrapped_start_month !== undefined)
      setWrappedStartMonth(Number(ui.wrapped_start_month) || 12);
    if (ui.wrapped_start_day !== undefined)
      setWrappedStartDay(Number(ui.wrapped_start_day) || 20);
    if (ui.wrapped_duration_days !== undefined)
      setWrappedDurationDays(Number(ui.wrapped_duration_days) || 14);
    if (ui.relative_heading_enabled !== undefined)
      setRelativeHeadingEnabled(Boolean(ui.relative_heading_enabled));
    if (ui.relative_heading_prioritised !== undefined)
      setRelativeHeadingPrioritised(Boolean(ui.relative_heading_prioritised));
    if (ui.observer_facing_bearing !== undefined)
      setObserverFacingBearing(Number(ui.observer_facing_bearing) || 180);
  }, [settingsData]);

  // Dynamically load candidate tide stations near the current coordinate center
  useEffect(() => {
    let active = true;
    const fetchStations = async () => {
      setLoadingStations(true);
      try {
        const lat = parseFloat(homeLat) || 51.05;
        const lon = parseFloat(homeLon) || 1.5;
        const res = await fetch(
          apiUrl(`/api/tides/stations?lat=${lat}&lon=${lon}&provider=${tideProvider}`)
        );
        if (res.ok) {
          const data = await res.json();
          if (active && Array.isArray(data.stations)) {
            setStationCandidates(data.stations);
          }
        }
      } catch {
        // gracefully ignore network errors
      } finally {
        if (active) setLoadingStations(false);
      }
    };

    fetchStations();
    return () => {
      active = false;
    };
  }, [homeLat, homeLon, tideProvider]);

  // Geocode address search handler
  const handleSearchAddress = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const query = addressSearchInput.trim();
    if (query.length < 2) {
      toast.info("Please enter at least 2 characters to search for a location.");
      return;
    }
    setSearchingAddress(true);
    setGeocodeCandidates([]);
    try {
      const res = await fetch(apiUrl(`/api/geofence/lookup?q=${encodeURIComponent(query)}`));
      if (!res.ok) throw new Error("Search service returned an error");
      const data = await res.json();
      const results: GeocodeResult[] = data.results || [];
      if (results.length === 0) {
        toast.info(`No matching locations found for "${query}". Try adding a region, town, or postcode.`);
      } else {
        setGeocodeCandidates(results);
      }
    } catch {
      toast.error("Failed to lookup location address. Please verify network connectivity.");
    } finally {
      setSearchingAddress(false);
    }
  };

  // Select candidate from address search results
  const handleSelectCandidate = (item: GeocodeResult) => {
    setHomeLat(item.lat.toFixed(6));
    setHomeLon(item.lon.toFixed(6));
    const label = item.name || item.display_name.split(",")[0];
    setHomeAddress(item.display_name);
    setAddressSearchInput(item.display_name);
    setGeocodeCandidates([]);
    toast.success(`Home coordinates set to ${label} (${item.lat.toFixed(4)}, ${item.lon.toFixed(4)})`);
  };

  // Browser Geolocation API ("Detect My Location")
  const handleDetectLocation = () => {
    if (!navigator.geolocation) {
      toast.error("Geolocation is not supported by your current browser.");
      return;
    }
    setDetectingLocation(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        setHomeLat(lat.toFixed(6));
        setHomeLon(lon.toFixed(6));
        const detectedLabel = "Current Device Location";
        setHomeAddress(detectedLabel);
        setAddressSearchInput(detectedLabel);
        setDetectingLocation(false);
        setGeocodeCandidates([]);
        toast.success(`Home set to current GPS coordinates (${lat.toFixed(4)}, ${lon.toFixed(4)})`);
      },
      (err) => {
        setDetectingLocation(false);
        let msg = "Could not detect device location.";
        if (err.code === 1) msg = "Location permission denied. Please allow location permissions in your browser.";
        else if (err.code === 2) msg = "Device location unavailable.";
        else if (err.code === 3) msg = "Location detection timed out.";
        toast.error(msg);
      },
      { timeout: 10000, enableHighAccuracy: true }
    );
  };

  // Auto-calculate tidal time offset handler
  const handleAutoCalculateOffset = async () => {
    setAutoCalculatingOffset(true);
    try {
      const lat = parseFloat(homeLat) || 51.05;
      const lon = parseFloat(homeLon) || 1.5;
      const stParam = tideStationId ? `&station_id=${encodeURIComponent(tideStationId)}` : "";
      const res = await fetch(apiUrl(`/api/tides/auto-offset?lat=${lat}&lon=${lon}${stParam}`));
      if (!res.ok) {
        toast.error("Could not calculate automatic offset");
        return;
      }
      const data = await res.json();
      setTideTimeOffsetMin(data.offset_min);
      toast.info(data.explanation || `Tide offset set to ${data.offset_min} min`);
    } catch (err) {
      toast.error(String(err));
    } finally {
      setAutoCalculatingOffset(false);
    }
  };

  // Save Settings handler
  const handleSaveSettings = async () => {
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        geofence_mode: geofenceMode,
        home_address: homeAddress.trim() || null,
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
        daily_report_awards_enabled: dailyAwardsEnabled,
        wrapped_enabled: wrappedEnabled,
        wrapped_start_month: wrappedStartMonth,
        wrapped_start_day: wrappedStartDay,
        wrapped_duration_days: wrappedDurationDays,
        relative_heading_enabled: relativeHeadingEnabled,
        relative_heading_prioritised: relativeHeadingPrioritised,
        observer_facing_bearing: observerFacingBearing,
        tides_enabled: tidesEnabled,
        tide_provider: tideProvider,
        tide_station_id: tideStationId.trim() || null,
        tide_station_name: tideStationName.trim() || null,
        tide_time_offset_min: tideTimeOffsetMin,
        tide_datum: tideDatum,
        tide_unit: tideUnit,
        ukho_api_key: ukhoApiKey.trim() || null,
        worldtides_api_key: worldtidesApiKey.trim() || null,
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

  // Reset Settings to Environment Defaults handler
  const handleResetSettings = async () => {
    setResetting(true);
    try {
      const res = await fetch(apiUrl("/api/settings/reset"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });

      const data = await res.json();
      if (!res.ok) {
        toast.error(data.detail || "Failed to reset settings");
      } else {
        toast.success("Settings reset to environment defaults!");
        onRefresh();
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setResetting(false);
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

  // Delete all custom uploaded photos
  const handleDeleteCustomPhotos = async () => {
    setActionBusy(true);
    try {
      const res = await fetch(apiUrl("/api/photos/custom"), { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) toast.error(data.detail || "Failed to delete custom photos");
      else {
        toast.success(data.message || "Custom ship photos deleted");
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

  // Transit Deduplication & Culling Handlers
  const handleScanDuplicates = async () => {
    setCullScanning(true);
    try {
      const res = await fetch(apiUrl("/api/transits/deduplicate/preview"));
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.detail || "Failed to scan for duplicate transits");
      } else {
        setCullResult(data);
        if (data.duplicates_found === 0) {
          toast.success("Database is clean: 0 split duplicates detected.");
        } else {
          toast.info(`Found ${data.duplicates_found} duplicate transit(s) ready to cull.`);
        }
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setCullScanning(false);
    }
  };

  const handleExecuteCull = async () => {
    setCullExecuting(true);
    try {
      const res = await fetch(apiUrl("/api/transits/deduplicate"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ max_gap_minutes: 15 }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.detail || "Failed to cull duplicate transits");
      } else {
        toast.success(`Successfully culled ${data.merged_transits} duplicate transit(s)!`);
        setCullResult(null);
        onRefresh();
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setCullExecuting(false);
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
  const enableWrapped = settingsData?.config?.enable_wrapped !== false;
  const nearestPrimary = stationCandidates.find((s) => s.is_primary !== false) || stationCandidates[0];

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
                    <span>Geofence & Home Location</span>
                  </div>
                </div>
              </div>
            </AccordionTrigger>
            <AccordionContent className="space-y-6 px-3 sm:px-6 pt-2 pb-6 border-t border-border/40 bg-background/30">
              {/* Top-Level Home Reference Point (Always active for CPA, Map & Tides) */}
              <div className="space-y-3.5 rounded-lg border border-border/70 bg-card p-4 min-w-0 max-w-full overflow-hidden">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                      <Navigation className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                      <span>Home Reference Point</span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Base location used to center the live map, calculate vessel CPA distances, and locate nearby tide stations.
                    </p>
                  </div>
                  {homeAddress && (
                    <Badge
                      variant="outline"
                      className="text-[11px] font-normal border-sky-500/30 text-sky-400 bg-sky-500/10 shrink-0 self-start sm:self-center py-1 px-2.5 max-w-full min-w-0"
                    >
                      <MapPin className="h-3 w-3 mr-1 inline shrink-0" />
                      <span className="truncate max-w-[220px]" title={homeAddress}>
                        {homeAddress.split(",")[0]}
                      </span>
                    </Badge>
                  )}
                </div>

                {/* Address / Location Search Bar */}
                <form onSubmit={handleSearchAddress} className="space-y-2 pt-1 min-w-0">
                  <Label htmlFor="address-search" className="text-xs font-medium text-foreground">
                    Lookup by Address, Port, Marina, or Postcode
                  </Label>
                  <div className="flex flex-col sm:flex-row gap-2 min-w-0">
                    <div className="relative flex-1 min-w-0">
                      <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground pointer-events-none" />
                      <Input
                        id="address-search"
                        type="text"
                        placeholder="e.g. Dover Marina, Cowes, or SW1A 1AA..."
                        value={addressSearchInput}
                        onChange={(e) => setAddressSearchInput(e.target.value)}
                        className="pl-8 pr-8 text-xs bg-background min-w-0"
                      />
                      {addressSearchInput && (
                        <button
                          type="button"
                          onClick={() => {
                            setAddressSearchInput("");
                            setGeocodeCandidates([]);
                          }}
                          className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground p-0.5"
                          title="Clear search"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <Button
                        type="submit"
                        size="sm"
                        variant="default"
                        disabled={searchingAddress || !addressSearchInput.trim()}
                        className="text-xs h-9 px-3"
                      >
                        {searchingAddress ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                            Searching...
                          </>
                        ) : (
                          <>
                            <Search className="h-3.5 w-3.5 mr-1.5" />
                            Lookup
                          </>
                        )}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={handleDetectLocation}
                        disabled={detectingLocation}
                        title="Use device GPS location"
                        className="text-xs h-9 px-3 border-border/80"
                      >
                        {detectingLocation ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Crosshair className="h-3.5 w-3.5 mr-1.5 text-sky-400" />
                        )}
                        <span>Detect GPS</span>
                      </Button>
                    </div>
                  </div>
                </form>

                {/* Candidate Suggestions */}
                {geocodeCandidates.length > 0 && (
                  <div className="rounded-md border border-border/80 bg-background/95 p-2 space-y-1 shadow-md max-h-56 overflow-y-auto">
                    <div className="text-[11px] font-semibold text-muted-foreground px-2 py-0.5">
                      Select Matching Location:
                    </div>
                    {geocodeCandidates.map((cand, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleSelectCandidate(cand)}
                        className="w-full text-left px-2.5 py-2 rounded hover:bg-sky-500/10 text-xs transition-colors flex items-start justify-between gap-3 border border-transparent hover:border-sky-500/30"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-foreground truncate">
                            {cand.name || cand.display_name.split(",")[0]}
                          </div>
                          <div className="text-[11px] text-muted-foreground line-clamp-1">
                            {cand.display_name}
                          </div>
                        </div>
                        <div className="text-[11px] font-mono text-sky-400 shrink-0 text-right pt-0.5">
                          {cand.lat.toFixed(4)}, {cand.lon.toFixed(4)}
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {/* Active Coordinates & Collapsible Manual Fine-Tuning */}
                <div className="pt-2 border-t border-border/40">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-muted-foreground shrink-0">Current Coordinates:</span>
                      <span className="font-mono font-medium text-foreground truncate">
                        {homeLat || "—"}, {homeLon || "—"}
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowManualCoords(!showManualCoords)}
                      className="h-7 text-[11px] text-muted-foreground hover:text-foreground px-2"
                    >
                      <span>{showManualCoords ? "Hide manual coordinates" : "Edit coordinates manually"}</span>
                      {showManualCoords ? (
                        <ChevronUp className="h-3 w-3 ml-1" />
                      ) : (
                        <ChevronDown className="h-3 w-3 ml-1" />
                      )}
                    </Button>
                  </div>

                  {/* Manual Coordinates Form */}
                  {showManualCoords && (
                    <div className="mt-3 p-3 rounded-lg bg-background/50 border border-border/50 grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
                      <div className="space-y-1">
                        <Label htmlFor="home-lat" className="text-xs font-medium">Latitude (Decimal Degrees)</Label>
                        <Input
                          id="home-lat"
                          type="number"
                          step="0.000001"
                          value={homeLat}
                          onChange={(e) => {
                            setHomeLat(e.target.value);
                            setHomeAddress("");
                          }}
                          className="font-mono text-xs"
                          placeholder="51.050000"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="home-lon" className="text-xs font-medium">Longitude (Decimal Degrees)</Label>
                        <Input
                          id="home-lon"
                          type="number"
                          step="0.000001"
                          value={homeLon}
                          onChange={(e) => {
                            setHomeLon(e.target.value);
                            setHomeAddress("");
                          }}
                          className="font-mono text-xs"
                          placeholder="1.500000"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>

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
                  <div className="space-y-0.5">
                    <div className="text-xs font-medium text-foreground">Radial Detection Coverage</div>
                    <p className="text-xs text-muted-foreground">
                      Monitors all vessels that pass within {radiusKm} km of your Home Reference Point.
                    </p>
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
              SECTION: DASHBOARD LAYOUT & ORDERING
              ================================================================ */}
          <AccordionItem value="dashboard_layout">
            <AccordionTrigger>
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-0.5 text-left">
                  <div className="flex items-center gap-2 text-sm sm:text-base font-semibold text-foreground">
                    <LayoutDashboard className="h-4 w-4 text-sky-400 shrink-0" />
                    <span>Dashboard Layout</span>
                  </div>
                </div>
              </div>
            </AccordionTrigger>
            <AccordionContent className="space-y-6 px-3 sm:px-6 pt-2 pb-6 border-t border-border/40 bg-background/30">
              <DashboardLayoutSettings
                settingsData={settingsData}
                onRefresh={onRefresh}
              />
            </AccordionContent>
          </AccordionItem>

          {/* ================================================================
              SECTION: SHIP CARDS
              ================================================================ */}
          <AccordionItem value="ship_cards">
            <AccordionTrigger>
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-0.5 text-left">
                  <div className="flex items-center gap-2 text-sm sm:text-base font-semibold text-foreground">
                    <Compass className="h-4 w-4 text-sky-400 shrink-0" />
                    <span>Ship Cards</span>
                  </div>
                </div>
              </div>
            </AccordionTrigger>
            <AccordionContent className="space-y-6 px-3 sm:px-6 pt-2 pb-6 border-t border-border/40 bg-background/30">
              <div className="space-y-2">
                <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Heading
                </Label>

                {/* Single UI Box for Passage Direction & Facing Direction */}
                <div className="rounded-lg border border-border/70 bg-card p-4 space-y-4">
                  {/* Passage Direction Toggle */}
                  <div className="flex items-center justify-between gap-4">
                    <div className="space-y-0.5 pr-4">
                      <Label className="text-sm font-semibold text-foreground">
                        Show Passage Direction (Left / Right)
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        Display whether passing ships are traveling to your left or right across your view.
                      </p>
                    </div>
                    <Switch
                      checked={relativeHeadingEnabled}
                      onCheckedChange={setRelativeHeadingEnabled}
                    />
                  </div>

                  {/* Settings revealed when Show Passage Direction is toggled on */}
                  {relativeHeadingEnabled && (
                    <>
                      {/* Prioritise Passage Direction Toggle */}
                      <div className="border-t border-border/60 pt-4 flex items-center justify-between gap-4 animate-in fade-in-50 duration-200">
                        <div className="space-y-0.5 pr-4">
                          <Label className="text-sm font-semibold text-foreground">
                            Prioritise Passage Direction
                          </Label>
                          <p className="text-xs text-muted-foreground">
                            Show the passage direction as the main value, with compass heading and degrees underneath.
                          </p>
                        </div>
                        <Switch
                          checked={relativeHeadingPrioritised}
                          onCheckedChange={setRelativeHeadingPrioritised}
                        />
                      </div>

                      {/* Facing Direction Compass Selector */}
                      <div className="border-t border-border/60 pt-4 space-y-3 animate-in fade-in-50 duration-200">
                        <div className="space-y-1">
                          <Label className="text-sm font-semibold text-foreground">
                            Facing Direction
                          </Label>
                          <p className="text-xs text-muted-foreground">
                            Choose the compass direction your window or vantage point faces.
                          </p>
                        </div>

                        {/* Quick Compass Presets */}
                        <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
                          {[
                            { label: "N", deg: 0 },
                            { label: "NE", deg: 45 },
                            { label: "E", deg: 90 },
                            { label: "SE", deg: 135 },
                            { label: "S", deg: 180 },
                            { label: "SW", deg: 225 },
                            { label: "W", deg: 270 },
                            { label: "NW", deg: 315 },
                          ].map((preset) => {
                            const isSelected = Math.abs(observerFacingBearing - preset.deg) < 5;
                            return (
                              <Button
                                key={preset.label}
                                type="button"
                                variant={isSelected ? "default" : "outline"}
                                size="sm"
                                onClick={() => setObserverFacingBearing(preset.deg)}
                                className="h-8 text-xs font-mono"
                              >
                                {preset.label}
                              </Button>
                            );
                          })}
                        </div>

                        {/* Dynamic simple explanation */}
                        <div className="rounded-md bg-muted/60 p-2.5 text-xs text-muted-foreground font-mono">
                          {(() => {
                            const rightHeading = (observerFacingBearing + 90) % 360;
                            const leftHeading = (observerFacingBearing - 90 + 360) % 360;
                            const rightCardinal = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(rightHeading / 45) % 8];
                            const leftCardinal = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(leftHeading / 45) % 8];
                            return `Looking ${observerFacingBearing}°: Ships heading toward ${rightCardinal} pass to your Right →, and ships heading toward ${leftCardinal} pass to your ← Left.`;
                          })()}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>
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
              SECTION: TIDES & WATER LEVEL
              ================================================================ */}
          <AccordionItem value="tides">
            <AccordionTrigger>
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-0.5 text-left">
                  <div className="flex items-center gap-2 text-sm sm:text-base font-semibold text-foreground">
                    <Waves className="h-4 w-4 text-sky-400 shrink-0" />
                    <span>Tides &amp; Water Level</span>
                  </div>
                </div>
              </div>
            </AccordionTrigger>
            <AccordionContent className="space-y-4 px-3 sm:px-6 pt-2 pb-6 border-t border-border/40 bg-background/30">
              {/* Toggle Row */}
              <div className="flex items-center justify-between gap-4 p-4 rounded-lg border border-border/70 bg-card">
                <div className="space-y-0.5">
                  <Label htmlFor="tides-enabled" className="text-sm font-medium text-foreground cursor-pointer">
                    Enable Tide Tracking
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Show live water level curve and High/Low tide times on the dashboard
                  </p>
                </div>
                <Switch
                  id="tides-enabled"
                  checked={tidesEnabled}
                  onCheckedChange={setTidesEnabled}
                />
              </div>

              {tidesEnabled && (
                <>
                  {/* Provider Selector */}
                  <div className="space-y-2 p-4 rounded-lg border border-border/70 bg-card">
                    <Label htmlFor="tide-provider" className="text-sm font-medium text-foreground">
                      Tidal Data Provider
                    </Label>
                    <Select value={tideProvider} onValueChange={setTideProvider}>
                      <SelectTrigger id="tide-provider" className="w-full">
                        <SelectValue placeholder="Select tidal data provider" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="AUTO">Auto-Detect Nearest (Recommended)</SelectItem>
                        <SelectItem value="UKHO">UK Hydrographic Office (Admiralty EasyTide - UK)</SelectItem>
                        <SelectItem value="NOAA">NOAA CO-OPS (United States)</SelectItem>
                        <SelectItem value="OPEN_METEO">Open-Meteo Marine (Global Fallback)</SelectItem>
                        <SelectItem value="WORLDTIDES">WorldTides API (Requires User Key)</SelectItem>
                      </SelectContent>
                    </Select>
                    <p className="text-[11px] text-muted-foreground">
                      Auto selects the nearest official hydrographic authority (UKHO for UK/Europe waters, NOAA for US coasts, or Open-Meteo globally).
                    </p>
                  </div>

                  {/* Station Override */}
                  <div className="space-y-3 p-4 rounded-lg border border-border/70 bg-card">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="tide-station" className="text-sm font-medium text-foreground">
                        Reference Port / Station
                      </Label>
                      {tideStationId && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setTideStationId("");
                            setTideStationName("");
                          }}
                          className="h-6 text-[11px] px-2 text-muted-foreground hover:text-sky-400"
                        >
                          <RotateCcw className="h-3 w-3 mr-1" />
                          Reset to Auto-Nearest
                        </Button>
                      )}
                    </div>

                    <Select
                      value={tideStationId ? tideStationId : "auto"}
                      onValueChange={(val) => {
                        if (val === "auto") {
                          setTideStationId("");
                          setTideStationName("");
                        } else {
                          setTideStationId(val);
                          const matched = stationCandidates.find((s) => s.id === val);
                          if (matched) {
                            setTideStationName(matched.name);
                          }
                        }
                      }}
                    >
                      <SelectTrigger id="tide-station" className="w-full">
                        <SelectValue placeholder={loadingStations ? "Loading stations..." : "Select reference station"} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="auto">
                          📍 Auto-Detect Nearest Primary Port ({nearestPrimary ? (nearestPrimary.raw_name || nearestPrimary.name) : "Standard Port"})
                        </SelectItem>
                        {stationCandidates.map((st) => (
                          <SelectItem key={`${st.provider}-${st.id}`} value={st.id}>
                            {st.name} ({st.distance_km} km) · {st.provider}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-[11px] text-muted-foreground">
                      Probes nearby candidate ports. Secondary drying ports lacking low-water data are automatically bypassed in favor of deep-water standard ports.
                    </p>
                  </div>

                  {/* Datum & Units in a 2-column grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* Vertical Datum */}
                    <div className="space-y-2 p-4 rounded-lg border border-border/70 bg-card">
                      <Label htmlFor="tide-datum" className="text-sm font-medium text-foreground">
                        Vertical Datum
                      </Label>
                      <Select value={tideDatum} onValueChange={setTideDatum}>
                        <SelectTrigger id="tide-datum" className="w-full">
                          <SelectValue placeholder="Select datum" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="CHART_DATUM">Chart Datum / LAT (UK / Europe)</SelectItem>
                          <SelectItem value="MLLW">Mean Lower Low Water / MLLW (US)</SelectItem>
                          <SelectItem value="MSL">Mean Sea Level / MSL (Global Zero)</SelectItem>
                        </SelectContent>
                      </Select>
                      <p className="text-[11px] text-muted-foreground">
                        Chart Datum corresponds to Lowest Astronomical Tide (LAT) used on UK Admiralty charts.
                      </p>
                    </div>

                    {/* Height Units */}
                    <div className="space-y-2 p-4 rounded-lg border border-border/70 bg-card">
                      <Label htmlFor="tide-unit" className="text-sm font-medium text-foreground">
                        Height Units
                      </Label>
                      <Select value={tideUnit} onValueChange={setTideUnit}>
                        <SelectTrigger id="tide-unit" className="w-full">
                          <SelectValue placeholder="Select units" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="METRES">Metres (m)</SelectItem>
                          <SelectItem value="FEET">Feet (ft)</SelectItem>
                        </SelectContent>
                      </Select>
                      <p className="text-[11px] text-muted-foreground">
                        Display tidal curve heights and High/Low levels in metric metres or imperial feet.
                      </p>
                    </div>
                  </div>

                  {/* Time Offset Slider */}
                  <div className="space-y-3 p-4 rounded-lg border border-border/70 bg-card">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <Label className="text-sm font-medium text-foreground">
                          Local Time Offset
                        </Label>
                        <p className="text-xs text-muted-foreground">
                          Apply a lead/lag shift for upstream rivers or private moorings relative to the reference station
                        </p>
                      </div>
                      <div className="flex items-center gap-2 self-start sm:self-auto">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleAutoCalculateOffset}
                          disabled={autoCalculatingOffset}
                          className="h-7 text-xs px-2.5 text-sky-500 border-sky-500/30 hover:bg-sky-500/10 hover:text-sky-400"
                          title="Automatically calculate tidal lead/lag between your home coordinates and the reference port"
                        >
                          {autoCalculatingOffset ? (
                            <RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                          ) : (
                            <Zap className="h-3.5 w-3.5 mr-1.5 text-amber-500 fill-amber-500" />
                          )}
                          Auto-Calculate
                        </Button>
                        <Badge variant="secondary" className="font-mono text-xs">
                          {tideTimeOffsetMin === 0
                            ? "0 min (Exact Station Time)"
                            : tideTimeOffsetMin > 0
                              ? `+${tideTimeOffsetMin} min (Lags Port)`
                              : `${tideTimeOffsetMin} min (Leads Port)`}
                        </Badge>
                      </div>
                    </div>
                    <Slider
                      value={[tideTimeOffsetMin]}
                      min={-120}
                      max={120}
                      step={5}
                      onValueChange={([val]) => setTideTimeOffsetMin(val)}
                      className="py-2"
                    />
                    <div className="flex justify-between text-[10px] text-muted-foreground font-mono">
                      <span>-120 min</span>
                      <span>0 min</span>
                      <span>+120 min</span>
                    </div>
                  </div>

                  {/* Optional API Keys */}
                  <div className="space-y-3 p-4 rounded-lg border border-border/70 bg-card">
                    <Label className="text-sm font-medium text-foreground">
                      Developer API Keys (Optional)
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      Shipsy works 100% free out of the box with zero API keys. Provide keys only if you have custom enterprise subscriptions.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div className="space-y-1">
                        <Label htmlFor="ukho-key" className="text-xs text-muted-foreground">
                          UKHO Admiralty API Key
                        </Label>
                        <Input
                          id="ukho-key"
                          type="password"
                          value={ukhoApiKey}
                          onChange={(e) => setUkhoApiKey(e.target.value)}
                          placeholder="Optional UKHO subscription key"
                          className="font-mono text-xs"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="worldtides-key" className="text-xs text-muted-foreground">
                          WorldTides API Key
                        </Label>
                        <Input
                          id="worldtides-key"
                          type="password"
                          value={worldtidesApiKey}
                          onChange={(e) => setWorldtidesApiKey(e.target.value)}
                          placeholder="Optional WorldTides key"
                          className="font-mono text-xs"
                        />
                      </div>
                    </div>
                  </div>
                </>
              )}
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
              {/* Story Awards Toggle Row */}
              <div className="flex items-center justify-between gap-4 p-4 rounded-lg border border-border/70 bg-card">
                <div className="space-y-0.5">
                  <Label htmlFor="awards-toggle" className="text-sm font-medium text-foreground cursor-pointer">
                    Story Card Awards &amp; Records
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Award record-breaking boats (largest, fastest, closest, 10th time seen, new country flag) with celebratory badges, confetti, and story cards
                  </p>
                </div>
                <Switch
                  id="awards-toggle"
                  checked={dailyAwardsEnabled}
                  onCheckedChange={setDailyAwardsEnabled}
                />
              </div>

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

              {/* Shipsy Wrapped Annual Availability Schedule (Hidden if ENABLE_WRAPPED=false) */}
              {enableWrapped && (
                <div className="space-y-4 p-4 rounded-lg border border-border/70 bg-card">
                  <div className="flex items-center justify-between gap-4">
                    <div className="space-y-0.5">
                      <Label htmlFor="wrapped-toggle" className="text-sm font-medium text-foreground cursor-pointer flex items-center gap-1.5">
                        <span>🎆 Shipsy Wrapped (Year in Review)</span>
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        Automatically reveal the annual Shipsy Wrapped button in the header starting on your chosen date
                      </p>
                    </div>
                    <Switch
                      id="wrapped-toggle"
                      checked={wrappedEnabled}
                      onCheckedChange={setWrappedEnabled}
                    />
                  </div>

                  {wrappedEnabled && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 pt-2 border-t border-border/60">
                      <div className="space-y-1.5">
                        <Label htmlFor="wrapped-month" className="text-xs font-medium text-foreground">
                          Release Month
                        </Label>
                        <Select
                          value={String(wrappedStartMonth)}
                          onValueChange={(v) => setWrappedStartMonth(parseInt(v, 10) || 12)}
                        >
                          <SelectTrigger id="wrapped-month" className="w-full text-xs">
                            <SelectValue placeholder="Month" />
                          </SelectTrigger>
                          <SelectContent>
                            {[
                              "January",
                              "February",
                              "March",
                              "April",
                              "May",
                              "June",
                              "July",
                              "August",
                              "September",
                              "October",
                              "November",
                              "December",
                            ].map((mName, idx) => (
                              <SelectItem key={mName} value={String(idx + 1)}>
                                {mName}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="wrapped-day" className="text-xs font-medium text-foreground">
                          Release Day
                        </Label>
                        <Input
                          id="wrapped-day"
                          type="number"
                          min={1}
                          max={31}
                          value={wrappedStartDay}
                          onChange={(e) =>
                            setWrappedStartDay(Math.max(1, Math.min(31, parseInt(e.target.value, 10) || 1)))
                          }
                          className="font-mono text-xs"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="wrapped-duration" className="text-xs font-medium text-foreground">
                          Available For (Days)
                        </Label>
                        <Input
                          id="wrapped-duration"
                          type="number"
                          min={1}
                          max={90}
                          value={wrappedDurationDays}
                          onChange={(e) =>
                            setWrappedDurationDays(Math.max(1, Math.min(90, parseInt(e.target.value, 10) || 14)))
                          }
                          className="font-mono text-xs"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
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
              </div>
            </AccordionTrigger>
            <AccordionContent className="space-y-5 px-3 sm:px-6 pt-2 pb-6 border-t border-border/40 bg-background/30">
              {!enableDebug ? (
                <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
                  <div className="leading-relaxed">
                    Debug simulator is disabled. Set{" "}
                    <code className="rounded border border-amber-500/30 bg-amber-500/15 px-1.5 py-0.5 font-mono font-semibold text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
                      ENABLE_DEBUG=true
                    </code>{" "}
                    in your environment file to enable vessel injectors and simulation controls.
                  </div>
                </div>
              ) : (
                <>
                  <div className="space-y-2">
                    <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      Vessel Spawners (Inside Geofence)
                    </span>
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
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
                        onClick={() => runDebugAction("spawn", { preset: "award", count: 1 })}
                        className="gap-1.5 text-xs h-9 text-amber-500 border-amber-500/30 hover:bg-amber-500/10 hover:text-amber-400"
                        title="Spawn a record-breaking vessel with a rare flag guaranteed to win Story Card Awards"
                      >
                        <span>🏆 Award Winner</span>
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

                  {/* Spoiler-Free Shipsy Wrapped Simulator */}
                  {enableWrapped && (
                    <div className="space-y-2 border-t border-border/60 pt-4">
                      <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                        Shipsy Wrapped (Spoiler-Free Preview)
                      </span>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3.5">
                        <div className="text-xs text-muted-foreground">
                          Uses ship names and photos from your database with randomized stats, awards, and quiz answers so your real year-end Wrapped stays a surprise.
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => onLaunchSimulatedWrapped?.()}
                          className="gap-1.5 text-xs h-9 shrink-0 border-amber-500/50 text-amber-500 hover:bg-amber-500/15 hover:text-amber-400"
                        >
                          <span>🎆 Launch Simulated Wrapped</span>
                        </Button>
                      </div>
                    </div>
                  )}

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
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span className="text-sm sm:text-base font-bold text-foreground">
                        v{settingsData?.system?.version || "1.1.0"}
                      </span>
                      <button
                        type="button"
                        onClick={() => setReleaseNotesOpen(true)}
                        className="inline-flex items-center justify-center h-5 w-5 rounded-full text-muted-foreground hover:text-sky-400 hover:bg-sky-500/15 transition-colors focus:outline-none focus:ring-1 focus:ring-sky-500 cursor-pointer shrink-0"
                        title="Release Notes"
                        aria-label="Release Notes"
                      >
                        <Info className="h-3.5 w-3.5" />
                      </button>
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
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6 rounded-lg border border-border/70 bg-card p-4 font-mono text-xs min-w-0 max-w-full overflow-hidden">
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
                    <div className="text-[10px] uppercase text-muted-foreground">Custom Uploads</div>
                    <div className="text-sm sm:text-base font-bold text-purple-400 mt-0.5">
                      {photoStats?.custom_photos_count || 0}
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
                  <div className="col-span-2 sm:col-span-1 lg:col-span-1 min-w-0">
                    <div className="text-[10px] uppercase text-muted-foreground">Directory</div>
                    <div className="truncate text-xs text-muted-foreground mt-1" title={photoStats?.photos_dir}>
                      {photoStats?.photos_dir || "/data/photos"}
                    </div>
                  </div>
                </div>

                {/* Photo Library Management Actions */}
                <div className="rounded-lg border border-border/60 bg-card/60 p-3.5 space-y-3">
                  <div className="text-xs text-muted-foreground">
                    Manage vessel imagery: reset blacklisted images or delete all custom uploads.
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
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

                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={actionBusy || (photoStats?.custom_photos_count || 0) === 0}
                          className="gap-1.5 text-xs h-8 text-rose-400 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>
                            Delete Custom Photos ({photoStats?.custom_photos_count || 0})
                          </span>
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle className="flex items-center gap-2 text-rose-400">
                            <AlertTriangle className="h-5 w-5" />
                            Delete All Custom Uploaded Photos?
                          </AlertDialogTitle>
                          <AlertDialogDescription>
                            This will permanently delete all {photoStats?.custom_photos_count || 0} user-uploaded
                            photo(s) and revert those vessels to their standard photo or placeholder.
                            This cannot be undone.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={handleDeleteCustomPhotos}
                            className="bg-destructive hover:bg-destructive/90"
                          >
                            Yes, Delete Custom Photos
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </div>
              </div>

              {/* Transit Deduplication & Data Integrity */}
              <div className="space-y-3 border-t border-border/60 pt-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    <GitMerge className="h-3.5 w-3.5 text-amber-400" />
                    <span>Transit Data Integrity &amp; Deduplication</span>
                  </div>
                  {cullResult && cullResult.duplicates_found > 0 && (
                    <Badge variant="outline" className="text-amber-400 border-amber-400/40 text-[10px] font-mono">
                      {cullResult.duplicates_found} split transit(s) detected
                    </Badge>
                  )}
                  {cullResult && cullResult.duplicates_found === 0 && (
                    <Badge variant="outline" className="text-emerald-400 border-emerald-400/40 text-[10px] font-mono">
                      Database Clean
                    </Badge>
                  )}
                </div>

                <div className="rounded-lg border border-border/70 bg-card p-4 space-y-3 font-mono text-xs">
                  <div className="font-sans text-xs text-muted-foreground leading-relaxed">
                    Scan and heal split transits caused by past manual restarts, power interruptions, or temporary AIS signal loss. Merges fragmented records into continuous voyages and safely removes duplicates.
                  </div>

                  {cullResult && cullResult.duplicates_found > 0 && (
                    <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 space-y-2">
                      <div className="flex items-center justify-between text-xs font-medium text-amber-300">
                        <span className="flex items-center gap-1.5 font-sans">
                          <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
                          <span>Detected {cullResult.duplicates_found} split duplicate(s)</span>
                        </span>
                        <span className="font-mono text-[11px] text-amber-200">
                          {cullResult.total_records_before} → {cullResult.total_records_after} records
                        </span>
                      </div>
                      <div className="max-h-40 overflow-y-auto space-y-1.5 pt-1">
                        {cullResult.details.map((d, i) => (
                          <div key={i} className="flex items-center justify-between text-[11px] font-mono bg-background/50 rounded px-2 py-1 text-muted-foreground">
                            <span className="font-medium text-foreground truncate max-w-[180px] sm:max-w-xs">{d.vessel_name} (MMSI: {d.mmsi})</span>
                            <span className="text-amber-400/90 shrink-0">Gap: {d.gap_seconds}s • Merged: {Math.round(d.merged_duration_seconds / 60)}m</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {cullResult && cullResult.duplicates_found === 0 && (
                    <div className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300 font-sans">
                      <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                      <span>Database is completely clean. No split or duplicate transits were detected.</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2.5 font-sans">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={cullScanning || cullExecuting}
                      onClick={handleScanDuplicates}
                      className="gap-1.5 text-xs h-8 shrink-0"
                    >
                      <Search className={`h-3.5 w-3.5 text-sky-400 ${cullScanning ? "animate-spin" : ""}`} />
                      <span>{cullScanning ? "Scanning Database..." : "Scan for Duplicates"}</span>
                    </Button>

                    {cullResult && cullResult.duplicates_found > 0 && (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={cullExecuting}
                            className="gap-1.5 text-xs h-8 text-amber-400 hover:text-amber-300 border-amber-500/40 hover:bg-amber-500/10"
                          >
                            <GitMerge className="h-3.5 w-3.5" />
                            <span>
                              {cullExecuting ? "Culling..." : `Cull & Merge (${cullResult.duplicates_found})`}
                            </span>
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle className="flex items-center gap-2 text-amber-400">
                              <GitMerge className="h-5 w-5" />
                              Cull &amp; Merge {cullResult.duplicates_found} Duplicate Transit(s)?
                            </AlertDialogTitle>
                            <AlertDialogDescription className="space-y-2">
                              <p>
                                This will merge {cullResult.duplicates_found} split transit pair(s) into single continuous voyages, preserving all max speeds, closest approach distances, and photo attachments.
                              </p>
                              <p className="font-mono text-xs text-foreground bg-muted/40 p-2 rounded">
                                Total database transits will adjust from {cullResult.total_records_before} to {cullResult.total_records_after}.
                              </p>
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction
                              onClick={handleExecuteCull}
                              className="bg-amber-600 hover:bg-amber-500 text-white"
                            >
                              Yes, Cull &amp; Merge
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}
                  </div>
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
              <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border/60 pt-4">
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={saving || resetting}
                      className="gap-1.5 text-xs h-9"
                    >
                      <RotateCcw className={`h-3.5 w-3.5 ${resetting ? "animate-spin" : ""}`} />
                      <span>{resetting ? "Resetting..." : "Reset to Defaults"}</span>
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle className="flex items-center gap-2 text-foreground">
                        <RotateCcw className="h-5 w-5 text-sky-400" />
                        Reset to Defaults?
                      </AlertDialogTitle>
                      <AlertDialogDescription className="space-y-2">
                        <p>
                          This will reset all system configuration back to initial environment defaults.
                        </p>
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={handleResetSettings}
                        className="bg-primary hover:bg-primary/90 text-primary-foreground"
                      >
                        Reset to Defaults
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
      {/* Release Notes Modal */}
      <ReleaseNotesDialog
        open={releaseNotesOpen}
        onOpenChange={setReleaseNotesOpen}
        currentVersion={settingsData?.system?.version || "1.1.0"}
      />
    </div>
  );
};
