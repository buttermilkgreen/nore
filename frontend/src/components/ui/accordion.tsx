import * as React from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

interface AccordionContextValue {
  isOpen: (value: string) => boolean;
  toggle: (value: string) => void;
}

const AccordionContext = React.createContext<AccordionContextValue | null>(null);

interface AccordionItemContextValue {
  value: string;
}

const AccordionItemContext = React.createContext<AccordionItemContextValue | null>(null);

export interface AccordionProps extends React.HTMLAttributes<HTMLDivElement> {
  type?: "single" | "multiple";
  value?: string | string[];
  defaultValue?: string | string[];
  onValueChange?: (value: any) => void;
  collapsible?: boolean;
}

export const Accordion = React.forwardRef<HTMLDivElement, AccordionProps>(
  (
    {
      type = "multiple",
      value: controlledValue,
      defaultValue,
      onValueChange,
      collapsible = true,
      className,
      children,
      ...props
    },
    ref
  ) => {
    const isControlled = controlledValue !== undefined;
    const [internalValue, setInternalValue] = React.useState<string | string[]>(() => {
      if (defaultValue !== undefined) return defaultValue;
      return type === "multiple" ? [] : "";
    });

    const activeValue = isControlled ? controlledValue : internalValue;

    const isOpen = React.useCallback(
      (itemVal: string) => {
        if (Array.isArray(activeValue)) {
          return activeValue.includes(itemVal);
        }
        return activeValue === itemVal;
      },
      [activeValue]
    );

    const toggle = React.useCallback(
      (itemVal: string) => {
        if (type === "multiple") {
          const curArr = Array.isArray(activeValue) ? activeValue : [];
          const nextArr = curArr.includes(itemVal)
            ? curArr.filter((v) => v !== itemVal)
            : [...curArr, itemVal];
          if (!isControlled) setInternalValue(nextArr);
          onValueChange?.(nextArr);
        } else {
          const isCurrentlyOpen = activeValue === itemVal;
          let nextVal = "";
          if (isCurrentlyOpen) {
            nextVal = collapsible ? "" : itemVal;
          } else {
            nextVal = itemVal;
          }
          if (!isControlled) setInternalValue(nextVal);
          onValueChange?.(nextVal);
        }
      },
      [type, activeValue, isControlled, onValueChange, collapsible]
    );

    return (
      <AccordionContext.Provider value={{ isOpen, toggle }}>
        <div ref={ref} className={cn("divide-y divide-border/60", className)} {...props}>
          {children}
        </div>
      </AccordionContext.Provider>
    );
  }
);
Accordion.displayName = "Accordion";

export interface AccordionItemProps extends React.HTMLAttributes<HTMLDivElement> {
  value: string;
}

export const AccordionItem = React.forwardRef<HTMLDivElement, AccordionItemProps>(
  ({ value, className, children, ...props }, ref) => {
    return (
      <AccordionItemContext.Provider value={{ value }}>
        <div ref={ref} className={cn("border-b border-border/60 last:border-b-0", className)} {...props}>
          {children}
        </div>
      </AccordionItemContext.Provider>
    );
  }
);
AccordionItem.displayName = "AccordionItem";

export interface AccordionTriggerProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  chevronClassName?: string;
  hideChevron?: boolean;
}

export const AccordionTrigger = React.forwardRef<
  HTMLButtonElement,
  AccordionTriggerProps
>(({ className, children, chevronClassName, hideChevron = false, ...props }, ref) => {
  const accCtx = React.useContext(AccordionContext);
  const itemCtx = React.useContext(AccordionItemContext);

  if (!accCtx || !itemCtx) {
    throw new Error("AccordionTrigger must be used within AccordionItem and Accordion");
  }

  const open = accCtx.isOpen(itemCtx.value);

  return (
    <button
      ref={ref}
      type="button"
      onClick={() => accCtx.toggle(itemCtx.value)}
      aria-expanded={open}
      className={cn(
        "flex w-full items-center justify-between py-4 text-left font-medium transition-all hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring rounded-lg px-2 sm:px-3",
        className
      )}
      {...props}
    >
      <div className="flex-1 pr-4">{children}</div>
      {!hideChevron && (
        <ChevronDown
          className={cn(
            "h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200",
            open && "rotate-180 text-foreground",
            chevronClassName
          )}
        />
      )}
    </button>
  );
});
AccordionTrigger.displayName = "AccordionTrigger";

export interface AccordionContentProps extends React.HTMLAttributes<HTMLDivElement> {
  forceMount?: boolean;
}

export const AccordionContent = React.forwardRef<
  HTMLDivElement,
  AccordionContentProps
>(({ className, children, ...props }, ref) => {
  const accCtx = React.useContext(AccordionContext);
  const itemCtx = React.useContext(AccordionItemContext);

  if (!accCtx || !itemCtx) {
    throw new Error("AccordionContent must be used within AccordionItem and Accordion");
  }

  const open = accCtx.isOpen(itemCtx.value);

  if (!open) return null;

  return (
    <div
      ref={ref}
      className={cn(
        "overflow-hidden px-2 pb-5 pt-1 text-sm sm:px-3 animate-in fade-in-50 duration-200",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
});
AccordionContent.displayName = "AccordionContent";
