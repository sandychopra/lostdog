import type { ReactNode } from "react";
import CollarDot from "./CollarDot";
import { kennelNumberOf, type Cat } from "./CatsTable";

/** One-line explainer shown at the top of the Add/Edit Kennel Mates dialogs. */
export function KennelMatesHelp() {
  return (
    <p className="text-sm text-muted-foreground">
      Kennel mates are cats sharing one kennel (usually 2–3), logged together on shift reports. Two
      kennel mates can also be marked as a <strong>bonded pair</strong> if they must always stay
      together. Siblings are tracked separately, under Manage Siblings.
    </p>
  );
}

/** A cat as listed in the kennel-mates dialogs: collar ring, name and where it is now. */
export function KennelMateLabel({ cat, children }: { cat: Cat; children?: ReactNode }) {
  const kennel = kennelNumberOf(cat);
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2 text-sm">
      <CollarDot color={cat.collarColor} />
      <span className="font-medium">{cat.name}</span>
      <span className="text-muted-foreground">
        {kennel !== null ? `kennel ${kennel}` : "no kennel"}
      </span>
      {children}
    </span>
  );
}

/** Cats ordered by their current kennel (no kennel last), then name. */
export function byKennelThenName(a: Cat, b: Cat): number {
  const ak = kennelNumberOf(a) ?? Infinity;
  const bk = kennelNumberOf(b) ?? Infinity;
  return ak !== bk ? ak - bk : a.name.localeCompare(b.name);
}
