import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "../lib/utils";
import { PAGE_SIZE_OPTIONS } from "../lib/usePagination";
import { Button } from "./ui/button";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";

interface PaginationProps {
  /** 1-based. */
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  pageSize: number;
  onPageSizeChange?: (size: number) => void;
  /** Names the per-page select for screen readers, e.g. "Reports per page". */
  pageSizeLabel: string;
  /** The next page is still loading: dim the bar and hold the buttons. */
  pending?: boolean;
  /** How many items the list has, when known: hides the picker for a list
   *  that fits in the smallest page size. */
  totalItems?: number;
  /** Choices for the per-page picker; defaults to the shared list sizes. */
  pageSizeOptions?: readonly number[];
}

// Prev / "Page X of Y" / Next, plus a "Per page" picker. Shared by the shift
// reports, notifications, cats and photos lists. Hidden for a list that fits
// in the smallest page size.
export default function Pagination({
  page,
  totalPages,
  onPageChange,
  pageSize,
  onPageSizeChange,
  pageSizeLabel,
  pending = false,
  totalItems,
  pageSizeOptions = PAGE_SIZE_OPTIONS,
}: PaginationProps) {
  // A list that fits in the smallest page size has nothing to page or resize,
  // so show nothing. Without a count, keep the picker whenever a smaller size
  // could still split the list.
  const smallest = Math.min(...pageSizeOptions);
  const showPageSize =
    onPageSizeChange !== undefined &&
    (totalPages > 1 || (totalItems !== undefined ? totalItems > smallest : pageSize !== smallest));
  if (totalPages <= 1 && !showPageSize) return null;
  return (
    <nav
      aria-label="Pagination"
      className={cn(
        "mt-4 flex flex-wrap items-center justify-center gap-3",
        pending && "opacity-60",
      )}
    >
      {totalPages > 1 && (
        <>
          <Button
            variant="secondary"
            disabled={page <= 1 || pending}
            onClick={() => onPageChange(page - 1)}
          >
            <ChevronLeft className="h-4 w-4" />
            Prev
          </Button>
          <span className="text-sm text-muted-foreground">
            Page {Math.min(page, totalPages)} of {totalPages}
          </span>
          <Button
            variant="secondary"
            disabled={page >= totalPages || pending}
            onClick={() => onPageChange(page + 1)}
          >
            Next
            <ChevronRight className="h-4 w-4" />
          </Button>
        </>
      )}
      {showPageSize && (
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          Per page
          <NativeSelect
            aria-label={pageSizeLabel}
            className="w-20"
            value={String(pageSize)}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
          >
            {pageSizeOptions.map((size) => (
              <NativeSelectOption key={size} value={String(size)}>
                {size}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
      )}
    </nav>
  );
}
