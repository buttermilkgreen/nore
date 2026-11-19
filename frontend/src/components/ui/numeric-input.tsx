import * as React from "react";
import { Input } from "@/components/ui/input";

function clampInteger(value: number, min?: number, max?: number): number {
  let next = value;
  if (min !== undefined) next = Math.max(min, next);
  if (max !== undefined) next = Math.min(max, next);
  return next;
}

export interface NumericInputProps
  extends Omit<React.ComponentProps<"input">, "type" | "value" | "onChange" | "min" | "max"> {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  fallback?: number;
}

/**
 * Plain text-backed integer input (`inputMode="numeric"`) that avoids native
 * `type="number"` spinner/wheel quirks and lets mobile users clear & retype freely.
 */
const NumericInput = React.forwardRef<HTMLInputElement, NumericInputProps>(
  ({ value, onChange, min, max, fallback, onFocus, onBlur, ...props }, ref) => {
    const [draft, setDraft] = React.useState(() => String(value));
    const isFocusedRef = React.useRef(false);

    React.useEffect(() => {
      if (!isFocusedRef.current) {
        setDraft(String(value));
      }
    }, [value]);

    const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
      isFocusedRef.current = true;
      onFocus?.(e);
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const cleaned = e.target.value.replace(/[^0-9]/g, "");
      setDraft(cleaned);
      if (cleaned !== "") {
        const parsed = parseInt(cleaned, 10);
        if (!Number.isNaN(parsed)) {
          onChange(clampInteger(parsed, min, max));
        }
      }
    };

    const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
      isFocusedRef.current = false;
      const parsed = parseInt(draft, 10);
      const defaultValue = fallback ?? min ?? 0;
      const finalValue = Number.isNaN(parsed)
        ? clampInteger(defaultValue, min, max)
        : clampInteger(parsed, min, max);
      setDraft(String(finalValue));
      onChange(finalValue);
      onBlur?.(e);
    };

    return (
      <Input
        ref={ref}
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        value={draft}
        onFocus={handleFocus}
        onChange={handleChange}
        onBlur={handleBlur}
        {...props}
      />
    );
  }
);
NumericInput.displayName = "NumericInput";

export { NumericInput };
