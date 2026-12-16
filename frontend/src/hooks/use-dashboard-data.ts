import { useState, useEffect, useCallback } from "react";
import { toast } from "sonner";
import { useLiveWebSocket } from "@/hooks/use-live-ws";
import { apiUrl, adminFetch } from "@/lib/api";
import { setWatchlistMmsis } from "@/lib/formatters";
import type {
  LiveSnapshot,
  LiveVessel,
  StatsCounts,
  LeaderboardsData,
  RecentTransitsResponse,
  SettingsResponse,
  TideData,
} from "@/types/nore";

export function useDashboardData() {
  const [live, setLive] = useState<LiveSnapshot | null>(null);
  const [counts, setCounts] = useState<StatsCounts | null>(null);
  const [tides, setTides] = useState<TideData | null>(null);
  const [leaderboards, setLeaderboards] = useState<LeaderboardsData | null>(
    null
  );
  const [recentTransits, setRecentTransits] =
    useState<RecentTransitsResponse | null>(null);
  const [settingsData, setSettingsData] = useState<SettingsResponse | null>(
    null
  );
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const fetchAll = useCallback(async (silent = false) => {
    if (!silent) setIsRefreshing(true);
    try {
      const fetchJson = async <T,>(
        path: string,
        onSuccess: (data: T) => void
      ) => {
        try {
          const res = await fetch(apiUrl(path));
          if (res.ok) {
            const data = (await res.json()) as T;
            onSuccess(data);
          }
        } catch (err) {
          console.error(`Error fetching ${path}:`, err);
        }
      };

      await Promise.all([
        fetchJson<LiveSnapshot>("/api/live", setLive),
        fetchJson<StatsCounts>("/api/stats/counts", (nextCounts) => {
          if (Array.isArray(nextCounts.watchlist_mmsis)) {
            setWatchlistMmsis(nextCounts.watchlist_mmsis);
          }
          setCounts(nextCounts);
        }),
        fetchJson<LeaderboardsData>("/api/stats/leaderboards", setLeaderboards),
        fetchJson<RecentTransitsResponse>(
          "/api/transits/recent?limit=50",
          setRecentTransits
        ),
        fetchJson<TideData>("/api/tides", setTides),
      ]);
    } catch (err) {
      console.error("Error refreshing dashboard data:", err);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  const fetchSettings = useCallback(async () => {
    try {
      const res = await adminFetch(apiUrl("/api/settings"), undefined, {
        suppressAuthPrompt: true,
      });
      if (res.ok) {
        const data = (await res.json()) as SettingsResponse;
        setSettingsData(data);
        return;
      }
      if (res.status === 401) {
        const uiRes = await fetch(apiUrl("/api/ui-settings"));
        if (uiRes.ok) {
          const uiData = (await uiRes.json()) as SettingsResponse;
          setSettingsData(uiData);
        }
      }
    } catch (err) {
      console.error("Error fetching settings:", err);
    }
  }, []);

  const { wsStatus } = useLiveWebSocket({
    onSnapshot: (snapshot) => {
      setLive((prev) => {
        // Preserve existing photo_urls if present
        const prevMap = new Map(
          (prev?.vessels || []).map((v) => [v.mmsi, v.photo_urls])
        );
        const enriched = (snapshot.vessels || []).map((v) => ({
          ...v,
          photo_urls: v.photo_urls || prevMap.get(v.mmsi),
        }));
        return { ...snapshot, vessels: enriched };
      });
    },
    onVesselUpsert: (vessel, isNew) => {
      setLive((prev) => {
        if (!prev) return prev;
        const existingIdx = prev.vessels.findIndex(
          (v) => v.mmsi === vessel.mmsi
        );
        let nextVessels: LiveVessel[];
        if (existingIdx >= 0) {
          nextVessels = [...prev.vessels];
          nextVessels[existingIdx] = {
            ...nextVessels[existingIdx],
            ...vessel,
            photo_urls:
              vessel.photo_urls || nextVessels[existingIdx].photo_urls,
          };
        } else {
          nextVessels = [vessel, ...prev.vessels];
        }
        nextVessels.sort((a, b) =>
          String(b.first_seen).localeCompare(String(a.first_seen))
        );
        return {
          ...prev,
          count: nextVessels.length,
          vessels: nextVessels,
          ingestion: {
            ...prev.ingestion,
            total_messages_received:
              (prev.ingestion?.total_messages_received || 0) + 1,
          },
        };
      });

      if (isNew) {
        toast.info(`🚢 Vessel Entered Zone: ${vessel.vessel_name}`, {
          description: `MMSI ${vessel.mmsi} • ${vessel.vessel_type} • ${
            vessel.sog !== null ? `${vessel.sog.toFixed(1)} kn` : "N/A"
          }`,
        });
        fetchAll(true);
      }
    },
    onTransitCompleted: () => {
      fetchAll(true);
    },
    onPhotosReady: ({ mmsi, photo_urls }) => {
      setLive((prev) => {
        if (!prev) return prev;
        const existingIdx = prev.vessels.findIndex((v) => v.mmsi === mmsi);
        if (existingIdx === -1) return prev;
        const nextVessels = [...prev.vessels];
        nextVessels[existingIdx] = {
          ...nextVessels[existingIdx],
          photo_urls,
        };
        return {
          ...prev,
          vessels: nextVessels,
        };
      });
      fetchAll(true);
    },
    onPurged: () => {
      fetchAll(true);
    },
  });

  useEffect(() => {
    fetchAll(false);
    fetchSettings();
  }, [fetchAll, fetchSettings]);

  // Relax REST polling interval when real-time WebSocket stream is active
  useEffect(() => {
    const pollInterval = wsStatus === "connected" ? 30000 : 5000;
    const interval = window.setInterval(() => {
      fetchAll(true);
    }, pollInterval);
    return () => window.clearInterval(interval);
  }, [fetchAll, wsStatus]);

  return {
    live,
    counts,
    tides,
    leaderboards,
    recentTransits,
    settingsData,
    wsStatus,
    isLoading,
    isRefreshing,
    refreshAll: () => fetchAll(false),
    refreshSettings: fetchSettings,
  };
}
