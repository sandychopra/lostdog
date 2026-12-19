import type { ReactNode } from "react";
import { cn } from "../lib/utils";
import { Card } from "./ui/card";

/**
 * Biscuits spot illustrations (public/illustrations/, 240px tall, shown at half
 * size). Decorative: the heading next to each one says what it means.
 */
const ILLUSTRATIONS = {
  /** Asleep on a pillow, heart above: no medical concerns, all resting easy. */
  sleeping: { src: "/illustrations/sleeping.png", width: 317 },
  /** Sitting by a heart with a check: every task done. */
  heartCheck: { src: "/illustrations/heart-check.png", width: 284 },
  /** Peeking out of a box: nothing added yet. */
  box: { src: "/illustrations/box.png", width: 243 },
} as const;

export type Illustration = keyof typeof ILLUSTRATIONS;

export function EmptyStateIllustration({
  name,
  className,
}: {
  name: Illustration;
  className?: string;
}) {
  const { src, width } = ILLUSTRATIONS[name];
  return (
    <img
      src={src}
      alt=""
      width={width / 2}
      height={120}
      className={cn("h-[120px] w-auto", className)}
    />
  );
}

/** A smaller version for inside a card, such as Home's Needs action and Medical; the picture beside the text is optional. */
export function InlineEmptyState({
  illustration,
  title,
  text,
}: {
  illustration?: Illustration;
  title: string;
  text: string;
}) {
  return (
    <div className="flex items-center gap-4">
      {illustration && <EmptyStateIllustration name={illustration} className="h-20" />}
      <div>
        <p className="font-display font-semibold text-brand">{title}</p>
        <p className="text-sm text-muted-foreground">{text}</p>
      </div>
    </div>
  );
}

/**
 * The centered "nothing here" card used by list pages. Leave out
 * `illustration` when the list is empty because of filters: that needs a
 * Clear filters button, not a celebration.
 */
export default function EmptyState({
  title,
  illustration,
  children,
}: {
  title: string;
  illustration?: Illustration;
  children?: ReactNode;
}) {
  return (
    <Card className="items-center px-4 py-10 text-center">
      {illustration && <EmptyStateIllustration name={illustration} className="mb-1" />}
      <p className="font-display text-lg font-semibold text-brand">{title}</p>
      {children}
    </Card>
  );
}
