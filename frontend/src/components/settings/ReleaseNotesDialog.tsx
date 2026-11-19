import React, { useState, useEffect, useMemo } from "react";
import {
  ScrollText,
  Sparkles,
  Calendar,
  RefreshCw,
  AlertCircle,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { apiUrl } from "@/lib/api";

interface ReleaseNotesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentVersion?: string;
}

interface ChangelogSection {
  category: string;
  items: string[];
}

interface ChangelogRelease {
  version: string;
  date?: string;
  sections: ChangelogSection[];
  generalItems: string[];
}

/**
 * Parses CHANGELOG.md text into structured releases, sections, and items.
 */
function parseChangelog(markdown: string): ChangelogRelease[] {
  const lines = markdown.split(/\r?\n/);
  const releases: ChangelogRelease[] = [];

  let currentRelease: ChangelogRelease | null = null;
  let currentSection: ChangelogSection | null = null;
  let currentItemBuffer: string[] = [];

  const flushItem = () => {
    if (currentItemBuffer.length === 0) return;
    const itemText = currentItemBuffer.join(" ").trim();
    currentItemBuffer = [];
    if (!itemText) return;

    if (currentSection) {
      currentSection.items.push(itemText);
    } else if (currentRelease) {
      currentRelease.generalItems.push(itemText);
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();

    // Check for version header: ## [1.0.5] - 2026-11-01 or ## 1.0.5
    if (line.startsWith("## ")) {
      flushItem();
      currentSection = null;

      const headerText = line.replace(/^##\s+/, "").trim();
      const versionMatch = headerText.match(/\[?([vV]?\d+[\w\.\-]+)\]?(?:\s*-\s*(\d{4}-\d{2}-\d{2}))?/);

      const version = versionMatch ? versionMatch[1] : headerText;
      const date = versionMatch && versionMatch[2] ? versionMatch[2] : undefined;

      currentRelease = {
        version,
        date,
        sections: [],
        generalItems: [],
      };
      releases.push(currentRelease);
      continue;
    }

    // Check for category header: ### Category Name
    if (line.startsWith("### ")) {
      flushItem();
      const category = line.replace(/^###\s+/, "").trim();
      currentSection = {
        category,
        items: [],
      };
      if (currentRelease) {
        currentRelease.sections.push(currentSection);
      }
      continue;
    }

    // Check for list bullet: - or *
    if (line.startsWith("- ") || line.startsWith("* ")) {
      flushItem();
      const content = line.replace(/^[-*]\s+/, "").trim();
      currentItemBuffer.push(content);
      continue;
    }

    // Continuation line of a bullet point
    if (currentItemBuffer.length > 0 && line.length > 0 && !line.startsWith("#")) {
      currentItemBuffer.push(line);
      continue;
    }

    // If blank line, flush buffer
    if (!line) {
      flushItem();
    }
  }

  flushItem();
  return releases;
}

/**
 * Formats inline markdown elements (**bold**, `code`, [link](url)).
 */
function renderInlineMarkdown(text: string): React.ReactNode {
  // Regex to split by bold (**text**), inline code (`code`), or markdown link ([text](url))
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g);

  return parts.map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={index} className="font-semibold text-foreground">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code
          key={index}
          className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-sky-400 font-medium"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    const linkMatch = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (linkMatch) {
      return (
        <a
          key={index}
          href={linkMatch[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sky-400 hover:underline inline-flex items-center gap-0.5"
        >
          {linkMatch[1]}
        </a>
      );
    }
    return <span key={index}>{part}</span>;
  });
}

export const ReleaseNotesDialog: React.FC<ReleaseNotesDialogProps> = ({
  open,
  onOpenChange,
}) => {
  const [markdown, setMarkdown] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchChangelog = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(apiUrl("/api/changelog"));
      if (!res.ok) {
        throw new Error(`Failed to load changelog (HTTP ${res.status})`);
      }
      const text = await res.text();
      setMarkdown(text);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && markdown === null) {
      fetchChangelog();
    }
  }, [open, markdown]);

  const releases = useMemo(() => {
    if (!markdown) return [];
    return parseChangelog(markdown);
  }, [markdown]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        className="sm:max-w-3xl max-h-[90vh] h-[85vh] flex flex-col p-0 gap-0 overflow-hidden min-w-0 max-w-full"
      >
        {/* Header */}
        <DialogHeader className="p-4 sm:p-5 border-b border-border/70 bg-card shrink-0">
          <div className="flex items-center gap-2.5 pr-8">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-500/10 border border-sky-500/20 text-sky-400">
              <ScrollText className="h-5 w-5" />
            </div>
            <DialogTitle className="flex items-center gap-2 text-base sm:text-lg font-bold text-foreground">
              <span>Release Notes</span>
            </DialogTitle>
          </div>
        </DialogHeader>

        {/* Content Body */}
        <div className="flex-1 min-h-0 bg-background/40">
          {loading ? (
            <div className="flex flex-col items-center justify-center h-full p-8 space-y-3">
              <RefreshCw className="h-6 w-6 animate-spin text-sky-400" />
              <p className="text-xs text-muted-foreground">Loading release notes from server...</p>
            </div>
          ) : error ? (
            <div className="flex flex-col items-center justify-center h-full p-8 text-center space-y-3">
              <AlertCircle className="h-8 w-8 text-rose-400" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-foreground">Could not load release notes</p>
                <p className="text-xs text-muted-foreground max-w-sm">{error}</p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={fetchChangelog}
                className="gap-1.5 text-xs h-8"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Try Again</span>
              </Button>
            </div>
          ) : (
            <ScrollArea className="h-full p-4 sm:p-6">
              {releases.length === 0 ? (
                <div className="text-center py-12 space-y-2">
                  <p className="text-sm font-medium text-foreground">No release notes available</p>
                </div>
              ) : (
                <div className="space-y-6">
                  {releases.map((release, relIdx) => {
                    const isLatest = relIdx === 0;
                    return (
                      <div
                        key={release.version}
                        className="rounded-xl border border-border/70 bg-card p-4 sm:p-5 space-y-4 shadow-sm"
                      >
                        {/* Release Header */}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
                          <div className="flex items-center gap-2">
                            <Badge
                              variant={isLatest ? "cyan" : "outline"}
                              className="font-mono text-sm px-2.5 py-0.5 font-bold"
                            >
                              v{release.version.replace(/^v/, "")}
                            </Badge>
                            {isLatest && (
                              <Badge
                                variant="outline"
                                className="text-[10px] font-semibold text-emerald-400 border-emerald-500/40 bg-emerald-500/10 uppercase tracking-wider"
                              >
                                Latest Release
                              </Badge>
                            )}
                          </div>
                          {release.date && (
                            <div className="flex items-center gap-1.5 text-xs text-muted-foreground font-mono">
                              <Calendar className="h-3.5 w-3.5 text-muted-foreground/80" />
                              <span>{release.date}</span>
                            </div>
                          )}
                        </div>

                        {/* General Items (if any before categories) */}
                        {release.generalItems.length > 0 && (
                          <ul className="space-y-2">
                            {release.generalItems.map((item, idx) => (
                              <li
                                key={idx}
                                className="flex items-start gap-2.5 text-xs sm:text-sm text-muted-foreground leading-relaxed"
                              >
                                <span className="h-1.5 w-1.5 rounded-full bg-sky-400 mt-2 shrink-0" />
                                <span className="min-w-0 flex-1">
                                  {renderInlineMarkdown(item)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}

                        {/* Categorized Sections */}
                        <div className="space-y-4">
                          {release.sections.map((section, sIdx) => (
                            <div key={sIdx} className="space-y-2">
                              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-foreground/90">
                                <Sparkles className="h-3 w-3 text-sky-400 shrink-0" />
                                <span>{section.category}</span>
                              </div>
                              <ul className="space-y-2 pl-1 sm:pl-2">
                                {section.items.map((item, iIdx) => (
                                  <li
                                    key={iIdx}
                                    className="flex items-start gap-2.5 text-xs sm:text-sm text-muted-foreground leading-relaxed"
                                  >
                                    <span className="h-1.5 w-1.5 rounded-full bg-sky-400/80 mt-2 shrink-0" />
                                    <span className="min-w-0 flex-1">
                                      {renderInlineMarkdown(item)}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </ScrollArea>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
