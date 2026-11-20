import React from "react";
import { Calendar, BarChart3, CalendarDays, Trophy } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { TideCard } from "@/components/dashboard/TideCard";
import type { StatsCounts, TideData } from "@/types/shipsy";

interface MetricsGridProps {
  counts: StatsCounts | null;
  tides?: TideData | null;
}

export const MetricsGrid: React.FC<MetricsGridProps> = ({ counts, tides = null }) => {
  const isLoading = counts === null;
  const b = counts?.breakdown;
  const todayUnique = b?.today?.unique_vessels ?? counts?.today ?? 0;
  const todayTotal = counts?.today ?? b?.today?.transits ?? 0;

  const weekUnique = b?.this_week?.unique_vessels ?? counts?.this_week ?? 0;
  const weekTotal = counts?.this_week ?? b?.this_week?.transits ?? 0;

  const monthUnique = b?.this_month?.unique_vessels ?? counts?.this_month ?? 0;
  const monthTotal = counts?.this_month ?? b?.this_month?.transits ?? 0;

  const allTimeUnique = b?.all_time?.unique_vessels ?? counts?.all_time ?? 0;
  const allTimeTotal = counts?.all_time ?? b?.all_time?.transits ?? 0;

  const cards = [
    {
      label: "Today",
      mobileLabel: "Today",
      unique: todayUnique,
      total: todayTotal,
      icon: <Calendar className="hidden h-3.5 w-3.5 shrink-0 text-sky-400/80 sm:block" />,
    },
    {
      label: "Past 7 Days",
      mobileLabel: "7 Days",
      unique: weekUnique,
      total: weekTotal,
      icon: <BarChart3 className="hidden h-3.5 w-3.5 shrink-0 text-emerald-400/80 sm:block" />,
    },
    {
      label: "This Month",
      mobileLabel: "Month",
      unique: monthUnique,
      total: monthTotal,
      icon: <CalendarDays className="hidden h-3.5 w-3.5 shrink-0 text-purple-400/80 sm:block" />,
    },
    {
      label: "All-Time Total",
      mobileLabel: "All-Time",
      unique: allTimeUnique,
      total: allTimeTotal,
      icon: <Trophy className="hidden h-3.5 w-3.5 shrink-0 text-amber-400/80 sm:block" />,
    },
  ];

  const showTides = tides ? tides.enabled !== false : true;

  return (
    <section
      className={`grid gap-1.5 sm:gap-3 w-full min-w-0 max-w-full ${
        showTides
          ? "grid-cols-4 sm:grid-cols-5"
          : "grid-cols-2 sm:grid-cols-4"
      }`}
    >
      {cards.map((c) => (
        <Card
          key={c.label}
          className="min-w-0 max-w-full overflow-hidden transition-colors hover:border-border/90"
        >
          <CardContent className="flex h-full flex-col justify-between p-2 sm:p-4">
            <div className="flex items-center justify-between gap-1 sm:gap-2 min-w-0">
              <span className="truncate text-[10px] sm:text-xs font-medium text-muted-foreground">
                <span className="sm:hidden">{c.mobileLabel}</span>
                <span className="hidden sm:inline">{c.label}</span>
              </span>
              {c.icon}
            </div>
            {isLoading ? (
              <div className="my-1 sm:my-2 h-7 sm:h-9 w-12 sm:w-16 animate-pulse rounded bg-muted" />
            ) : (
              <div className="my-1 sm:my-2 font-mono text-xl sm:text-3xl font-bold tracking-tight text-foreground truncate">
                {c.unique}
              </div>
            )}
            <div className="flex items-center justify-between border-t border-border/60 pt-1.5 sm:pt-2 text-[9px] sm:text-[11px] text-muted-foreground min-w-0">
              <span className="hidden sm:inline truncate">Total Transits</span>
              {isLoading ? (
                <span className="inline-block h-3.5 w-8 animate-pulse rounded bg-muted sm:ml-auto" />
              ) : (
                <span className="font-mono font-semibold text-foreground sm:ml-auto truncate">
                  {c.total}
                  <span className="font-sans font-normal text-muted-foreground sm:hidden">
                    {" "}transits
                  </span>
                </span>
              )}
            </div>
          </CardContent>
        </Card>
      ))}
      {showTides && (
        <div className="col-span-4 sm:col-span-1 min-w-0 max-w-full">
          <TideCard tides={tides} />
        </div>
      )}
    </section>
  );
};
