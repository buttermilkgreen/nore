import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Anchor,
  CheckCircle2,
  Compass,
  Crosshair,
  Globe,
  Loader2,
  MapPin,
  Plug,
  Radar,
  Search,
  Sparkles,
  Waves,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import { RadioGroup } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiUrl, adminFetch } from "@/lib/api";
import { TIMEZONE_OPTIONS } from "@/lib/timezones";
import type {
  SettingsResponse,
  TideStationCandidate,
} from "@/types/shipsy";

interface AisCatcherDiscoverySource {
  type: string;
  label: string;
  host: string;
  port: number;
  url?: string;
  ship_count?: number;
}

interface AisCatcherDiscoveryResult {
  found: boolean;
  message: string;
  sources: AisCatcherDiscoverySource[];
}

interface GeocodeResult {
  name: string;
  display_name: string;
  lat: number;
  lon: number;
}

interface OnboardingBannerProps {
  onOpenOnboarding: () => void;
}

export function OnboardingBanner({ onOpenOnboarding }: OnboardingBannerProps) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-foreground shadow-sm min-w-0 max-w-full overflow-hidden">
      <div className="flex items-start sm:items-center gap-3 min-w-0">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-500/20 text-sky-400">
          <Sparkles className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground leading-tight">
            Finish setting up Shipsy
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            Connect your AIS source, set your home location, and choose your timezone to start tracking.
          </p>
        </div>
      </div>
      <Button
        type="button"
        size="sm"
        onClick={onOpenOnboarding}
        className="shrink-0 h-8 text-xs font-medium self-start sm:self-center"
      >
        Complete Setup
      </Button>
    </div>
  );
}

interface OnboardingDialogProps {
  open: boolean;
  settingsData: SettingsResponse | null;
  onDismiss: () => void;
  onComplete: () => void;
}

export function OnboardingDialog({
  open,
  settingsData,
  onDismiss,
  onComplete,
}: OnboardingDialogProps) {
  const [ingestMode, setIngestMode] = useState("AUTO");
  const [aiscatcherUrl, setAiscatcherUrl] = useState("");
  const [udpPort, setUdpPort] = useState("10110");
  const [tcpHost, setTcpHost] = useState("127.0.0.1");
  const [tcpPort, setTcpPort] = useState("5010");
  const [scanningAiscatcher, setScanningAiscatcher] = useState(false);
  const [scanResults, setScanResults] = useState<AisCatcherDiscoveryResult | null>(null);

  const [addressQuery, setAddressQuery] = useState("");
  const [homeAddress, setHomeAddress] = useState("");
  const [homeLat, setHomeLat] = useState("");
  const [homeLon, setHomeLon] = useState("");
  const [searchingAddress, setSearchingAddress] = useState(false);
  const [detectingLocation, setDetectingLocation] = useState(false);
  const [geocodeCandidates, setGeocodeCandidates] = useState<GeocodeResult[]>([]);
  const [showManualCoords, setShowManualCoords] = useState(false);

  const [geofenceMode, setGeofenceMode] = useState<"RADIUS" | "BBOX" | "NONE">("RADIUS");
  const [radiusKm, setRadiusKm] = useState(15);
  const [latMin, setLatMin] = useState("");
  const [latMax, setLatMax] = useState("");
  const [lonMin, setLonMin] = useState("");
  const [lonMax, setLonMax] = useState("");

  const [tidesEnabled, setTidesEnabled] = useState(true);
  const [tideUnit, setTideUnit] = useState("METRES");
  const [nearestStation, setNearestStation] = useState<TideStationCandidate | null>(null);
  const [loadingStation, setLoadingStation] = useState(false);

  const [timezone, setTimezone] = useState("UTC");
  const [saving, setSaving] = useState(false);

  // Sync initial form values when dialog opens or settingsData arrives
  useEffect(() => {
    if (!open || !settingsData) return;
    const cfg = settingsData.config;
    if (cfg) {
      const mode = cfg.ingest_mode && cfg.ingest_mode !== "NONE" ? cfg.ingest_mode : "AUTO";
      setIngestMode(mode);
      setAiscatcherUrl(cfg.aiscatcher_url || "");
      setUdpPort(String(cfg.udp_port ?? cfg.effective_udp_port ?? 10110));
      setTcpHost(cfg.tcp_host || cfg.effective_tcp_host || "127.0.0.1");
      setTcpPort(String(cfg.tcp_port ?? cfg.effective_tcp_port ?? 5010));

      setHomeAddress(cfg.home_address || "");
      setAddressQuery(cfg.home_address || "");
      setHomeLat(cfg.home_lat != null ? String(cfg.home_lat) : "");
      setHomeLon(cfg.home_lon != null ? String(cfg.home_lon) : "");

      setGeofenceMode(
        cfg.geofence_mode === "NONE"
          ? "NONE"
          : cfg.geofence_mode === "BBOX"
            ? "BBOX"
            : "RADIUS"
      );
      setRadiusKm(cfg.radius_km || 15);
      setLatMin(cfg.lat_min != null ? String(cfg.lat_min) : "");
      setLatMax(cfg.lat_max != null ? String(cfg.lat_max) : "");
      setLonMin(cfg.lon_min != null ? String(cfg.lon_min) : "");
      setLonMax(cfg.lon_max != null ? String(cfg.lon_max) : "");

      setTidesEnabled(cfg.tides_enabled !== undefined ? Boolean(cfg.tides_enabled) : true);
      setTideUnit(cfg.tide_unit || "METRES");
      setTimezone(cfg.timezone || "UTC");
    }
  }, [open, settingsData]);

  // Fetch nearest tide port preview when Home Location changes
  useEffect(() => {
    const lat = parseFloat(homeLat);
    const lon = parseFloat(homeLon);
    if (!open || !tidesEnabled || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      setNearestStation(null);
      return;
    }

    let cancelled = false;
    setLoadingStation(true);
    fetch(apiUrl(`/api/tides/stations?lat=${lat}&lon=${lon}&provider=AUTO`))
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.stations?.length) {
          const stations = data.stations as TideStationCandidate[];
          const primary = stations.find((s) => s.is_primary !== false) || null;
          setNearestStation(primary);
        } else if (!cancelled) {
          setNearestStation(null);
        }
      })
      .catch(() => {
        if (!cancelled) setNearestStation(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingStation(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, tidesEnabled, homeLat, homeLon]);

  const handleDiscoverAiscatcher = async () => {
    setScanningAiscatcher(true);
    setScanResults(null);
    try {
      const res = await adminFetch(apiUrl("/api/settings/discover-aiscatcher"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const data = (await res.json()) as AisCatcherDiscoveryResult;
      if (!res.ok) {
        toast.error("Failed to scan network for AIS-catcher");
      } else {
        setScanResults(data);
        if (data.found && data.sources.length === 1) {
          const src = data.sources[0];
          if (src.type === "aiscatcher_http" && src.url) {
            setIngestMode("AISCATCHER_HTTP");
            setAiscatcherUrl(src.url);
          } else {
            setIngestMode("TCP_CONNECT");
            setTcpHost(src.host);
            setTcpPort(String(src.port));
          }
        }
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setScanningAiscatcher(false);
    }
  };

  const handleLookupAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    const query = addressQuery.trim();
    if (!query) return;
    setSearchingAddress(true);
    setGeocodeCandidates([]);
    try {
      const res = await fetch(apiUrl(`/api/geofence/lookup?q=${encodeURIComponent(query)}`));
      if (!res.ok) throw new Error("Lookup failed");
      const data = await res.json();
      const results: GeocodeResult[] = data.results || [];
      if (results.length === 0) {
        toast.info(`No matching locations found for "${query}".`);
      } else {
        setGeocodeCandidates(results);
      }
    } catch {
      toast.error("Failed to lookup location. Check network connectivity.");
    } finally {
      setSearchingAddress(false);
    }
  };

  const handleSelectCandidate = (cand: GeocodeResult) => {
    setHomeLat(cand.lat.toFixed(6));
    setHomeLon(cand.lon.toFixed(6));
    setHomeAddress(cand.display_name);
    setAddressQuery(cand.display_name);
    setGeocodeCandidates([]);
  };

  const handleDetectLocation = async () => {
    const fallbackToIpLocation = async (geoErrMsg?: string) => {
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
            const label = [data.city, data.region, data.country].filter(Boolean).join(", ");
            setHomeAddress(label || "Approximate IP Location");
            setAddressQuery(label || "Approximate IP Location");
            setGeocodeCandidates([]);
            setDetectingLocation(false);
            toast.success(
              `Approximate location set (${lat.toFixed(4)}, ${lon.toFixed(4)}). Refine with Lookup if needed.`
            );
            return;
          }
        }
      } catch {
        // ignore IP fallback errors and show original geolocation error
      }
      setDetectingLocation(false);
      toast.error(geoErrMsg || "Unable to retrieve GPS location. Try searching your town or postcode above.");
    };

    setDetectingLocation(true);
    if (!navigator.geolocation) {
      await fallbackToIpLocation("Geolocation is not supported by this browser.");
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setHomeLat(pos.coords.latitude.toFixed(6));
        setHomeLon(pos.coords.longitude.toFixed(6));
        setHomeAddress("Device GPS Location");
        setAddressQuery("Device GPS Location");
        setGeocodeCandidates([]);
        setDetectingLocation(false);
        toast.success(
          `Home set to GPS coordinates (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`
        );
      },
      (err) => {
        let msg = "Could not detect device location.";
        if (!window.isSecureContext && window.location.hostname !== "localhost" && window.location.hostname !== "127.0.0.1") {
          msg = "Browser GPS requires HTTPS (or localhost).";
        } else if (err.code === 1) {
          msg = "Location permission denied. Allow location access in your browser or use Lookup.";
        } else if (err.code === 2) {
          msg = "Device location unavailable. Try Lookup above.";
        } else if (err.code === 3) {
          msg = "Location detection timed out. Try Lookup above.";
        }
        void fallbackToIpLocation(msg);
      },
      { timeout: 10000, enableHighAccuracy: false, maximumAge: 300000 }
    );
  };

  const handleSave = async () => {
    const parsedLat = homeLat.trim() ? parseFloat(homeLat) : null;
    const parsedLon = homeLon.trim() ? parseFloat(homeLon) : null;

    if (geofenceMode === "RADIUS" && (parsedLat === null || parsedLon === null || !Number.isFinite(parsedLat) || !Number.isFinite(parsedLon))) {
      toast.error("Please set a Home Location for your tracking radius, or choose 'All Ships'.");
      return;
    }

    let parsedLatMin: number | null = null;
    let parsedLatMax: number | null = null;
    let parsedLonMin: number | null = null;
    let parsedLonMax: number | null = null;

    if (geofenceMode === "BBOX") {
      parsedLatMin = parseFloat(latMin);
      parsedLatMax = parseFloat(latMax);
      parsedLonMin = parseFloat(lonMin);
      parsedLonMax = parseFloat(lonMax);
      if (
        !Number.isFinite(parsedLatMin) ||
        !Number.isFinite(parsedLatMax) ||
        !Number.isFinite(parsedLonMin) ||
        !Number.isFinite(parsedLonMax)
      ) {
        toast.error("Please enter all 4 bounding box coordinates.");
        return;
      }
      if (parsedLatMin >= parsedLatMax || parsedLonMin >= parsedLonMax) {
        toast.error("Bounding box Min values must be smaller than Max values.");
        return;
      }
    }

    setSaving(true);
    try {
      let tideTimeOffsetMin = 0;
      if (tidesEnabled && parsedLat !== null && parsedLon !== null && Number.isFinite(parsedLat) && Number.isFinite(parsedLon)) {
        try {
          const stParam = nearestStation?.id ? `&station_id=${encodeURIComponent(nearestStation.id)}` : "";
          const offsetRes = await fetch(
            apiUrl(`/api/tides/auto-offset?lat=${parsedLat}&lon=${parsedLon}${stParam}`)
          );
          if (offsetRes.ok) {
            const offsetData = await offsetRes.json();
            if (typeof offsetData.offset_min === "number" && Number.isFinite(offsetData.offset_min)) {
              tideTimeOffsetMin = offsetData.offset_min;
            }
          }
        } catch {
          // silently default to 0 if auto-offset fails
        }
      }

      const payload: Record<string, unknown> = {
        ingest_source_preset: "AISCATCHER",
        ingest_mode: ingestMode,
        aiscatcher_url: aiscatcherUrl.trim() || null,
        udp_port: parseInt(udpPort, 10) || 10110,
        tcp_host: tcpHost.trim() || "127.0.0.1",
        tcp_port: parseInt(tcpPort, 10) || 5010,
        home_address: homeAddress.trim() || null,
        home_lat: parsedLat,
        home_lon: parsedLon,
        geofence_mode: geofenceMode,
        radius_km: radiusKm,
        lat_min: geofenceMode === "BBOX" ? parsedLatMin : null,
        lat_max: geofenceMode === "BBOX" ? parsedLatMax : null,
        lon_min: geofenceMode === "BBOX" ? parsedLonMin : null,
        lon_max: geofenceMode === "BBOX" ? parsedLonMax : null,
        tides_enabled: tidesEnabled,
        tide_provider: "AUTO",
        tide_unit: tideUnit,
        tide_time_offset_min: tideTimeOffsetMin,
        timezone,
        onboarding_completed: true,
      };

      const res = await adminFetch(apiUrl("/api/settings"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        toast.error(data.detail || "Failed to save setup");
        return;
      }

      try {
        localStorage.removeItem("shipsy_onboarding_dismissed");
      } catch {
        // ignore storage errors
      }
      toast.success("Setup complete! Shipsy is ready.");
      onComplete();
    } catch (err) {
      toast.error(String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onDismiss();
      }}
    >
      <DialogContent
        overlayClassName="bg-background/60 backdrop-blur-md"
        className="max-w-2xl max-h-[90vh] flex flex-col gap-0 p-0 overflow-hidden"
      >
        <DialogHeader className="px-4 sm:px-6 pt-5 pb-3.5 border-b border-border/60 shrink-0">
          <div className="flex items-center gap-3 pr-8">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400">
              <Anchor className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <DialogTitle className="text-base sm:text-lg font-semibold text-foreground">
                Welcome to Shipsy
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                Quick setup — you can adjust everything later in Settings.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4 min-w-0">
          {/* 1. AIS SOURCE */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Plug className="h-3.5 w-3.5 text-sky-400" />
              <span>1. AIS Source</span>
            </div>

            <div className="rounded-xl border border-border/60 bg-background/40 p-3.5 space-y-3 min-w-0 max-w-full overflow-hidden">
              <div className="flex flex-col sm:flex-row sm:items-end gap-2.5 min-w-0">
                <div className="flex-1 space-y-1.5 min-w-0">
                  <Label htmlFor="onboard-ingest-mode" className="text-xs font-medium">
                    AIS-catcher Connection
                  </Label>
                  <Select value={ingestMode} onValueChange={setIngestMode}>
                    <SelectTrigger id="onboard-ingest-mode" className="text-xs bg-background">
                      <SelectValue placeholder="Select connection mode" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="AUTO">Auto-Detect on Local Network</SelectItem>
                      <SelectItem value="AISCATCHER_HTTP">Poll AIS-catcher Web UI (:8100)</SelectItem>
                      <SelectItem value="UDP">UDP Listener (Push to Shipsy)</SelectItem>
                      <SelectItem value="TCP_CONNECT">TCP Client (Pull from AIS-catcher)</SelectItem>
                      <SelectItem value="TCP_LISTEN">TCP Server Listener</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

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
                      <Search className="h-3.5 w-3.5 text-sky-400" />
                    )}
                    <span>{scanningAiscatcher ? "Scanning..." : "Scan Network"}</span>
                  </Button>
                )}
              </div>

              {scanResults && (
                <div
                  className={`rounded-lg border px-3 py-2.5 text-xs space-y-2 min-w-0 max-w-full overflow-hidden ${
                    scanResults.found
                      ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                      : "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                  }`}
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                    <span className="min-w-0 break-words leading-snug">{scanResults.message}</span>
                  </div>
                  {scanResults.sources.length > 0 && (
                    <div className="flex flex-col sm:flex-row sm:flex-wrap gap-1.5 min-w-0">
                      {scanResults.sources.map((src, idx) => (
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
                          <span className="truncate sm:whitespace-normal">Use {src.label}</span>
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {ingestMode === "AISCATCHER_HTTP" && (
                <div className="space-y-1.5">
                  <Label htmlFor="onboard-ais-url" className="text-xs">
                    AIS-catcher Web UI URL
                  </Label>
                  <Input
                    id="onboard-ais-url"
                    type="text"
                    placeholder="e.g. 192.168.1.50 or http://aiscatcher.local:8100"
                    value={aiscatcherUrl}
                    onChange={(e) => setAiscatcherUrl(e.target.value)}
                    className="text-xs font-mono bg-background"
                  />
                </div>
              )}

              {ingestMode === "UDP" && (
                <div className="space-y-1.5">
                  <Label htmlFor="onboard-udp-port" className="text-xs">
                    UDP Listen Port
                  </Label>
                  <Input
                    id="onboard-udp-port"
                    type="text"
                    inputMode="numeric"
                    value={udpPort}
                    onChange={(e) => setUdpPort(e.target.value.replace(/\D/g, ""))}
                    className="text-xs font-mono bg-background w-36"
                  />
                </div>
              )}

              {(ingestMode === "TCP_CONNECT" || ingestMode === "TCP_LISTEN") && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {ingestMode === "TCP_CONNECT" && (
                    <div className="space-y-1.5">
                      <Label htmlFor="onboard-tcp-host" className="text-xs">
                        Host / IP
                      </Label>
                      <Input
                        id="onboard-tcp-host"
                        type="text"
                        value={tcpHost}
                        onChange={(e) => setTcpHost(e.target.value)}
                        className="text-xs font-mono bg-background"
                      />
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <Label htmlFor="onboard-tcp-port" className="text-xs">
                      Port
                    </Label>
                    <Input
                      id="onboard-tcp-port"
                      type="text"
                      inputMode="numeric"
                      value={tcpPort}
                      onChange={(e) => setTcpPort(e.target.value.replace(/\D/g, ""))}
                      className="text-xs font-mono bg-background"
                    />
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* 2. HOME LOCATION */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <MapPin className="h-3.5 w-3.5 text-sky-400" />
              <span>2. Home Location</span>
            </div>

            <div className="rounded-xl border border-border/60 bg-background/40 p-3.5 space-y-3 min-w-0 max-w-full overflow-hidden">
              <form onSubmit={handleLookupAddress} className="flex flex-col sm:flex-row gap-2 min-w-0">
                <Input
                  type="text"
                  placeholder="Search town, port, or postcode (e.g. Bristol, UK)"
                  value={addressQuery}
                  onChange={(e) => setAddressQuery(e.target.value)}
                  className="text-xs bg-background flex-1 min-w-0"
                />
                <div className="flex gap-2 shrink-0">
                  <Button
                    type="submit"
                    size="sm"
                    disabled={searchingAddress || !addressQuery.trim()}
                    className="h-9 text-xs px-3"
                  >
                    {searchingAddress ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                    ) : (
                      <Search className="h-3.5 w-3.5 mr-1.5" />
                    )}
                    Lookup
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleDetectLocation}
                    disabled={detectingLocation}
                    className="h-9 text-xs px-3"
                  >
                    {detectingLocation ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                    ) : (
                      <Crosshair className="h-3.5 w-3.5 mr-1.5 text-sky-400" />
                    )}
                    Use GPS
                  </Button>
                </div>
              </form>

              {geocodeCandidates.length > 0 && (
                <div className="rounded-md border border-border bg-card p-1.5 space-y-1 max-h-40 overflow-y-auto">
                  {geocodeCandidates.map((cand, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleSelectCandidate(cand)}
                      className="w-full text-left px-2.5 py-1.5 rounded hover:bg-sky-500/10 text-xs flex items-center justify-between gap-2 transition-colors"
                    >
                      <span className="truncate font-medium text-foreground">
                        {cand.display_name}
                      </span>
                      <span className="font-mono text-[11px] text-sky-400 shrink-0">
                        {cand.lat.toFixed(3)}, {cand.lon.toFixed(3)}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between text-xs pt-0.5">
                <div className="text-muted-foreground">
                  Coordinates:{" "}
                  <span className="font-mono text-foreground font-medium">
                    {homeLat && homeLon ? `${homeLat}, ${homeLon}` : "Not set yet"}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowManualCoords((v) => !v)}
                  className="text-[11px] text-sky-400 hover:underline"
                >
                  {showManualCoords ? "Hide manual" : "Enter manually"}
                </button>
              </div>

              {showManualCoords && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div className="space-y-1">
                    <Label htmlFor="onboard-lat" className="text-xs">
                      Latitude
                    </Label>
                    <Input
                      id="onboard-lat"
                      type="text"
                      placeholder="51.4545"
                      value={homeLat}
                      onChange={(e) => {
                        setHomeLat(e.target.value);
                        setHomeAddress("");
                      }}
                      className="text-xs font-mono bg-background"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="onboard-lon" className="text-xs">
                      Longitude
                    </Label>
                    <Input
                      id="onboard-lon"
                      type="text"
                      placeholder="-2.5879"
                      value={homeLon}
                      onChange={(e) => {
                        setHomeLon(e.target.value);
                        setHomeAddress("");
                      }}
                      className="text-xs font-mono bg-background"
                    />
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* 3. TRACKING AREA */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Radar className="h-3.5 w-3.5 text-sky-400" />
              <span>3. Tracking Area</span>
            </div>

            <div className="rounded-xl border border-border/60 bg-background/40 p-3.5 space-y-3 min-w-0 max-w-full overflow-hidden">
              <RadioGroup
                name="onboard-geofence-mode"
                value={geofenceMode}
                onValueChange={(val) =>
                  setGeofenceMode(val === "NONE" ? "NONE" : val === "BBOX" ? "BBOX" : "RADIUS")
                }
                options={[
                  {
                    value: "RADIUS",
                    title: "Circle around Home",
                    description: "Track ships within a radius of home.",
                  },
                  {
                    value: "BBOX",
                    title: "Custom Map Bounding Box",
                    description: "Track ships inside lat/lon bounds.",
                  },
                  {
                    value: "NONE",
                    title: "All Ships (No limit)",
                    description: "Record every ship received.",
                  },
                ]}
              />

              {geofenceMode === "RADIUS" && (
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between text-xs">
                    <Label htmlFor="onboard-radius" className="font-medium">
                      Detection Radius
                    </Label>
                    <span className="font-mono font-medium text-sky-400">{radiusKm} km</span>
                  </div>
                  <Slider
                    id="onboard-radius"
                    min={1}
                    max={60}
                    step={1}
                    value={[radiusKm]}
                    onValueChange={([val]) => setRadiusKm(val)}
                  />
                </div>
              )}

              {geofenceMode === "BBOX" && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1 font-mono">
                  <div className="space-y-1">
                    <Label htmlFor="onboard-lat-min" className="text-xs font-sans">
                      Min Lat
                    </Label>
                    <Input
                      id="onboard-lat-min"
                      type="text"
                      placeholder="51.00"
                      value={latMin}
                      onChange={(e) => setLatMin(e.target.value)}
                      className="text-xs bg-background"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="onboard-lat-max" className="text-xs font-sans">
                      Max Lat
                    </Label>
                    <Input
                      id="onboard-lat-max"
                      type="text"
                      placeholder="51.60"
                      value={latMax}
                      onChange={(e) => setLatMax(e.target.value)}
                      className="text-xs bg-background"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="onboard-lon-min" className="text-xs font-sans">
                      Min Lon
                    </Label>
                    <Input
                      id="onboard-lon-min"
                      type="text"
                      placeholder="-3.10"
                      value={lonMin}
                      onChange={(e) => setLonMin(e.target.value)}
                      className="text-xs bg-background"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="onboard-lon-max" className="text-xs font-sans">
                      Max Lon
                    </Label>
                    <Input
                      id="onboard-lon-max"
                      type="text"
                      placeholder="-2.50"
                      value={lonMax}
                      onChange={(e) => setLonMax(e.target.value)}
                      className="text-xs bg-background"
                    />
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* 4. TIDES */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Waves className="h-3.5 w-3.5 text-sky-400" />
              <span>4. Tides</span>
            </div>

            <div className="rounded-xl border border-border/60 bg-background/40 p-3.5 space-y-3 min-w-0 max-w-full overflow-hidden">
              <div className="flex items-center justify-between gap-4">
                <Label htmlFor="onboard-tides" className="text-xs font-medium cursor-pointer">
                  Show Tides on Dashboard
                </Label>
                <Switch
                  id="onboard-tides"
                  checked={tidesEnabled}
                  onCheckedChange={setTidesEnabled}
                />
              </div>

              {tidesEnabled && (
                <div className="space-y-2.5 pt-2.5 border-t border-border/50">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <Label htmlFor="onboard-tide-unit" className="text-xs font-medium">
                      Height Units
                    </Label>
                    <Select value={tideUnit} onValueChange={setTideUnit}>
                      <SelectTrigger id="onboard-tide-unit" className="w-full sm:w-44 text-xs bg-background">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="METRES">Metres (m)</SelectItem>
                        <SelectItem value="FEET">Feet (ft)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex items-center gap-2 rounded-lg border border-border/60 bg-card/60 px-3 py-2 text-[11px] text-muted-foreground min-w-0">
                    <Compass className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                    <span className="min-w-0 truncate">
                      {loadingStation
                        ? "Detecting nearest primary port..."
                        : nearestStation
                          ? `${nearestStation.name} (${nearestStation.provider})`
                          : homeLat && homeLon
                            ? "Open-Meteo Marine (Global)"
                            : "Set Home Location to auto-detect port"}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* 5. TIMEZONE */}
          <section className="space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Globe className="h-3.5 w-3.5 text-sky-400" />
              <span>5. Timezone</span>
            </div>

            <div className="rounded-xl border border-border/60 bg-background/40 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 min-w-0 max-w-full overflow-hidden">
              <Label htmlFor="onboard-timezone" className="text-xs font-medium">
                Display Timezone
              </Label>
              <Select value={timezone} onValueChange={setTimezone}>
                <SelectTrigger id="onboard-timezone" className="w-full sm:w-64 font-mono text-xs bg-background">
                  <SelectValue placeholder="Select timezone" />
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
          </section>
        </div>

        <DialogFooter className="px-4 sm:px-6 py-3.5 border-t border-border/60 bg-card shrink-0 flex-row justify-between sm:justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onDismiss}
            disabled={saving}
            className="text-xs text-muted-foreground"
          >
            Skip for now
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handleSave}
            disabled={saving}
            className="text-xs gap-1.5"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{saving ? "Saving..." : "Save & Start Tracking"}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
