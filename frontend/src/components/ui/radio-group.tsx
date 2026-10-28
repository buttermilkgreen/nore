import * as React from "react";
import { cn } from "@/lib/utils";

interface RadioOption {
  value: string;
  title: string;
  description?: string;
  badge?: string;
}

interface RadioGroupProps {
  value: string;
  onValueChange: (value: string) => void;
  options: RadioOption[];
  className?: string;
  name?: string;
}

export const RadioGroup: React.FC<RadioGroupProps> = ({
  value,
  onValueChange,
  options,
  className,
  name = "radio-group",
}) => {
  return (
    <div className={cn("space-y-2", className)} role="radiogroup">
      {options.map((option) => {
        const isSelected = value === option.value;
        return (
          <label
            key={option.value}
            onClick={() => onValueChange(option.value)}
            className={cn(
              "flex items-start gap-3.5 p-3 rounded-lg border transition-all cursor-pointer select-none",
              isSelected
                ? "border-sky-500/60 bg-sky-500/5 ring-1 ring-sky-500/30"
                : "border-border/70 hover:border-border hover:bg-muted/40"
            )}
          >
            <div className="pt-0.5">
              <input
                type="radio"
                name={name}
                value={option.value}
                checked={isSelected}
                onChange={() => onValueChange(option.value)}
                className="sr-only"
              />
              <div
                className={cn(
                  "h-4 w-4 rounded-full border flex items-center justify-center transition-colors",
                  isSelected
                    ? "border-sky-500 bg-sky-500 text-white"
                    : "border-muted-foreground/60 bg-background"
                )}
              >
                {isSelected && <div className="h-1.5 w-1.5 rounded-full bg-white" />}
              </div>
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className={cn("text-xs sm:text-sm font-medium", isSelected ? "text-foreground font-semibold" : "text-foreground/90")}>
                  {option.title}
                </span>
                {option.badge && (
                  <span className="text-[10px] uppercase font-mono px-1.5 py-0.2 rounded bg-sky-500/20 text-sky-400">
                    {option.badge}
                  </span>
                )}
              </div>
              {option.description && (
                <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                  {option.description}
                </p>
              )}
            </div>
          </label>
        );
      })}
    </div>
  );
};
