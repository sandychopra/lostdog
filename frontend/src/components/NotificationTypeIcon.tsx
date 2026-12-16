import {
  ArrowRightLeft,
  Car,
  Heart,
  HeartHandshake,
  HousePlus,
  ListChecks,
  LogOut,
  MapPin,
  Megaphone,
  Pill,
  Sparkles,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { NotificationType } from "shared/constants/notificationType.ts";
import { cn } from "../lib/utils";

// One icon per kind of notification, shown before its type name on cards
// (Notifications, Home). Moves reuse the cat ⋮ menu's icons (Return, Bring
// back, Move to another location) so they read the same everywhere.
const ICONS: Record<NotificationType, LucideIcon> = {
  [NotificationType.NewArrival]: HousePlus,
  [NotificationType.PendingAdoption]: HeartHandshake,
  [NotificationType.Adopted]: Heart,
  [NotificationType.PickedUp]: Car,
  [NotificationType.BackAvailable]: Undo2,
  [NotificationType.ReturnedToPartner]: LogOut,
  [NotificationType.Readmitted]: Undo2,
  [NotificationType.TransferredOut]: MapPin,
  [NotificationType.TransferredIn]: MapPin,
  [NotificationType.KennelMoveRequested]: ArrowRightLeft,
  [NotificationType.KennelNeedsReset]: Sparkles,
  [NotificationType.Manual]: Megaphone,
  [NotificationType.DewormerDue]: Pill,
  [NotificationType.ProbioticNeeded]: Pill,
  [NotificationType.MedicalConcern]: Pill,
};

/** Decorative: the type name beside it says the same in words. */
export default function NotificationTypeIcon({
  notification,
  className,
}: {
  notification: { type: string; checklist?: unknown };
  className?: string;
}) {
  const Icon =
    notification.type === NotificationType.Manual && notification.checklist
      ? ListChecks // An Admin's post with steps reads "Task".
      : (ICONS[notification.type as NotificationType] ?? Megaphone);
  return <Icon className={cn("size-4 shrink-0", className)} aria-hidden="true" />;
}
