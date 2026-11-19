import React, { useState, useEffect, useCallback, useRef } from "react";
import { toast } from "sonner";
import {
  RotateCcw,
  Zap,
  Ruler,
  ArrowLeftRight,
  Waves,
  Crosshair,
  Clock,
  Anchor,
  Flag,
  Layers,
  TrendingUp,
  Calendar,
  History,
  Eye,
  EyeOff,
  ChevronUp,
  ChevronDown,
  RotateCcw as ResetIcon,
  Check,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { apiUrl, adminFetch } from "@/lib/api";
import {
  DASHBOARD_TABLE_METADATA,
  getDefaultDashboardLayout,
  loadInitialDashboardLayout,
  parseDashboardLayout,
  saveDashboardLayoutToStorage,
} from "@/lib/dashboard-layout";
import type { DashboardTableConfig, DashboardTableId, SettingsResponse } from "@/types/shipsy";

interface DashboardLayoutSettingsProps {
  settingsData: SettingsResponse | null;
  onRefresh?: () => void;
}

// Custom 2 parallel lines drag handle matching Home Assistant exactly
const ParallelLinesHandle: React.FC<{ className?: string }> = ({ className = "h-5 w-5" }) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <line x1="4" y1="9" x2="20" y2="9" />
    <line x1="4" y1="15" x2="20" y2="15" />
  </svg>
);

const getTableIcon = (iconName: string, className = "h-4 w-4") => {
  switch (iconName) {
    case "History":
      return <History className={className} />;
    case "RotateCcw":
      return <RotateCcw className={className} />;
    case "Zap":
      return <Zap className={className} />;
    case "Ruler":
      return <Ruler className={className} />;
    case "ArrowLeftRight":
      return <ArrowLeftRight className={className} />;
    case "Waves":
      return <Waves className={className} />;
    case "Crosshair":
      return <Crosshair className={className} />;
    case "Clock":
      return <Clock className={className} />;
    case "Anchor":
      return <Anchor className={className} />;
    case "Flag":
      return <Flag className={className} />;
    case "Layers":
      return <Layers className={className} />;
    case "TrendingUp":
      return <TrendingUp className={className} />;
    case "Calendar":
      return <Calendar className={className} />;
    default:
      return <RotateCcw className={className} />;
  }
};

export const DashboardLayoutSettings: React.FC<DashboardLayoutSettingsProps> = ({
  settingsData,
  onRefresh,
}) => {
  const [layout, setLayout] = useState<DashboardTableConfig[]>(() => {
    // 1. Initial synchronous load from localStorage for zero flash
    return loadInitialDashboardLayout();
  });

  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const saveTimeoutRef = useRef<number | null>(null);

  // Sync with backend ui_settings if present and different
  useEffect(() => {
    const serverLayoutRaw = settingsData?.ui_settings?.dashboard_layout;
    if (serverLayoutRaw) {
      const parsed = parseDashboardLayout(serverLayoutRaw);
      const currentJson = JSON.stringify(layout);
      const parsedJson = JSON.stringify(parsed);
      if (currentJson !== parsedJson) {
        setLayout(parsed);
        saveDashboardLayoutToStorage(parsed);
      }
    }
  }, [settingsData?.ui_settings?.dashboard_layout]);

  // Persist helper (both to localStorage and API)
  const persistLayout = useCallback(
    async (nextLayout: DashboardTableConfig[]) => {
      // 1. Instant local persistence
      saveDashboardLayoutToStorage(nextLayout);
      setLayout(nextLayout);

      // 2. Sync to server
      setIsSaving(true);
      if (saveTimeoutRef.current !== null) {
        window.clearTimeout(saveTimeoutRef.current);
      }
      try {
        const res = await adminFetch(apiUrl("/api/settings"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            dashboard_layout: nextLayout,
          }),
        });
        if (res.ok) {
          setSavedSuccess(true);
          saveTimeoutRef.current = window.setTimeout(() => {
            setSavedSuccess(false);
          }, 1800);
          if (onRefresh) onRefresh();
        }
      } catch (err) {
        console.error("Failed to sync dashboard layout to backend:", err);
      } finally {
        setIsSaving(false);
      }
    },
    [onRefresh]
  );

  const handleToggleVisibility = (id: DashboardTableId) => {
    const next = layout.map((item) =>
      item.id === id ? { ...item, visible: !item.visible } : item
    );
    persistLayout(next);
  };

  const handleMove = (index: number, direction: "up" | "down") => {
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= layout.length) return;

    const next = [...layout];
    const [moved] = next.splice(index, 1);
    next.splice(targetIndex, 0, moved);
    persistLayout(next);
  };

  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDraggedIndex(index);
    e.dataTransfer.setData("text/plain", String(index));
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragOverIndex !== index) {
      setDragOverIndex(index);
    }
  };

  const handleDragEnd = () => {
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  const handleDrop = (e: React.DragEvent, targetIndex: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === targetIndex) {
      setDraggedIndex(null);
      setDragOverIndex(null);
      return;
    }

    const next = [...layout];
    const [moved] = next.splice(draggedIndex, 1);
    next.splice(targetIndex, 0, moved);

    setDraggedIndex(null);
    setDragOverIndex(null);
    persistLayout(next);
  };

  const handleResetDefaults = () => {
    const defaults = getDefaultDashboardLayout();
    persistLayout(defaults);
    toast.success("Dashboard Layout Reset", {
      description: "Default table ordering and visibility restored.",
    });
  };

  const visibleCount = layout.filter((i) => i.visible).length;

  return (
    <div className="space-y-4 min-w-0 max-w-full">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <p className="text-xs text-muted-foreground">
            Drag or use arrows to reorder. Tap the eye to show or hide. Changes save automatically.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Badge variant="outline" className="text-xs font-mono">
            {visibleCount} of {layout.length} visible
          </Badge>
          {savedSuccess && (
            <span className="flex items-center gap-1 text-xs text-emerald-500 font-medium animate-in fade-in">
              <Check className="h-3.5 w-3.5" />
              Auto-saved
            </span>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleResetDefaults}
            className="h-9 sm:h-8 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <ResetIcon className="h-3.5 w-3.5" />
            <span>Reset</span>
          </Button>
        </div>
      </div>

      {/* Home Assistant style list */}
      <div className="rounded-lg border border-border/70 bg-card overflow-hidden divide-y divide-border/40 select-none min-w-0 max-w-full">
        {layout.map((item, index) => {
          const meta = DASHBOARD_TABLE_METADATA[item.id] || {
            id: item.id,
            label: item.id,
            description: "",
            iconName: "RotateCcw",
            accentColor: "text-foreground",
          };

          const isHidden = !item.visible;
          const isDragging = draggedIndex === index;
          const isDragOver = dragOverIndex === index && draggedIndex !== index;

          return (
            <div
              key={item.id}
              draggable
              onDragStart={(e) => handleDragStart(e, index)}
              onDragOver={(e) => handleDragOver(e, index)}
              onDragEnd={handleDragEnd}
              onDrop={(e) => handleDrop(e, index)}
              className={`flex items-center justify-between px-3.5 py-3 transition-colors ${
                isDragging ? "opacity-30 bg-muted/40" : ""
              } ${
                isDragOver ? "border-t-2 border-sky-500 bg-sky-500/5" : ""
              } ${
                isHidden
                  ? "opacity-40 bg-muted/20 hover:opacity-75 text-muted-foreground"
                  : "hover:bg-muted/30 text-foreground"
              }`}
            >
              {/* Left: Icon + Label */}
              <div className="flex items-center gap-3 min-w-0 pr-2">
                <div
                  className={`shrink-0 ${
                    isHidden ? "text-muted-foreground" : meta.accentColor
                  }`}
                >
                  {getTableIcon(meta.iconName, "h-5 w-5")}
                </div>
                <div className="min-w-0">
                  <div className={`text-sm font-medium truncate ${isHidden ? "line-through opacity-80" : ""}`}>
                    {meta.label}
                  </div>
                  {meta.description && (
                    <div className="text-[11px] text-muted-foreground truncate hidden sm:block">
                      {meta.description}
                    </div>
                  )}
                </div>
              </div>

              {/* Right: Actions (Up/Down + Eye toggle + Drag handle) */}
              <div className="flex items-center gap-1 sm:gap-2 shrink-0">
                {/* Nudge up/down arrows for mobile & accessibility */}
                <div className="flex items-center -space-x-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={index === 0}
                    onClick={() => handleMove(index, "up")}
                    aria-label={`Move ${meta.label} up`}
                    className="h-9 w-9 sm:h-7 sm:w-7 text-muted-foreground/70 hover:text-foreground disabled:opacity-20"
                  >
                    <ChevronUp className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={index === layout.length - 1}
                    onClick={() => handleMove(index, "down")}
                    aria-label={`Move ${meta.label} down`}
                    className="h-9 w-9 sm:h-7 sm:w-7 text-muted-foreground/70 hover:text-foreground disabled:opacity-20"
                  >
                    <ChevronDown className="h-4 w-4" />
                  </Button>
                </div>

                {/* Eye toggle button */}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => handleToggleVisibility(item.id)}
                  title={item.visible ? `Hide ${meta.label}` : `Show ${meta.label}`}
                  aria-label={item.visible ? `Hide ${meta.label}` : `Show ${meta.label}`}
                  className="h-9 w-9 sm:h-8 sm:w-8 text-muted-foreground hover:text-foreground"
                >
                  {item.visible ? (
                    <Eye className="h-5 w-5 text-foreground hover:text-sky-400 transition-colors" />
                  ) : (
                    <EyeOff className="h-5 w-5 text-muted-foreground/80 hover:text-foreground transition-colors" />
                  )}
                </Button>

                {/* 2 Parallel lines drag handle (desktop pointer only) */}
                <div
                  className="hidden sm:block p-1.5 text-muted-foreground/70 hover:text-foreground cursor-grab active:cursor-grabbing transition-colors"
                  title="Drag to reorder"
                  aria-label="Drag to reorder"
                >
                  <ParallelLinesHandle className="h-5 w-5" />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
