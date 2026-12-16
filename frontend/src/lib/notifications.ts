// Notification types and rules shared by the Notifications page and Home:
// what a card's tasks are, and which "kind" (needs action, medical,
// informational, done) it falls under.
import { NotificationType } from "shared/constants/notificationType.ts";
import { SignAction } from "shared/constants/signAction.ts";
import { ChecklistActionType } from "shared/constants/checklistActionType.ts";
import { TaskState } from "shared/constants/taskState.ts";
import { DewormerStatus } from "shared/constants/dewormerStatus.ts";
import { DISMISS_REASON_BADGES, type DismissReason } from "shared/constants/dismissReason.ts";

export interface NotificationCat {
  id: number;
  name: string;
  status: string;
  pickupAt: string | null;
  pickedUpAt: string | null;
  pickedUpById: string | null;
  dewormerStatus: DewormerStatus;
  dewormerDueDate: string | null;
  needsProbiotic: boolean;
  collarColor: string | null;
  active: boolean;
  kennel: { id: number; number: number } | null;
  kennelMates: {
    id: number;
    bonded: boolean;
    kennel: { id: number; number: number } | null;
    cats: { id: number; name: string }[];
  } | null;
}

export interface ProbioticDose {
  loggedAt: string;
  loggedBy: string;
}

export interface ChecklistActionItem {
  id: number;
  order: number;
  actionType: ChecklistActionType;
  description: string | null;
  completed: boolean;
  completedAt: string | null;
  completedBy: { id: string; name: string } | null;
  kennel: { id: number; number: number } | null;
  cat: { id: number; name: string } | null;
  kennelMates: { id: number; cats: { id: number; name: string }[] } | null;
}

export interface NotificationSignTask {
  id: number;
  action: SignAction;
  state: TaskState;
  completedAt: string | null;
  completedBy: { id: string; name: string } | null;
  cat: { id: number; name: string };
  kennel: { id: number; number: number };
}

export interface NotificationKennelMoveRequest {
  id: number;
  state: TaskState;
  completedAt: string | null;
  completedBy: { id: string; name: string } | null;
  cat: { id: number; name: string } | null;
  kennelMates: { id: number; cats: { id: number; name: string }[] } | null;
  fromKennel: { id: number; number: number };
  toKennel: { id: number; number: number };
}

export interface Notification {
  id: number;
  type: NotificationType;
  title: string | null;
  message: string | null;
  cat: NotificationCat | null;
  kennel: { id: number; number: number } | null;
  checklist: { id: number; actions: ChecklistActionItem[] } | null;
  signTasks: NotificationSignTask[];
  kennelMoveRequests: NotificationKennelMoveRequest[];
  doses: ProbioticDose[];
  lastProbioticGivenAt: string | null;
  resolved: boolean;
  resolvedAt: string | null;
  resolvedBy: { id: string; name: string } | null;
  dismissed: boolean;
  /** Why it was closed with Cancel task; null on cards closed before reasons existed. */
  dismissReason: DismissReason | null;
  dismissNote: string | null;
  createdBy: { id: string; name: string } | null;
  comment: string | null;
  commentedAt: string | null;
  commentedBy: { id: string; name: string } | null;
  createdAt: string;
}

export const NOTIFICATION_TYPE_LABELS: Record<NotificationType, string> = {
  [NotificationType.NewArrival]: "New Arrival",
  [NotificationType.PendingAdoption]: "Pending Adoption",
  [NotificationType.Adopted]: "Adopted",
  [NotificationType.BackAvailable]: "Back Available",
  [NotificationType.ReturnedToPartner]: "Returned to the partner rescue",
  [NotificationType.KennelMoveRequested]: "Kennel Move Requested",
  [NotificationType.KennelNeedsReset]: "Kennel Needs Reset",
  [NotificationType.DewormerDue]: "Dewormer",
  [NotificationType.ProbioticNeeded]: "Probiotic",
  [NotificationType.PickedUp]: "Picked Up",
  [NotificationType.Manual]: "Announcement",
  [NotificationType.MedicalConcern]: "Urgent medical or behavior concern",
  [NotificationType.Readmitted]: "Back at PetSmart",
  [NotificationType.TransferredOut]: "Moved to another location",
  [NotificationType.TransferredIn]: "Arrived from another location",
};

export const SIGN_ACTION_LABELS: Record<SignAction, string> = {
  [SignAction.PostPending]: "Post Adoption Pending sign",
  [SignAction.PostAdopted]: "Post Adopted sign",
  [SignAction.RemovePending]: "Remove Adoption Pending sign",
  [SignAction.RemoveAdopted]: "Remove Adopted sign",
};

export type SubActionKind =
  | "signTask"
  | "confirmPickup"
  | "pickupPending"
  | "kennelMove"
  | "checklistAction"
  | "kennelReset"
  | "dewormerGiven";

export interface SubAction {
  kind: SubActionKind;
  id: number;
  label: string;
  status: "open" | "done" | "cancelled";
  completedByName?: string;
  completedAt?: string | null;
  enabled: boolean;
  /** A done task that can be unticked to undo a mistaken checkoff. */
  canUndo?: boolean;
}

export function kennelMatesOrCatLabel(entry: {
  cat: { name: string } | null;
  kennelMates: { cats: { name: string }[] } | null;
}): string {
  return (
    entry.cat?.name ?? `${entry.kennelMates!.cats.map((c) => c.name).join(" / ")} (kennel mates)`
  );
}

// Today as YYYY-MM-DD in the viewer's time zone. dewormerDueDate is a date-only
// value (sent as UTC midnight), so comparing its YYYY-MM-DD prefix against the
// local date avoids it flipping a day early or late around midnight.
export function localToday(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function dueDateKey(cat: NotificationCat): string | null {
  return cat.dewormerDueDate ? cat.dewormerDueDate.slice(0, 10) : null;
}

// A short date and time for card lines, e.g. "Dec 6, 10:31 PM" — no seconds,
// and the year only when it isn't this year.
// Cards the app raises on its own, not something a person posted. Dewormer
// and probiotic cards name the person who set them up when that's recorded;
// older ones read Automatic.
export const AUTOMATIC_NOTIFICATION_TYPES: readonly string[] = [
  NotificationType.DewormerDue,
  NotificationType.ProbioticNeeded,
  NotificationType.KennelNeedsReset,
];

/**
 * Who a card came from, shown after its time: "by Sandy", "Automatic", or
 * nothing for older cards posted before the person was recorded.
 */
export function createdByLabel(
  notification: Pick<Notification, "type" | "createdBy">,
): string | null {
  if (notification.createdBy) return `by ${notification.createdBy.name}`;
  if (AUTOMATIC_NOTIFICATION_TYPES.includes(notification.type)) return "Automatic";
  return null;
}

export function formatWhen(value: string | Date): string {
  const date = new Date(value);
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}),
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatDateOnly(key: string): string {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year!, month! - 1, day!).toLocaleDateString();
}

// A cat still Due after its due date shows as Overdue.
export function isDewormerOverdue(cat: NotificationCat): boolean {
  const due = dueDateKey(cat);
  if (cat.dewormerStatus !== DewormerStatus.Due || !due) return false;
  return due < localToday();
}

// An open DewormerDue card stays hidden until its due date arrives.
export function isNotYetDue(notification: Notification): boolean {
  if (notification.type !== NotificationType.DewormerDue || notification.resolved) return false;
  const due = notification.cat ? dueDateKey(notification.cat) : null;
  return due !== null && due > localToday();
}

// Same 24h-since-last-dose rule as before, now scoped to the current
// ProbioticNeeded episode (lastProbioticGivenAt is null if no dose has been
// logged since the notification — i.e. since the flag was set — per
// project-scope: overdue from the moment the flag was set in that case).
export function isProbioticOverdue(notification: Notification): boolean {
  if (!notification.lastProbioticGivenAt) return true;
  return Date.now() - new Date(notification.lastProbioticGivenAt).getTime() > 24 * 60 * 60 * 1000;
}

export function getSubActions(notification: Notification): SubAction[] {
  // Any Manual notification carrying a checklist (an ad-hoc post with tasks)
  // renders the same ordered-task UI.
  if (notification.checklist) {
    const actions = [...notification.checklist.actions].sort((a, b) => a.order - b.order);
    const firstIncompleteIndex = actions.findIndex((a) => !a.completed);
    // Only the most recently done step can be undone (a move puts the cat
    // back, while nothing has changed since — the server checks).
    const lastDoneIndex = actions.findLastIndex((a) => a.completed);
    return actions.map((action, index) => ({
      kind: "checklistAction",
      id: action.id,
      label:
        action.actionType === ChecklistActionType.ResetKennel
          ? `Reset kennel ${action.kennel!.number}`
          : action.actionType === ChecklistActionType.MoveCat
            ? `Move ${kennelMatesOrCatLabel(action)} → kennel ${action.kennel!.number}`
            : action.description!,
      status: action.completed ? "done" : "open",
      completedByName: action.completedBy?.name,
      completedAt: action.completedAt,
      enabled: !action.completed && index === firstIncompleteIndex,
      canUndo: action.completed && index === lastDoneIndex,
    }));
  }

  switch (notification.type) {
    case NotificationType.PendingAdoption:
    case NotificationType.Adopted: {
      const actions: SubAction[] = [];
      const task = notification.signTasks[0];
      if (task) {
        actions.push({
          kind: "signTask",
          id: task.id,
          label: `${SIGN_ACTION_LABELS[task.action]} — kennel ${task.kennel.number}`,
          status:
            task.state === TaskState.Open
              ? "open"
              : task.state === TaskState.Done
                ? "done"
                : "cancelled",
          completedByName: task.completedBy?.name,
          completedAt: task.completedAt,
          enabled: true,
          canUndo: true,
        });
      }
      const cat = notification.cat;
      // Only the Adopted notice carries it: a cat that skipped through Pending
      // Adoption still has that (open) notice, which must not offer pickup too.
      if (
        notification.type === NotificationType.Adopted &&
        cat &&
        cat.status === "Adopted" &&
        cat.pickedUpAt === null
      ) {
        // The pickup is the Adopted card's last task, so it stays open (and
        // reads as Needs action) even before a date is set.
        actions.push(
          cat.pickupAt !== null
            ? {
                kind: "confirmPickup",
                id: cat.id,
                label: `Confirm pickup — scheduled ${formatWhen(cat.pickupAt)}${
                  new Date(cat.pickupAt).getTime() < Date.now() ? " (time has passed)" : ""
                }`,
                status: "open",
                enabled: true,
              }
            : {
                kind: "pickupPending",
                id: cat.id,
                label: "Pickup not scheduled yet",
                status: "open",
                enabled: false,
              },
        );
      }
      return actions;
    }
    case NotificationType.BackAvailable:
    case NotificationType.ReturnedToPartner:
    case NotificationType.PickedUp:
    case NotificationType.TransferredOut: {
      const task = notification.signTasks[0];
      if (!task) return [];
      return [
        {
          kind: "signTask",
          id: task.id,
          label: `${SIGN_ACTION_LABELS[task.action]} — kennel ${task.kennel.number}`,
          status:
            task.state === TaskState.Open
              ? "open"
              : task.state === TaskState.Done
                ? "done"
                : "cancelled",
          completedByName: task.completedBy?.name,
          completedAt: task.completedAt,
          enabled: true,
          canUndo: true,
        },
      ];
    }
    case NotificationType.KennelMoveRequested: {
      const request = notification.kennelMoveRequests[0];
      if (!request) return [];
      return [
        {
          kind: "kennelMove",
          id: request.id,
          label: `Move ${kennelMatesOrCatLabel(request)} — kennel ${request.fromKennel.number} → kennel ${request.toKennel.number}`,
          status:
            request.state === TaskState.Open
              ? "open"
              : request.state === TaskState.Done
                ? "done"
                : "cancelled",
          completedByName: request.completedBy?.name,
          completedAt: request.completedAt,
          enabled: true,
          // Unticking puts the cat back, while nothing has changed since.
          canUndo: true,
        },
      ];
    }
    case NotificationType.KennelNeedsReset: {
      if (!notification.kennel) return [];
      return [
        {
          kind: "kennelReset",
          id: notification.kennel.id,
          label: `Reset kennel #${notification.kennel.number}`,
          status: notification.resolved ? "done" : "open",
          completedByName: notification.resolvedBy?.name,
          completedAt: notification.resolvedAt,
          enabled: true,
          canUndo: true,
        },
      ];
    }
    case NotificationType.DewormerDue: {
      if (!notification.cat) return [];
      const overdue = isDewormerOverdue(notification.cat);
      const dueKey = dueDateKey(notification.cat);
      const dueDate = dueKey ? formatDateOnly(dueKey) : null;
      return [
        {
          kind: "dewormerGiven",
          id: notification.cat.id,
          label:
            "Mark dewormer given" +
            (dueDate ? (overdue ? ` — Overdue since ${dueDate}` : ` — due ${dueDate}`) : ""),
          status: notification.resolved ? "done" : "open",
          completedByName: notification.resolvedBy?.name,
          completedAt: notification.resolvedAt,
          enabled: true,
        },
      ];
    }
    // ProbioticNeeded has no completable sub-action in the generic sense — only
    // an Admin clears the "needs probiotic" flag, from the cat's edit form, to
    // resolve it. Its status/dose-log/"Log dose" button render directly in the
    // table body below instead, since logging a dose never resolves anything.
    default:
      return [];
  }
}
// An Adopted cat whose scheduled pickup time has passed with no pickup confirmed.
export function isPickupOverdue(notification: Notification): boolean {
  const cat = notification.cat;
  return (
    notification.type === NotificationType.Adopted &&
    !notification.resolved &&
    !notification.dismissed &&
    cat !== null &&
    cat.status === "Adopted" &&
    cat.pickedUpAt === null &&
    cat.pickupAt !== null &&
    new Date(cat.pickupAt).getTime() < Date.now()
  );
}

// Overdue dewormer, probiotic or pickup: the card's kennel tile turns gold and
// its status reads Overdue.
export function isOverdue(notification: Notification): boolean {
  if (notification.resolved || !notification.cat) return false;
  if (notification.type === NotificationType.Adopted) return isPickupOverdue(notification);
  if (notification.type === NotificationType.DewormerDue)
    return isDewormerOverdue(notification.cat);
  if (notification.type === NotificationType.ProbioticNeeded)
    return isProbioticOverdue(notification);
  return false;
}

export function statusBadge(notification: Notification): {
  label: string;
  variant: "secondary" | "warning" | "destructive" | "info";
} {
  // A dewormer reminder before its date isn't waiting on anyone yet.
  if (isNotYetDue(notification)) return { label: "Upcoming", variant: "info" };
  if (notification.dismissed) {
    const label = notification.dismissReason
      ? DISMISS_REASON_BADGES[notification.dismissReason]
      : "Cancelled";
    return { label, variant: "secondary" };
  }
  // Nothing to do was ever attached, so "Done" would mislead.
  if (isInformational(notification)) return { label: "Informational", variant: "secondary" };
  // "Done" to match the Done chip that lists these cards.
  if (notification.resolved) return { label: "Done", variant: "secondary" };
  if (isOverdue(notification)) return { label: "Overdue", variant: "destructive" };
  if (notification.type === NotificationType.ProbioticNeeded)
    return { label: "Open", variant: "warning" };
  if (hasOpenAction(notification)) return { label: "Needs action", variant: "warning" };
  return { label: "Open", variant: "warning" };
}

// Nothing to do at all (an arrival, a departure with no sign to take down, a
// plain post): no tasks and not the probiotic notice. Mirrors isInformational
// in the backend's notifications route, which refuses comments on these.
export function isInformational(notification: Notification): boolean {
  return (
    notification.type !== NotificationType.ProbioticNeeded &&
    notification.type !== NotificationType.MedicalConcern &&
    getSubActions(notification).length === 0
  );
}

// Still has a task someone can tick off (sign, pickup, move, reset, checklist
// step, dewormer). Done-but-unresolved notices (e.g. a Pending Adoption whose
// sign is up) don't count.
export function hasOpenAction(notification: Notification): boolean {
  if (notification.resolved || notification.dismissed) return false;
  return getSubActions(notification).some((action) => action.status === "open");
}

// Cards worth a volunteer's eye: an open task, or an open medical item (the
// probiotic one has no tick-off task but still needs doses).
export function needsAttention(notification: Notification): boolean {
  if (isNotYetDue(notification)) return false;
  return (
    hasOpenAction(notification) ||
    (MEDICAL_TYPES.includes(notification.type) && !notification.resolved && !notification.dismissed)
  );
}

export function kennelNumberOf(notification: Notification): number | null {
  return (
    notification.cat?.kennel?.number ??
    notification.cat?.kennelMates?.kennel?.number ??
    notification.kennel?.number ??
    null
  );
}

export type Kind = "action" | "medical" | "info" | "done";
// "upcoming" is the Admins' extra chip: dewormer reminders not due yet, which
// every other chip hides (see isNotYetDue).
export type KindFilter = Kind | "all" | "upcoming";

export const KIND_FILTERS: [KindFilter, string][] = [
  ["all", "All"],
  ["action", "Needs action"],
  ["medical", "Medical"],
  ["info", "Informational"],
  ["done", "Done"],
];

/** The chips a viewer gets: Admins also see Upcoming, before Done. */
export function kindFiltersFor(isAdmin: boolean): [KindFilter, string][] {
  if (!isAdmin) return KIND_FILTERS;
  return [...KIND_FILTERS.slice(0, -1), ["upcoming", "Upcoming"], KIND_FILTERS.at(-1)!];
}

export const MEDICAL_TYPES: NotificationType[] = [
  NotificationType.DewormerDue,
  NotificationType.ProbioticNeeded,
  NotificationType.MedicalConcern,
];
// The one filter on the page (besides date and cat). Every card is exactly one:
// - Done: finished work — a task card that's closed, or one closed with Cancel task.
// - Medical: an open dewormer, probiotic or medical-concern notice.
// - Needs action: a task still open to tick off (signs, pickup, moves, resets,
//   checklists).
// - Informational: nothing to do was ever attached (arrivals, departures with
//   no sign up, plain admin posts).
export function kindOf(notification: Notification): Kind {
  if (notification.dismissed) return "done";
  if (isInformational(notification)) return "info";
  if (notification.resolved) return "done";
  if (MEDICAL_TYPES.includes(notification.type)) return "medical";
  return hasOpenAction(notification) ? "action" : "info";
}

// A cat that has left (picked up / returned to the partner rescue) is off the Cats page; of its
// notifications only the one saying it left is still worth showing.
export function isAboutDepartedCat(notification: Notification): boolean {
  return (
    notification.cat !== null &&
    !notification.cat.active &&
    notification.type !== NotificationType.PickedUp &&
    notification.type !== NotificationType.ReturnedToPartner
  );
}

/** The card's type label. An Admin's post with steps reads "Task", one without "Announcement". */
export function notificationTypeLabel(notification: Notification, partnerName?: string): string {
  if (notification.type === NotificationType.ReturnedToPartner && partnerName) {
    return `Returned to ${partnerName}`;
  }
  if (notification.type === NotificationType.Manual && notification.checklist) return "Task";
  return NOTIFICATION_TYPE_LABELS[notification.type];
}

// The card's big line: who or what it's about. The type goes above it.
export function notificationHeadline(notification: Notification): string {
  if (notification.type === NotificationType.Manual)
    return notification.title ?? notificationTypeLabel(notification);
  if (notification.cat) return notification.cat.name;
  const kennelNumber = kennelNumberOf(notification);
  if (kennelNumber !== null) return `Kennel ${kennelNumber}`;
  return NOTIFICATION_TYPE_LABELS[notification.type];
}
