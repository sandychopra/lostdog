import { useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";

/**
 * On phones a list page's secondary filters (dates, people, …) fold behind a
 * Filters button so the list starts near the top; from sm up they always
 * show. Put `hiddenClass` on each folded control.
 */
export function usePhoneFilters() {
  const [open, setOpen] = useState(false);
  return {
    open,
    toggle: () => setOpen((wasOpen) => !wasOpen),
    hiddenClass: open ? undefined : "max-sm:hidden",
  };
}

/** The phone-only Filters button; counts set filters while they're folded away. */
export function PhoneFiltersButton({
  open,
  onToggle,
  activeCount,
  className,
}: {
  open: boolean;
  onToggle: () => void;
  activeCount: number;
  className?: string;
}) {
  return (
    <Button
      variant="outline"
      size="sm"
      className={cn("sm:hidden", className)}
      aria-expanded={open}
      onClick={onToggle}
    >
      <SlidersHorizontal className="size-4" aria-hidden="true" />
      {open ? "Hide filters" : "Filters"}
      {activeCount > 0 && !open && ` (${activeCount})`}
    </Button>
  );
}
