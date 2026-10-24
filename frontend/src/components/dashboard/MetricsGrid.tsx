import React from "react";
import { Radio, Calendar, BarChart3, CalendarDays, Trophy } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { StatsCounts } from "@/types/shipsy";

interface MetricsGridProps {
  liveCount: number;
  peakConcurrent: number;
  counts: StatsCounts | null;
}

export const MetricsGrid: React.FC<MetricsGridProps> = ({
  liveCount,
  peakConcurrent,
  counts,
}) => {
  const b = counts?.breakdown;
  const todayUnique = b?.today?.unique_vessels ?? counts?.today ?? 0;
  const todayTotal = counts?.today ?? b?.today?.transits ?? 0;

  const weekUnique = b?.this_week?.unique_vessels ?? counts?.this_week ?? 0;
  const weekTotal = counts?.this_week ?? b?.this_week?.transits ?? 0;

  const monthUnique = b?.this_month?.unique_vessels ?? counts?.this_month ?? 0;
  const monthTotal = counts?.this_month ?? b?.this_month?.transits ?? 0;

  const allTimeUnique = b?.all_time?.unique_vessels ?? counts?.all_time ?? 0;
  const allTimeTotal = counts?.all_time ?? b?.all_time?.transits ?? 0;

  return (
    <section className="grid grid-cols-2 gap-2.5 sm:gap-3 sm:grid-cols-3 lg:grid-cols-5 w-full min-w-0 max-w-full">
      {/* 1. Currently in View (Highlighted Live Card) */}
      <Card className="col-span-2 border-sky-500/35 bg-gradient-to-br from-sky-500/10 via-card to-emerald-500/5 sm:col-span-1">
        <CardContent className="flex flex-col justify-between p-3 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              Currently in View
            </span>
            <Badge variant="live" className="px-2 py-0 text-[10px] font-mono">
              <Radio className="mr-1 h-2.5 w-2.5 animate-pulse" />
              LIVE
            </Badge>
          </div>
          <div className="my-2 font-mono text-3xl font-bold tracking-tight text-sky-400">
            {liveCount}
          </div>
          <div className="flex items-center justify-between border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
            <span>Peak Simultaneous</span>
            <span className="font-mono font-semibold text-foreground">
              {peakConcurrent} {peakConcurrent === 1 ? "ship" : "ships"}
            </span>
          </div>
        </CardContent>
      </Card>

      {/* 2. Today (UTC) */}
      <Card className="transition-colors hover:border-border/90">
        <CardContent className="flex flex-col justify-between p-3 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              Today (UTC)
            </span>
            <Calendar className="h-3.5 w-3.5 text-sky-400/80" />
          </div>
          <div className="my-2 font-mono text-3xl font-bold tracking-tight text-foreground">
            {todayUnique}
          </div>
          <div className="flex items-center justify-between border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
            <span>Total Transits</span>
            <span className="font-mono font-semibold text-foreground">
              {todayTotal}
            </span>
          </div>
        </CardContent>
      </Card>

      {/* 3. Past 7 Days */}
      <Card className="transition-colors hover:border-border/90">
        <CardContent className="flex flex-col justify-between p-3 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              Past 7 Days
            </span>
            <BarChart3 className="h-3.5 w-3.5 text-emerald-400/80" />
          </div>
          <div className="my-2 font-mono text-3xl font-bold tracking-tight text-foreground">
            {weekUnique}
          </div>
          <div className="flex items-center justify-between border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
            <span>Total Transits</span>
            <span className="font-mono font-semibold text-foreground">
              {weekTotal}
            </span>
          </div>
        </CardContent>
      </Card>

      {/* 4. This Month */}
      <Card className="transition-colors hover:border-border/90">
        <CardContent className="flex flex-col justify-between p-3 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              This Month
            </span>
            <CalendarDays className="h-3.5 w-3.5 text-purple-400/80" />
          </div>
          <div className="my-2 font-mono text-3xl font-bold tracking-tight text-foreground">
            {monthUnique}
          </div>
          <div className="flex items-center justify-between border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
            <span>Total Transits</span>
            <span className="font-mono font-semibold text-foreground">
              {monthTotal}
            </span>
          </div>
        </CardContent>
      </Card>

      {/* 5. All-Time Total */}
      <Card className="transition-colors hover:border-border/90">
        <CardContent className="flex flex-col justify-between p-3 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              All-Time Total
            </span>
            <Trophy className="h-3.5 w-3.5 text-amber-400/80" />
          </div>
          <div className="my-2 font-mono text-3xl font-bold tracking-tight text-foreground">
            {allTimeUnique}
          </div>
          <div className="flex items-center justify-between border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
            <span>Total Transits</span>
            <span className="font-mono font-semibold text-foreground">
              {allTimeTotal}
            </span>
          </div>
        </CardContent>
      </Card>
    </section>
  );
};
