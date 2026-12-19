import type { ReactNode } from "react";

export type SectionKey =
  | "kennelStatus"
  | "catEntries"
  | "medicalNotes"
  | "playGroups"
  | "meetAndGreets"
  | "photos"
  | "notes";

interface OutlineItem {
  key: SectionKey;
  label: string;
  count: number;
  anchorId: string;
}

interface ShiftReportFormOutlineProps {
  items: OutlineItem[];
  /** Save status, pinned to the end of the bar so it's always in view. */
  status?: ReactNode;
}

// Sticky mini-nav of section pills with live counts, so a volunteer resuming
// a long form after being away can see what's filled in without scrolling.
export default function ShiftReportFormOutline({ items, status }: ShiftReportFormOutlineProps) {
  return (
    // Page-coloured rather than a white box; still opaque so content scrolling
    // under the sticky bar stays hidden.
    // On phones the pills stay on one row that scrolls sideways, so the bar
    // takes two short lines instead of a quarter of the screen.
    <div className="sticky top-0 z-10 -mx-1 flex flex-col gap-1 border-b border-input/60 bg-background px-1 py-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2">
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 [scrollbar-width:none] sm:flex-wrap sm:overflow-visible [&::-webkit-scrollbar]:hidden">
        {items.map((item) => (
          <a
            key={item.key}
            href={`#${item.anchorId}`}
            className="shrink-0 whitespace-nowrap rounded-full border border-brand bg-white px-3 py-1 text-sm font-medium text-brand transition-colors hover:bg-brand hover:text-white focus-visible:bg-brand focus-visible:text-white focus-visible:outline-none"
          >
            {item.label}
            {item.count > 0 && ` (${item.count})`}
          </a>
        ))}
      </div>
      {status && <div className="self-end text-sm sm:ml-auto sm:self-auto">{status}</div>}
    </div>
  );
}
