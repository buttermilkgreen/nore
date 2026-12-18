import React, { useState, useEffect, useCallback, useRef, Suspense } from "react";
import { Toaster, toast } from "sonner";
import { Header } from "@/components/layout/Header";
import { MetricsGrid } from "@/components/dashboard/MetricsGrid";
import { LiveVesselsPanel } from "@/components/dashboard/LiveVesselsPanel";
import { LeaderboardsGrid } from "@/components/dashboard/LeaderboardsGrid";
import { RecentTransitsPanel } from "@/components/dashboard/RecentTransitsPanel";
import { VesselInspectorDialog } from "@/components/dashboard/VesselInspectorDialog";
import { OnboardingBanner, OnboardingDialog } from "@/components/dashboard/OnboardingDialog";
import { AdminAuthDialog } from "@/components/settings/AdminAuthDialog";

const DailyReportModal = React.lazy(() =>
  import("@/components/wrapped/DailyReportModal").then((m) => ({
    default: m.DailyReportModal,
  }))
);
const WrappedModal = React.lazy(() =>
  import("@/components/wrapped/WrappedModal").then((m) => ({
    default: m.WrappedModal,
  }))
);
const SettingsView = React.lazy(() =>
  import("@/components/settings/SettingsView").then((m) => ({
    default: m.SettingsView,
  }))
);
import { useDashboardData } from "@/hooks/use-dashboard-data";
import { useTheme } from "@/hooks/use-theme";
import { setActiveTimezone, setRelativeHeadingConfig } from "@/lib/formatters";
import { getBasePath, apiUrl, adminFetch, resolvePhotoUrl } from "@/lib/api";
import {
  loadInitialDashboardLayout,
  parseDashboardLayout,
  saveDashboardLayoutToStorage,
} from "@/lib/dashboard-layout";
import type { DashboardTableConfig, LiveVessel } from "@/types/nore";

export function App() {
  const { theme, toggleTheme } = useTheme();
  const {
    live,
    counts,
    tides,
    leaderboards,
    recentTransits,
    settingsData,
    wsStatus,
    isRefreshing,
    refreshAll,
    refreshSettings,
  } = useDashboardData();

  const [activeView, setActiveView] = useState<"dashboard" | "settings">(() => {
    if (
      typeof window !== "undefined" &&
      window.location.pathname.endsWith("/settings")
    ) {
      return "settings";
    }
    return "dashboard";
  });

  const [dailyReportOpen, setDailyReportOpen] = useState(false);
  const [wrappedOpen, setWrappedOpen] = useState(false);
  const [wrappedSimulate, setWrappedSimulate] = useState(false);
  const [inspectedVessel, setInspectedVessel] = useState<LiveVessel | null>(null);
  const [requestedSettingsSection, setRequestedSettingsSection] = useState<string | null>(null);
  const [adminAuthOpen, setAdminAuthOpen] = useState(false);
  const [onboardingDismissed, setOnboardingDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("nore_onboarding_dismissed") === "1";
    } catch {
      return false;
    }
  });
  const [dashboardLayout, setDashboardLayout] = useState<DashboardTableConfig[]>(() => {
    return loadInitialDashboardLayout();
  });
  const suppressHashChangeRef = useRef(false);

  useEffect(() => {
    const serverLayout = settingsData?.ui_settings?.dashboard_layout;
    if (serverLayout) {
      const parsed = parseDashboardLayout(serverLayout);
      setDashboardLayout(parsed);
      saveDashboardLayoutToStorage(parsed);
    }
  }, [settingsData?.ui_settings?.dashboard_layout]);

  useEffect(() => {
    const handleLayoutChange = (e: Event) => {
      const custom = e as CustomEvent<DashboardTableConfig[]>;
      if (custom.detail) {
        setDashboardLayout(custom.detail);
      }
    };
    window.addEventListener(
      "nore_dashboard_layout_changed",
      handleLayoutChange
    );
    return () => {
      window.removeEventListener(
        "nore_dashboard_layout_changed",
        handleLayoutChange
      );
    };
  }, []);

  const clearHash = useCallback(() => {
    if (typeof window !== "undefined" && window.location.hash) {
      suppressHashChangeRef.current = true;
      const cleanUrl = window.location.pathname + window.location.search;
      window.history.replaceState(null, "", cleanUrl);
      setTimeout(() => {
        suppressHashChangeRef.current = false;
      }, 50);
    }
  }, []);

  const setHash = useCallback((newHash: string) => {
    if (typeof window === "undefined") return;
    const cleanHash = newHash.startsWith("#") ? newHash : `#${newHash}`;
    if (window.location.hash !== cleanHash) {
      suppressHashChangeRef.current = true;
      const targetUrl = window.location.pathname + window.location.search + cleanHash;
      window.history.replaceState(null, "", targetUrl);
      setTimeout(() => {
        suppressHashChangeRef.current = false;
      }, 50);
    }
  }, []);

  const handleOpenVessel = useCallback(
    (vessel: LiveVessel) => {
      const recentMatch = (recentTransits?.transits || []).find((t) => t.mmsi === vessel.mmsi);
      const enriched: LiveVessel = recentMatch
        ? {
            ...vessel,
            ship_width: vessel.ship_width ?? recentMatch.ship_width,
            draught: vessel.draught ?? recentMatch.draught,
            heading: vessel.heading ?? recentMatch.heading ?? null,
            cog: vessel.cog ?? recentMatch.cog ?? null,
            call_sign: vessel.call_sign ?? recentMatch.call_sign ?? null,
            destination: vessel.destination ?? recentMatch.destination ?? null,
            imo_number: vessel.imo_number ?? recentMatch.imo_number ?? null,
          }
        : vessel;
      setInspectedVessel(enriched);
      setHash(String(vessel.mmsi));
    },
    [recentTransits, setHash]
  );

  const handleCloseVessel = useCallback(() => {
    setInspectedVessel(null);
    clearHash();
  }, [clearHash]);

  const handleOpenDailyReport = useCallback(() => {
    setDailyReportOpen(true);
    setHash("story");
  }, [setHash]);

  const handleCloseDailyReport = useCallback(() => {
    setDailyReportOpen(false);
    clearHash();
  }, [clearHash]);

  const handleOpenWrapped = useCallback(
    (simulate = false) => {
      setWrappedSimulate(simulate);
      setWrappedOpen(true);
      if (!simulate) {
        setHash("wrapped");
      }
    },
    [setHash]
  );

  const handleCloseWrapped = useCallback(() => {
    setWrappedOpen(false);
    setWrappedSimulate(false);
    clearHash();
  }, [clearHash]);

  // Deep-link URL hash parser
  const processUrlHash = useCallback(
    async (hashString: string) => {
      const raw = hashString.replace(/^#+/, "").trim();
      if (!raw) {
        return;
      }

      // Check for story / daily report / wrapped hashes
      const lower = raw.toLowerCase();
      if (lower === "wrapped") {
        if (settingsData?.config?.enable_wrapped === false) {
          clearHash();
          return;
        }
        setInspectedVessel(null);
        setDailyReportOpen(false);
        setWrappedSimulate(false);
        setWrappedOpen(true);
        return;
      }
      if (lower === "story" || lower === "daily") {
        setInspectedVessel(null);
        setWrappedOpen(false);
        setDailyReportOpen(true);
        return;
      }

      // Extract possible MMSI from aliases like #235055512, #ship/235055512, #mmsi/235055512
      const mmsiMatch = raw.match(/^(?:ship\/|mmsi\/)?([0-9a-zA-Z_-]+)$/);
      const candidateStr = mmsiMatch ? mmsiMatch[1] : raw;

      // Validate numeric MMSI
      if (!/^\d{7,9}$/.test(candidateStr)) {
        toast.error("Invalid MMSI", {
          description: `"${candidateStr}" is not a valid MMSI number.`,
        });
        clearHash();
        return;
      }

      const mmsi = parseInt(candidateStr, 10);

      // 1. Try finding in live vessels
      const liveMatch = (live?.vessels || []).find((v) => v.mmsi === mmsi);
      if (liveMatch) {
        setDailyReportOpen(false);
        setInspectedVessel({ ...liveMatch, is_live: true });
        return;
      }

      // 2. Try finding in recent transits
      const recentMatch = (recentTransits?.transits || []).find((t) => t.mmsi === mmsi);
      if (recentMatch) {
        setDailyReportOpen(false);
        setInspectedVessel({
          mmsi: recentMatch.mmsi,
          vessel_name: recentMatch.vessel_name,
          vessel_type: recentMatch.vessel_type,
          vessel_class: recentMatch.vessel_class || "Class A",
          latitude: 0,
          longitude: 0,
          sog: recentMatch.is_live ? recentMatch.max_sog_knots : null,
          cog: recentMatch.cog ?? null,
          heading: recentMatch.heading ?? null,
          nav_status_string: recentMatch.is_live ? (recentMatch.was_moored ? "Moored" : "Under way") : "",
          icon: "mdi:ferry",
          first_seen: recentMatch.start_time,
          last_seen: recentMatch.end_time,
          spotted_time: recentMatch.end_time,
          duration_seconds: recentMatch.duration_seconds,
          idle_seconds: 0,
          max_sog_knots: recentMatch.max_sog_knots || 0,
          min_distance_km: recentMatch.min_distance_km || 0,
          current_distance_km: recentMatch.min_distance_km || 0,
          was_moored: Boolean(recentMatch.was_moored),
          moored_seconds: recentMatch.moored_duration_seconds,
          ping_count: 1,
          destination: recentMatch.destination,
          imo_number: recentMatch.imo_number,
          ship_length: recentMatch.ship_length,
          ship_width: recentMatch.ship_width,
          draught: recentMatch.draught,
          total_transits: recentMatch.total_transits || 1,
          is_live: Boolean(recentMatch.is_live),
          photo_urls:
            recentMatch.photo_urls && recentMatch.photo_urls.length > 0
              ? recentMatch.photo_urls.map(resolvePhotoUrl)
              : [resolvePhotoUrl(`/api/photos/${recentMatch.mmsi}/1`)],
        });
        return;
      }

      // 3. Fallback: Fetch from backend /api/vessels/{mmsi}
      try {
        const res = await fetch(apiUrl(`/api/vessels/${mmsi}`));
        if (res.status === 404) {
          toast.error("Vessel Not Found", {
            description: `No records found for MMSI ${mmsi}.`,
          });
          clearHash();
          return;
        }
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const vesselData = (await res.json()) as LiveVessel;
        setDailyReportOpen(false);
        setInspectedVessel(vesselData);
      } catch (err) {
        toast.error("Vessel Not Found", {
          description: `Unable to retrieve vessel with MMSI ${mmsi}.`,
        });
        clearHash();
      }
    },
    [live, recentTransits, settingsData, clearHash]
  );

  // Handle URL hash changes
  useEffect(() => {
    const handleHash = () => {
      if (suppressHashChangeRef.current) return;
      if (window.location.hash) {
        processUrlHash(window.location.hash);
      } else {
        setInspectedVessel(null);
        setDailyReportOpen(false);
        setWrappedOpen(false);
      }
    };

    window.addEventListener("hashchange", handleHash);
    // Initial evaluation once live or recent data starts populating or directly from URL
    if (window.location.hash) {
      processUrlHash(window.location.hash);
    }
    return () => window.removeEventListener("hashchange", handleHash);
  }, [processUrlHash]);

  const handleNavigate = (view: "dashboard" | "settings") => {
    setActiveView(view);
    const base = getBasePath();
    const nextUrl = view === "settings" ? `${base}/settings` : (base || "/");
    if (window.location.pathname !== nextUrl) {
      window.history.pushState({}, "", nextUrl);
    }
  };

  useEffect(() => {
    const onPopState = () => {
      if (window.location.pathname.endsWith("/settings")) {
        setActiveView("settings");
      } else {
        setActiveView("dashboard");
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    const onAuthRequired = () => setAdminAuthOpen(true);
    window.addEventListener("nore_admin_auth_required", onAuthRequired);
    return () => {
      window.removeEventListener("nore_admin_auth_required", onAuthRequired);
    };
  }, []);

  useEffect(() => {
    if (activeView !== "settings") return;
    let cancelled = false;
    adminFetch(apiUrl("/api/auth/status"), undefined, { suppressAuthPrompt: true })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.auth_required && !data?.authenticated) {
          setAdminAuthOpen(true);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeView]);

  useEffect(() => {
    const tz =
      settingsData?.config?.timezone ||
      (settingsData?.ui_settings?.timezone as string) ||
      "UTC";
    setActiveTimezone(tz);

    if (settingsData?.ui_settings?.onboarding_completed === false) {
      try {
        setOnboardingDismissed(localStorage.getItem("nore_onboarding_dismissed") === "1");
      } catch {
        setOnboardingDismissed(false);
      }
    }

    setRelativeHeadingConfig({
      enabled: Boolean(settingsData?.ui_settings?.relative_heading_enabled),
      prioritise: Boolean(settingsData?.ui_settings?.relative_heading_prioritised),
      facingBearing: Number(settingsData?.ui_settings?.observer_facing_bearing ?? 180),
    });
  }, [settingsData]);

  const onboardingRequired =
    settingsData !== null && settingsData.ui_settings?.onboarding_completed === false;
  const onboardingDialogOpen =
    activeView === "dashboard" && onboardingRequired && !onboardingDismissed;

  const handleDismissOnboarding = () => {
    try {
      localStorage.setItem("nore_onboarding_dismissed", "1");
    } catch {
      // ignore storage errors
    }
    setOnboardingDismissed(true);
  };

  const handleOpenOnboarding = () => {
    try {
      localStorage.removeItem("nore_onboarding_dismissed");
    } catch {
      // ignore storage errors
    }
    setOnboardingDismissed(false);
  };

  return (
    <div className="min-h-screen pb-14 w-full max-w-full overflow-x-hidden">
      <Toaster
        theme={theme}
        position="bottom-right"
        toastOptions={{
          style: {
            background: "hsl(var(--card))",
            border: "1px solid hsl(var(--border))",
            color: "hsl(var(--foreground))",
          },
        }}
      />

      <Header
        ingestion={live?.ingestion}
        counts={counts}
        wsStatus={wsStatus}
        activeView={activeView}
        theme={theme}
        onToggleTheme={toggleTheme}
        onNavigate={handleNavigate}
        onOpenDailyReport={handleOpenDailyReport}
        onOpenWrapped={() => handleOpenWrapped(false)}
      />

      <main className="mx-auto max-w-[1400px] w-full min-w-0 max-w-full space-y-6 px-3 pt-4 sm:px-6 sm:pt-6">
        {activeView === "dashboard" ? (
          <>
            {onboardingRequired && onboardingDismissed && (
              <OnboardingBanner onOpenOnboarding={handleOpenOnboarding} />
            )}

            <LiveVesselsPanel
              live={live}
              onSelectVessel={handleOpenVessel}
              onConfigureTrackingArea={() => {
                setRequestedSettingsSection("geofence");
                handleNavigate("settings");
              }}
            />

            <MetricsGrid counts={counts} tides={tides} />

            <LeaderboardsGrid
              leaderboards={leaderboards}
              recentTransits={recentTransits}
              layout={dashboardLayout}
              onSelectVessel={handleOpenVessel}
              tidesEnabled={tides?.enabled !== false}
              tideUnit={tides?.unit}
            />
          </>
        ) : (
          <Suspense fallback={<div className="h-96 w-full animate-pulse rounded-xl border border-border bg-card" />}>
            <SettingsView
              settingsData={settingsData}
              ingestion={live?.ingestion}
              requestedSection={requestedSettingsSection}
              onRequestedSectionHandled={() => setRequestedSettingsSection(null)}
              onRefresh={() => {
                refreshAll();
                refreshSettings();
              }}
              onNavigateDashboard={() => handleNavigate("dashboard")}
              onLaunchSimulatedWrapped={() => handleOpenWrapped(true)}
            />
          </Suspense>
        )}
      </main>

      <VesselInspectorDialog
        vessel={inspectedVessel}
        open={Boolean(inspectedVessel)}
        tideUnit={tides?.unit}
        onOpenChange={(open) => {
          if (!open) handleCloseVessel();
        }}
      />

      <Suspense fallback={null}>
        <DailyReportModal
          open={dailyReportOpen}
          onOpenChange={(open) => {
            if (!open) handleCloseDailyReport();
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <WrappedModal
          open={wrappedOpen}
          simulate={wrappedSimulate}
          onOpenChange={(open) => {
            if (!open) handleCloseWrapped();
          }}
        />
      </Suspense>

      <AdminAuthDialog
        open={adminAuthOpen}
        onOpenChange={setAdminAuthOpen}
        onAuthenticated={() => {
          toast.success("Admin access unlocked");
          refreshSettings();
        }}
      />

      <OnboardingDialog
        open={onboardingDialogOpen}
        settingsData={settingsData}
        onDismiss={handleDismissOnboarding}
        onComplete={() => {
          setOnboardingDismissed(false);
          refreshAll();
          refreshSettings();
        }}
      />
    </div>
  );
}

export default App;
