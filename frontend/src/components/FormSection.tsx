import type { ReactNode } from "react";
import { Badge } from "./ui/badge";

interface FormSectionProps {
  title: string;
  count: number | string;
  /** Target for the summary bar's jump links. */
  anchorId?: string;
  headerExtra?: ReactNode;
  /** Nothing in it is needed to submit: the heading says "(optional)". */
  optional?: boolean;
  children: ReactNode;
}

/** A titled section of the shift report form. Always open — nothing collapses. */
export default function FormSection({
  title,
  count,
  anchorId,
  headerExtra,
  optional = false,
  children,
}: FormSectionProps) {
  return (
    <section id={anchorId} className="scroll-mt-24 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex min-w-0 items-center gap-2">
          <span className="truncate text-lg font-semibold">{title}</span>
          {optional && (
            <span className="shrink-0 text-sm font-normal text-muted-foreground">(optional)</span>
          )}
          {/* An empty section is plain to see; a "0" badge on each was noise. */}
          {count !== 0 && <Badge variant="secondary">{count}</Badge>}
        </h2>
        {headerExtra}
      </div>
      {children}
    </section>
  );
}
