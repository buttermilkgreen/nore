import React, { useState, useEffect } from "react";
import { Toaster } from "sonner";
import { Header } from "@/components/layout/Header";
import { MetricsGrid } from "@/components/dashboard/MetricsGrid";
import { LiveVesselsPanel } from "@/components/dashboard/LiveVesselsPanel";
import { LeaderboardsGrid } from "@/components/dashboard/LeaderboardsGrid";
import { RecentTransitsPanel } from "@/components/dashboard/RecentTransitsPanel";
import { DailyReportModal } from "@/components/wrapped/DailyReportModal";
import { SettingsView } from "@/components/settings/SettingsView";
import { useDashboardData } from "@/hooks/use-dashboard-data";
import { useTheme } from "@/hooks/use-theme";
import { setActiveTimezone } from "@/lib/formatters";

export function App() {
  const { theme, toggleTheme } = useTheme();
  const {
    live,
    counts,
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
      window.location.pathname.startsWith("/settings")
    ) {
      return "settings";
    }
    return "dashboard";
  });

  const [dailyReportOpen, setDailyReportOpen] = useState(false);

  const handleNavigate = (view: "dashboard" | "settings") => {
    setActiveView(view);
    const nextUrl = view === "settings" ? "/settings" : "/";
    if (window.location.pathname !== nextUrl) {
      window.history.pushState({}, "", nextUrl);
    }
  };

  useEffect(() => {
    const onPopState = () => {
      if (window.location.pathname.startsWith("/settings")) {
        setActiveView("settings");
      } else {
        setActiveView("dashboard");
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    const tz =
      settingsData?.config?.timezone ||
      (settingsData?.ui_settings?.timezone as string) ||
      "Europe/London";
    setActiveTimezone(tz);
  }, [settingsData]);

  const liveCount = live?.count ?? counts?.currently_in_view ?? 0;
  const peakConcurrent = Math.max(
    live?.peak_concurrent_session ?? 0,
    leaderboards?.peak_concurrency?.all_time_peak ?? 0,
    liveCount
  );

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
        onOpenDailyReport={() => setDailyReportOpen(true)}
      />

      <main className="mx-auto max-w-[1400px] w-full min-w-0 max-w-full space-y-6 px-3 pt-4 sm:px-6 sm:pt-6">
        {activeView === "dashboard" ? (
          <>
            <MetricsGrid
              liveCount={liveCount}
              peakConcurrent={peakConcurrent}
              counts={counts}
            />

            <LiveVesselsPanel live={live} />

            <LeaderboardsGrid leaderboards={leaderboards} />

            <RecentTransitsPanel recentTransits={recentTransits} />
          </>
        ) : (
          <SettingsView
            settingsData={settingsData}
            onRefresh={() => {
              refreshAll();
              refreshSettings();
            }}
            onNavigateDashboard={() => handleNavigate("dashboard")}
          />
        )}
      </main>

      <DailyReportModal
        open={dailyReportOpen}
        onOpenChange={setDailyReportOpen}
      />
    </div>
  );
}

export default App;
