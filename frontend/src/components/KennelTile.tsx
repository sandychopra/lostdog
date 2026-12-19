import { KennelState } from "shared/constants/kennelState.ts";
import { cn } from "../lib/utils";

const STATE_CLASSES: Record<KennelState, string> = {
  [KennelState.Occupied]: "border-action bg-action text-white [&>small]:text-white/80",
  [KennelState.Ready]: "border-brand bg-white text-brand",
  [KennelState.NeedsReset]: "border-gold bg-gold text-brand [&>small]:text-brand/75",
  [KennelState.Planned]: "border-dashed border-brand/45 bg-mist text-brand/70",
};

interface KennelTileProps {
  number: number | null | undefined;
  /** Colors the tile by kennel state (Kennels page). */
  state?: KennelState;
  /** Gold "needs attention" tile, e.g. an overdue notification. */
  attention?: boolean;
  size?: "md" | "lg";
  className?: string;
}

/** The kennel number as a stamped tile, like the card on the kennel door. */
export default function KennelTile({
  number,
  state,
  attention,
  size = "md",
  className,
}: KennelTileProps) {
  const hasNumber = number !== null && number !== undefined;
  return (
    <div
      className={cn(
        "flex shrink-0 flex-col items-center justify-center rounded-lg border-2 leading-none",
        size === "md" ? "h-14 w-13" : "h-18 w-17",
        state
          ? STATE_CLASSES[state]
          : attention
            ? "border-gold bg-gold-wash text-brand"
            : hasNumber
              ? "border-brand bg-white text-brand"
              : "border-dashed border-input bg-white text-muted-foreground",
        className,
      )}
    >
      {hasNumber ? (
        <>
          <small className="text-[11px] font-semibold text-brand/70">Kennel</small>
          <span
            className={cn(
              "mt-0.5 font-display font-extrabold tabular-nums",
              size === "md" ? "text-2xl" : "text-3xl",
            )}
          >
            {number}
          </span>
        </>
      ) : (
        <span className="px-1 text-center text-xs leading-tight font-semibold">No kennel</span>
      )}
    </div>
  );
}
