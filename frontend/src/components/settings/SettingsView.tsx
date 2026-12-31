import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { toast } from "sonner";
import { apiUrl, adminFetch } from "@/lib/api";
import { TIMEZONE_OPTIONS } from "@/lib/timezones";
import { formatRelativeTime, formatShortTime } from "@/lib/formatters";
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
  Radio,
  Home,
  Server,
  Plug,
  HelpCircle,
  ShieldCheck,
  Download,
  Upload,
  KeyRound,
  Copy,
  Eye,
  EyeOff,
  ExternalLink,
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
import { NumericInput } from "@/components/ui/numeric-input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type {
  GeocodeResult,
  IngestionStatus,
  SettingsResponse,
  TideStationCandidate,
} from "@/types/nore";

function sanitizeDigits(raw: string): string {
  return raw.replace(/[^0-9]/g, "");
}

function sanitizeSignedDecimal(raw: string): string {
  const stripped = raw.replace(/[^0-9.-]/g, "");
  const negative = stripped.startsWith("-") ? "-" : "";
  const unsigned = stripped.replace(/-/g, "");
  const dotIdx = unsigned.indexOf(".");
  if (dotIdx === -1) return negative + unsigned;
  return negative + unsigned.slice(0, dotIdx + 1) + unsigned.slice(dotIdx + 1).replace(/\./g, "");
}

interface SettingsViewProps {
  settingsData: SettingsResponse | null;
  ingestion?: IngestionStatus | null;
  requestedSection?: string | null;
  onRequestedSectionHandled?: () => void;
  onRefresh: () => void;
  onNavigateDashboard: () => void;
  onLaunchSimulatedWrapped?: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settingsData,
  ingestion,
  requestedSection,
  onRequestedSectionHandled,
  onRefresh,
  onNavigateDashboard,
  onLaunchSimulatedWrapped,
}) => {
  // Accordion state: All closed by default
  const [ingestInfoExpanded, setIngestInfoExpanded] = useState(false);
  const [openSections, setOpenSections] = useState<string[]>([]);

  useEffect(() => {
    if (requestedSection) {
      setOpenSections((prev) =>
        prev.includes(requestedSection) ? prev : [...prev, requestedSection]
      );
      onRequestedSectionHandled?.();
    }
  }, [requestedSection, onRequestedSectionHandled]);

  // AIS Data Source / Ingest Configuration State
  const [ingestPreset, setIngestPreset] = useState<"NONE" | "AISCATCHER" | "HOME_ASSISTANT" | "MQTT">("NONE");
  const [ingestMode, setIngestMode] = useState("NONE");
  const [aiscatcherUrl, setAiscatcherUrl] = useState("");
  // Home Assistant (Mosquitto) independent state
  const [haMqttHost, setHaMqttHost] = useState("auto");
  const [haMqttPort, setHaMqttPort] = useState("1883");
  const [haMqttUsername, setHaMqttUsername] = useState("");
  const [haMqttPassword, setHaMqttPassword] = useState("");
  const [haMqttTopic, setHaMqttTopic] = useState("ais/#, aiscatcher/#");
  // Standalone MQTT Broker independent state
  const [standaloneMqttHost, setStandaloneMqttHost] = useState("");
  const [standaloneMqttPort, setStandaloneMqttPort] = useState("1883");
  const [standaloneMqttUsername, setStandaloneMqttUsername] = useState("");
  const [standaloneMqttPassword, setStandaloneMqttPassword] = useState("");
  const [standaloneMqttTopic, setStandaloneMqttTopic] = useState("ais/#, aiscatcher/#");
  const [standaloneMqttTls, setStandaloneMqttTls] = useState(false);

  const [udpPort, setUdpPort] = useState("5001");
  const [tcpHost, setTcpHost] = useState("0.0.0.0");
  const [tcpPort, setTcpPort] = useState("5001");
  const [staleFeedMinutes, setStaleFeedMinutes] = useState("60");
  const [showHaAdvanced, setShowHaAdvanced] = useState(false);
  const [showHaGuide, setShowHaGuide] = useState(false);
  const [showAiscatcherCli, setShowAiscatcherCli] = useState(false);
  const [showTideKeys, setShowTideKeys] = useState(false);
  const [showDangerZone, setShowDangerZone] = useState(false);
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState("");
  const [purgeDialogOpen, setPurgeDialogOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deletePhotosDialogOpen, setDeletePhotosDialogOpen] = useState(false);
  const [deletePhotosConfirmText, setDeletePhotosConfirmText] = useState("");
  const [purging, setPurging] = useState(false);
  const [downloadingBackup, setDownloadingBackup] = useState(false);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [restoreDialogOpen, setRestoreDialogOpen] = useState(false);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);
  const [testingMqtt, setTestingMqtt] = useState(false);
  const [discoveringMqtt, setDiscoveringMqtt] = useState(false);
  const [scanningAiscatcher, setScanningAiscatcher] = useState(false);
  const [testingAiscatcher, setTestingAiscatcher] = useState(false);
  const [aiscatcherTestResult, setAiscatcherTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [aiscatcherScanResults, setAiscatcherScanResults] = useState<{
    found: boolean;
    message: string;
    local_ip?: string | null;
    sources: Array<{
      type: "aiscatcher_http" | "tcp_connect";
      host: string;
      port: number;
      url?: string | null;
      ship_count?: number | null;
      label: string;
    }>;
  } | null>(null);
  const [haTestResult, setHaTestResult] = useState<{
    ok: boolean;
    message: string;
    resolved_host?: string | null;
  } | null>(null);
  const [standaloneTestResult, setStandaloneTestResult] = useState<{
    ok: boolean;
    message: string;
    resolved_host?: string | null;
  } | null>(null);

  // Form State
  const [geofenceMode, setGeofenceMode] = useState("");
  const [homeAddress, setHomeAddress] = useState("");
  const [homeLat, setHomeLat] = useState("");
  const [homeLon, setHomeLon] = useState("");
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
  const [bboxError, setBboxError] = useState<string | null>(null);
  const [sessionTimeout, setSessionTimeout] = useState(15);
  const [mooredThreshold, setMooredThreshold] = useState(0.5);
  const [mooredTimeThreshold, setMooredTimeThreshold] = useState(5);
  const [includeClassB, setIncludeClassB] = useState(true);
  const [watchlist, setWatchlist] = useState("");
  const [blacklist, setBlacklist] = useState("");
  const [timezone, setTimezone] = useState("Europe/London");
  const [dailyShipCount, setDailyShipCount] = useState(5);
  const [dailyAwardsEnabled, setDailyAwardsEnabled] = useState(true);
  const [dailyPriorityTypes, setDailyPriorityTypes] = useState<string[]>([]);
  const [dailyIncludeFastest, setDailyIncludeFastest] = useState(false);
  const [dailyIncludeWatchlist, setDailyIncludeWatchlist] = useState(false);
  const [dailySortMode, setDailySortMode] = useState<"largest" | "fastest" | "balanced">("largest");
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
  const [geminiInsightsEnabled, setGeminiInsightsEnabled] = useState(true);
  const [geminiApiKey, setGeminiApiKey] = useState("");
  const [hasGeminiApiKey, setHasGeminiApiKey] = useState(false);
  const [geminiModel, setGeminiModel] = useState("gemini-3.5-flash-lite");
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [testingGeminiKey, setTestingGeminiKey] = useState(false);
  const [geminiTestResult, setGeminiTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [geminiUsage, setGeminiUsage] = useState<SettingsResponse["gemini_usage"]>(undefined);
  const [clearingInsights, setClearingInsights] = useState(false);
  const [resettingInsightUsage, setResettingInsightUsage] = useState(false);
  const [noreMcpApiKey, setNoreMcpApiKey] = useState("");
  const [hasNoreMcpApiKey, setHasNoreMcpApiKey] = useState(false);
  const [showMcpKey, setShowMcpKey] = useState(false);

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

  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);

  const currentSnapshot = useMemo(
    () =>
      JSON.stringify({
        ingestPreset,
        ingestMode,
        aiscatcherUrl,
        haMqttHost,
        haMqttPort,
        haMqttUsername,
        haMqttPassword,
        haMqttTopic,
        standaloneMqttHost,
        standaloneMqttPort,
        standaloneMqttUsername,
        standaloneMqttPassword,
        standaloneMqttTopic,
        standaloneMqttTls,
        udpPort,
        tcpHost,
        tcpPort,
        staleFeedMinutes,
        geofenceMode,
        homeAddress,
        homeLat,
        homeLon,
        radiusKm,
        latMin,
        latMax,
        lonMin,
        lonMax,
        sessionTimeout,
        mooredThreshold,
        mooredTimeThreshold,
        includeClassB,
        watchlist,
        blacklist,
        timezone,
        dailyShipCount,
        dailyAwardsEnabled,
        dailyPriorityTypes,
        dailyIncludeFastest,
        dailyIncludeWatchlist,
        dailySortMode,
        wrappedEnabled,
        wrappedStartMonth,
        wrappedStartDay,
        wrappedDurationDays,
        relativeHeadingEnabled,
        relativeHeadingPrioritised,
        observerFacingBearing,
        tidesEnabled,
        tideProvider,
        tideStationId,
        tideStationName,
        tideTimeOffsetMin,
        tideDatum,
        tideUnit,
        ukhoApiKey,
        worldtidesApiKey,
        geminiInsightsEnabled,
        geminiApiKey,
        geminiModel,
        noreMcpApiKey,
      }),
    [
      ingestPreset,
      ingestMode,
      aiscatcherUrl,
      haMqttHost,
      haMqttPort,
      haMqttUsername,
      haMqttPassword,
      haMqttTopic,
      standaloneMqttHost,
      standaloneMqttPort,
      standaloneMqttUsername,
      standaloneMqttPassword,
      standaloneMqttTopic,
      standaloneMqttTls,
      udpPort,
      tcpHost,
      tcpPort,
      staleFeedMinutes,
      geofenceMode,
      homeAddress,
      homeLat,
      homeLon,
      radiusKm,
      latMin,
      latMax,
      lonMin,
      lonMax,
      sessionTimeout,
      mooredThreshold,
      mooredTimeThreshold,
      includeClassB,
      watchlist,
      blacklist,
      timezone,
      dailyShipCount,
      dailyAwardsEnabled,
      dailyPriorityTypes,
      dailyIncludeFastest,
      dailyIncludeWatchlist,
      dailySortMode,
      wrappedEnabled,
      wrappedStartMonth,
      wrappedStartDay,
      wrappedDurationDays,
      relativeHeadingEnabled,
      relativeHeadingPrioritised,
      observerFacingBearing,
      tidesEnabled,
      tideProvider,
      tideStationId,
      tideStationName,
      tideTimeOffsetMin,
      tideDatum,
      tideUnit,
      ukhoApiKey,
      worldtidesApiKey,
      geminiInsightsEnabled,
      geminiApiKey,
      geminiModel,
      noreMcpApiKey,
    ]
  );

  const hasUnsavedChanges = savedSnapshot !== null && currentSnapshot !== savedSnapshot;

  // Sync state with incoming server configuration
  const syncFromSettingsData = useCallback((data: SettingsResponse) => {
    const cfg = data.config;
    const ui = data.ui_settings;

    const rawPreset = cfg.effective_ingest_source_preset;
    const activePreset: "NONE" | "AISCATCHER" | "HOME_ASSISTANT" | "MQTT" =
      rawPreset === "STREAM"
        ? "AISCATCHER"
        : rawPreset === "NONE" || rawPreset === "AISCATCHER" || rawPreset === "HOME_ASSISTANT" || rawPreset === "MQTT"
          ? rawPreset
          : "NONE";
    setIngestPreset(activePreset);

    const nextIngestMode = cfg.ingest_mode
      ? activePreset === "AISCATCHER" && (cfg.ingest_mode === "MQTT" || cfg.ingest_mode === "NONE")
        ? "AUTO"
        : cfg.ingest_mode
      : ingestMode;
    if (cfg.ingest_mode) setIngestMode(nextIngestMode);

    const nextAiscatcherUrl = cfg.aiscatcher_url !== undefined ? cfg.aiscatcher_url || "" : aiscatcherUrl;
    if (cfg.aiscatcher_url !== undefined) setAiscatcherUrl(nextAiscatcherUrl);

    let nextHaHost = haMqttHost;
    let nextHaPort = haMqttPort;
    let nextHaUser = haMqttUsername;
    let nextHaPass = haMqttPassword;
    let nextHaTopic = haMqttTopic;
    let nextStandaloneHost = standaloneMqttHost;
    let nextStandalonePort = standaloneMqttPort;
    let nextStandaloneUser = standaloneMqttUsername;
    let nextStandalonePass = standaloneMqttPassword;
    let nextStandaloneTopic = standaloneMqttTopic;
    let nextStandaloneTls = standaloneMqttTls;

    if (activePreset === "HOME_ASSISTANT") {
      if (cfg.mqtt_host !== undefined) { nextHaHost = cfg.mqtt_host || "auto"; setHaMqttHost(nextHaHost); }
      if (cfg.mqtt_port !== undefined) { nextHaPort = String(cfg.mqtt_port || 1883); setHaMqttPort(nextHaPort); }
      if (cfg.mqtt_username !== undefined) { nextHaUser = cfg.mqtt_username || ""; setHaMqttUsername(nextHaUser); }
      if (cfg.mqtt_password !== undefined) { nextHaPass = cfg.mqtt_password || ""; setHaMqttPassword(nextHaPass); }
      if (cfg.mqtt_topic !== undefined) { nextHaTopic = cfg.mqtt_topic || "ais/#, aiscatcher/#"; setHaMqttTopic(nextHaTopic); }
    } else if (activePreset === "MQTT") {
      if (cfg.mqtt_host !== undefined) { nextStandaloneHost = cfg.mqtt_host || ""; setStandaloneMqttHost(nextStandaloneHost); }
      if (cfg.mqtt_port !== undefined) { nextStandalonePort = String(cfg.mqtt_port || 1883); setStandaloneMqttPort(nextStandalonePort); }
      if (cfg.mqtt_username !== undefined) { nextStandaloneUser = cfg.mqtt_username || ""; setStandaloneMqttUsername(nextStandaloneUser); }
      if (cfg.mqtt_password !== undefined) { nextStandalonePass = cfg.mqtt_password || ""; setStandaloneMqttPassword(nextStandalonePass); }
      if (cfg.mqtt_topic !== undefined) { nextStandaloneTopic = cfg.mqtt_topic || "ais/#, aiscatcher/#"; setStandaloneMqttTopic(nextStandaloneTopic); }
      if (cfg.mqtt_tls !== undefined) { nextStandaloneTls = Boolean(cfg.mqtt_tls); setStandaloneMqttTls(nextStandaloneTls); }
    }

    const nextUdpPort =
      cfg.effective_udp_port !== undefined || cfg.udp_port !== undefined
        ? String(cfg.udp_port ?? cfg.effective_udp_port ?? 5001)
        : udpPort;
    setUdpPort(nextUdpPort);

    const nextTcpHost =
      cfg.effective_tcp_host !== undefined || cfg.tcp_host !== undefined
        ? cfg.tcp_host || cfg.effective_tcp_host || "0.0.0.0"
        : tcpHost;
    setTcpHost(nextTcpHost);

    const nextTcpPort =
      cfg.effective_tcp_port !== undefined || cfg.tcp_port !== undefined
        ? String(cfg.tcp_port ?? cfg.effective_tcp_port ?? 5001)
        : tcpPort;
    setTcpPort(nextTcpPort);

    const validModes = new Set(["RADIUS", "BBOX", "NONE"]);
    const rawMode = cfg.geofence_mode?.toUpperCase();
    const nextGeofenceMode = rawMode && validModes.has(rawMode) ? rawMode : "";
    setGeofenceMode(nextGeofenceMode);

    const nextHomeAddress = cfg.home_address !== undefined ? cfg.home_address || "" : homeAddress;
    if (cfg.home_address !== undefined) {
      setHomeAddress(nextHomeAddress);
      setAddressSearchInput(nextHomeAddress);
    }
    const nextHomeLat =
      cfg.home_lat !== undefined
        ? cfg.home_lat !== null
          ? String(cfg.home_lat)
          : ""
        : homeLat;
    if (cfg.home_lat !== undefined) setHomeLat(nextHomeLat);
    const nextHomeLon =
      cfg.home_lon !== undefined
        ? cfg.home_lon !== null
          ? String(cfg.home_lon)
          : ""
        : homeLon;
    if (cfg.home_lon !== undefined) setHomeLon(nextHomeLon);
    const nextRadiusKm = cfg.radius_km !== undefined ? cfg.radius_km : radiusKm;
    if (cfg.radius_km !== undefined) setRadiusKm(nextRadiusKm);
    const nextLatMin = cfg.lat_min !== undefined ? (cfg.lat_min ? String(cfg.lat_min) : "") : latMin;
    if (cfg.lat_min !== undefined) setLatMin(nextLatMin);
    const nextLatMax = cfg.lat_max !== undefined ? (cfg.lat_max ? String(cfg.lat_max) : "") : latMax;
    if (cfg.lat_max !== undefined) setLatMax(nextLatMax);
    const nextLonMin = cfg.lon_min !== undefined ? (cfg.lon_min ? String(cfg.lon_min) : "") : lonMin;
    if (cfg.lon_min !== undefined) setLonMin(nextLonMin);
    const nextLonMax = cfg.lon_max !== undefined ? (cfg.lon_max ? String(cfg.lon_max) : "") : lonMax;
    if (cfg.lon_max !== undefined) setLonMax(nextLonMax);

    const nextSessionTimeout = cfg.session_timeout_minutes !== undefined ? cfg.session_timeout_minutes : sessionTimeout;
    if (cfg.session_timeout_minutes !== undefined) setSessionTimeout(nextSessionTimeout);
    const nextStaleFeedMinutes = cfg.stale_feed_minutes !== undefined ? String(cfg.stale_feed_minutes) : staleFeedMinutes;
    if (cfg.stale_feed_minutes !== undefined) setStaleFeedMinutes(nextStaleFeedMinutes);
    const nextMooredThreshold = cfg.moored_sog_threshold_knots !== undefined ? cfg.moored_sog_threshold_knots : mooredThreshold;
    if (cfg.moored_sog_threshold_knots !== undefined) setMooredThreshold(nextMooredThreshold);
    const nextMooredTimeThreshold = cfg.moored_time_threshold_minutes !== undefined ? cfg.moored_time_threshold_minutes : mooredTimeThreshold;
    if (cfg.moored_time_threshold_minutes !== undefined) setMooredTimeThreshold(nextMooredTimeThreshold);
    const nextIncludeClassB = cfg.include_class_b !== undefined ? cfg.include_class_b : includeClassB;
    if (cfg.include_class_b !== undefined) setIncludeClassB(nextIncludeClassB);
    const nextWatchlist = cfg.vessel_watchlist !== undefined ? cfg.vessel_watchlist || "" : watchlist;
    if (cfg.vessel_watchlist !== undefined) setWatchlist(nextWatchlist);
    const nextBlacklist = cfg.vessel_blacklist !== undefined ? cfg.vessel_blacklist || "" : blacklist;
    if (cfg.vessel_blacklist !== undefined) setBlacklist(nextBlacklist);
    const nextTimezone = (cfg.timezone || (ui.timezone as string) || "Europe/London");
    if (cfg.timezone || ui.timezone) setTimezone(nextTimezone);

    const nextTidesEnabled = cfg.tides_enabled !== undefined ? cfg.tides_enabled : tidesEnabled;
    if (cfg.tides_enabled !== undefined) setTidesEnabled(nextTidesEnabled);
    const nextTideProvider = cfg.tide_provider || tideProvider;
    if (cfg.tide_provider) setTideProvider(nextTideProvider);
    const nextTideStationId = cfg.tide_station_id !== undefined ? cfg.tide_station_id || "" : tideStationId;
    if (cfg.tide_station_id !== undefined) setTideStationId(nextTideStationId);
    const nextTideStationName = cfg.tide_station_name !== undefined ? cfg.tide_station_name || "" : tideStationName;
    if (cfg.tide_station_name !== undefined) setTideStationName(nextTideStationName);
    const nextTideTimeOffsetMin = cfg.tide_time_offset_min !== undefined ? cfg.tide_time_offset_min : tideTimeOffsetMin;
    if (cfg.tide_time_offset_min !== undefined) setTideTimeOffsetMin(nextTideTimeOffsetMin);
    const nextTideDatum = cfg.tide_datum || tideDatum;
    if (cfg.tide_datum) setTideDatum(nextTideDatum);
    const nextTideUnit = cfg.tide_unit || tideUnit;
    if (cfg.tide_unit) setTideUnit(nextTideUnit);
    const nextUkhoApiKey = cfg.ukho_api_key !== undefined ? cfg.ukho_api_key || "" : ukhoApiKey;
    if (cfg.ukho_api_key !== undefined) setUkhoApiKey(nextUkhoApiKey);
    const nextWorldtidesApiKey = cfg.worldtides_api_key !== undefined ? cfg.worldtides_api_key || "" : worldtidesApiKey;
    if (cfg.worldtides_api_key !== undefined) setWorldtidesApiKey(nextWorldtidesApiKey);
    const nextGeminiInsightsEnabled =
      cfg.gemini_insights_enabled !== undefined ? Boolean(cfg.gemini_insights_enabled) : geminiInsightsEnabled;
    if (cfg.gemini_insights_enabled !== undefined) setGeminiInsightsEnabled(nextGeminiInsightsEnabled);
    const nextGeminiApiKey = cfg.gemini_api_key !== undefined ? cfg.gemini_api_key || "" : geminiApiKey;
    if (cfg.gemini_api_key !== undefined) {
      setGeminiApiKey(nextGeminiApiKey);
      if (nextGeminiApiKey === "••••••••") setShowGeminiKey(false);
    }
    if (cfg.has_gemini_api_key !== undefined) setHasGeminiApiKey(Boolean(cfg.has_gemini_api_key));
    const nextGeminiModel = cfg.gemini_model || geminiModel;
    if (cfg.gemini_model) setGeminiModel(nextGeminiModel);
    if (data.gemini_usage !== undefined) setGeminiUsage(data.gemini_usage);
    const nextNoreMcpApiKey = cfg.nore_mcp_api_key !== undefined ? cfg.nore_mcp_api_key || "" : noreMcpApiKey;
    if (cfg.nore_mcp_api_key !== undefined) {
      setNoreMcpApiKey(nextNoreMcpApiKey);
      if (nextNoreMcpApiKey === "••••••••") setShowMcpKey(false);
    }
    if (cfg.has_nore_mcp_api_key !== undefined) setHasNoreMcpApiKey(Boolean(cfg.has_nore_mcp_api_key));

    const nextDailyShipCount = ui.daily_report_ship_count !== undefined ? ui.daily_report_ship_count : dailyShipCount;
    if (ui.daily_report_ship_count !== undefined) setDailyShipCount(nextDailyShipCount);
    const nextDailyAwardsEnabled = ui.daily_report_awards_enabled !== undefined ? Boolean(ui.daily_report_awards_enabled) : dailyAwardsEnabled;
    if (ui.daily_report_awards_enabled !== undefined) setDailyAwardsEnabled(nextDailyAwardsEnabled);
    const nextDailyPriorityTypes = Array.isArray(ui.daily_report_priority_types)
      ? ui.daily_report_priority_types.map((t) => String(t))
      : dailyPriorityTypes;
    if (Array.isArray(ui.daily_report_priority_types)) setDailyPriorityTypes(nextDailyPriorityTypes);
    const nextDailyIncludeFastest = ui.daily_report_include_fastest !== undefined ? Boolean(ui.daily_report_include_fastest) : dailyIncludeFastest;
    if (ui.daily_report_include_fastest !== undefined) setDailyIncludeFastest(nextDailyIncludeFastest);
    const nextDailyIncludeWatchlist = ui.daily_report_include_watchlist !== undefined ? Boolean(ui.daily_report_include_watchlist) : dailyIncludeWatchlist;
    if (ui.daily_report_include_watchlist !== undefined) setDailyIncludeWatchlist(nextDailyIncludeWatchlist);
    const nextDailySortMode =
      ui.daily_report_sort_mode === "largest" ||
      ui.daily_report_sort_mode === "fastest" ||
      ui.daily_report_sort_mode === "balanced"
        ? ui.daily_report_sort_mode
        : dailySortMode;
    if (ui.daily_report_sort_mode !== undefined) setDailySortMode(nextDailySortMode);
    const nextWrappedEnabled = ui.wrapped_enabled !== undefined ? Boolean(ui.wrapped_enabled) : wrappedEnabled;
    if (ui.wrapped_enabled !== undefined) setWrappedEnabled(nextWrappedEnabled);
    const nextWrappedStartMonth = ui.wrapped_start_month !== undefined ? (Number(ui.wrapped_start_month) || 12) : wrappedStartMonth;
    if (ui.wrapped_start_month !== undefined) setWrappedStartMonth(nextWrappedStartMonth);
    const nextWrappedStartDay = ui.wrapped_start_day !== undefined ? (Number(ui.wrapped_start_day) || 20) : wrappedStartDay;
    if (ui.wrapped_start_day !== undefined) setWrappedStartDay(nextWrappedStartDay);
    const nextWrappedDurationDays = ui.wrapped_duration_days !== undefined ? (Number(ui.wrapped_duration_days) || 14) : wrappedDurationDays;
    if (ui.wrapped_duration_days !== undefined) setWrappedDurationDays(nextWrappedDurationDays);
    const nextRelativeHeadingEnabled = ui.relative_heading_enabled !== undefined ? Boolean(ui.relative_heading_enabled) : relativeHeadingEnabled;
    if (ui.relative_heading_enabled !== undefined) setRelativeHeadingEnabled(nextRelativeHeadingEnabled);
    const nextRelativeHeadingPrioritised = ui.relative_heading_prioritised !== undefined ? Boolean(ui.relative_heading_prioritised) : relativeHeadingPrioritised;
    if (ui.relative_heading_prioritised !== undefined) setRelativeHeadingPrioritised(nextRelativeHeadingPrioritised);
    const nextObserverFacingBearing = ui.observer_facing_bearing !== undefined ? (Number(ui.observer_facing_bearing) || 180) : observerFacingBearing;
    if (ui.observer_facing_bearing !== undefined) setObserverFacingBearing(nextObserverFacingBearing);

    setSavedSnapshot(
      JSON.stringify({
        ingestPreset: activePreset,
        ingestMode: nextIngestMode,
        aiscatcherUrl: nextAiscatcherUrl,
        haMqttHost: nextHaHost,
        haMqttPort: nextHaPort,
        haMqttUsername: nextHaUser,
        haMqttPassword: nextHaPass,
        haMqttTopic: nextHaTopic,
        standaloneMqttHost: nextStandaloneHost,
        standaloneMqttPort: nextStandalonePort,
        standaloneMqttUsername: nextStandaloneUser,
        standaloneMqttPassword: nextStandalonePass,
        standaloneMqttTopic: nextStandaloneTopic,
        standaloneMqttTls: nextStandaloneTls,
        udpPort: nextUdpPort,
        tcpHost: nextTcpHost,
        tcpPort: nextTcpPort,
        staleFeedMinutes: nextStaleFeedMinutes,
        geofenceMode: nextGeofenceMode,
        homeAddress: nextHomeAddress,
        homeLat: nextHomeLat,
        homeLon: nextHomeLon,
        radiusKm: nextRadiusKm,
        latMin: nextLatMin,
        latMax: nextLatMax,
        lonMin: nextLonMin,
        lonMax: nextLonMax,
        sessionTimeout: nextSessionTimeout,
        mooredThreshold: nextMooredThreshold,
        mooredTimeThreshold: nextMooredTimeThreshold,
        includeClassB: nextIncludeClassB,
        watchlist: nextWatchlist,
        blacklist: nextBlacklist,
        timezone: nextTimezone,
        dailyShipCount: nextDailyShipCount,
        dailyAwardsEnabled: nextDailyAwardsEnabled,
        dailyPriorityTypes: nextDailyPriorityTypes,
        dailyIncludeFastest: nextDailyIncludeFastest,
        dailyIncludeWatchlist: nextDailyIncludeWatchlist,
        dailySortMode: nextDailySortMode,
        wrappedEnabled: nextWrappedEnabled,
        wrappedStartMonth: nextWrappedStartMonth,
        wrappedStartDay: nextWrappedStartDay,
        wrappedDurationDays: nextWrappedDurationDays,
        relativeHeadingEnabled: nextRelativeHeadingEnabled,
        relativeHeadingPrioritised: nextRelativeHeadingPrioritised,
        observerFacingBearing: nextObserverFacingBearing,
        tidesEnabled: nextTidesEnabled,
        tideProvider: nextTideProvider,
        tideStationId: nextTideStationId,
        tideStationName: nextTideStationName,
        tideTimeOffsetMin: nextTideTimeOffsetMin,
        tideDatum: nextTideDatum,
        tideUnit: nextTideUnit,
        ukhoApiKey: nextUkhoApiKey,
        worldtidesApiKey: nextWorldtidesApiKey,
        geminiInsightsEnabled: nextGeminiInsightsEnabled,
        geminiApiKey: nextGeminiApiKey,
        geminiModel: nextGeminiModel,
        noreMcpApiKey: nextNoreMcpApiKey,
      })
    );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!settingsData) return;
    syncFromSettingsData(settingsData);
  }, [settingsData, syncFromSettingsData]);

  // Keep Gemini usage stats fresh whenever Settings mounts or the Gemini section is expanded
  // (updates only usage counters so unsaved form edits are never overwritten).
  const isGeminiSectionOpen = openSections.includes("gemini_insights");
  useEffect(() => {
    let active = true;
    const refreshGeminiUsage = async () => {
      try {
        const res = await adminFetch(apiUrl("/api/settings"), undefined, {
          suppressAuthPrompt: true,
        });
        if (!res.ok || !active) return;
        const data = (await res.json()) as SettingsResponse;
        if (active && data.gemini_usage) {
          setGeminiUsage(data.gemini_usage);
        }
      } catch {
        // ignore transient network errors
      }
    };
    refreshGeminiUsage();
    return () => {
      active = false;
    };
  }, [isGeminiSectionOpen]);

  const handleDiscardChanges = () => {
    if (!settingsData) return;
    syncFromSettingsData(settingsData);
    toast.info("Changes discarded");
  };

  // Dynamically load candidate tide stations near the current coordinate center
  useEffect(() => {
    let active = true;
    const fetchStations = async () => {
      const lat = parseFloat(homeLat);
      const lon = parseFloat(homeLon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        if (active) setStationCandidates([]);
        return;
      }
      setLoadingStations(true);
      try {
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
  const handleDetectLocation = async () => {
    const fallbackToIpLocation = async (geoErrMsg: string) => {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        const res = await fetch("https://get.geojs.io/v1/ip/geo.json", {
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (res.ok) {
          const data = await res.json();
          const lat = parseFloat(data.latitude);
          const lon = parseFloat(data.longitude);
          if (Number.isFinite(lat) && Number.isFinite(lon)) {
            setHomeLat(lat.toFixed(6));
            setHomeLon(lon.toFixed(6));
            setHomeAddress("");
            setAddressSearchInput("");
            setDetectingLocation(false);
            setGeocodeCandidates([]);
            toast.success(
              `Approximate location detected (${lat.toFixed(4)}, ${lon.toFixed(4)}). Refine with Lookup if needed.`
            );
            return;
          }
        }
      } catch {
        // ignore IP fallback error
      }
      setDetectingLocation(false);
      toast.error(geoErrMsg);
    };

    setDetectingLocation(true);
    if (!navigator.geolocation) {
      await fallbackToIpLocation("Geolocation is not supported by your current browser.");
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        setHomeLat(lat.toFixed(6));
        setHomeLon(lon.toFixed(6));
        setHomeAddress("");
        setAddressSearchInput("");
        setDetectingLocation(false);
        setGeocodeCandidates([]);
        toast.success(`Home set to current GPS coordinates (${lat.toFixed(4)}, ${lon.toFixed(4)})`);
      },
      (err) => {
        let msg = "Could not detect device location.";
        if (!window.isSecureContext && window.location.hostname !== "localhost" && window.location.hostname !== "127.0.0.1") {
          msg = "Browser GPS requires HTTPS (or localhost).";
        } else if (err.code === 1) {
          msg = "Location permission denied. Please allow location permissions in your browser.";
        } else if (err.code === 2) {
          msg = "Device location unavailable.";
        } else if (err.code === 3) {
          msg = "Location detection timed out.";
        }
        void fallbackToIpLocation(msg);
      },
      { timeout: 10000, enableHighAccuracy: false, maximumAge: 300000 }
    );
  };

  // Auto-calculate tidal time offset handler
  const handleAutoCalculateOffset = async () => {
    setAutoCalculatingOffset(true);
    try {
      const lat = parseFloat(homeLat) || 51.05;
      const lon = parseFloat(homeLon) || 1.5;
      const effectiveStationId = tideStationId || stationCandidates[0]?.id || "";
      const stParam = effectiveStationId ? `&station_id=${encodeURIComponent(effectiveStationId)}` : "";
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

  // Scan local network for AIS-catcher Web UI (:8100/:8080/:80) or TCP server (:5057/:10110)
  const handleDiscoverAiscatcher = async () => {
    setScanningAiscatcher(true);
    setAiscatcherScanResults(null);
    setAiscatcherTestResult(null);
    try {
      const res = await adminFetch(apiUrl("/api/settings/discover-aiscatcher"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hint_host: window.location.hostname }),
      });
      const data = await res.json();
      setAiscatcherScanResults(data);
      if (data.found && Array.isArray(data.sources) && data.sources.length > 0) {
        const best = data.sources[0];
        if (ingestMode === "AUTO") {
          toast.success(
            `Auto-Detect found ${best.label}${typeof best.ship_count === "number" ? ` (${best.ship_count} ships)` : ""}!`
          );
        } else if (best.type === "aiscatcher_http" && best.url) {
          setIngestMode("AISCATCHER_HTTP");
          setAiscatcherUrl(best.url);
          toast.success(`Found ${best.label}! Selected for live polling.`);
        } else if (best.type === "tcp_connect") {
          setIngestMode("TCP_CONNECT");
          setTcpHost(best.host);
          setTcpPort(String(best.port));
          toast.success(`Found ${best.label}!`);
        }
      } else {
        toast.info(data.message || "No AIS-catcher server detected on your LAN.");
      }
    } catch (err) {
      toast.error(`Network scan failed: ${String(err)}`);
    } finally {
      setScanningAiscatcher(false);
    }
  };

  // Test user-entered AIS-catcher Web UI URL
  const handleTestAiscatcher = async () => {
    setTestingAiscatcher(true);
    setAiscatcherTestResult(null);
    try {
      const res = await adminFetch(apiUrl("/api/settings/test-aiscatcher"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ aiscatcher_url: aiscatcherUrl.trim() }),
      });
      const data = await res.json();
      setAiscatcherTestResult({
        ok: Boolean(data.ok),
        message: data.message || (data.ok ? "Connected!" : "Connection failed."),
      });
      if (data.ok) {
        toast.success(data.message || "AIS-catcher verified!");
      } else {
        toast.error(data.message || "Could not connect to AIS-catcher.");
      }
    } catch (err) {
      toast.error(`Test failed: ${String(err)}`);
    } finally {
      setTestingAiscatcher(false);
    }
  };

  // Auto-detect Home Assistant Mosquitto broker on local network
  const handleDiscoverHaMqtt = async () => {
    setDiscoveringMqtt(true);
    setHaTestResult(null);
    try {
      const res = await adminFetch(apiUrl("/api/settings/discover-mqtt"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mqtt_port: parseInt(haMqttPort, 10) || 1883 }),
      });
      const data = await res.json();
      if (data.found && data.host) {
        setHaMqttHost(data.host);
        setHaTestResult({ ok: true, message: data.message, resolved_host: data.host });
        toast.success(`Found broker at ${data.host}:${data.port}`);
      } else {
        setHaTestResult({ ok: false, message: data.message || "No local broker detected." });
        toast.info(data.message || "No local Home Assistant broker detected.");
      }
    } catch (err) {
      toast.error(`Discovery failed: ${String(err)}`);
    } finally {
      setDiscoveringMqtt(false);
    }
  };

  // Test MQTT broker connection and topic subscription live
  const handleTestMqttConnection = async (target: "HOME_ASSISTANT" | "MQTT") => {
    setTestingMqtt(true);
    const isHa = target === "HOME_ASSISTANT";
    if (isHa) {
      setHaTestResult(null);
    } else {
      setStandaloneTestResult(null);
    }
    try {
      const host = isHa ? haMqttHost.trim() || "auto" : standaloneMqttHost.trim();
      const port = parseInt(isHa ? haMqttPort : standaloneMqttPort, 10) || 1883;
      const username = (isHa ? haMqttUsername : standaloneMqttUsername).trim() || null;
      const password = isHa ? haMqttPassword : standaloneMqttPassword;
      const tls = isHa ? false : standaloneMqttTls;
      const topic = (isHa ? haMqttTopic : standaloneMqttTopic).trim() || "ais/#, aiscatcher/#";

      const res = await adminFetch(apiUrl("/api/settings/test-mqtt"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mqtt_host: host,
          mqtt_port: port,
          mqtt_username: username,
          mqtt_password: password,
          mqtt_tls: tls,
          mqtt_topic: topic,
        }),
      });
      const data = await res.json();
      const resultObj = {
        ok: Boolean(data.ok),
        message: data.message || (data.ok ? "Connection successful!" : "Connection failed."),
        resolved_host: data.resolved_host,
      };
      if (isHa) {
        setHaTestResult(resultObj);
      } else {
        setStandaloneTestResult(resultObj);
      }
      if (data.ok) {
        toast.success(data.message || "MQTT connection verified!");
      } else {
        if (data.auth_rejected && isHa) {
          setShowHaGuide(true);
        }
        toast.error(data.message || "MQTT connection test failed");
      }
    } catch (err) {
      toast.error(`Connection test failed: ${String(err)}`);
    } finally {
      setTestingMqtt(false);
    }
  };

  // Save Settings handler
  const handleSaveSettings = async () => {
    if (geofenceMode === "BBOX") {
      const parsedLatMin = parseFloat(latMin);
      const parsedLatMax = parseFloat(latMax);
      const parsedLonMin = parseFloat(lonMin);
      const parsedLonMax = parseFloat(lonMax);
      const allFinite =
        latMin.trim() !== "" &&
        latMax.trim() !== "" &&
        lonMin.trim() !== "" &&
        lonMax.trim() !== "" &&
        Number.isFinite(parsedLatMin) &&
        Number.isFinite(parsedLatMax) &&
        Number.isFinite(parsedLonMin) &&
        Number.isFinite(parsedLonMax);

      if (!allFinite) {
        const msg = "Please enter all 4 bounding box coordinates (Min/Max Lat and Min/Max Lon).";
        setBboxError(msg);
        setOpenSections((prev) => (prev.includes("geofence") ? prev : [...prev, "geofence"]));
        toast.error(msg);
        return;
      }

      if (
        parsedLatMin < -90 ||
        parsedLatMin > 90 ||
        parsedLatMax < -90 ||
        parsedLatMax > 90 ||
        parsedLonMin < -180 ||
        parsedLonMin > 180 ||
        parsedLonMax < -180 ||
        parsedLonMax > 180
      ) {
        const msg = "Coordinates must be valid latitudes (-90 to 90) and longitudes (-180 to 180).";
        setBboxError(msg);
        setOpenSections((prev) => (prev.includes("geofence") ? prev : [...prev, "geofence"]));
        toast.error(msg);
        return;
      }
      setBboxError(null);
    } else {
      setBboxError(null);
    }

    setSaving(true);
    try {
      const effectiveMode =
        ingestPreset === "NONE"
          ? "NONE"
          : ingestPreset === "HOME_ASSISTANT"
            ? "AUTO"
            : ingestPreset === "MQTT"
              ? "MQTT"
              : ingestMode === "MQTT" || ingestMode === "NONE"
                ? "AISCATCHER_HTTP"
                : ingestMode;

      const effectiveMqttHost =
        ingestPreset === "NONE" || ingestPreset === "AISCATCHER"
          ? "disabled"
          : ingestPreset === "HOME_ASSISTANT"
            ? haMqttHost.trim() || "auto"
            : standaloneMqttHost.trim() || "localhost";

      const payload: Record<string, unknown> = {
        ingest_source_preset: ingestPreset,
        ingest_mode: effectiveMode,
        aiscatcher_url: aiscatcherUrl.trim() || null,
        mqtt_host: effectiveMqttHost,
        mqtt_port: parseInt(ingestPreset === "HOME_ASSISTANT" ? haMqttPort : standaloneMqttPort, 10) || 1883,
        mqtt_username: (ingestPreset === "HOME_ASSISTANT" ? haMqttUsername : standaloneMqttUsername).trim() || null,
        mqtt_password: ingestPreset === "HOME_ASSISTANT" ? haMqttPassword : standaloneMqttPassword,
        mqtt_topic: (ingestPreset === "HOME_ASSISTANT" ? haMqttTopic : standaloneMqttTopic).trim() || "ais/#, aiscatcher/#",
        mqtt_tls: ingestPreset === "HOME_ASSISTANT" ? false : standaloneMqttTls,
        udp_port: parseInt(udpPort, 10) || 5001,
        tcp_host: tcpHost.trim() || "0.0.0.0",
        tcp_port: parseInt(tcpPort, 10) || 5001,
        geofence_mode: geofenceMode || "AUTO",
        home_address: homeAddress.trim() || null,
        home_lat: Number.isFinite(parseFloat(homeLat)) ? parseFloat(homeLat) : null,
        home_lon: Number.isFinite(parseFloat(homeLon)) ? parseFloat(homeLon) : null,
        radius_km: radiusKm,
        session_timeout_minutes: sessionTimeout,
        stale_feed_minutes: Number.isNaN(parseInt(staleFeedMinutes, 10))
          ? 60
          : parseInt(staleFeedMinutes, 10),
        moored_sog_threshold_knots: mooredThreshold,
        moored_time_threshold_minutes: mooredTimeThreshold,
        include_class_b: includeClassB,
        vessel_watchlist: watchlist,
        vessel_blacklist: blacklist,
        timezone: timezone,
        daily_report_ship_count: dailyShipCount,
        daily_report_awards_enabled: dailyAwardsEnabled,
        daily_report_priority_types: dailyPriorityTypes,
        daily_report_include_fastest: dailyIncludeFastest,
        daily_report_include_watchlist: dailyIncludeWatchlist,
        daily_report_sort_mode: dailySortMode,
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
        gemini_insights_enabled: geminiInsightsEnabled,
        gemini_api_key: geminiApiKey.trim() || null,
        gemini_model: geminiModel,
        nore_mcp_api_key: noreMcpApiKey.trim() || null,
      };

      if (geofenceMode === "BBOX") {
        payload.lat_min = latMin ? parseFloat(latMin) : null;
        payload.lat_max = latMax ? parseFloat(latMax) : null;
        payload.lon_min = lonMin ? parseFloat(lonMin) : null;
        payload.lon_max = lonMax ? parseFloat(lonMax) : null;
      }

      const res = await adminFetch(apiUrl("/api/settings"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        toast.error(data.detail || "Failed to update settings");
      } else {
        toast.success("Saved");
        onRefresh();
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleTestGeminiKey = async () => {
    setTestingGeminiKey(true);
    setGeminiTestResult(null);
    try {
      const res = await adminFetch(apiUrl("/api/settings/test-gemini"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gemini_api_key: geminiApiKey.trim() || undefined,
          gemini_model: geminiModel,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data.detail || "Gemini API key test failed.";
        setGeminiTestResult({ ok: false, message: msg });
        toast.error(msg);
      } else {
        const msg = data.message || "Connected to Gemini.";
        setGeminiTestResult({ ok: true, message: msg });
        toast.success(msg);
      }
    } catch (err) {
      const msg = String(err);
      setGeminiTestResult({ ok: false, message: msg });
      toast.error(msg);
    } finally {
      setTestingGeminiKey(false);
    }
  };

  const handlePurgeInsights = async () => {
    setClearingInsights(true);
    try {
      const res = await adminFetch(apiUrl("/api/insights/purge"), {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.detail || "Failed to clear cached insights");
      } else {
        if (data.gemini_usage) setGeminiUsage(data.gemini_usage);
        toast.success(data.message || "Cleared cached vessel insights.");
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setClearingInsights(false);
    }
  };

  const handleResetInsightUsage = async () => {
    setResettingInsightUsage(true);
    try {
      const res = await adminFetch(apiUrl("/api/insights/usage/reset"), {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.detail || "Failed to reset usage counters");
      } else {
        if (data.gemini_usage) setGeminiUsage(data.gemini_usage);
        toast.success("Reset Gemini usage counters.");
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setResettingInsightUsage(false);
    }
  };

  const clearLocalPreferences = () => {
    const localKeys = [
      "nore_theme",
      "nore_dashboard_layout",
      "nore_show_bbox",
      "nore_locked_view",
      "nore_map_minimized",
      "nore_story_last_viewed",
      "nore_onboarding_dismissed",
      "shipsy_theme",
      "shipsy_dashboard_layout",
      "shipsy_show_bbox",
      "shipsy_locked_view",
      "shipsy_map_minimized",
      "shipsy_story_last_viewed",
      "shipsy_onboarding_dismissed",
    ];
    for (const key of localKeys) {
      try {
        localStorage.removeItem(key);
      } catch {
        // ignore storage errors
      }
    }
  };

  // Reset all settings to fresh-install defaults (mirrors simulator factory reset)
  const handleResetSettings = async () => {
    setResetting(true);
    try {
      const res = await adminFetch(apiUrl("/api/settings/factory-reset"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });

      const data = await res.json();
      if (!res.ok) {
        toast.error(data.detail || "Failed to reset settings");
      } else {
        clearLocalPreferences();
        setResetDialogOpen(false);
        setResetConfirmText("");
        toast.success(data.message || "All settings reset to defaults!");
        setTimeout(() => {
          window.location.reload();
        }, 400);
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setResetting(false);
    }
  };

  // Clear all ships, sessions, and cached/blacklisted photos from the database
  const handlePurgeDatabase = async () => {
    setPurging(true);
    try {
      const res = await adminFetch(apiUrl("/api/system/purge"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.detail || "Failed to clear database");
      } else {
        setPurgeDialogOpen(false);
        setDeleteConfirmText("");
        toast.success(data.message || "All ships cleared from database!");
        onRefresh();
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setPurging(false);
    }
  };

  // Generic debug action runner
  const runDebugAction = async (action: string, extra: Record<string, unknown> = {}) => {
    setActionBusy(true);
    try {
      const res = await adminFetch(apiUrl("/api/debug/action"), {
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

  // Full factory reset of all backend, UI, and browser settings (simulator)
  const handleFactoryResetSettings = async () => {
    setActionBusy(true);
    try {
      const res = await adminFetch(apiUrl("/api/debug/action"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "factory_reset_settings" }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.detail || "Factory reset failed");
      } else {
        clearLocalPreferences();
        toast.success(data.message || "All settings factory-reset to defaults!");
        setTimeout(() => {
          window.location.reload();
        }, 400);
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
      const res = await adminFetch(apiUrl("/api/photos/custom"), { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) toast.error(data.detail || "Failed to delete custom photos");
      else {
        setDeletePhotosDialogOpen(false);
        setDeletePhotosConfirmText("");
        toast.success(data.message || "Custom ship photos deleted");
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
      const res = await adminFetch(apiUrl("/api/transits/deduplicate/preview"));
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
      const res = await adminFetch(apiUrl("/api/transits/deduplicate"), {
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

  const waitForServerReconnect = async (onTimeout: () => void) => {
    await new Promise((resolve) => setTimeout(resolve, 2000));

    let attempts = 0;
    const maxAttempts = 30;
    const interval = setInterval(async () => {
      attempts++;
      try {
        const res = await fetch(apiUrl("/api/health"), { cache: "no-store" });
        if (res.ok) {
          clearInterval(interval);
          toast.success("Nore is back online! Refreshing dashboard...");
          setTimeout(() => {
            window.location.reload();
          }, 800);
        }
      } catch {
        // Keep waiting
      }

      if (attempts >= maxAttempts) {
        clearInterval(interval);
        onTimeout();
        toast.error("Restart taking longer than expected. Please refresh page manually.");
      }
    }, 1000);
  };

  // Download SQLite database backup
  const handleDownloadBackup = async () => {
    setDownloadingBackup(true);
    try {
      const res = await adminFetch(apiUrl("/api/system/backup"));
      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || "Failed to download database backup.");
      }
      const blob = await res.blob();
      const disposition = res.headers.get("content-disposition") || "";
      const match = disposition.match(/filename="?([^"]+)"?/i);
      const filename =
        match?.[1] || `ais_records_backup_${new Date().toISOString().slice(0, 10)}.db`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success("Database backup downloaded.");
    } catch (err) {
      toast.error(String(err));
    } finally {
      setDownloadingBackup(false);
    }
  };

  // Restore SQLite database from uploaded .db backup
  const handleRestoreBackup = async () => {
    if (!restoreFile) return;
    setRestoringBackup(true);
    setRestoreDialogOpen(false);
    try {
      const res = await adminFetch(apiUrl("/api/system/restore"), {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: restoreFile,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || "Failed to restore database backup.");
      }
      toast.success(data.message || "Database restored. Restarting server...");
      setRestoreFile(null);
      if (restoreInputRef.current) restoreInputRef.current.value = "";
      await waitForServerReconnect(() => setRestoringBackup(false));
    } catch (err) {
      setRestoringBackup(false);
      toast.error(String(err));
    }
  };

  // Restart server
  const handleRestart = async () => {
    setRestarting(true);
    try {
      await adminFetch(apiUrl("/api/system/restart"), { method: "POST" });
      toast.info("Nore server is restarting. Automatically reconnecting...");
    } catch {
      toast.info("Restart command sent. Waiting for Nore to reconnect...");
    }

    await waitForServerReconnect(() => setRestarting(false));
  };

  const photoStats = settingsData?.photo_library;
  const dbStats = settingsData?.database;
  const enableDebug = Boolean(settingsData?.config?.enable_debug);
  const enableWrapped = settingsData?.config?.enable_wrapped !== false;
  const nearestPrimary = stationCandidates.find((s) => s.is_primary !== false) || stationCandidates[0];
  const ingestorDetails =
    ingestion?.details ?? settingsData?.config?.ingestor_details ?? "";
  const totalMessagesReceived =
    ingestion?.total_messages_received ??
    settingsData?.config?.total_messages_received ??
    0;
  const rawIngestorStatus =
    ingestion?.status ?? settingsData?.config?.ingestor_status ?? "Listening";
  const isNoSourceSelected =
    ingestPreset === "NONE" || rawIngestorStatus === "No Source Selected";
  const isConnectedOrReceiving =
    !isNoSourceSelected &&
    (rawIngestorStatus === "Receiving Data" ||
      totalMessagesReceived > 0 ||
      ingestorDetails.includes("Connected"));
  const ingestorStatus = isNoSourceSelected
    ? "No Source Selected"
    : isConnectedOrReceiving
      ? "Receiving Data"
      : ingestorDetails.includes("Reconnecting")
        ? "Reconnecting"
        : rawIngestorStatus;
  const ingestSourceLabel = (() => {
    if (isNoSourceSelected) return "No Source Selected";
    const preset = (ingestion?.source_preset || ingestPreset || "").toUpperCase();
    if (preset === "AISCATCHER") return "AIS-catcher";
    if (preset === "HOME_ASSISTANT") return "Home Assistant Broker";
    if (preset === "MQTT") return "MQTT Broker";
    if (preset === "STREAM") return "AISStream";
    return "AIS Receiver";
  })();
  const lastPacketTime = ingestion?.last_message_time || null;
  const positionMessagesProcessed = ingestion?.position_messages_processed ?? 0;
  const outsideGeofenceDropped = ingestion?.outside_geofence_dropped ?? 0;
  const ingestModeLabel = (() => {
    const mode = (ingestion?.mode || ingestMode || "").toUpperCase();
    if (mode === "AISCATCHER_HTTP") return "HTTP Poll";
    if (mode === "UDP") return "UDP Stream";
    if (mode === "TCP" || mode === "TCP_LISTEN") return "TCP Server";
    if (mode === "TCP_CONNECT") return "TCP Client";
    if (mode === "MQTT" || mode === "MOSQUITTO" || mode === "MOSQUITO") return "MQTT";
    if (mode === "AUTO") return "Auto";
    if (mode === "NONE") return "None";
    return mode || "—";
  })();
  const hasTrackingArea =
    geofenceMode === "RADIUS" ||
    geofenceMode === "BBOX" ||
    geofenceMode === "NONE";
  const hasHomeLocation =
    (homeLat.trim() !== "" && homeLon.trim() !== "") ||
    (geofenceMode === "BBOX" &&
      latMin.trim() !== "" &&
      latMax.trim() !== "" &&
      lonMin.trim() !== "" &&
      lonMax.trim() !== "");

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-24">
      {/* Top Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border/80 pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2.5">
            <Sliders className="h-6 w-6 text-sky-400" />
            <span>Settings</span>
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1">
            Manage your AIS feed, tracking area, display, and system tools.
          </p>
        </div>

        <Button variant="outline" size="sm" onClick={onNavigateDashboard} className="h-9 gap-1.5">
          <ArrowLeft className="h-4 w-4" />
          <span>Dashboard</span>
        </Button>
      </div>

      {/* Accordion Settings List */}
      <Accordion
        type="multiple"
        value={openSections}
        onValueChange={setOpenSections}
        className="space-y-6"
      >
        {/* ================================================================
            GROUP 1: CONNECTION & AREA
            ================================================================ */}
        <div className="space-y-2">
          <div className="px-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Connection &amp; Area
          </div>
          <div className="rounded-xl border border-border/80 bg-card/60 backdrop-blur-sm divide-y divide-border/60 shadow-sm overflow-hidden">
          {/* ================================================================
              SECTION 0: AIS DATA SOURCE & FEED CONFIGURATION
              ================================================================ */}
          <AccordionItem value="data_source">
            <AccordionTrigger>
              <div className="flex flex-wrap items-center justify-between gap-2 w-full pr-2">
                <div className="space-y-0.5 text-left">
                  <div className="flex items-center gap-2 text-sm sm:text-base font-semibold text-foreground">
                    <Radio className="h-4 w-4 text-sky-400 shrink-0" />
                    <span>AIS Data Source</span>
                  </div>
                </div>
                <Badge
                  variant="outline"
                  className={
                    isNoSourceSelected
                      ? "text-[11px] font-medium border-rose-500/50 text-rose-600 dark:text-rose-400 bg-rose-500/10"
                      : isConnectedOrReceiving
                        ? "text-[11px] font-medium border-emerald-500/40 text-emerald-400 bg-emerald-500/10"
                        : "text-[11px] font-medium border-amber-500/40 text-amber-400 bg-amber-500/10"
                  }
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full mr-1.5 inline-block ${
                      isNoSourceSelected
                        ? "bg-rose-500"
                        : isConnectedOrReceiving
                          ? "bg-emerald-400 animate-pulse"
                          : "bg-amber-400"
                    }`}
                  />
                  {isNoSourceSelected ? "No Source Selected" : ingestorStatus}
                </Badge>
              </div>
            </AccordionTrigger>
            <AccordionContent className="space-y-5 px-3 sm:px-6 pt-2 pb-6 border-t border-border/40 bg-background/30">
              {/* Live Ingest Status Banner */}
              <div className="rounded-lg border border-border/70 bg-card min-w-0 max-w-full overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                        isNoSourceSelected
                          ? "bg-rose-500"
                          : isConnectedOrReceiving
                            ? "bg-emerald-400"
                            : "bg-amber-400"
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground truncate">
                        <span>{ingestSourceLabel}</span>
                        {!isNoSourceSelected && (
                          <>
                            <span className="text-muted-foreground font-normal">·</span>
                            <span
                              className={
                                isConnectedOrReceiving
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-amber-600 dark:text-amber-400"
                              }
                            >
                              {ingestorStatus}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Badge variant="secondary" className="text-[11px] font-mono">
                      {totalMessagesReceived.toLocaleString()} msgs
                    </Badge>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setIngestInfoExpanded((prev) => !prev)}
                      className="h-6 px-2 text-[11px] text-muted-foreground hover:text-foreground gap-1"
                    >
                      <span>More info</span>
                      {ingestInfoExpanded ? (
                        <ChevronUp className="h-3 w-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3" />
                      )}
                    </Button>
                  </div>
                </div>
                {ingestInfoExpanded && (
                  <div className="grid grid-cols-2 sm:grid-cols-[minmax(0,1.7fr)_repeat(3,minmax(0,1fr))] gap-x-4 gap-y-2 border-t border-border/60 bg-muted/30 px-3.5 py-2.5 text-[11px]">
                    <div className="col-span-2 sm:col-span-1 min-w-0">
                      <div className="text-muted-foreground">Last Packet</div>
                      <div className="font-mono font-medium text-foreground whitespace-normal break-words">
                        {lastPacketTime
                          ? `${formatRelativeTime(lastPacketTime)} (${formatShortTime(lastPacketTime)})`
                          : "None yet"}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-muted-foreground">Position Reports</div>
                      <div className="font-mono font-medium text-foreground">
                        {positionMessagesProcessed.toLocaleString()}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-muted-foreground">Outside Area</div>
                      <div className="font-mono font-medium text-foreground">
                        {outsideGeofenceDropped.toLocaleString()}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-muted-foreground">Transport</div>
                      <div className="font-mono font-medium text-foreground truncate">
                        {ingestModeLabel}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Source Selector Cards */}
              <div className="space-y-2">
                <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Connection Method
                </Label>
                <div className="grid grid-cols-1 gap-2.5">
                  {/* Card 1: AIS-catcher (Direct) */}
                  <button
                    type="button"
                    onClick={() => {
                      setIngestPreset("AISCATCHER");
                      if (ingestMode === "MQTT" || ingestMode === "NONE") {
                        setIngestMode("AUTO");
                      }
                    }}
                    className={`flex items-start gap-3 rounded-lg border p-3.5 text-left transition-all min-w-0 max-w-full overflow-hidden ${
                      ingestPreset === "AISCATCHER"
                        ? "border-sky-500 bg-sky-500/10 shadow-sm"
                        : "border-border/70 bg-card hover:border-border hover:bg-accent/40"
                    }`}
                  >
                    <div
                      className={`mt-0.5 rounded-md p-2 shrink-0 ${
                        ingestPreset === "AISCATCHER"
                          ? "bg-sky-500/20 text-sky-400"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      <Plug className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs sm:text-sm font-semibold text-foreground">
                          AIS-catcher
                        </span>
                        {ingestPreset === "AISCATCHER" && (
                          <Badge className="text-[10px] px-1.5 py-0 h-4 bg-sky-500/20 text-sky-400 border-sky-500/30">
                            Active
                          </Badge>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
                        Connect directly to AIS-catcher on your local network.
                      </p>
                    </div>
                  </button>
                </div>
              </div>

              {/* ============================================================
                  MODE A: HOME ASSISTANT (MOSQUITTO) CONFIGURATION
                  ============================================================ */}
              {ingestPreset === "HOME_ASSISTANT" && (
                <div className="space-y-4 rounded-lg border border-border/70 bg-card p-4 min-w-0 max-w-full overflow-hidden">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border/50 pb-3">
                    <div>
                      <div className="text-xs font-semibold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                        <Home className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                        <span>Home Assistant Mosquitto Broker</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Leave host as <code className="text-foreground font-mono">auto</code> to automatically find Home Assistant on your network, or enter its IP.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleDiscoverHaMqtt}
                      disabled={discoveringMqtt}
                      className="h-8 text-xs gap-1.5 shrink-0 self-start sm:self-center"
                    >
                      {discoveringMqtt ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Search className="h-3.5 w-3.5 text-sky-400" />
                      )}
                      <span>{discoveringMqtt ? "Scanning..." : "Auto-Detect Broker"}</span>
                    </Button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="ha-mqtt-host" className="text-xs">
                        Home Assistant Host / IP
                      </Label>
                      <Input
                        id="ha-mqtt-host"
                        type="text"
                        placeholder="auto or homeassistant.local"
                        value={haMqttHost}
                        onChange={(e) => setHaMqttHost(e.target.value)}
                        className="text-xs bg-background font-mono"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="ha-mqtt-user" className="text-xs">
                        MQTT Username
                      </Label>
                      <Input
                        id="ha-mqtt-user"
                        type="text"
                        placeholder="Same login as your AIS feeder"
                        value={haMqttUsername}
                        onChange={(e) => setHaMqttUsername(e.target.value)}
                        className="text-xs bg-background"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="ha-mqtt-pass" className="text-xs">
                        MQTT Password
                      </Label>
                      <Input
                        id="ha-mqtt-pass"
                        type="password"
                        placeholder="HA / Mosquitto password"
                        value={haMqttPassword}
                        onChange={(e) => setHaMqttPassword(e.target.value)}
                        className="text-xs bg-background"
                      />
                    </div>
                  </div>

                  {/* Collapsible Advanced Options & Quick Setup Guide */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setShowHaAdvanced((v) => !v)}
                        className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors"
                      >
                        {showHaAdvanced ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                        <span>Advanced Port & Topics ({haMqttPort || 1883})</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowHaGuide((v) => !v)}
                        className="text-xs text-sky-400 hover:text-sky-300 flex items-center gap-1 transition-colors"
                      >
                        <HelpCircle className="h-3.5 w-3.5" />
                        <span>{showHaGuide ? "Hide Setup Guide" : "How do I find my HA credentials?"}</span>
                      </button>
                    </div>

                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => handleTestMqttConnection("HOME_ASSISTANT")}
                      disabled={testingMqtt}
                      className="h-8 text-xs gap-1.5"
                    >
                      {testingMqtt ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                      )}
                      <span>{testingMqtt ? "Testing..." : "Test Connection"}</span>
                    </Button>
                  </div>

                  {showHaAdvanced && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-border/50">
                      <div className="space-y-1.5">
                        <Label htmlFor="ha-mqtt-port" className="text-xs">
                          Broker Port
                        </Label>
                        <Input
                          id="ha-mqtt-port"
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          value={haMqttPort}
                          onChange={(e) => setHaMqttPort(sanitizeDigits(e.target.value))}
                          className="text-xs bg-background font-mono"
                        />
                      </div>
                      <div className="space-y-1.5 sm:col-span-2">
                        <Label htmlFor="ha-mqtt-topic" className="text-xs">
                          Subscribed AIS Topics (comma-separated)
                        </Label>
                        <Input
                          id="ha-mqtt-topic"
                          type="text"
                          placeholder="ais/#, aiscatcher/#"
                          value={haMqttTopic}
                          onChange={(e) => setHaMqttTopic(e.target.value)}
                          className="text-xs bg-background font-mono"
                        />
                      </div>
                    </div>
                  )}

                  {showHaGuide && (
                    <div className="rounded-md border border-sky-500/30 bg-sky-500/5 p-3 text-xs space-y-1.5 text-muted-foreground">
                      <div className="font-semibold text-foreground">
                        Quick Setup for Home Assistant (Mosquitto Add-on):
                      </div>
                      <ol className="list-decimal list-inside space-y-1">
                        <li>
                          In Home Assistant, go to <strong>Settings → People → Users</strong> and create or use a dedicated user (e.g. <code className="text-foreground">mqtt</code>).
                        </li>
                        <li>
                          Ensure your AIS feeder (such as <strong>AIS-catcher</strong>) publishes JSON messages to your broker under <code className="text-foreground">ais/#</code> or <code className="text-foreground">aiscatcher/#</code>.
                        </li>
                        <li>
                          Click <strong>Test Connection</strong> above to verify Nore can reach Mosquitto, then click <strong>Save Settings</strong>.
                        </li>
                      </ol>
                    </div>
                  )}

                  {haTestResult && (
                    <div
                      className={`rounded-md border px-3 py-2 text-xs flex items-center gap-2 ${
                        haTestResult.ok
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                      }`}
                    >
                      {haTestResult.ok ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                      ) : (
                        <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
                      )}
                      <span>{haTestResult.message}</span>
                    </div>
                  )}
                </div>
              )}

              {/* ============================================================
                  MODE B: STANDALONE / EXTERNAL MQTT BROKER CONFIGURATION
                  ============================================================ */}
              {ingestPreset === "MQTT" && (
                <div className="space-y-4 rounded-lg border border-border/70 bg-card p-4 min-w-0 max-w-full overflow-hidden">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border/50 pb-3">
                    <div>
                      <div className="text-xs font-semibold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                        <Server className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                        <span>Standalone MQTT Broker Settings</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Configure connection details for a dedicated local or cloud MQTT broker.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => handleTestMqttConnection("MQTT")}
                      disabled={testingMqtt}
                      className="h-8 text-xs gap-1.5 shrink-0 self-start sm:self-center"
                    >
                      {testingMqtt ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                      )}
                      <span>{testingMqtt ? "Testing..." : "Test Connection"}</span>
                    </Button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="mqtt-host" className="text-xs">
                        Broker Hostname or IP Address
                      </Label>
                      <Input
                        id="mqtt-host"
                        type="text"
                        placeholder="e.g. 192.168.1.50 or mqtt.example.com"
                        value={standaloneMqttHost}
                        onChange={(e) => setStandaloneMqttHost(e.target.value)}
                        className="text-xs bg-background font-mono"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="mqtt-port" className="text-xs">
                        Port
                      </Label>
                      <Input
                        id="mqtt-port"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        placeholder="1883"
                        value={standaloneMqttPort}
                        onChange={(e) => setStandaloneMqttPort(sanitizeDigits(e.target.value))}
                        className="text-xs bg-background font-mono"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="mqtt-user" className="text-xs">
                        Username <span className="text-muted-foreground font-normal">(Leave blank if anonymous)</span>
                      </Label>
                      <Input
                        id="mqtt-user"
                        type="text"
                        placeholder="Optional username"
                        value={standaloneMqttUsername}
                        onChange={(e) => setStandaloneMqttUsername(e.target.value)}
                        className="text-xs bg-background"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="mqtt-pass" className="text-xs">
                        Password <span className="text-muted-foreground font-normal">(Optional)</span>
                      </Label>
                      <Input
                        id="mqtt-pass"
                        type="password"
                        placeholder="Optional password"
                        value={standaloneMqttPassword}
                        onChange={(e) => setStandaloneMqttPassword(e.target.value)}
                        className="text-xs bg-background"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end pt-1">
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="mqtt-topic" className="text-xs">
                        MQTT Topics (comma-separated)
                      </Label>
                      <Input
                        id="mqtt-topic"
                        type="text"
                        placeholder="ais/#, aiscatcher/#"
                        value={standaloneMqttTopic}
                        onChange={(e) => setStandaloneMqttTopic(e.target.value)}
                        className="text-xs bg-background font-mono"
                      />
                    </div>
                    <div className="flex items-center justify-between rounded-md border border-border/70 bg-background px-3 py-2">
                      <Label htmlFor="mqtt-tls" className="text-xs cursor-pointer">
                        Use TLS / SSL
                      </Label>
                      <Switch
                        id="mqtt-tls"
                        checked={standaloneMqttTls}
                        onCheckedChange={(checked) => {
                          setStandaloneMqttTls(checked);
                          if (checked && standaloneMqttPort === "1883") setStandaloneMqttPort("8883");
                          if (!checked && standaloneMqttPort === "8883") setStandaloneMqttPort("1883");
                        }}
                      />
                    </div>
                  </div>

                  {standaloneTestResult && (
                    <div
                      className={`rounded-md border px-3 py-2 text-xs flex items-center gap-2 ${
                        standaloneTestResult.ok
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                      }`}
                    >
                      {standaloneTestResult.ok ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                      ) : (
                        <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
                      )}
                      <span>{standaloneTestResult.message}</span>
                    </div>
                  )}
                </div>
              )}

              {/* ============================================================
                  MODE C: AIS-CATCHER DIRECT / AUTO-SCAN CONFIGURATION
                  ============================================================ */}
              {ingestPreset === "AISCATCHER" && (
                <div className="space-y-4 rounded-lg border border-border/70 bg-card p-4 min-w-0 max-w-full overflow-hidden">
                  <div className="border-b border-border/50 pb-3">
                    <div className="text-xs font-semibold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                      <Plug className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                      <span>AIS-catcher Direct Connection</span>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      Auto-scan your local network for AIS-catcher&apos;s Web UI (:8100) or TCP server, or listen for UDP/TCP packets directly.
                    </p>
                  </div>

                  {aiscatcherScanResults && (
                    <div
                      className={`rounded-md border px-3 py-2 text-xs space-y-2 ${
                        aiscatcherScanResults.found
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        {aiscatcherScanResults.found ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                        ) : (
                          <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
                        )}
                        <span>{aiscatcherScanResults.message}</span>
                      </div>
                      {aiscatcherScanResults.sources.length > 0 && (
                        <div className="flex flex-col sm:flex-row sm:flex-wrap gap-1.5 pt-1 min-w-0">
                          {aiscatcherScanResults.sources.map((src, idx) => (
                            <Button
                              key={`${src.host}-${src.port}-${idx}`}
                              type="button"
                              variant="secondary"
                              size="sm"
                              className="h-auto min-h-7 py-1.5 px-2.5 text-[11px] w-full sm:w-auto max-w-full justify-start sm:justify-center whitespace-normal text-left leading-snug"
                              onClick={() => {
                                if (src.type === "aiscatcher_http" && src.url) {
                                  setIngestMode("AISCATCHER_HTTP");
                                  setAiscatcherUrl(src.url);
                                } else {
                                  setIngestMode("TCP_CONNECT");
                                  setTcpHost(src.host);
                                  setTcpPort(String(src.port));
                                }
                              }}
                            >
                              Use {src.label}
                              {typeof src.ship_count === "number" ? ` (${src.ship_count} ships)` : ""}
                            </Button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className={ingestMode === "AUTO" ? "space-y-1.5 sm:col-span-2" : "space-y-1.5"}>
                      <Label className="text-xs">Connection Mode</Label>
                      <div className="flex gap-2">
                        <Select value={ingestMode} onValueChange={setIngestMode}>
                          <SelectTrigger className="text-xs bg-background flex-1 min-w-0">
                            <SelectValue placeholder="Select mode" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="AUTO">Auto-Detect</SelectItem>
                            <SelectItem value="AISCATCHER_HTTP">Poll AIS-catcher Web UI (:8100)</SelectItem>
                            <SelectItem value="UDP">UDP Listener (Push from AIS-catcher)</SelectItem>
                            <SelectItem value="TCP_CONNECT">TCP Client (Pull from AIS-catcher -S)</SelectItem>
                            <SelectItem value="TCP_LISTEN">TCP Server Listener (Push to Nore)</SelectItem>
                          </SelectContent>
                        </Select>
                        {ingestMode === "AUTO" && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={handleDiscoverAiscatcher}
                            disabled={scanningAiscatcher}
                            className="h-9 text-xs gap-1.5 shrink-0"
                          >
                            {scanningAiscatcher ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                            )}
                            <span>{scanningAiscatcher ? "Testing..." : "Test"}</span>
                          </Button>
                        )}
                      </div>
                    </div>

                    {ingestMode === "AISCATCHER_HTTP" && (
                      <div className="space-y-1.5 sm:col-span-2">
                        <Label htmlFor="aiscatcher-url" className="text-xs">
                          AIS-catcher Web UI URL
                        </Label>
                        <div className="flex gap-2">
                          <Input
                            id="aiscatcher-url"
                            type="text"
                            placeholder="e.g. 192.168.7.135 or http://aiscatcher.local (defaults to :8100)"
                            value={aiscatcherUrl}
                            onChange={(e) => {
                              setAiscatcherUrl(e.target.value);
                              setAiscatcherTestResult(null);
                            }}
                            className="text-xs bg-background font-mono flex-1 min-w-0"
                          />
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={handleTestAiscatcher}
                            disabled={testingAiscatcher || !aiscatcherUrl.trim()}
                            className="h-9 text-xs gap-1.5 shrink-0"
                          >
                            {testingAiscatcher ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                            )}
                            <span>{testingAiscatcher ? "Testing..." : "Test"}</span>
                          </Button>
                        </div>
                      </div>
                    )}

                    {ingestMode === "UDP" && (
                      <div className="space-y-1.5">
                        <Label htmlFor="stream-udp-port" className="text-xs">
                          UDP Listen Port
                        </Label>
                        <Input
                          id="stream-udp-port"
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          value={udpPort}
                          onChange={(e) => setUdpPort(sanitizeDigits(e.target.value))}
                          className="text-xs bg-background font-mono"
                        />
                      </div>
                    )}

                    {(ingestMode === "TCP_LISTEN" || ingestMode === "TCP_CONNECT") && (
                      <>
                        {ingestMode === "TCP_CONNECT" && (
                          <div className="space-y-1.5">
                            <Label htmlFor="stream-tcp-host" className="text-xs">
                              AIS-catcher Host / IP
                            </Label>
                            <Input
                              id="stream-tcp-host"
                              type="text"
                              placeholder="192.168.1.100"
                              value={tcpHost}
                              onChange={(e) => setTcpHost(e.target.value)}
                              className="text-xs bg-background font-mono"
                            />
                          </div>
                        )}
                        <div className="space-y-1.5">
                          <Label htmlFor="stream-tcp-port" className="text-xs">
                            {ingestMode === "TCP_CONNECT" ? "AIS-catcher TCP Port" : "TCP Listen Port"}
                          </Label>
                          <Input
                            id="stream-tcp-port"
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            value={tcpPort}
                            onChange={(e) => setTcpPort(sanitizeDigits(e.target.value))}
                            className="text-xs bg-background font-mono"
                          />
                        </div>
                      </>
                    )}
                  </div>

                  {aiscatcherTestResult && (
                    <div
                      className={`rounded-md border px-3 py-2 text-xs flex items-center gap-2 ${
                        aiscatcherTestResult.ok
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                      }`}
                    >
                      {aiscatcherTestResult.ok ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                      ) : (
                        <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
                      )}
                      <span>{aiscatcherTestResult.message}</span>
                    </div>
                  )}

                  {(ingestMode === "AUTO" || ingestMode === "UDP") && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => setShowAiscatcherCli((v) => !v)}
                        className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors py-1"
                      >
                        {showAiscatcherCli ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {ingestMode === "AUTO"
                            ? "Advanced: Listen Ports"
                            : "Advanced: Headless CLI command"}
                        </span>
                      </button>
                      {showAiscatcherCli && (
                        <div className="mt-2 rounded-md border border-border/60 bg-background/60 p-3 text-[11px] text-muted-foreground space-y-3">
                          {ingestMode === "AUTO" && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div className="space-y-1.5">
                                <Label htmlFor="stream-udp-port-adv" className="text-xs text-foreground">
                                  UDP Listen Port
                                </Label>
                                <Input
                                  id="stream-udp-port-adv"
                                  type="text"
                                  inputMode="numeric"
                                  pattern="[0-9]*"
                                  value={udpPort}
                                  onChange={(e) => setUdpPort(sanitizeDigits(e.target.value))}
                                  className="text-xs bg-background font-mono"
                                />
                              </div>
                              <div className="space-y-1.5">
                                <Label htmlFor="stream-tcp-port-adv" className="text-xs text-foreground">
                                  TCP Listen Port
                                </Label>
                                <Input
                                  id="stream-tcp-port-adv"
                                  type="text"
                                  inputMode="numeric"
                                  pattern="[0-9]*"
                                  value={tcpPort}
                                  onChange={(e) => setTcpPort(sanitizeDigits(e.target.value))}
                                  className="text-xs bg-background font-mono"
                                />
                              </div>
                            </div>
                          )}
                          {ingestMode === "UDP" && (
                            <div className="space-y-1">
                              <div>Add this flag to push UDP packets directly to Nore:</div>
                              <div className="font-mono text-foreground select-all break-all">
                                AIS-catcher -u {aiscatcherScanResults?.local_ip || settingsData?.config?.local_ip || "<nore-ip>"} {udpPort || 5001}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Stale Feed Warning */}
              <div className="rounded-lg border border-border/70 bg-card p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <Label className="text-xs font-semibold text-foreground">
                    Stale Feed Warning
                  </Label>
                  <p className="text-[11px] text-muted-foreground">
                    Flag the toolbar connection icon amber if no AIS packets arrive within this window.
                  </p>
                </div>
                <Select value={staleFeedMinutes} onValueChange={setStaleFeedMinutes}>
                  <SelectTrigger className="w-full sm:w-44 text-xs bg-background shrink-0">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="15">15 minutes</SelectItem>
                    <SelectItem value="30">30 minutes</SelectItem>
                    <SelectItem value="60">1 hour (Default)</SelectItem>
                    <SelectItem value="120">2 hours</SelectItem>
                    <SelectItem value="360">6 hours</SelectItem>
                    <SelectItem value="0">Off</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </AccordionContent>
          </AccordionItem>

          {/* ================================================================
              SECTION 1: LOCATION & GEOFENCE
              ================================================================ */}
          <AccordionItem value="geofence">
            <AccordionTrigger>
              <div className="flex flex-wrap items-center justify-between gap-2 w-full pr-2">
                <div className="space-y-0.5 text-left">
                  <div className="flex items-center gap-2 text-sm sm:text-base font-semibold text-foreground">
                    <MapPin className="h-4 w-4 text-sky-400 shrink-0" />
                    <span>Location &amp; Geofence</span>
                  </div>
                </div>
                {(!hasHomeLocation || !hasTrackingArea) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {!hasHomeLocation && (
                      <Badge
                        variant="outline"
                        className="text-[11px] font-medium border-rose-500/50 text-rose-600 dark:text-rose-400 bg-rose-500/10"
                      >
                        <span className="h-1.5 w-1.5 rounded-full mr-1.5 inline-block bg-rose-500" />
                        No Home Location Set
                      </Badge>
                    )}
                    {!hasTrackingArea && (
                      <Badge
                        variant="outline"
                        className="text-[11px] font-medium border-rose-500/50 text-rose-600 dark:text-rose-400 bg-rose-500/10"
                      >
                        <span className="h-1.5 w-1.5 rounded-full mr-1.5 inline-block bg-rose-500" />
                        No Tracking Area Set
                      </Badge>
                    )}
                  </div>
                )}
              </div>
            </AccordionTrigger>
            <AccordionContent className="px-3 sm:px-6 pt-2 pb-5 border-t border-border/40 bg-background/30 divide-y divide-border/50">
              {/* Home Location */}
              <div className="py-3 space-y-3.5 min-w-0 max-w-full overflow-hidden">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                      <Navigation className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                      <span>Home Location</span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Centers the live map and finds nearby tide stations.
                    </p>
                  </div>
                  {homeAddress &&
                    homeAddress.trim().toLowerCase() !== "current device location" && (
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
                    Search Address, Port, or Postcode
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
                        className="pl-8 pr-8 text-xs bg-background min-w-0 h-9"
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
                        className="text-xs h-9 px-3 flex-1 sm:flex-initial"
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
                        className="text-xs h-9 px-3 border-border/80 flex-1 sm:flex-initial"
                      >
                        {detectingLocation ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Crosshair className="h-3.5 w-3.5 mr-1.5 text-sky-400" />
                        )}
                        <span>Use GPS</span>
                      </Button>
                    </div>
                  </div>
                </form>

                {/* Candidate Suggestions */}
                {geocodeCandidates.length > 0 && (
                  <div className="rounded-md border border-border/80 bg-background/95 p-2 space-y-1 shadow-md max-h-56 overflow-y-auto">
                    <div className="text-[11px] font-semibold text-muted-foreground px-2 py-0.5">
                      Select a match:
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
                <div className="pt-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-muted-foreground shrink-0">Coordinates:</span>
                      <span className="font-mono font-medium text-foreground truncate">
                        {homeLat || "—"}, {homeLon || "—"}
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowManualCoords(!showManualCoords)}
                      className="h-8 text-[11px] text-muted-foreground hover:text-foreground px-2"
                    >
                      <span>{showManualCoords ? "Hide manual coordinates" : "Edit coordinates"}</span>
                      {showManualCoords ? (
                        <ChevronUp className="h-3 w-3 ml-1" />
                      ) : (
                        <ChevronDown className="h-3 w-3 ml-1" />
                      )}
                    </Button>
                  </div>

                  {/* Manual Coordinates Form */}
                  {showManualCoords && (
                    <div className="mt-3 p-3 rounded-lg bg-card border border-border/60 grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
                      <div className="space-y-1">
                        <Label htmlFor="home-lat" className="text-xs font-medium">Latitude</Label>
                        <Input
                          id="home-lat"
                          type="text"
                          value={homeLat}
                          onChange={(e) => {
                            setHomeLat(sanitizeSignedDecimal(e.target.value));
                            setHomeAddress("");
                          }}
                          className="font-mono text-xs"
                          placeholder="51.050000"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="home-lon" className="text-xs font-medium">Longitude</Label>
                        <Input
                          id="home-lon"
                          type="text"
                          value={homeLon}
                          onChange={(e) => {
                            setHomeLon(sanitizeSignedDecimal(e.target.value));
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

              {/* Tracking Area Mode */}
              <div className="py-4 space-y-2.5">
                <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Tracking Area
                </Label>
                <RadioGroup
                  name="geofence-mode"
                  value={geofenceMode}
                  onValueChange={(val) => {
                    setGeofenceMode(val);
                    setBboxError(null);
                  }}
                  options={[
                    {
                      value: "RADIUS",
                      title: "Circle around Home",
                      description: "Track ships passing within a set distance of your Home Location.",
                    },
                    {
                      value: "BBOX",
                      title: "Custom Map Bounding Box",
                      description: "Only track ships inside min/max latitude and longitude bounds.",
                    },
                    {
                      value: "NONE",
                      title: "All Ships (No limit)",
                      description: "Record every ship received by your AIS feed.",
                    },
                  ]}
                />
              </div>

              {/* Radial Mode Settings */}
              {geofenceMode === "RADIUS" && (
                <div className="py-4 space-y-3">
                  <div className="flex justify-between items-center text-xs">
                    <Label htmlFor="radius-slider" className="text-sm font-medium text-foreground">
                      Detection Radius
                    </Label>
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
              )}

              {/* Bounding Box Mode Settings */}
              {geofenceMode === "BBOX" && (
                <div className="py-4 space-y-3">
                  <div className="text-sm font-medium text-foreground">Map Box Coordinates</div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 font-mono">
                    <div className="space-y-1.5">
                      <Label htmlFor="lat-min" className="text-xs font-sans">Min Lat</Label>
                      <Input
                        id="lat-min"
                        type="text"
                        value={latMin}
                        onChange={(e) => {
                          setLatMin(sanitizeSignedDecimal(e.target.value));
                          setBboxError(null);
                        }}
                        className={`font-mono text-xs ${bboxError && !Number.isFinite(parseFloat(latMin)) ? "border-rose-500 focus-visible:ring-rose-500" : ""}`}
                        placeholder="51.4000"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="lat-max" className="text-xs font-sans">Max Lat</Label>
                      <Input
                        id="lat-max"
                        type="text"
                        value={latMax}
                        onChange={(e) => {
                          setLatMax(sanitizeSignedDecimal(e.target.value));
                          setBboxError(null);
                        }}
                        className={`font-mono text-xs ${bboxError && !Number.isFinite(parseFloat(latMax)) ? "border-rose-500 focus-visible:ring-rose-500" : ""}`}
                        placeholder="51.6000"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="lon-min" className="text-xs font-sans">Min Lon</Label>
                      <Input
                        id="lon-min"
                        type="text"
                        value={lonMin}
                        onChange={(e) => {
                          setLonMin(sanitizeSignedDecimal(e.target.value));
                          setBboxError(null);
                        }}
                        className={`font-mono text-xs ${bboxError && !Number.isFinite(parseFloat(lonMin)) ? "border-rose-500 focus-visible:ring-rose-500" : ""}`}
                        placeholder="-2.9000"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="lon-max" className="text-xs font-sans">Max Lon</Label>
                      <Input
                        id="lon-max"
                        type="text"
                        value={lonMax}
                        onChange={(e) => {
                          setLonMax(sanitizeSignedDecimal(e.target.value));
                          setBboxError(null);
                        }}
                        className={`font-mono text-xs ${bboxError && !Number.isFinite(parseFloat(lonMax)) ? "border-rose-500 focus-visible:ring-rose-500" : ""}`}
                        placeholder="-2.7000"
                      />
                    </div>
                  </div>
                  {bboxError && (
                    <p className="text-xs text-rose-500 font-medium">{bboxError}</p>
                  )}
                </div>
              )}
            </AccordionContent>
          </AccordionItem>

          {/* ================================================================
              SECTION 2: MCP (MODEL CONTEXT PROTOCOL)
              ================================================================ */}
          <AccordionItem value="mcp">
            <AccordionTrigger>
              <div className="flex flex-wrap items-center justify-between gap-2 w-full pr-2">
                <div className="space-y-0.5 text-left">
                  <div className="flex items-center gap-2 text-sm sm:text-base font-semibold text-foreground">
                    <Plug className="h-4 w-4 text-sky-400 shrink-0" />
                    <span>MCP</span>
                  </div>
                </div>
                <Badge
                  variant="outline"
                  className={
                    hasNoreMcpApiKey || noreMcpApiKey.trim().length > 0
                      ? "text-[11px] font-medium border-emerald-500/40 text-emerald-500 dark:text-emerald-400 bg-emerald-500/10"
                      : "text-[11px] font-medium border-border text-muted-foreground bg-muted/40"
                  }
                >
                  {hasNoreMcpApiKey || noreMcpApiKey.trim().length > 0 ? "Enabled" : "Disabled"}
                </Badge>
              </div>
            </AccordionTrigger>
            <AccordionContent className="space-y-4 px-3 sm:px-6 pt-3 pb-5 border-t border-border/40 bg-background/30">
              <p className="text-xs text-muted-foreground">
                Allow external AI assistants and scripts to query your vessel transit history read-only over MCP and REST using a Bearer API key.
              </p>

              <div className="space-y-2 min-w-0 max-w-full overflow-hidden">
                <Label htmlFor="nore-mcp-api-key" className="text-xs font-medium flex items-center gap-1.5">
                  <KeyRound className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                  <span>MCP API Key (NORE_MCP_API_KEY)</span>
                </Label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Input
                      id="nore-mcp-api-key"
                      type={noreMcpApiKey !== "••••••••" && showMcpKey ? "text" : "password"}
                      value={noreMcpApiKey}
                      onChange={(e) => setNoreMcpApiKey(e.target.value)}
                      placeholder="Leave blank to disable /mcp and /api/v1/agent/*"
                      className={`font-mono text-xs ${noreMcpApiKey && noreMcpApiKey !== "••••••••" ? "pr-9" : ""}`}
                      autoComplete="off"
                    />
                    {noreMcpApiKey && noreMcpApiKey !== "••••••••" && (
                      <button
                        type="button"
                        onClick={() => setShowMcpKey((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                        aria-label={showMcpKey ? "Hide MCP API key" : "Show MCP API key"}
                      >
                        {showMcpKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const bytes = new Uint8Array(24);
                        window.crypto.getRandomValues(bytes);
                        const generated =
                          "nore_" +
                          Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
                        setNoreMcpApiKey(generated);
                        setShowMcpKey(true);
                      }}
                    >
                      Generate Key
                    </Button>
                    {noreMcpApiKey && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setNoreMcpApiKey("");
                          setHasNoreMcpApiKey(false);
                          setShowMcpKey(false);
                        }}
                      >
                        Clear
                      </Button>
                    )}
                  </div>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {noreMcpApiKey === "••••••••" ? (
                    <>Saved keys stay hidden for security. Click <strong>Generate Key</strong> to rotate it or <strong>Clear</strong> to disable.</>
                  ) : (
                    <>Click <strong>Save Settings</strong> after changing the key. Unset or blank keys keep all MCP and agent endpoints disabled (503).</>
                  )}
                </p>
              </div>

              {(() => {
                const mcpActivity = settingsData?.system?.mcp_activity;
                const isMcpEnabled = hasNoreMcpApiKey || noreMcpApiKey.trim().length > 0;
                const hasAnyActivity =
                  Boolean(mcpActivity) &&
                  ((mcpActivity?.request_count ?? 0) > 0 || (mcpActivity?.unauthorized_count ?? 0) > 0);
                if (!isMcpEnabled && !hasAnyActivity) return null;

                return (
                  <div className="rounded-lg border border-border/70 bg-card p-3 space-y-2 min-w-0 max-w-full overflow-hidden">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-medium text-foreground">Activity (since restart)</span>
                      <div className="flex items-center gap-1.5">
                        {(mcpActivity?.unauthorized_count ?? 0) > 0 && (
                          <Badge
                            variant="outline"
                            className="text-[10px] font-medium border-amber-500/40 text-amber-600 dark:text-amber-400 bg-amber-500/10"
                          >
                            {mcpActivity?.unauthorized_count} rejected (401)
                          </Badge>
                        )}
                        <span
                          className="text-[11px] text-muted-foreground"
                          title={mcpActivity?.last_request_at || undefined}
                        >
                          {mcpActivity?.last_request_at
                            ? `Last seen ${formatRelativeTime(mcpActivity.last_request_at)}`
                            : "No requests yet"}
                        </span>
                      </div>
                    </div>

                    {(mcpActivity?.request_count ?? 0) > 0 ? (
                      <div className="grid grid-cols-3 gap-2 pt-1 text-[11px]">
                        <div className="rounded-md bg-muted/40 px-2.5 py-1.5 min-w-0">
                          <div className="text-[10px] text-muted-foreground">Requests</div>
                          <div className="font-mono font-medium text-foreground truncate">
                            {mcpActivity?.request_count ?? 0}
                          </div>
                        </div>
                        <div className="rounded-md bg-muted/40 px-2.5 py-1.5 min-w-0">
                          <div className="text-[10px] text-muted-foreground">Last Client</div>
                          <div
                            className="font-mono font-medium text-foreground truncate"
                            title={mcpActivity?.last_client || undefined}
                          >
                            {mcpActivity?.last_client || "—"}
                          </div>
                        </div>
                        <div className="rounded-md bg-muted/40 px-2.5 py-1.5 min-w-0">
                          <div className="text-[10px] text-muted-foreground">Last Tool</div>
                          <div
                            className="font-mono font-medium text-foreground truncate"
                            title={mcpActivity?.last_tool || undefined}
                          >
                            {mcpActivity?.last_tool || "—"}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <p className="text-[11px] text-muted-foreground">
                        No authenticated MCP or agent requests recorded since startup.
                      </p>
                    )}
                  </div>
                );
              })()}

              {(() => {
                const origin = typeof window !== "undefined" ? window.location.origin : "";
                const host = typeof window !== "undefined" ? window.location.hostname : "";
                const isLocalHost =
                  !host ||
                  host === "localhost" ||
                  host === "::1" ||
                  host.endsWith(".local") ||
                  host.startsWith("127.") ||
                  host.startsWith("10.") ||
                  host.startsWith("192.168.") ||
                  /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
                  !host.includes(".");
                const mcpUrl = origin ? `${origin}/mcp` : "/mcp";
                const summaryUrl = origin ? `${origin}/api/v1/agent/summary` : "/api/v1/agent/summary";
                const rawKey = noreMcpApiKey && noreMcpApiKey !== "••••••••" ? noreMcpApiKey.trim() : "";

                return (
                  <div className="rounded-lg border border-border/70 bg-card p-3 space-y-2.5 min-w-0 max-w-full overflow-hidden">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-medium text-foreground">Connection Endpoints</span>
                      <div className="flex items-center gap-1 flex-wrap">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-xs gap-1"
                          onClick={() => {
                            navigator.clipboard?.writeText(mcpUrl);
                            toast.success("Copied MCP URL to clipboard");
                          }}
                        >
                          <Copy className="h-3 w-3" />
                          <span>Copy URL</span>
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 px-2 text-xs gap-1"
                          onClick={() => {
                            const configSnippet = JSON.stringify(
                              {
                                mcpServers: {
                                  nore: {
                                    url: isLocalHost ? "https://your-nore-domain.example/mcp" : mcpUrl,
                                    headers: {
                                      Authorization: `Bearer ${rawKey || "<NORE_MCP_API_KEY>"}`,
                                    },
                                  },
                                },
                              },
                              null,
                              2,
                            );
                            navigator.clipboard?.writeText(configSnippet);
                            toast.success(
                              rawKey
                                ? "Copied MCP client config with your new key"
                                : "Copied MCP client config snippet",
                            );
                          }}
                        >
                          <Copy className="h-3 w-3" />
                          <span>Copy Client Config</span>
                        </Button>
                      </div>
                    </div>
                    <div className="space-y-1 text-[11px] font-mono text-muted-foreground break-all">
                      <div>
                        <span className="text-foreground">MCP (Streamable HTTP):</span> {mcpUrl}
                      </div>
                      <div>
                        <span className="text-foreground">REST Summary:</span> {summaryUrl}
                      </div>
                      <div>
                        <span className="text-foreground">Header:</span> Authorization: Bearer &lt;NORE_MCP_API_KEY&gt;
                      </div>
                    </div>
                    {isLocalHost && (
                      <div className="flex items-start gap-1.5 rounded-md bg-muted/40 px-2.5 py-2 text-[11px] text-muted-foreground">
                        <Info className="h-3.5 w-3.5 text-sky-400 shrink-0 mt-0.5" />
                        <span>
                          Local address detected — cloud AI clients (such as Muse or Claude) require a public HTTPS URL via a Cloudflare Tunnel or reverse proxy forwarding <code className="font-mono text-foreground">/mcp</code>.
                        </span>
                      </div>
                    )}
                  </div>
                );
              })()}
            </AccordionContent>
          </AccordionItem>

          {/* ================================================================
              SECTION: GEMINI VESSEL INSIGHTS
              ================================================================ */}
          <AccordionItem value="gemini_insights">
            <AccordionTrigger>
              <div className="flex flex-wrap items-center justify-between gap-2 w-full pr-2">
                <div className="space-y-0.5 text-left">
                  <div className="flex items-center gap-2 text-sm sm:text-base font-semibold text-foreground">
                    <Sparkles className="h-4 w-4 text-sky-400 shrink-0" />
                    <span>Gemini Vessel Insights</span>
                  </div>
                </div>
                {(() => {
                  const hasKey = Boolean(hasGeminiApiKey || geminiApiKey.trim());
                  const isActive = geminiInsightsEnabled && hasKey;
                  return (
                    <Badge
                      variant="outline"
                      className={
                        isActive
                          ? "text-[11px] font-medium border-emerald-500/50 text-emerald-600 dark:text-emerald-400 bg-emerald-500/10"
                          : "text-[11px] font-medium border-border text-muted-foreground bg-muted/40"
                      }
                    >
                      {isActive ? "Enabled" : !geminiInsightsEnabled ? "Disabled" : "No API Key"}
                    </Badge>
                  );
                })()}
              </div>
            </AccordionTrigger>
            <AccordionContent className="px-3 sm:px-6 pt-2 pb-5 border-t border-border/40 bg-background/30 divide-y divide-border/50">
              {/* Enable / Disable Toggle */}
              <div className="py-3 flex items-center justify-between gap-4">
                <div className="space-y-0.5 pr-4">
                  <Label className="text-sm font-medium text-foreground">
                    Enable Vessel Insights
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Show an on-demand &ldquo;More Info&rdquo; button on ship cards to fetch concise non-AIS context via Gemini. Hidden when disabled or no API key is set.
                  </p>
                </div>
                <Switch
                  checked={geminiInsightsEnabled}
                  onCheckedChange={setGeminiInsightsEnabled}
                />
              </div>

              {/* API Key & Model Configuration */}
              <div className="py-4 space-y-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="gemini-api-key" className="text-sm font-medium text-foreground">
                      Gemini API Key
                    </Label>
                    <a
                      href="https://aistudio.google.com/apikey"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-sky-600 dark:text-sky-400 hover:underline"
                    >
                      Get key in Google AI Studio
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1 min-w-0">
                      <Input
                        id="gemini-api-key"
                        type={showGeminiKey && geminiApiKey !== "••••••••" ? "text" : "password"}
                        value={geminiApiKey}
                        onChange={(e) => {
                          setGeminiApiKey(e.target.value);
                          setGeminiTestResult(null);
                        }}
                        placeholder="AIza..."
                        autoComplete="off"
                        className="pr-10 font-mono text-xs"
                      />
                      {geminiApiKey && geminiApiKey !== "••••••••" && (
                        <button
                          type="button"
                          onClick={() => setShowGeminiKey((v) => !v)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                          aria-label={showGeminiKey ? "Hide API key" : "Show API key"}
                        >
                          {showGeminiKey ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      )}
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={testingGeminiKey || (!geminiApiKey.trim() && !hasGeminiApiKey)}
                      onClick={handleTestGeminiKey}
                      className="h-9 sm:w-auto shrink-0"
                    >
                      {testingGeminiKey ? (
                        <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
                      )}
                      Test Key
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Strictly on-demand and cached locally in SQLite so repeat views cost zero credits. Testing your key uses a free metadata check (0 tokens).
                  </p>
                  {geminiTestResult && (
                    <div
                      className={`mt-2 rounded-md border px-3 py-2 text-xs flex items-center gap-2 ${
                        geminiTestResult.ok
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                      }`}
                    >
                      {geminiTestResult.ok ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      )}
                      <span>{geminiTestResult.message}</span>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="gemini-model" className="text-sm font-medium text-foreground">
                    Gemini Model
                  </Label>
                  <Select value={geminiModel} onValueChange={setGeminiModel}>
                    <SelectTrigger id="gemini-model" className="w-full sm:max-w-xs">
                      <SelectValue placeholder="Select model" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="gemini-3.5-flash-lite">
                        gemini-3.5-flash-lite (Recommended — Fast &amp; Low Cost)
                      </SelectItem>
                      <SelectItem value="gemini-3.8-flash">
                        gemini-3.8-flash (Higher Detail)
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* 3-Tile Usage Summary & Cache Management */}
              <div className="py-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <Label className="text-sm font-medium text-foreground">
                    Usage &amp; Cache
                  </Label>
                  <span className="text-[11px] text-muted-foreground font-mono">
                    {geminiUsage?.cached_vessels ?? 0} ship{(geminiUsage?.cached_vessels ?? 0) === 1 ? "" : "s"} cached
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 min-w-0 max-w-full">
                  {/* Tile 1: API Lookups */}
                  <div className="rounded-lg border border-border bg-muted/40 p-2 sm:p-3 min-w-0 overflow-hidden">
                    <div className="text-[9px] sm:text-[10px] font-semibold uppercase tracking-wide text-muted-foreground truncate">
                      API Lookups
                    </div>
                    <div className="mt-0.5 sm:mt-1 font-mono text-sm sm:text-base font-bold text-foreground truncate">
                      {geminiUsage?.lookups_today ?? 0} today
                    </div>
                    <div className="mt-0.5 text-[10px] sm:text-[11px] font-mono text-muted-foreground truncate">
                      {geminiUsage?.lookups_30d ?? 0} (30d) · {geminiUsage?.lookups_total ?? 0} tot
                    </div>
                  </div>

                  {/* Tile 2: Saved by Cache */}
                  <div className="rounded-lg border border-border bg-muted/40 p-2 sm:p-3 min-w-0 overflow-hidden">
                    <div className="text-[9px] sm:text-[10px] font-semibold uppercase tracking-wide text-muted-foreground truncate">
                      Saved by Cache
                    </div>
                    <div className="mt-0.5 sm:mt-1 font-mono text-sm sm:text-base font-bold text-emerald-600 dark:text-emerald-400 truncate">
                      {geminiUsage?.cache_hits_total ?? 0} hit{(geminiUsage?.cache_hits_total ?? 0) === 1 ? "" : "s"}
                    </div>
                    <div className="mt-0.5 text-[10px] sm:text-[11px] text-muted-foreground truncate">
                      Local · $0 cost
                    </div>
                  </div>

                  {/* Tile 3: Tokens Used */}
                  <div className="rounded-lg border border-border bg-muted/40 p-2 sm:p-3 min-w-0 overflow-hidden">
                    <div className="text-[9px] sm:text-[10px] font-semibold uppercase tracking-wide text-muted-foreground truncate">
                      Tokens Used
                    </div>
                    <div className="mt-0.5 sm:mt-1 font-mono text-sm sm:text-base font-bold text-foreground truncate">
                      {(() => {
                        const total = geminiUsage?.total_tokens_total ?? 0;
                        return total >= 1000 ? `${(total / 1000).toFixed(1)}k` : `${total}`;
                      })()}
                    </div>
                    <div
                      className="mt-0.5 text-[10px] sm:text-[11px] font-mono text-muted-foreground truncate"
                      title={(() => {
                        const p = geminiUsage?.prompt_tokens_total ?? 0;
                        const o = geminiUsage?.output_tokens_total ?? 0;
                        const cost = geminiUsage?.estimated_cost_usd ?? 0;
                        return `${p.toLocaleString()} in / ${o.toLocaleString()} out · ~$${cost.toFixed(3)} est. if paid (free tier is $0)`;
                      })()}
                    >
                      {(() => {
                        const cost = geminiUsage?.estimated_cost_usd ?? 0;
                        return `~$${cost.toFixed(3)} est.`;
                      })()}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={clearingInsights || (geminiUsage?.cached_vessels ?? 0) === 0}
                    onClick={handlePurgeInsights}
                    className="h-8 text-xs"
                  >
                    {clearingInsights ? (
                      <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5 mr-1.5" />
                    )}
                    Clear Cached Insights
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={
                      resettingInsightUsage ||
                      ((geminiUsage?.lookups_total ?? 0) === 0 && (geminiUsage?.cache_hits_total ?? 0) === 0)
                    }
                    onClick={handleResetInsightUsage}
                    className="h-8 text-xs text-muted-foreground hover:text-foreground"
                  >
                    {resettingInsightUsage ? (
                      <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                    ) : (
                      <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
                    )}
                    Reset Usage Stats
                  </Button>
                </div>
              </div>
            </AccordionContent>
          </AccordionItem>
          </div>
        </div>

        {/* ================================================================
            GROUP 2: DISPLAY
            ================================================================ */}
        <div className="space-y-2">
          <div className="px-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Display
          </div>
          <div className="rounded-xl border border-border/80 bg-card/60 backdrop-blur-sm divide-y divide-border/60 shadow-sm overflow-hidden">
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
            <AccordionContent className="space-y-4 px-3 sm:px-6 pt-3 pb-6 border-t border-border/40 bg-background/30">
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
            <AccordionContent className="px-3 sm:px-6 pt-2 pb-5 border-t border-border/40 bg-background/30 divide-y divide-border/50">
              {/* Passage Direction Toggle */}
              <div className="py-3 flex items-center justify-between gap-4">
                <div className="space-y-0.5 pr-4">
                  <Label className="text-sm font-medium text-foreground">
                    Show Passage Direction (Left / Right)
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Show whether ships are passing to your left or right.
                  </p>
                </div>
                <Switch
                  checked={relativeHeadingEnabled}
                  onCheckedChange={setRelativeHeadingEnabled}
                />
              </div>

              {relativeHeadingEnabled && (
                <>
                  {/* Prioritise Passage Direction Toggle */}
                  <div className="py-3.5 flex items-center justify-between gap-4 animate-in fade-in-50 duration-200">
                    <div className="space-y-0.5 pr-4">
                      <Label className="text-sm font-medium text-foreground">
                        Show Left / Right First
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        Display passage direction above the compass heading.
                      </p>
                    </div>
                    <Switch
                      checked={relativeHeadingPrioritised}
                      onCheckedChange={setRelativeHeadingPrioritised}
                    />
                  </div>

                  {/* Facing Direction Compass Selector */}
                  <div className="py-3.5 space-y-3 animate-in fade-in-50 duration-200">
                    <div className="space-y-0.5">
                      <Label className="text-sm font-medium text-foreground">
                        Which Way Are You Facing?
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        Pick the compass direction your window or viewpoint faces.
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
                            className="h-9 sm:h-8 text-xs font-mono"
                          >
                            {preset.label}
                          </Button>
                        );
                      })}
                    </div>

                    {/* Dynamic simple explanation */}
                    <div className="rounded-md bg-muted/60 px-3 py-2 text-xs text-muted-foreground font-mono">
                      {(() => {
                        const cardinals = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
                        const facingCardinal = cardinals[Math.round(observerFacingBearing / 45) % 8];
                        const rightCardinal = cardinals[Math.round(((observerFacingBearing + 90) % 360) / 45) % 8];
                        const leftCardinal = cardinals[Math.round(((observerFacingBearing - 90 + 360) % 360) / 45) % 8];
                        return `Facing ${facingCardinal} (${observerFacingBearing}°): ← ${leftCardinal} passes Left · ${rightCardinal} passes Right →`;
                      })()}
                    </div>
                  </div>
                </>
              )}
            </AccordionContent>
          </AccordionItem>

          {/* ================================================================
              SECTION: DAILY SUMMARY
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
            <AccordionContent className="px-3 sm:px-6 pt-2 pb-5 border-t border-border/40 bg-background/30 divide-y divide-border/50">
              {/* Story Awards Toggle Row */}
              <div className="py-3 flex items-center justify-between gap-4">
                <div className="space-y-0.5 pr-4">
                  <Label htmlFor="awards-toggle" className="text-sm font-medium text-foreground cursor-pointer">
                    Story Awards &amp; Records
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Celebrate record-breaking ships (largest, fastest, closest, milestones) in daily recaps.
                  </p>
                </div>
                <Switch
                  id="awards-toggle"
                  checked={dailyAwardsEnabled}
                  onCheckedChange={setDailyAwardsEnabled}
                />
              </div>

              <div className="py-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="ship-count" className="text-sm font-medium text-foreground">
                    Featured Ships
                  </Label>
                  <NumericInput
                    id="ship-count"
                    min={1}
                    max={20}
                    fallback={5}
                    value={dailyShipCount}
                    onChange={setDailyShipCount}
                    className="font-mono text-xs"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Number of ships shown in the daily recap story.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="daily-sort-mode" className="text-sm font-medium text-foreground">
                    Rank Remaining Slots By
                  </Label>
                  <Select
                    value={dailySortMode}
                    onValueChange={(val) =>
                      setDailySortMode(val as "largest" | "fastest" | "balanced")
                    }
                  >
                    <SelectTrigger id="daily-sort-mode" className="text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="largest">Largest Vessels (Length)</SelectItem>
                      <SelectItem value="fastest">Fastest Vessels (Speed)</SelectItem>
                      <SelectItem value="balanced">Balanced Mix (Size &amp; Speed)</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground">
                    How remaining story slots are filled after promoted ships.
                  </p>
                </div>
              </div>

              <div className="py-3 flex items-center justify-between gap-4">
                <div className="space-y-0.5 pr-4">
                  <Label htmlFor="include-fastest-toggle" className="text-sm font-medium text-foreground cursor-pointer">
                    Always Include Fastest Ship
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Reserve a story slot for the day&apos;s fastest moving vessel.
                  </p>
                </div>
                <Switch
                  id="include-fastest-toggle"
                  checked={dailyIncludeFastest}
                  onCheckedChange={setDailyIncludeFastest}
                />
              </div>

              <div className="py-3 flex items-center justify-between gap-4">
                <div className="space-y-0.5 pr-4">
                  <Label htmlFor="include-watchlist-toggle" className="text-sm font-medium text-foreground cursor-pointer">
                    Always Include Watchlisted Ships
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Promote any watchlisted vessels spotted during the day.
                  </p>
                </div>
                <Switch
                  id="include-watchlist-toggle"
                  checked={dailyIncludeWatchlist}
                  onCheckedChange={setDailyIncludeWatchlist}
                />
              </div>

              <div className="py-4 space-y-2.5">
                <div className="space-y-0.5">
                  <Label className="text-sm font-medium text-foreground">
                    Priority Vessel Types
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Select any categories to prioritize. Up to 2 of the largest ships per selected category are promoted into the story.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  {[
                    "Military Ops",
                    "Passenger Ship",
                    "High-Speed Craft",
                    "Law Enforcement",
                    "Search and Rescue",
                    "Sailing",
                    "Tug",
                    "Cargo Ship",
                    "Tanker",
                  ].map((vesselType) => {
                    const active = dailyPriorityTypes.includes(vesselType);
                    return (
                      <button
                        key={vesselType}
                        type="button"
                        onClick={() =>
                          setDailyPriorityTypes((prev) =>
                            prev.includes(vesselType)
                              ? prev.filter((item) => item !== vesselType)
                              : [...prev, vesselType]
                          )
                        }
                        className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
                          active
                            ? "bg-primary/15 text-primary border-primary/40"
                            : "bg-muted/40 text-muted-foreground border-border hover:text-foreground hover:bg-muted/70"
                        }`}
                      >
                        {vesselType}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Nore Wrapped Annual Availability Schedule (Hidden if ENABLE_WRAPPED=false) */}
              {enableWrapped && (
                <div className="py-4 space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <div className="space-y-0.5 pr-4">
                      <Label htmlFor="wrapped-toggle" className="text-sm font-medium text-foreground cursor-pointer flex items-center gap-1.5">
                        <span>🎆 Nore Wrapped (Year in Review)</span>
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        Show the annual Wrapped button in the header starting on your chosen date.
                      </p>
                    </div>
                    <Switch
                      id="wrapped-toggle"
                      checked={wrappedEnabled}
                      onCheckedChange={setWrappedEnabled}
                    />
                  </div>

                  {wrappedEnabled && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 pt-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="wrapped-month" className="text-xs font-medium text-foreground">
                          Start Month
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
                          Start Day
                        </Label>
                        <NumericInput
                          id="wrapped-day"
                          min={1}
                          max={31}
                          fallback={1}
                          value={wrappedStartDay}
                          onChange={setWrappedStartDay}
                          className="font-mono text-xs"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="wrapped-duration" className="text-xs font-medium text-foreground">
                          Show For (Days)
                        </Label>
                        <NumericInput
                          id="wrapped-duration"
                          min={1}
                          max={90}
                          fallback={14}
                          value={wrappedDurationDays}
                          onChange={setWrappedDurationDays}
                          className="font-mono text-xs"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </AccordionContent>
          </AccordionItem>

          </div>
        </div>

        {/* ================================================================
            GROUP 3: TRACKING & TIDES
            ================================================================ */}
        <div className="space-y-2">
          <div className="px-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Tracking &amp; Tides
          </div>
          <div className="rounded-xl border border-border/80 bg-card/60 backdrop-blur-sm divide-y divide-border/60 shadow-sm overflow-hidden">
          {/* ================================================================
              SECTION: TRACKING RULES
              ================================================================ */}
          <AccordionItem value="thresholds">
            <AccordionTrigger>
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-0.5 text-left">
                  <div className="flex items-center gap-2 text-sm sm:text-base font-semibold text-foreground">
                    <Timer className="h-4 w-4 text-emerald-400 shrink-0" />
                    <span>Tracking Rules</span>
                  </div>
                </div>
              </div>
            </AccordionTrigger>
            <AccordionContent className="px-3 sm:px-6 pt-2 pb-5 border-t border-border/40 bg-background/30 divide-y divide-border/50">
              <div className="py-3.5 space-y-2.5">
                <div className="flex justify-between items-center text-xs">
                  <Label className="text-sm font-medium text-foreground">Finish transit after</Label>
                  <span className="font-mono font-medium text-sky-400">{sessionTimeout} min</span>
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
                <p className="text-xs text-muted-foreground">
                  Save a ship&apos;s visit if no signal is heard for this long.
                </p>
              </div>

              <div className="py-3.5 space-y-2.5">
                <div className="flex justify-between items-center text-xs">
                  <Label className="text-sm font-medium text-foreground">Moored speed</Label>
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
                <p className="text-xs text-muted-foreground">
                  Ships moving slower than this count as stopped.
                </p>
              </div>

              <div className="py-3.5 space-y-2.5">
                <div className="flex justify-between items-center text-xs">
                  <Label className="text-sm font-medium text-foreground">Wait before marking moored</Label>
                  <span className="font-mono font-medium text-amber-400">{mooredTimeThreshold} min</span>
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
                <p className="text-xs text-muted-foreground">
                  How long a ship must stay slow before it&apos;s marked moored (0 = right away).
                </p>
              </div>
            </AccordionContent>
          </AccordionItem>

          {/* ================================================================
              SECTION: SHIP FILTERS
              ================================================================ */}
          <AccordionItem value="filters">
            <AccordionTrigger>
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-0.5 text-left">
                  <div className="flex items-center gap-2 text-sm sm:text-base font-semibold text-foreground">
                    <Filter className="h-4 w-4 text-purple-400 shrink-0" />
                    <span>Ship Filters</span>
                  </div>
                </div>
              </div>
            </AccordionTrigger>
            <AccordionContent className="px-3 sm:px-6 pt-2 pb-5 border-t border-border/40 bg-background/30 divide-y divide-border/50">
              <div className="py-3 flex items-center justify-between gap-4">
                <div className="space-y-0.5 pr-4">
                  <Label htmlFor="class-b" className="text-sm font-medium text-foreground cursor-pointer">
                    Include Smaller Boats (Class B)
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Track pleasure craft, yachts, and small boats alongside commercial ships.
                  </p>
                </div>
                <Switch
                  id="class-b"
                  checked={includeClassB}
                  onCheckedChange={setIncludeClassB}
                />
              </div>

              <div className="py-4 space-y-2">
                <Label htmlFor="watchlist" className="text-sm font-medium text-foreground">
                  Watchlist (MMSI)
                </Label>
                <Input
                  id="watchlist"
                  value={watchlist}
                  onChange={(e) => setWatchlist(e.target.value)}
                  placeholder="e.g. 235081100, 235092211"
                  className="font-mono text-xs"
                />
                <p className="text-[11px] text-muted-foreground">
                  Comma-separated VIP / favourite MMSIs. Marks ships with a ⭐ star across the app, promotes them in Daily Reports, and features up to 3 in a Nore Wrapped VIP tribute (does not hide other ships).
                </p>
              </div>

              <div className="py-4 space-y-2">
                <Label htmlFor="blacklist" className="text-sm font-medium text-foreground">
                  Ignore List (MMSI)
                </Label>
                <Input
                  id="blacklist"
                  value={blacklist}
                  onChange={(e) => setBlacklist(e.target.value)}
                  placeholder="e.g. 235999000, 235999111"
                  className="font-mono text-xs"
                />
                <p className="text-[11px] text-muted-foreground">
                  Comma-separated MMSIs to ignore and never log.
                </p>
              </div>
            </AccordionContent>
          </AccordionItem>

          {/* ================================================================
              SECTION: TIDES
              ================================================================ */}
          <AccordionItem value="tides">
            <AccordionTrigger>
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-0.5 text-left">
                  <div className="flex items-center gap-2 text-sm sm:text-base font-semibold text-foreground">
                    <Waves className="h-4 w-4 text-sky-400 shrink-0" />
                    <span>Tides</span>
                  </div>
                </div>
              </div>
            </AccordionTrigger>
            <AccordionContent className="px-3 sm:px-6 pt-2 pb-5 border-t border-border/40 bg-background/30 divide-y divide-border/50">
              {/* Toggle Row */}
              <div className="py-3 flex items-center justify-between gap-4">
                <div className="space-y-0.5 pr-4">
                  <Label htmlFor="tides-enabled" className="text-sm font-medium text-foreground cursor-pointer">
                    Show Tides on Dashboard
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Display live water levels and High/Low tide times.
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
                  {/* Provider & Station */}
                  <div className="py-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="tide-provider" className="text-sm font-medium text-foreground">
                        Tide Source
                      </Label>
                      <Select value={tideProvider} onValueChange={setTideProvider}>
                        <SelectTrigger id="tide-provider" className="w-full">
                          <SelectValue placeholder="Select tide source" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="AUTO">Auto-Detect Nearest (Recommended)</SelectItem>
                          <SelectItem value="UKHO">UK Hydrographic Office (UK)</SelectItem>
                          <SelectItem value="NOAA">NOAA CO-OPS (US)</SelectItem>
                          <SelectItem value="OPEN_METEO">Open-Meteo Marine (Global)</SelectItem>
                          <SelectItem value="WORLDTIDES">WorldTides API (Needs Key)</SelectItem>
                        </SelectContent>
                      </Select>
                      <p className="text-[11px] text-muted-foreground">
                        Auto picks the best official source for your area.
                      </p>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <Label htmlFor="tide-station" className="text-sm font-medium text-foreground">
                          Reference Port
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
                            Reset to Auto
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
                          <SelectValue placeholder={loadingStations ? "Loading ports..." : "Select port"} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="auto">
                            📍 Nearest Port ({nearestPrimary ? (nearestPrimary.raw_name || nearestPrimary.name) : "Auto"})
                          </SelectItem>
                          {stationCandidates
                            .filter((st) => st.is_primary !== false)
                            .map((st) => (
                            <SelectItem key={`${st.provider}-${st.id}`} value={st.id}>
                              {st.name} ({st.distance_km} km) · {st.provider}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <p className="text-[11px] text-muted-foreground">
                        Uses the nearest deep-water port by default.
                      </p>
                    </div>
                  </div>

                  {/* Datum & Units */}
                  <div className="py-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="tide-datum" className="text-sm font-medium text-foreground">
                        Tide Zero Reference
                      </Label>
                      <Select value={tideDatum} onValueChange={setTideDatum}>
                        <SelectTrigger id="tide-datum" className="w-full">
                          <SelectValue placeholder="Select reference" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="CHART_DATUM">Chart Datum / LAT (UK / Europe)</SelectItem>
                          <SelectItem value="MLLW">Mean Lower Low Water (US)</SelectItem>
                          <SelectItem value="MSL">Mean Sea Level (Global)</SelectItem>
                        </SelectContent>
                      </Select>
                      <p className="text-[11px] text-muted-foreground">
                        Baseline used for tide heights (Chart Datum matches UK charts).
                      </p>
                    </div>

                    <div className="space-y-2">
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
                        Show tide heights in metres or feet.
                      </p>
                    </div>
                  </div>

                  {/* Time Offset Slider */}
                  <div className="py-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <Label className="text-sm font-medium text-foreground">
                          Local Time Offset
                        </Label>
                        <p className="text-xs text-muted-foreground">
                          Shift tide times if your river or mooring runs ahead or behind the port.
                        </p>
                      </div>
                      <div className="flex items-center gap-2 self-start sm:self-auto">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleAutoCalculateOffset}
                          disabled={autoCalculatingOffset}
                          className="h-8 text-xs px-2.5 text-sky-500 border-sky-500/30 hover:bg-sky-500/10 hover:text-sky-400"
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
                            ? "0 min"
                            : tideTimeOffsetMin > 0
                              ? `+${tideTimeOffsetMin} min`
                              : `${tideTimeOffsetMin} min`}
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

                  {/* Collapsible Optional API Keys */}
                  <div className="pt-3">
                    <button
                      type="button"
                      onClick={() => setShowTideKeys((v) => !v)}
                      className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors py-1"
                    >
                      {showTideKeys ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                      <span>Advanced: Optional API keys</span>
                    </button>
                    {showTideKeys && (
                      <div className="mt-3 space-y-3 rounded-lg border border-border/60 bg-card p-3.5">
                        <p className="text-xs text-muted-foreground">
                          Nore works free without keys. Only add these if you have your own subscription.
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="space-y-1">
                            <Label htmlFor="ukho-key" className="text-xs text-muted-foreground">
                              UKHO Admiralty Key
                            </Label>
                            <Input
                              id="ukho-key"
                              type="password"
                              value={ukhoApiKey}
                              onChange={(e) => setUkhoApiKey(e.target.value)}
                              placeholder="Optional UKHO key"
                              className="font-mono text-xs"
                            />
                          </div>
                          <div className="space-y-1">
                            <Label htmlFor="worldtides-key" className="text-xs text-muted-foreground">
                              WorldTides Key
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
                    )}
                  </div>
                </>
              )}
            </AccordionContent>
          </AccordionItem>

          </div>
        </div>

        {/* ================================================================
            GROUP 4: MAINTENANCE
            ================================================================ */}
        <div className="space-y-2">
          <div className="px-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Maintenance
          </div>
          <div className="rounded-xl border border-border/80 bg-card/60 backdrop-blur-sm divide-y divide-border/60 shadow-sm overflow-hidden">

          {/* ================================================================
              SECTION 5: FLEET SIMULATOR & TESTING
              ================================================================ */}
          {enableDebug && (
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

                  {/* Spoiler-Free Nore Wrapped Simulator */}
                  {enableWrapped && (
                    <div className="space-y-2 border-t border-border/60 pt-4">
                      <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                        Nore Wrapped (Spoiler-Free Preview)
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

                  <div className="flex flex-wrap items-center gap-2.5 border-t border-border/60 pt-4">
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          variant="destructive"
                          size="sm"
                          disabled={actionBusy}
                          className="gap-1.5 text-xs h-9"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Purge DB &amp; Sessions</span>
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle className="flex items-center gap-2 text-rose-400">
                            <AlertTriangle className="h-5 w-5" />
                            Purge All Nore Data?
                          </AlertDialogTitle>
                          <AlertDialogDescription>
                            This will wipe all active in-memory sessions, clear all historical SQLite transit and
                            concurrency records, delete all cached and blacklisted vessel photos, and reset all
                            leaderboards. Your settings will not be affected. This cannot be undone.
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

                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={actionBusy}
                          className="gap-1.5 text-xs h-9 border-amber-500/40 text-amber-500 hover:bg-amber-500/10 hover:text-amber-400"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Factory Reset Settings</span>
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle className="flex items-center gap-2 text-amber-400">
                            <RotateCcw className="h-5 w-5" />
                            Factory Reset All Settings?
                          </AlertDialogTitle>
                          <AlertDialogDescription>
                            This will reset all system, geofence, ingest, tide, Wrapped, Daily Report, and
                            dashboard layout settings back to your environment variable defaults (or app defaults
                            where unset), and clear browser preferences (theme, map view, and layout). Ship records
                            and sessions will not be affected.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={handleFactoryResetSettings}
                            className="bg-amber-600 hover:bg-amber-600/90 text-white"
                          >
                            Yes, Factory Reset Settings
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
              </AccordionContent>
            </AccordionItem>
          )}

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
                        v{settingsData?.system?.version || "1.0.1"}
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
                    {settingsData?.system?.build_channel === "edge" &&
                      settingsData?.system?.commit_sha && (
                        <a
                          href={`https://github.com/buttermilkgreen/nore/commit/${encodeURIComponent(settingsData.system.commit_sha)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="View commit on GitHub"
                          className="mt-1 inline-flex items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-400 hover:bg-amber-500/20 hover:border-amber-500/50 transition-colors"
                        >
                          <span>edge</span>
                          <span>·</span>
                          <span>{settingsData.system.commit_sha}</span>
                          <ExternalLink className="h-2.5 w-2.5 opacity-75" />
                        </a>
                      )}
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
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 rounded-lg border border-border/70 bg-card p-4 font-mono text-xs min-w-0 max-w-full overflow-hidden">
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
                    <div className="text-[10px] uppercase text-muted-foreground">Storage</div>
                    <div className="text-sm sm:text-base font-bold text-emerald-400 mt-0.5">
                      {photoStats?.total_size_human || "0 B"}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-[10px] uppercase text-muted-foreground">Folder</div>
                    <div className="truncate text-xs text-muted-foreground mt-1" title={photoStats?.photos_dir}>
                      {photoStats?.photos_dir || "/data/photos"}
                    </div>
                  </div>
                </div>
              </div>

              {/* Fix Split Visits */}
              <div className="space-y-3 border-t border-border/60 pt-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    <GitMerge className="h-3.5 w-3.5 text-amber-400" />
                    <span>Fix Split Visits</span>
                  </div>
                  {cullResult && cullResult.duplicates_found > 0 && (
                    <Badge variant="outline" className="text-amber-400 border-amber-400/40 text-[10px] font-mono">
                      {cullResult.duplicates_found} split visit(s) found
                    </Badge>
                  )}
                  {cullResult && cullResult.duplicates_found === 0 && (
                    <Badge variant="outline" className="text-emerald-400 border-emerald-400/40 text-[10px] font-mono">
                      Clean
                    </Badge>
                  )}
                </div>

                <div className="space-y-3 text-xs">
                  <div className="text-xs text-muted-foreground leading-relaxed">
                    Combine visits that were split by a restart or signal drop.
                  </div>

                  {cullResult && cullResult.duplicates_found > 0 && (
                    <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 space-y-2">
                      <div className="flex items-center justify-between text-xs font-medium text-amber-300">
                        <span className="flex items-center gap-1.5">
                          <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
                          <span>Found {cullResult.duplicates_found} split visit(s)</span>
                        </span>
                        <span className="font-mono text-[11px] text-amber-200">
                          {cullResult.total_records_before} → {cullResult.total_records_after}
                        </span>
                      </div>
                      <div className="max-h-40 overflow-y-auto space-y-1.5 pt-1">
                        {cullResult.details.map((d, i) => (
                          <div key={i} className="flex items-center justify-between text-[11px] font-mono bg-background/50 rounded px-2 py-1 text-muted-foreground">
                            <span className="font-medium text-foreground truncate max-w-[180px] sm:max-w-xs">{d.vessel_name} (MMSI: {d.mmsi})</span>
                            <span className="text-amber-400/90 shrink-0">Gap: {d.gap_seconds}s • {Math.round(d.merged_duration_seconds / 60)}m</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {cullResult && cullResult.duplicates_found === 0 && (
                    <div className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
                      <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                      <span>No split or duplicate visits found.</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2.5">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={cullScanning || cullExecuting}
                      onClick={handleScanDuplicates}
                      className="gap-1.5 text-xs h-9 shrink-0"
                    >
                      <Search className={`h-3.5 w-3.5 text-sky-400 ${cullScanning ? "animate-spin" : ""}`} />
                      <span>{cullScanning ? "Scanning..." : "Scan for Splits"}</span>
                    </Button>

                    {cullResult && cullResult.duplicates_found > 0 && (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={cullExecuting}
                            className="gap-1.5 text-xs h-9 text-amber-400 hover:text-amber-300 border-amber-500/40 hover:bg-amber-500/10"
                          >
                            <GitMerge className="h-3.5 w-3.5" />
                            <span>
                              {cullExecuting ? "Merging..." : `Merge Duplicates (${cullResult.duplicates_found})`}
                            </span>
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle className="flex items-center gap-2 text-amber-400">
                              <GitMerge className="h-5 w-5" />
                              Merge {cullResult.duplicates_found} Split Visit(s)?
                            </AlertDialogTitle>
                            <AlertDialogDescription className="space-y-2">
                              <p>
                                Combines {cullResult.duplicates_found} split visit pair(s) into single visits while keeping top speeds, closest distances, and photos.
                              </p>
                              <p className="font-mono text-xs text-foreground bg-muted/40 p-2 rounded">
                                Total visits: {cullResult.total_records_before} → {cullResult.total_records_after}
                              </p>
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction
                              onClick={handleExecuteCull}
                              className="bg-amber-600 hover:bg-amber-500 text-white"
                            >
                              Yes, Merge Duplicates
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
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <div>
                    <Label htmlFor="system-timezone" className="text-sm font-medium text-foreground">
                      Display Timezone
                    </Label>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Used for all ship times and daily recaps.
                    </p>
                  </div>
                  <Select value={timezone} onValueChange={setTimezone}>
                    <SelectTrigger id="system-timezone" className="w-full sm:w-72 font-mono text-xs">
                      <SelectValue placeholder="Select Timezone" />
                    </SelectTrigger>
                    <SelectContent>
                      {TIMEZONE_OPTIONS.map((tz) => (
                        <SelectItem key={tz.value} value={tz.value}>
                          {tz.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Backup & Restore */}
              <div className="space-y-3 border-t border-border/60 pt-4">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  <Database className="h-3.5 w-3.5 text-sky-400" />
                  <span>Backup &amp; Restore</span>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <div>
                    <div className="text-sm font-medium text-foreground">Database Snapshot</div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Download a complete <code className="font-mono">.db</code> backup of your ship history and settings, or restore from a previous backup.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={downloadingBackup || restoringBackup || restarting}
                      onClick={handleDownloadBackup}
                      className="gap-1.5 text-xs h-9"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>{downloadingBackup ? "Preparing..." : "Download Backup"}</span>
                    </Button>

                    <input
                      ref={restoreInputRef}
                      type="file"
                      accept=".db,.sqlite,.sqlite3,application/octet-stream"
                      className="hidden"
                      onChange={(e) => {
                        const picked = e.target.files?.[0] || null;
                        if (picked) {
                          setRestoreFile(picked);
                          setRestoreDialogOpen(true);
                        }
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={downloadingBackup || restoringBackup || restarting}
                      onClick={() => restoreInputRef.current?.click()}
                      className="gap-1.5 text-xs h-9"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>{restoringBackup ? "Restoring..." : "Restore Backup"}</span>
                    </Button>

                    <AlertDialog
                      open={restoreDialogOpen}
                      onOpenChange={(open) => {
                        setRestoreDialogOpen(open);
                        if (!open) {
                          setRestoreFile(null);
                          if (restoreInputRef.current) restoreInputRef.current.value = "";
                        }
                      }}
                    >
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle className="flex items-center gap-2 text-amber-400">
                            <Upload className="h-5 w-5" />
                            Restore Database from Backup?
                          </AlertDialogTitle>
                          <AlertDialogDescription className="space-y-2">
                            <p>
                              This will replace your current ship records and settings with{" "}
                              <span className="font-mono font-semibold text-foreground">
                                {restoreFile?.name}
                              </span>{" "}
                              and restart the server automatically.
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Download a backup of your current database first if you want to keep anything recorded since that snapshot.
                            </p>
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={handleRestoreBackup}
                            disabled={restoringBackup}
                            className="bg-amber-600 hover:bg-amber-500 text-white"
                          >
                            {restoringBackup ? "Restoring..." : "Restore & Restart"}
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </div>
              </div>

              {/* Actions & Process Control */}
              <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border/60 pt-4">
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      variant="destructive"
                      size="sm"
                      disabled={restarting}
                      className="gap-1.5 text-xs h-9"
                    >
                      <RotateCcw className={`h-3.5 w-3.5 ${restarting ? "animate-spin" : ""}`} />
                      <span>{restarting ? "Restarting..." : "Restart Nore"}</span>
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle className="flex items-center gap-2 text-rose-400">
                        <AlertTriangle className="h-5 w-5" />
                        Restart Nore?
                      </AlertDialogTitle>
                      <AlertDialogDescription>
                        Saves active ships and restarts Nore. The page will reconnect automatically.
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

              {/* Danger Zone Dropdown */}
              <div className="border-t border-border/60 pt-4">
                <button
                  type="button"
                  onClick={() => setShowDangerZone((v) => !v)}
                  className="text-xs text-muted-foreground hover:text-rose-400 flex items-center gap-1.5 transition-colors py-1"
                >
                  {showDangerZone ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                  <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
                  <span>Danger Zone</span>
                </button>

                {showDangerZone && (
                  <div className="mt-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3.5 sm:p-4 space-y-3">
                    <p className="text-xs text-muted-foreground">
                      Permanent actions that reset all configuration or erase all stored ship records.
                    </p>
                    <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5">
                      <AlertDialog
                        open={resetDialogOpen}
                        onOpenChange={(open) => {
                          setResetDialogOpen(open);
                          if (!open) setResetConfirmText("");
                        }}
                      >
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={saving || resetting || purging}
                            className="w-full sm:w-auto gap-1.5 text-xs h-9 font-medium border-amber-500/45 bg-background/80 text-amber-700 dark:text-amber-400 hover:bg-amber-500/10 hover:text-amber-800 dark:hover:text-amber-300"
                          >
                            <RotateCcw className={`h-3.5 w-3.5 ${resetting ? "animate-spin" : ""}`} />
                            <span>{resetting ? "Resetting..." : "Reset to Defaults"}</span>
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle className="flex items-center gap-2 text-amber-400">
                              <RotateCcw className="h-5 w-5" />
                              Reset to Defaults?
                            </AlertDialogTitle>
                            <AlertDialogDescription>
                              This resets all settings, deselects your connection method, removes your home location,
                              clears your tracking area selection, removes any tides location, and resets browser
                              preferences. Ship records will not be affected.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <div className="space-y-2 py-1">
                            <Label htmlFor="confirm-reset-input" className="text-xs text-muted-foreground">
                              Type <span className="font-mono font-semibold text-foreground">reset</span> to confirm:
                            </Label>
                            <Input
                              id="confirm-reset-input"
                              type="text"
                              value={resetConfirmText}
                              onChange={(e) => setResetConfirmText(e.target.value)}
                              placeholder="reset"
                              autoComplete="off"
                              className="font-mono text-xs"
                            />
                          </div>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction
                              disabled={resetConfirmText.trim().toLowerCase() !== "reset" || resetting}
                              onClick={(e) => {
                                e.preventDefault();
                                void handleResetSettings();
                              }}
                              className="bg-amber-600 hover:bg-amber-600/90 text-white"
                            >
                              {resetting ? "Resetting..." : "Reset to Defaults"}
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>

                      <AlertDialog
                        open={purgeDialogOpen}
                        onOpenChange={(open) => {
                          setPurgeDialogOpen(open);
                          if (!open) setDeleteConfirmText("");
                        }}
                      >
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={saving || resetting || purging}
                            className="w-full sm:w-auto gap-1.5 text-xs h-9 font-medium border-rose-500/50 bg-rose-500/10 text-rose-700 dark:text-rose-400 hover:bg-rose-600 hover:text-white dark:hover:bg-rose-600 dark:hover:text-white"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>{purging ? "Clearing..." : "Clear All Ships from Database"}</span>
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle className="flex items-center gap-2 text-rose-400">
                              <AlertTriangle className="h-5 w-5" />
                              Clear All Ships from Database?
                            </AlertDialogTitle>
                            <AlertDialogDescription>
                              This will wipe all active in-memory sessions, clear all historical transit and
                              concurrency records, delete all cached and blacklisted vessel photos, and reset all
                              leaderboards. Your settings will not be affected. This cannot be undone.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <div className="space-y-2 py-1">
                            <Label htmlFor="confirm-delete-input" className="text-xs text-muted-foreground">
                              Type <span className="font-mono font-semibold text-foreground">delete</span> to confirm:
                            </Label>
                            <Input
                              id="confirm-delete-input"
                              type="text"
                              value={deleteConfirmText}
                              onChange={(e) => setDeleteConfirmText(e.target.value)}
                              placeholder="delete"
                              autoComplete="off"
                              className="font-mono text-xs"
                            />
                          </div>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction
                              disabled={deleteConfirmText.trim().toLowerCase() !== "delete" || purging}
                              onClick={(e) => {
                                e.preventDefault();
                                void handlePurgeDatabase();
                              }}
                              className="bg-destructive hover:bg-destructive/90"
                            >
                              {purging ? "Clearing..." : "OK"}
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>

                      <AlertDialog
                        open={deletePhotosDialogOpen}
                        onOpenChange={(open) => {
                          setDeletePhotosDialogOpen(open);
                          if (!open) setDeletePhotosConfirmText("");
                        }}
                      >
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={
                              saving ||
                              resetting ||
                              purging ||
                              actionBusy ||
                              (photoStats?.custom_photos_count || 0) === 0
                            }
                            className="w-full sm:w-auto gap-1.5 text-xs h-9 font-medium border-rose-500/40 bg-background/80 text-rose-700 dark:text-rose-400 hover:bg-rose-500/10 hover:text-rose-800 dark:hover:text-rose-300"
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
                              Delete All Custom Photos?
                            </AlertDialogTitle>
                            <AlertDialogDescription>
                              This permanently deletes all {photoStats?.custom_photos_count || 0}{" "}
                              uploaded photo(s) and reverts those ships to their default image.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <div className="space-y-2 py-1">
                            <Label
                              htmlFor="confirm-delete-photos-input"
                              className="text-xs text-muted-foreground"
                            >
                              Type <span className="font-mono font-semibold text-foreground">photos</span> to confirm:
                            </Label>
                            <Input
                              id="confirm-delete-photos-input"
                              type="text"
                              value={deletePhotosConfirmText}
                              onChange={(e) => setDeletePhotosConfirmText(e.target.value)}
                              placeholder="photos"
                              autoComplete="off"
                              className="font-mono text-xs"
                            />
                          </div>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction
                              disabled={
                                deletePhotosConfirmText.trim().toLowerCase() !== "photos" ||
                                actionBusy
                              }
                              onClick={(e) => {
                                e.preventDefault();
                                void handleDeleteCustomPhotos();
                              }}
                              className="bg-destructive hover:bg-destructive/90"
                            >
                              {actionBusy ? "Deleting..." : "Yes, Delete Photos"}
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </div>
                )}
              </div>
            </AccordionContent>
          </AccordionItem>

          </div>
        </div>
      </Accordion>

      {/* Floating Unsaved Changes Bar */}
      {hasUnsavedChanges && (
        <div
          style={{ bottom: "max(1rem, env(safe-area-inset-bottom))" }}
          className="fixed inset-x-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 z-50 flex items-center justify-between gap-3 sm:gap-5 px-4 py-2.5 rounded-2xl sm:rounded-full border border-sky-500/35 bg-card/90 backdrop-blur-lg shadow-xl animate-in fade-in slide-in-from-bottom-3 duration-200"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="h-2 w-2 rounded-full bg-sky-400 animate-pulse shrink-0" />
            <span className="text-xs font-medium text-foreground truncate">
              Unsaved changes
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleDiscardChanges}
              disabled={saving}
              className="h-9 sm:h-8 px-3 text-xs rounded-full text-muted-foreground hover:text-foreground"
            >
              Discard
            </Button>
            <Button
              type="button"
              variant="cyan"
              size="sm"
              onClick={handleSaveSettings}
              disabled={saving}
              className="h-9 sm:h-8 px-3.5 gap-1.5 shadow-sm text-xs rounded-full"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? "Saving..." : "Save"}</span>
            </Button>
          </div>
        </div>
      )}
      {/* Release Notes Modal */}
      <ReleaseNotesDialog
        open={releaseNotesOpen}
        onOpenChange={setReleaseNotesOpen}
        currentVersion={settingsData?.system?.version || "1.0.1"}
      />
    </div>
  );
};
