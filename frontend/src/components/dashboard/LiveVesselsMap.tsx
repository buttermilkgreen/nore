import React, { useEffect, useRef, useState, useCallback, useMemo } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { toast } from "sonner";
import {
  Map as MapIcon,
  ChevronUp,
  ChevronDown,
  Maximize2,
  Navigation,
  Eye,
  EyeOff,
  Home,
  Lock,
  Unlock,
  Radio,
} from "lucide-react";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { GeofenceInfo, LiveVessel } from "@/types/shipsy";

interface LiveVesselsMapProps {
  vessels: LiveVessel[];
  geofence?: GeofenceInfo | null;
  minimized: boolean;
  onToggleMinimize: () => void;
  onSelectVessel: (vessel: LiveVessel) => void;
}

const OSM_TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const OPENSEAMAP_TILE_URL =
  "https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png";
const TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors';

function computeBoundingBox(
  geofence: GeofenceInfo | null | undefined,
  vessels: LiveVessel[]
): [number, number, number, number] {
  if (geofence?.bbox && geofence.bbox.length === 4) {
    return geofence.bbox;
  }
  if (
    geofence &&
    geofence.lat_min !== null &&
    geofence.lat_min !== undefined &&
    geofence.lat_max !== null &&
    geofence.lat_max !== undefined &&
    geofence.lon_min !== null &&
    geofence.lon_min !== undefined &&
    geofence.lon_max !== null &&
    geofence.lon_max !== undefined
  ) {
    return [
      Math.min(geofence.lat_min, geofence.lat_max),
      Math.min(geofence.lon_min, geofence.lon_max),
      Math.max(geofence.lat_min, geofence.lat_max),
      Math.max(geofence.lon_min, geofence.lon_max),
    ];
  }
  if (geofence && geofence.home_lat && geofence.home_lon) {
    const rKm = Math.max(1, geofence.radius_km || 10);
    const dLat = rKm / 111.32;
    const cosLat = Math.max(0.1, Math.cos((geofence.home_lat * Math.PI) / 180));
    const dLon = rKm / (111.32 * cosLat);
    return [
      geofence.home_lat - dLat,
      geofence.home_lon - dLon,
      geofence.home_lat + dLat,
      geofence.home_lon + dLon,
    ];
  }
  if (vessels.length > 0) {
    const lats = vessels.map((v) => v.latitude);
    const lons = vessels.map((v) => v.longitude);
    const minLat = Math.min(...lats) - 0.01;
    const maxLat = Math.max(...lats) + 0.01;
    const minLon = Math.min(...lons) - 0.015;
    const maxLon = Math.max(...lons) + 0.015;
    return [minLat, minLon, maxLat, maxLon];
  }
  return [51.4, -2.9, 51.6, -2.6];
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildVesselMarkerIcon(vessel: LiveVessel, isDark: boolean): L.DivIcon {
  const isMoored =
    (vessel.sog !== null && vessel.sog < 0.5) ||
    vessel.nav_status_string === "Moored";
  const rotation =
    vessel.heading !== null && vessel.heading !== undefined
      ? vessel.heading
      : vessel.cog !== null && vessel.cog !== undefined
      ? vessel.cog
      : 0;

  const badgeBg = isDark ? "rgba(9, 9, 11, 0.9)" : "rgba(255, 255, 255, 0.94)";
  const badgeText = isDark ? "#f8fafc" : "#0f172a";
  const badgeBorder = isMoored
    ? "rgba(245, 158, 11, 0.6)"
    : "rgba(14, 165, 233, 0.6)";
  const accentColor = isMoored ? "#f59e0b" : "#0284c7";
  const pulseColor = isMoored
    ? "rgba(245, 158, 11, 0.35)"
    : "rgba(14, 165, 233, 0.35)";

  const speedLabel = isMoored
    ? "⚓ Moored"
    : vessel.sog !== null && vessel.sog !== undefined
    ? `${Number(vessel.sog).toFixed(1)} kn`
    : "Live";

  const shortName = escapeHtml(
    vessel.vessel_name.length > 16
      ? `${vessel.vessel_name.slice(0, 15)}…`
      : vessel.vessel_name
  );

  const centerGlyph = isMoored
    ? `<div style="width:26px;height:26px;border-radius:9999px;background:${accentColor};border:2px solid #fff;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(0,0,0,0.35);font-size:13px;line-height:1;">⚓</div>`
    : `<div style="width:28px;height:28px;border-radius:9999px;background:${accentColor};border:2px solid #fff;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(0,0,0,0.35);transform:rotate(${rotation}deg);">
         <svg width="14" height="14" viewBox="0 0 24 24" fill="#ffffff" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
           <polygon points="12 2 19 21 12 17 5 21 12 2" />
         </svg>
       </div>`;

  const html = `
    <div style="position:relative;display:flex;flex-direction:column;align-items:center;cursor:pointer;user-select:none;transform:translate(-50%, -14px);">
      <div style="position:relative;display:flex;align-items:center;justify-content:center;width:34px;height:34px;">
        <span style="position:absolute;inset:0;border-radius:9999px;background:${pulseColor};animation:ping 2s cubic-bezier(0,0,0.2,1) infinite;"></span>
        ${centerGlyph}
      </div>
      <div style="margin-top:2px;padding:1px 6px;border-radius:6px;background:${badgeBg};color:${badgeText};border:1px solid ${badgeBorder};box-shadow:0 2px 6px rgba(0,0,0,0.22);font-size:10px;font-weight:600;white-space:nowrap;display:flex;align-items:center;gap:4px;line-height:1.35;">
        <span>${shortName}</span>
        <span style="opacity:0.85;font-family:ui-monospace,monospace;font-weight:500;">• ${speedLabel}</span>
      </div>
    </div>
  `;

  return L.divIcon({
    className: "shipsy-ship-marker",
    html,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

function buildHomeMarkerIcon(isDark: boolean): L.DivIcon {
  const bg = isDark ? "#0f172a" : "#ffffff";
  const stroke = "#10b981";
  const html = `
    <div style="position:relative;width:24px;height:24px;display:flex;align-items:center;justify-content:center;cursor:default;user-select:none;transform:translate(-50%, -50%);">
      <div style="width:24px;height:24px;border-radius:9999px;background:${bg};border:2px solid ${stroke};display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,0,0,0.4);">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
          <polyline points="9 22 9 12 15 12 15 22"/>
        </svg>
      </div>
    </div>
  `;

  return L.divIcon({
    className: "shipsy-home-marker",
    html,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
}

export const LiveVesselsMap: React.FC<LiveVesselsMapProps> = ({
  vessels,
  geofence,
  minimized,
  onToggleMinimize,
  onSelectVessel,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const staticLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const dynamicLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const vesselLayersRef = useRef<
    Map<
      number,
      {
        marker: L.Marker;
        glowLine: L.Polyline | null;
        trailLine: L.Polyline | null;
        courseLine: L.Polyline | null;
        waypointDots: L.CircleMarker[];
        lastLat: number;
        lastLon: number;
        lastTrackLen: number;
        lastIsMoored: boolean;
        lastHeadingDeg: number | null;
        lastIconKey: string;
      }
    >
  >(new Map());
  const onSelectVesselRef = useRef(onSelectVessel);
  onSelectVesselRef.current = onSelectVessel;
  const prevBboxKeyRef = useRef<string>("");

  const [showBoundingBox, setShowBoundingBox] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem("shipsy_show_bbox");
      return stored === null ? true : stored === "1";
    } catch {
      return true;
    }
  });

  const handleToggleBbox = () => {
    setShowBoundingBox((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("shipsy_show_bbox", next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  };

  // Toggle for showing vessel path pings/waypoint dots (defaults to false)
  const [showPings, setShowPings] = useState<boolean>(() => {
    try {
      const stored = localStorage.getItem("shipsy_show_pings");
      return stored === "1";
    } catch {
      return false;
    }
  });

  const handleTogglePings = () => {
    setShowPings((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("shipsy_show_pings", next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  };

  // Locked default view (center lat/lon + zoom level stored in localStorage)
  interface LockedView {
    lat: number;
    lon: number;
    zoom: number;
  }

  const [lockedView, setLockedView] = useState<LockedView | null>(() => {
    try {
      const val = localStorage.getItem("shipsy_locked_view");
      if (val) {
        const parsed = JSON.parse(val);
        if (
          typeof parsed.lat === "number" &&
          typeof parsed.lon === "number" &&
          typeof parsed.zoom === "number"
        ) {
          return parsed;
        }
      }
      return null;
    } catch {
      return null;
    }
  });

  const handleToggleLockView = () => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (lockedView !== null) {
      // Unlock default view
      setLockedView(null);
      try {
        localStorage.removeItem("shipsy_locked_view");
      } catch {
        // ignore
      }
      toast.info("Map view unlocked", {
        description: "Map will now adaptively frame active ships.",
      });
    } else {
      // Lock current center coordinate and zoom level
      const center = map.getCenter();
      const currentZoom = map.getZoom();
      const view: LockedView = {
        lat: Number(center.lat.toFixed(5)),
        lon: Number(center.lng.toFixed(5)),
        zoom: currentZoom,
      };
      setLockedView(view);
      try {
        localStorage.setItem("shipsy_locked_view", JSON.stringify(view));
      } catch {
        // ignore
      }
      toast.success("Map view locked", {
        description: `Current position and zoom level (${currentZoom}) locked as default.`,
      });
    }
  };

  const [isDark, setIsDark] = useState<boolean>(() =>
    typeof document !== "undefined"
      ? document.documentElement.classList.contains("dark")
      : true
  );

  // Track dark/light theme changes on <html>
  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    const observer = new MutationObserver(() => {
      setIsDark(root.classList.contains("dark"));
    });
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  const bbox = useMemo(
    () => computeBoundingBox(geofence, vessels),
    [geofence, vessels]
  );
  const bboxKey = `${bbox[0].toFixed(4)},${bbox[1].toFixed(4)},${bbox[2].toFixed(4)},${bbox[3].toFixed(4)}`;

  // Fit full geofenced bounding box (called by the "Fit Box" button)
  const fitMapToBoundingBox = useCallback(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    map.invalidateSize();
    const bounds = L.latLngBounds(
      [bbox[0], bbox[1]],
      [bbox[2], bbox[3]]
    );
    if (
      geofence &&
      typeof geofence.home_lat === "number" &&
      typeof geofence.home_lon === "number"
    ) {
      bounds.extend([geofence.home_lat, geofence.home_lon]);
    }
    vessels.forEach((v) => {
      if (
        typeof v.latitude === "number" &&
        typeof v.longitude === "number"
      ) {
        bounds.extend([v.latitude, v.longitude]);
      }
    });
    map.fitBounds(bounds, { padding: [18, 18], maxZoom: 17 });
  }, [bbox, vessels, geofence]);

  // Frame active ships or restore saved locked view
  const fitMapToActiveShips = useCallback(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    map.invalidateSize();

    // If view is locked (custom center & zoom), stay anchored to that view
    if (lockedView !== null) {
      map.setView([lockedView.lat, lockedView.lon], lockedView.zoom, { animate: false });
      return;
    }

    const validVessels = vessels.filter(
      (v) => typeof v.latitude === "number" && typeof v.longitude === "number"
    );

    if (validVessels.length === 0) {
      fitMapToBoundingBox();
      return;
    }

    if (validVessels.length === 1) {
      const v = validVessels[0];
      // Include the single ship's wake points so its movement trail is nicely framed
      const shipBounds = L.latLngBounds([[v.latitude, v.longitude], [v.latitude, v.longitude]]);
      if (Array.isArray(v.track)) {
        v.track.forEach((pt) => shipBounds.extend(pt));
      }
      map.fitBounds(shipBounds, { padding: [35, 35], maxZoom: 16 });
      const currentZoom = map.getZoom();
      // Ensure tighter zoom centered directly on the vessel (+1 notch)
      const targetZoom = Math.min(17, currentZoom + 1);
      map.setView([v.latitude, v.longitude], targetZoom, { animate: false });
      return;
    }

    // Multiple ships: calculate bounds across all active ships + wake trails
    const shipBounds = L.latLngBounds(
      [validVessels[0].latitude, validVessels[0].longitude],
      [validVessels[0].latitude, validVessels[0].longitude]
    );

    let sumLat = 0;
    let sumLon = 0;
    validVessels.forEach((v) => {
      shipBounds.extend([v.latitude, v.longitude]);
      sumLat += v.latitude;
      sumLon += v.longitude;
      if (Array.isArray(v.track)) {
        v.track.forEach((pt) => shipBounds.extend(pt));
      }
    });

    map.fitBounds(shipBounds, { padding: [30, 30], maxZoom: 16 });
    const currentZoom = map.getZoom();
    const centerLat = sumLat / validVessels.length;
    const centerLon = sumLon / validVessels.length;
    // Boost by +1 zoom notch while keeping the cluster central
    const targetZoom = Math.min(17, currentZoom + 1);
    map.setView([centerLat, centerLon], targetZoom, { animate: false });
  }, [vessels, fitMapToBoundingBox, lockedView]);

  // Initialize or tear down Leaflet map when minimized state changes
  useEffect(() => {
    if (minimized) {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        staticLayerGroupRef.current = null;
        dynamicLayerGroupRef.current = null;
        vesselLayersRef.current.clear();
      }
      return;
    }

    const container = mapContainerRef.current;
    if (!container || mapInstanceRef.current) return;

    const map = L.map(container, {
      zoomControl: true,
      attributionControl: true,
      scrollWheelZoom: true,
    });

    // Free, open-source OpenStreetMap base tiles (no API key required)
    L.tileLayer(OSM_TILE_URL, {
      attribution: TILE_ATTRIBUTION,
      maxZoom: 19,
    }).addTo(map);

    // Optional OpenSeaMap nautical seamarks overlay
    L.tileLayer(OPENSEAMAP_TILE_URL, {
      maxZoom: 18,
      opacity: 0.85,
    }).addTo(map);

    const staticGroup = L.layerGroup().addTo(map);
    const dynamicGroup = L.layerGroup().addTo(map);

    mapInstanceRef.current = map;
    staticLayerGroupRef.current = staticGroup;
    dynamicLayerGroupRef.current = dynamicGroup;

    // Initial default framing: close-up ship-centric zoom
    fitMapToActiveShips();
    prevBboxKeyRef.current = bboxKey;

    // Re-validate size and re-fit after grid layout settles
    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize();
      fitMapToActiveShips();
    }, 150);

    // Keep map canvas in sync whenever the companion table stretches or shrinks the card
    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => {
        map.invalidateSize();
      });
      resizeObserver.observe(container);
    }

    return () => {
      if (resizeObserver) {
        resizeObserver.disconnect();
      }
      window.clearTimeout(resizeTimer);
      map.remove();
      mapInstanceRef.current = null;
      staticLayerGroupRef.current = null;
      dynamicLayerGroupRef.current = null;
      vesselLayersRef.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [minimized]);

  // Re-fit bounds if the configured geofence bounding box changes
  useEffect(() => {
    if (minimized || !mapInstanceRef.current) return;
    if (prevBboxKeyRef.current !== bboxKey) {
      prevBboxKeyRef.current = bboxKey;
      fitMapToBoundingBox();
    }
  }, [bboxKey, minimized, fitMapToBoundingBox]);

  // 1. Draw static background layers (bounding box perimeter, radial geofence, and home marker)
  useEffect(() => {
    if (minimized) return;
    const group = staticLayerGroupRef.current;
    if (!group) return;

    group.clearLayers();

    // Draw the Bounding Box rectangle & radial geofence if enabled
    if (showBoundingBox) {
      const rectBounds: L.LatLngBoundsExpression = [
        [bbox[0], bbox[1]],
        [bbox[2], bbox[3]],
      ];
      L.rectangle(rectBounds, {
        color: "#0284c7",
        weight: 2,
        opacity: 0.85,
        dashArray: "6 6",
        fillColor: "#38bdf8",
        fillOpacity: isDark ? 0.06 : 0.05,
        interactive: false,
      }).addTo(group);

      if (
        geofence &&
        geofence.mode === "RADIUS" &&
        geofence.home_lat &&
        geofence.home_lon &&
        geofence.radius_km
      ) {
        L.circle([geofence.home_lat, geofence.home_lon], {
          radius: geofence.radius_km * 1000,
          color: "#10b981",
          weight: 1.5,
          opacity: 0.65,
          dashArray: "4 6",
          fill: false,
          interactive: false,
        }).addTo(group);
      }
    }

    // Draw tiny Home icon on map if home coordinates are defined
    const homeLat =
      typeof geofence?.home_lat === "number"
        ? geofence.home_lat
        : Number(geofence?.home_lat);
    const homeLon =
      typeof geofence?.home_lon === "number"
        ? geofence.home_lon
        : Number(geofence?.home_lon);

    if (!Number.isNaN(homeLat) && !Number.isNaN(homeLon) && homeLat !== 0 && homeLon !== 0) {
      L.marker([homeLat, homeLon], {
        icon: buildHomeMarkerIcon(isDark),
        keyboard: false,
        interactive: true,
        title: geofence?.home_address ? `Home: ${geofence.home_address}` : "Home Base",
        zIndexOffset: 500,
      }).addTo(group);
    }
  }, [minimized, bbox, geofence, isDark, showBoundingBox]);

  // 2. Diff and smoothly update dynamic vessel markers and movement trails without DOM layer churn
  useEffect(() => {
    if (minimized) return;
    const group = dynamicLayerGroupRef.current;
    if (!group) return;

    const latSpan = Math.max(0.002, bbox[2] - bbox[0]);
    const currentMmsis = new Set<number>();

    vessels.forEach((vessel) => {
      if (
        typeof vessel.latitude !== "number" ||
        typeof vessel.longitude !== "number"
      ) {
        return;
      }
      currentMmsis.add(vessel.mmsi);

      const isMoored =
        (vessel.sog !== null && vessel.sog < 0.5) ||
        vessel.nav_status_string === "Moored";
      const trailColor = isMoored ? "#f59e0b" : "#0284c7";

      const rawTrack: [number, number][] = Array.isArray(vessel.track)
        ? [...vessel.track]
        : [];
      const currentPt: [number, number] = [vessel.latitude, vessel.longitude];
      if (
        rawTrack.length === 0 ||
        rawTrack[rawTrack.length - 1][0] !== currentPt[0] ||
        rawTrack[rawTrack.length - 1][1] !== currentPt[1]
      ) {
        rawTrack.push(currentPt);
      }

      const courseDeg =
        vessel.cog !== null && vessel.cog !== undefined
          ? vessel.cog
          : vessel.heading;
      let courseCoords: [number, number][] | null = null;
      if (!isMoored && courseDeg !== null && courseDeg !== undefined) {
        const rad = (courseDeg * Math.PI) / 180;
        const projDeg = latSpan * 0.14;
        const cosLat = Math.max(0.1, Math.cos((vessel.latitude * Math.PI) / 180));
        const headLat = vessel.latitude + projDeg * Math.cos(rad);
        const headLon = vessel.longitude + (projDeg * Math.sin(rad)) / cosLat;
        courseCoords = [currentPt, [headLat, headLon]];
      }

      const iconKey = `${vessel.mmsi}:${vessel.vessel_name}:${vessel.vessel_type}:${vessel.heading}:${vessel.cog}:${vessel.sog}:${vessel.nav_status_string}:${isDark}:${isMoored}`;
      const existing = vesselLayersRef.current.get(vessel.mmsi);

      if (existing) {
        // Position update
        if (existing.lastLat !== vessel.latitude || existing.lastLon !== vessel.longitude) {
          existing.marker.setLatLng(currentPt);
          existing.lastLat = vessel.latitude;
          existing.lastLon = vessel.longitude;
        }

        // Icon update only if attributes/heading/moored/theme changed
        if (existing.lastIconKey !== iconKey) {
          existing.marker.setIcon(buildVesselMarkerIcon(vessel, isDark));
          existing.lastIconKey = iconKey;
        }

        // Wake / trail polylines
        if (rawTrack.length >= 2) {
          if (existing.trailLine && existing.glowLine) {
            existing.trailLine.setLatLngs(rawTrack);
            existing.glowLine.setLatLngs(rawTrack);
            existing.trailLine.setStyle({ color: trailColor });
            existing.glowLine.setStyle({ color: trailColor });
          } else {
            const glowLine = L.polyline(rawTrack, {
              color: trailColor,
              weight: 6,
              opacity: 0.25,
              lineCap: "round",
              lineJoin: "round",
            });
            glowLine.on("click", () => onSelectVesselRef.current(vessel));
            glowLine.addTo(group);

            const trailLine = L.polyline(rawTrack, {
              color: trailColor,
              weight: 2.5,
              opacity: 0.95,
              dashArray: "5 5",
              lineCap: "round",
              lineJoin: "round",
            });
            trailLine.on("click", () => onSelectVesselRef.current(vessel));
            trailLine.addTo(group);

            existing.glowLine = glowLine;
            existing.trailLine = trailLine;
          }

          if (showPings && rawTrack.length !== existing.lastTrackLen) {
            existing.waypointDots.forEach((d) => group.removeLayer(d));
            existing.waypointDots = [];
            rawTrack.slice(0, -1).forEach((pt, idx) => {
              const dot = L.circleMarker(pt, {
                radius: idx === 0 ? 3.5 : 2.5,
                color: trailColor,
                fillColor: "#ffffff",
                fillOpacity: 0.95,
                weight: 1.5,
              });
              dot.on("click", () => onSelectVesselRef.current(vessel));
              dot.addTo(group);
              existing.waypointDots.push(dot);
            });
          }
        } else if (existing.trailLine && existing.glowLine) {
          group.removeLayer(existing.trailLine);
          group.removeLayer(existing.glowLine);
          existing.trailLine = null;
          existing.glowLine = null;
          existing.waypointDots.forEach((d) => group.removeLayer(d));
          existing.waypointDots = [];
        }

        // Projected course line
        if (courseCoords) {
          if (existing.courseLine) {
            existing.courseLine.setLatLngs(courseCoords);
          } else {
            const courseLine = L.polyline(courseCoords, {
              color: "#0284c7",
              weight: 2,
              opacity: 0.7,
              dashArray: "3 4",
              interactive: false,
            });
            courseLine.addTo(group);
            existing.courseLine = courseLine;
          }
        } else if (existing.courseLine) {
          group.removeLayer(existing.courseLine);
          existing.courseLine = null;
        }

        existing.lastTrackLen = rawTrack.length;
        existing.lastIsMoored = isMoored;
        existing.lastHeadingDeg = courseDeg ?? null;
      } else {
        // Create new layers for entering vessel
        let glowLine: L.Polyline | null = null;
        let trailLine: L.Polyline | null = null;
        const waypointDots: L.CircleMarker[] = [];

        if (rawTrack.length >= 2) {
          glowLine = L.polyline(rawTrack, {
            color: trailColor,
            weight: 6,
            opacity: 0.25,
            lineCap: "round",
            lineJoin: "round",
          });
          glowLine.on("click", () => onSelectVesselRef.current(vessel));
          glowLine.addTo(group);

          trailLine = L.polyline(rawTrack, {
            color: trailColor,
            weight: 2.5,
            opacity: 0.95,
            dashArray: "5 5",
            lineCap: "round",
            lineJoin: "round",
          });
          trailLine.on("click", () => onSelectVesselRef.current(vessel));
          trailLine.addTo(group);

          if (showPings) {
            rawTrack.slice(0, -1).forEach((pt, idx) => {
              const dot = L.circleMarker(pt, {
                radius: idx === 0 ? 3.5 : 2.5,
                color: trailColor,
                fillColor: "#ffffff",
                fillOpacity: 0.95,
                weight: 1.5,
              });
              dot.on("click", () => onSelectVesselRef.current(vessel));
              dot.addTo(group);
              waypointDots.push(dot);
            });
          }
        }

        let courseLine: L.Polyline | null = null;
        if (courseCoords) {
          courseLine = L.polyline(courseCoords, {
            color: "#0284c7",
            weight: 2,
            opacity: 0.7,
            dashArray: "3 4",
            interactive: false,
          });
          courseLine.addTo(group);
        }

        const marker = L.marker(currentPt, {
          icon: buildVesselMarkerIcon(vessel, isDark),
          keyboard: true,
          title: `${vessel.vessel_name} (MMSI ${vessel.mmsi})`,
        });
        marker.on("click", () => onSelectVesselRef.current(vessel));
        marker.addTo(group);

        vesselLayersRef.current.set(vessel.mmsi, {
          marker,
          glowLine,
          trailLine,
          courseLine,
          waypointDots,
          lastLat: vessel.latitude,
          lastLon: vessel.longitude,
          lastTrackLen: rawTrack.length,
          lastIsMoored: isMoored,
          lastHeadingDeg: courseDeg ?? null,
          lastIconKey: iconKey,
        });
      }
    });

    // Remove departed vessels that are no longer in active telemetry
    for (const [mmsi, entry] of vesselLayersRef.current.entries()) {
      if (!currentMmsis.has(mmsi)) {
        group.removeLayer(entry.marker);
        if (entry.glowLine) group.removeLayer(entry.glowLine);
        if (entry.trailLine) group.removeLayer(entry.trailLine);
        if (entry.courseLine) group.removeLayer(entry.courseLine);
        entry.waypointDots.forEach((d) => group.removeLayer(d));
        vesselLayersRef.current.delete(mmsi);
      }
    }
  }, [vessels, bbox, isDark, minimized, showPings]);

  // Minimised Accordion Strip View
  if (minimized) {
    return (
      <Card
        role="button"
        tabIndex={0}
        onClick={onToggleMinimize}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onToggleMinimize();
          }
        }}
        aria-expanded={false}
        aria-label="Show live bounding box map"
        className="w-full min-w-0 max-w-full overflow-hidden border-sky-500/35 bg-card/85 transition-colors hover:border-sky-500/60 hover:bg-accent/30 cursor-pointer"
      >
        <div className="flex items-center justify-between gap-3 px-4 py-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-sky-500/15 text-sky-400">
              <MapIcon className="h-4 w-4" />
            </div>
            <span className="text-sm font-semibold text-foreground truncate">
              Map
            </span>
            <Badge variant="live" className="font-mono text-[11px] shrink-0">
              {vessels.length} {vessels.length === 1 ? "ship" : "ships"}
            </Badge>
            <span className="hidden sm:inline text-xs text-muted-foreground truncate">
              • Tap to expand live movement radar
            </span>
          </div>

          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1.5 px-2.5 text-xs text-sky-400 hover:text-sky-300 shrink-0"
            onClick={(e) => {
              e.stopPropagation();
              onToggleMinimize();
            }}
          >
            <span>Show Map</span>
            <ChevronDown className="h-4 w-4" />
          </Button>
        </div>
      </Card>
    );
  }

  // Expanded Map Card View
  return (
    <Card
      className={`w-full min-w-0 max-w-full overflow-hidden border-sky-500/35 flex flex-col relative ${
        minimized ? "" : "lg:h-full lg:max-h-[580px]"
      }`}
    >
      <CardContent className="p-0 relative z-0 isolate flex-1 flex flex-col min-h-0">
        <div
          ref={mapContainerRef}
          className="shipsy-leaflet-container w-full flex-1 min-h-[260px] sm:min-h-[300px] lg:min-h-[320px]"
        />

        {/* Top-Right Floating Controls Overlay */}
        <div className="absolute top-2.5 right-2.5 z-[400] flex items-center gap-1.5 rounded-lg border border-border/80 bg-card/90 p-1 shadow-md backdrop-blur-md">
          <Button
            variant="outline"
            size="sm"
            className="h-7 w-7 p-0 bg-background/80 hover:bg-accent"
            onClick={handleToggleLockView}
            title={
              lockedView !== null
                ? `View locked at zoom ${lockedView.zoom} (click to unlock)`
                : "Lock current view and zoom as default"
            }
            aria-label={
              lockedView !== null
                ? `View locked at zoom ${lockedView.zoom}`
                : "Lock current view and zoom as default"
            }
          >
            {lockedView !== null ? (
              <Lock className="h-3.5 w-3.5" />
            ) : (
              <Unlock className="h-3.5 w-3.5" />
            )}
          </Button>

          <Button
            variant="outline"
            size="sm"
            className="h-7 w-7 p-0 bg-background/80 hover:bg-accent"
            onClick={handleTogglePings}
            title={showPings ? "Hide ship pings (waypoint dots)" : "Show ship pings (waypoint dots)"}
            aria-label={showPings ? "Hide ship pings" : "Show ship pings"}
          >
            <Radio className={`h-3.5 w-3.5 ${showPings ? "text-sky-400" : "text-muted-foreground"}`} />
          </Button>

          <Button
            variant="outline"
            size="sm"
            className="h-7 w-7 p-0 bg-background/80 hover:bg-accent"
            onClick={handleToggleBbox}
            title={showBoundingBox ? "Hide bounding box" : "Show bounding box"}
            aria-label={showBoundingBox ? "Hide bounding box" : "Show bounding box"}
          >
            {showBoundingBox ? (
              <Eye className="h-3.5 w-3.5 text-sky-400" />
            ) : (
              <EyeOff className="h-3.5 w-3.5 text-muted-foreground" />
            )}
          </Button>

          <Button
            variant="outline"
            size="sm"
            className="h-7 w-7 p-0 bg-background/80 hover:bg-accent"
            onClick={fitMapToBoundingBox}
            title="Re-center map on bounding box"
            aria-label="Re-center map on bounding box"
          >
            <Maximize2 className="h-3.5 w-3.5 text-sky-400" />
          </Button>

          <Button
            variant="outline"
            size="sm"
            className="h-7 w-7 p-0 bg-background/80 hover:bg-accent"
            onClick={onToggleMinimize}
            title="Minimise map to thin strip"
            aria-label="Minimise map to thin strip"
          >
            <ChevronUp className="h-3.5 w-3.5" />
          </Button>
        </div>

        {/* Subtle Bottom-Left Legend Overlay */}
        <div className="pointer-events-none absolute bottom-2 left-2 z-[400] flex flex-wrap items-center gap-2 rounded-md border border-border/80 bg-card/85 px-2.5 py-1 text-[10px] font-mono text-muted-foreground backdrop-blur-md shadow-sm">
          <span className="flex items-center gap-1 text-foreground">
            <Home className="h-2.5 w-2.5 text-emerald-400" />
            Home
          </span>
          <span>•</span>
          <span className="flex items-center gap-1 text-foreground">
            <Navigation className="h-2.5 w-2.5 text-sky-400" />
            Underway
          </span>
          <span>•</span>
          <span className="flex items-center gap-1 text-foreground">
            <span className="text-amber-400">⚓</span> Moored
          </span>
          {showBoundingBox && (
            <>
              <span>•</span>
              <span className="text-sky-400">--- Zone Bounds</span>
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
};
