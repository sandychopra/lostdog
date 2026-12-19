import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { NotificationType } from "shared/constants/notificationType.ts";
import { api } from "../lib/api";
import {
  kindFiltersFor,
  type KindFilter,
  notificationTypeLabel,
  type Notification,
  type SubAction,
  type SubActionKind,
  getSubActions,
  formatWhen,
  createdByLabel,
  isAboutDepartedCat,
  isInformational,
  isNotYetDue,
  dueDateKey,
  isOverdue,
  isProbioticOverdue,
  kennelNumberOf,
  kindOf,
  needsAttention,
  notificationHeadline,
  statusBadge,
} from "../lib/notifications";
import { cn } from "../lib/utils";
import { authClient } from "../lib/auth-client";
import ErrorAlert from "./ErrorAlert";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Label } from "./ui/label";
import { Skeleton } from "./ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible";
import { Checkbox } from "./ui/checkbox";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";
import { DISMISS_REASON_BADGES } from "shared/constants/dismissReason.ts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import NotificationForm, { type NotificationFormKind } from "./NotificationForm";
import KennelMoveRequestForm from "./KennelMoveRequestForm";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { ReportMedicalConcernButton } from "./MedicalConcernDialog";
import AppLayout from "./AppLayout";
import Pagination from "./Pagination";
import { useClientPagination } from "../lib/usePagination";
import { Card } from "./ui/card";
import CollarDot from "./CollarDot";
import EmptyState from "./EmptyState";
import KennelTile from "./KennelTile";
import NotificationTypeIcon from "./NotificationTypeIcon";
import CatHistoryLink from "./CatHistoryLink";
import NotificationPostedDialog, {
  postedFrom,
  type PostedNotice,
} from "./NotificationPostedDialog";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";
import { Link, useSearchParams } from "react-router";
import {
  Plus,
  Pencil,
  Trash2,
  ChevronDown,
  ChevronRight,
  CircleSlash,
  Clock,
  Filter,
  ListChecks,
  Megaphone,
  MessageSquare,
  Move,
  Pill,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useIsLocationAdmin, usePartnerName } from "../lib/location";

function ActionRow({
  action,
  isBusy,
  onComplete,
  onUncomplete,
  error,
}: {
  action: SubAction;
  isBusy: boolean;
  onComplete: () => void;
  onUncomplete: () => void;
  error?: unknown;
}) {
  const checked = action.status === "done";
  const canUncheck = checked && action.canUndo === true;

  return (
    <div className="flex items-start gap-2">
      {action.kind === "pickupPending" ? (
        // Waiting on an Admin to schedule it: nothing to tick yet.
        <Clock className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      ) : action.status === "cancelled" ? (
        <Badge variant="secondary" title="No longer applicable">
          N/A
        </Badge>
      ) : (
        <Checkbox
          className="mt-0.5 shrink-0"
          checked={checked}
          disabled={isBusy || (checked ? !canUncheck : !action.enabled)}
          title={
            !action.enabled && action.status === "open" ? "Complete earlier steps first" : undefined
          }
          onCheckedChange={() => {
            if (isBusy) return;
            if (checked) {
              if (canUncheck) onUncomplete();
            } else if (action.enabled) {
              onComplete();
            }
          }}
        />
      )}
      <div className="min-w-0 flex-1 text-sm whitespace-normal break-words">
        {action.label}
        {checked && action.completedByName && (
          <div className="text-sm text-muted-foreground">
            — {action.completedByName}, {action.completedAt ? formatWhen(action.completedAt) : "—"}
          </div>
        )}
        {error !== undefined && (
          <div className="mt-1">
            <ErrorAlert error={error} />
          </div>
        )}
      </div>
    </div>
  );
}

function ProbioticStatus({
  notification,
  collapsed,
  onToggle,
  onLogDose,
  isLoggingDose,
  logDoseError,
  onStop,
}: {
  notification: Notification;
  collapsed: boolean;
  onToggle: () => void;
  onLogDose: () => void;
  isLoggingDose: boolean;
  logDoseError: unknown;
  /** Admin-only, while the card is open. */
  onStop?: () => void;
}) {
  const overdue = isProbioticOverdue(notification);
  return (
    <div>
      {/* A stopped probiotic keeps only its dose history. */}
      {!notification.resolved && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Button size="sm" variant="outline" disabled={isLoggingDose} onClick={onLogDose}>
            Log dose
          </Button>
          <span className="text-sm text-muted-foreground">
            {notification.lastProbioticGivenAt
              ? `Last dose ${formatWhen(notification.lastProbioticGivenAt)}`
              : "No dose logged yet"}
            {overdue && notification.lastProbioticGivenAt && " (more than 24 hours ago)"}
          </span>
          {onStop && (
            <Button size="sm" variant="ghost" className="ml-auto" onClick={onStop}>
              Stop probiotic
            </Button>
          )}
        </div>
      )}
      {logDoseError !== undefined && (
        <div className="mt-1">
          <ErrorAlert error={logDoseError} />
        </div>
      )}
      {notification.doses.length > 0 && (
        <Collapsible open={!collapsed} onOpenChange={onToggle} className="mt-2">
          <CollapsibleTrigger className="flex items-center gap-1 text-sm font-medium">
            {collapsed ? (
              <ChevronRight className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
            {notification.doses.length} dose{notification.doses.length === 1 ? "" : "s"} logged
          </CollapsibleTrigger>
          <CollapsibleContent asChild>
            <ul className="mt-1 flex flex-col gap-0.5 text-sm text-muted-foreground">
              {notification.doses.map((dose, index) => (
                <li key={index}>
                  {formatWhen(dose.loggedAt)} — {dose.loggedBy}
                </li>
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}

type SortColumn = "type" | "cat" | "kennel" | "created" | "status";

const SORT_COLUMNS: [SortColumn, string][] = [
  ["created", "Created"],
  ["type", "Type"],
  ["cat", "Cat"],
  ["kennel", "Kennel"],
  ["status", "Status"],
];

function sortValue(notification: Notification, column: SortColumn): string | number {
  switch (column) {
    case "type":
      return notificationTypeLabel(notification);
    case "cat":
      return notification.cat?.name ?? "";
    case "kennel":
      return kennelNumberOf(notification) ?? -1;
    case "created":
      return new Date(notification.createdAt).getTime();
    case "status":
      return statusBadge(notification).label;
  }
}

function isoDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function defaultDateRange(): { from: string; to: string } {
  const to = new Date();
  const from = new Date(to);
  from.setDate(from.getDate() - 7);
  return { from: isoDateOnly(from), to: isoDateOnly(to) };
}

interface EditingNotification {
  id: number;
  title: string | null;
  message: string | null;
}

interface PickupTarget {
  catId: number;
  name: string;
  kennelNumber: number | null;
}

function pickupTargetOf(notification: Notification): PickupTarget {
  return {
    catId: notification.cat!.id,
    name: notification.cat!.name,
    kennelNumber: kennelNumberOf(notification),
  };
}

type DialogState =
  | { mode: "create"; kind: NotificationFormKind }
  | { mode: "edit"; kind: NotificationFormKind; notification: EditingNotification }
  | { mode: "move" }
  | null;

export default function NotificationsPage() {
  const partnerName = usePartnerName();
  const { data: session } = authClient.useSession();
  const isAdmin = useIsLocationAdmin();
  const queryClient = useQueryClient();

  // Home's "See all" links open the page pre-filtered (?kind=action) and
  // across all dates, since open tasks can be older than the default week.
  const [searchParams] = useSearchParams();
  const linkedKind = searchParams.get("kind");
  const fromHome = kindFiltersFor(isAdmin).some(([k]) => k === linkedKind);
  // "View notification" after a status change links here as ?cat=<id>&catName=…,
  // showing all of that cat's cards (the new one may already be Done).
  const linkedCatId = Number(searchParams.get("cat"));
  const linkedCat =
    Number.isInteger(linkedCatId) && linkedCatId > 0
      ? { id: linkedCatId, name: searchParams.get("catName") ?? "this cat" }
      : null;
  const initialRange = fromHome ? { from: "", to: "" } : defaultDateRange();
  const [dateFrom, setDateFrom] = useState(initialRange.from);
  const [dateTo, setDateTo] = useState(initialRange.to);
  // Volunteers come here to do tasks, so they land on Needs action; Admins,
  // who also post and review, see everything.
  const defaultKind: KindFilter = isAdmin ? "all" : "action";
  const [kindFilter, setKindFilter] = useState<KindFilter>(
    fromHome ? (linkedKind as KindFilter) : linkedCat ? "all" : defaultKind,
  );
  const [catFilter, setCatFilter] = useState<{ id: number; name: string } | null>(linkedCat);
  // On phones the dates, cat and sort sit behind a Filters button so the
  // cards start near the top; from sm up they're always shown.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sort, setSort] = useState<{ column: SortColumn; direction: "asc" | "desc" }>({
    column: "created",
    direction: "desc",
  });
  const [commentEditingId, setCommentEditingId] = useState<number | null>(null);
  const [commentDraft, setCommentDraft] = useState("");
  const [collapsedIds, setCollapsedIds] = useState<Set<number>>(new Set());
  const [dialog, setDialog] = useState<DialogState>(null);
  const [deletingNotification, setDeletingNotification] = useState<{
    id: number;
    title: string | null;
  } | null>(null);
  const [dismissing, setDismissing] = useState<{ id: number; headline: string } | null>(null);
  const [dismissNote, setDismissNote] = useState("");
  // Admin marking a medical concern handled, with an optional note.
  const [handling, setHandling] = useState<{ id: number; headline: string } | null>(null);
  const [handledNote, setHandledNote] = useState("");
  // Confirm pickup / Undo pickup each ask first: both move a cat in or out of
  // its kennel and close or reopen its cards.
  const [confirmingPickup, setConfirmingPickup] = useState<PickupTarget | null>(null);
  const [undoingPickup, setUndoingPickup] = useState<PickupTarget | null>(null);
  // An Admin stopping a cat's probiotic from its card asks first.
  const [stoppingProbiotic, setStoppingProbiotic] = useState<{
    catId: number;
    name: string;
  } | null>(null);
  // What a confirmed pickup posted, shown afterwards.
  const [postedNotice, setPostedNotice] = useState<PostedNotice | null>(null);

  const {
    data: notifications,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["notifications", dateFrom, dateTo],
    queryFn: async () => {
      const { data } = await api.get<{ notifications: Notification[] }>("/api/notifications", {
        params: {
          ...(dateFrom ? { from: `${dateFrom}T00:00:00.000` } : {}),
          ...(dateTo ? { to: `${dateTo}T23:59:59.999` } : {}),
          includeOpen: true,
        },
      });
      return data.notifications;
    },
  });

  // The departed-cat rule decides what's "in view"; the Cat dropdown lists the
  // cats in that view, and Kind/Cat then narrow it further.
  // The dates only narrow finished and informational cards: anything still
  // needing attention shows whenever it was posted (the server sends open
  // cards from outside the range too), so an old task can't slip out of view.
  const inView = useMemo(() => {
    const from = dateFrom ? new Date(`${dateFrom}T00:00:00.000`).getTime() : null;
    const to = dateTo ? new Date(`${dateTo}T23:59:59.999`).getTime() : null;
    const inRange = (notification: Notification) => {
      const created = new Date(notification.createdAt).getTime();
      return (from === null || created >= from) && (to === null || created <= to);
    };
    return (notifications ?? []).filter(
      (notification) =>
        !isNotYetDue(notification) &&
        !isAboutDepartedCat(notification) &&
        (inRange(notification) || needsAttention(notification)),
    );
  }, [notifications, dateFrom, dateTo]);

  // Admins' Upcoming: dewormer reminders not due yet, whatever the dates.
  const upcoming = useMemo(
    () =>
      isAdmin ? (notifications ?? []).filter((n) => isNotYetDue(n) && !isAboutDepartedCat(n)) : [],
    [notifications, isAdmin],
  );

  const catOptions = useMemo(() => {
    const byId = new Map<number, string>();
    for (const notification of inView) {
      if (notification.cat) byId.set(notification.cat.id, notification.cat.name);
    }
    if (catFilter) byId.set(catFilter.id, catFilter.name);
    return [...byId]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [inView, catFilter]);

  const filtersActive = kindFilter !== defaultKind || catFilter !== null;
  // How many of the controls behind the phone Filters button differ from
  // their defaults, shown on the button so a hidden filter isn't forgotten.
  const hiddenFilterCount =
    (dateFrom !== initialRange.from || dateTo !== initialRange.to ? 1 : 0) +
    (catFilter ? 1 : 0) +
    (sort.column !== "created" || sort.direction !== "desc" ? 1 : 0);
  const phoneHidden = !filtersOpen && "max-sm:hidden";
  function clearFilters() {
    setKindFilter(defaultKind);
    setCatFilter(null);
  }

  const sorted = useMemo(() => {
    const ofCat = (notification: Notification) =>
      catFilter === null || notification.cat?.id === catFilter.id;
    if (kindFilter === "upcoming") {
      // Soonest due first.
      return upcoming
        .filter(ofCat)
        .sort((a, b) => (dueDateKey(a.cat!) ?? "").localeCompare(dueDateKey(b.cat!) ?? ""));
    }
    const list = inView.filter(
      (notification) =>
        (kindFilter === "all" || kindOf(notification) === kindFilter) && ofCat(notification),
    );
    list.sort((a, b) => {
      const av = sortValue(a, sort.column);
      const bv = sortValue(b, sort.column);
      const cmp = av < bv ? -1 : av > bv ? 1 : 0;
      return sort.direction === "asc" ? cmp : -cmp;
    });
    return list;
  }, [inView, upcoming, kindFilter, catFilter, sort]);

  // Any filter, date or sort change goes back to page 1.
  const paging = useClientPagination(
    sorted,
    "notifications.pageSize",
    JSON.stringify([dateFrom, dateTo, kindFilter, catFilter?.id, sort]),
  );

  function toggleCollapsed(id: number) {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["notifications"] });
  };

  const dismiss = useMutation({
    mutationFn: (args: { id: number; note: string }) =>
      api.patch(`/api/notifications/${args.id}/dismiss`, { note: args.note }),
    onSuccess: () => {
      invalidateAll();
      queryClient.invalidateQueries({ queryKey: ["kennels"] });
      setDismissing(null);
    },
  });
  const reopen = useMutation({
    mutationFn: (id: number) => api.patch(`/api/notifications/${id}/reopen`),
    onSuccess: invalidateAll,
  });

  const completeSignTask = useMutation({
    mutationFn: (id: number) => api.patch(`/api/sign-tasks/${id}/complete`),
    onSuccess: invalidateAll,
  });
  const confirmPickup = useMutation({
    mutationFn: (catId: number) => api.patch(`/api/cats/${catId}/confirm-pickup`),
    onSuccess: ({ data }, catId) => {
      invalidateAll();
      queryClient.invalidateQueries({ queryKey: ["cats"] });
      queryClient.invalidateQueries({ queryKey: ["kennels"] });
      const name = confirmingPickup?.name ?? "The cat";
      setConfirmingPickup(null);
      setPostedNotice({
        headline: `${name} was picked up`,
        catId,
        catName: name,
        posted: postedFrom(data),
      });
    },
  });
  const undoPickup = useMutation({
    mutationFn: (catId: number) => api.patch(`/api/cats/${catId}/undo-pickup`),
    onSuccess: () => {
      invalidateAll();
      queryClient.invalidateQueries({ queryKey: ["cats"] });
      queryClient.invalidateQueries({ queryKey: ["kennels"] });
      setUndoingPickup(null);
    },
  });
  const completeKennelMove = useMutation({
    mutationFn: (id: number) => api.patch(`/api/kennel-move-requests/${id}/complete`),
    onSuccess: () => {
      invalidateAll();
      queryClient.invalidateQueries({ queryKey: ["kennels"] });
    },
  });
  const completeChecklistAction = useMutation({
    mutationFn: (id: number) => api.patch(`/api/kennel-prep-checklists/actions/${id}/complete`),
    onSuccess: () => {
      invalidateAll();
      queryClient.invalidateQueries({ queryKey: ["cats"] });
      queryClient.invalidateQueries({ queryKey: ["kennels"] });
    },
  });
  const completeKennelReset = useMutation({
    mutationFn: (kennelId: number) => api.patch(`/api/kennels/${kennelId}/complete-reset`),
    onSuccess: () => {
      invalidateAll();
      queryClient.invalidateQueries({ queryKey: ["kennels"] });
    },
  });
  const markDewormerGiven = useMutation({
    mutationFn: (catId: number) => api.patch(`/api/cats/${catId}/dewormer`),
    onSuccess: () => {
      invalidateAll();
      queryClient.invalidateQueries({ queryKey: ["cats"] });
    },
  });
  const logProbioticDose = useMutation({
    mutationFn: (catId: number) => api.post(`/api/cats/${catId}/probiotic-dose`),
    onSuccess: invalidateAll,
  });
  const stopProbiotic = useMutation({
    mutationFn: (catId: number) =>
      api.patch(`/api/cats/${catId}/probiotic`, { needsProbiotic: false }),
    onSuccess: () => {
      invalidateAll();
      queryClient.invalidateQueries({ queryKey: ["cats"] });
      setStoppingProbiotic(null);
    },
  });
  const uncompleteSignTask = useMutation({
    mutationFn: (id: number) => api.patch(`/api/sign-tasks/${id}/uncomplete`),
    onSuccess: invalidateAll,
  });
  const uncompleteKennelMove = useMutation({
    mutationFn: (id: number) => api.patch(`/api/kennel-move-requests/${id}/uncomplete`),
    onSuccess: () => {
      invalidateAll();
      queryClient.invalidateQueries({ queryKey: ["cats"] });
      queryClient.invalidateQueries({ queryKey: ["kennels"] });
    },
  });
  const uncompleteChecklistAction = useMutation({
    mutationFn: (id: number) => api.patch(`/api/kennel-prep-checklists/actions/${id}/uncomplete`),
    onSuccess: () => {
      invalidateAll();
      // Undoing a move step moves the cat back.
      queryClient.invalidateQueries({ queryKey: ["cats"] });
      queryClient.invalidateQueries({ queryKey: ["kennels"] });
    },
  });
  const uncompleteKennelReset = useMutation({
    mutationFn: (kennelId: number) => api.patch(`/api/kennels/${kennelId}/uncomplete-reset`),
    onSuccess: () => {
      invalidateAll();
      queryClient.invalidateQueries({ queryKey: ["kennels"] });
    },
  });
  const resolveManual = useMutation({
    mutationFn: (args: { id: number; note?: string }) =>
      api.patch(`/api/notifications/${args.id}/resolve`, args.note ? { note: args.note } : {}),
    onSuccess: () => {
      invalidateAll();
      setHandling(null);
    },
  });
  const deleteManual = useMutation({
    mutationFn: (id: number) => api.delete(`/api/notifications/${id}`),
    onSuccess: () => {
      invalidateAll();
      setDeletingNotification(null);
    },
  });
  const saveComment = useMutation({
    mutationFn: (args: { id: number; comment: string }) =>
      api.patch(`/api/notifications/${args.id}/comment`, { comment: args.comment }),
    onSuccess: () => {
      invalidateAll();
      setCommentEditingId(null);
    },
  });

  function isBusy(kind: SubActionKind, id: number): boolean {
    switch (kind) {
      case "signTask":
        return (
          (completeSignTask.isPending && completeSignTask.variables === id) ||
          (uncompleteSignTask.isPending && uncompleteSignTask.variables === id)
        );
      case "confirmPickup":
        return confirmPickup.isPending && confirmPickup.variables === id;
      case "kennelMove":
        return (
          (completeKennelMove.isPending && completeKennelMove.variables === id) ||
          (uncompleteKennelMove.isPending && uncompleteKennelMove.variables === id)
        );
      case "checklistAction":
        return (
          (completeChecklistAction.isPending && completeChecklistAction.variables === id) ||
          (uncompleteChecklistAction.isPending && uncompleteChecklistAction.variables === id)
        );
      case "pickupPending":
        return false;
      case "kennelReset":
        return (
          (completeKennelReset.isPending && completeKennelReset.variables === id) ||
          (uncompleteKennelReset.isPending && uncompleteKennelReset.variables === id)
        );
      case "dewormerGiven":
        return markDewormerGiven.isPending && markDewormerGiven.variables === id;
    }
  }

  function triggerComplete(action: SubAction, notification: Notification) {
    switch (action.kind) {
      case "signTask":
        completeSignTask.mutate(action.id);
        break;
      case "confirmPickup":
        confirmPickup.reset();
        setConfirmingPickup(pickupTargetOf(notification));
        break;
      case "kennelMove":
        completeKennelMove.mutate(action.id);
        break;
      case "checklistAction":
        completeChecklistAction.mutate(action.id);
        break;
      case "kennelReset":
        completeKennelReset.mutate(action.id);
        break;
      case "dewormerGiven":
        markDewormerGiven.mutate(action.id);
        break;
      case "pickupPending":
        break;
    }
  }

  function triggerUncomplete(action: SubAction) {
    switch (action.kind) {
      case "signTask":
        uncompleteSignTask.mutate(action.id);
        break;
      case "kennelReset":
        uncompleteKennelReset.mutate(action.id);
        break;
      case "kennelMove":
        uncompleteKennelMove.mutate(action.id);
        break;
      case "checklistAction":
        uncompleteChecklistAction.mutate(action.id);
        break;
      default:
        break;
    }
  }

  // The error from the last complete/undo attempt on this action, if it failed.
  function actionErrorFor(kind: SubActionKind, id: number): unknown {
    const failed = (mutation: { isError: boolean; variables: unknown; error: unknown }): unknown =>
      mutation.isError && mutation.variables === id ? mutation.error : undefined;
    switch (kind) {
      case "signTask":
        return failed(completeSignTask) ?? failed(uncompleteSignTask);
      case "confirmPickup":
        return failed(confirmPickup);
      case "kennelMove":
        return failed(completeKennelMove) ?? failed(uncompleteKennelMove);
      case "checklistAction":
        return failed(completeChecklistAction) ?? failed(uncompleteChecklistAction);
      case "pickupPending":
        return undefined;
      case "kennelReset":
        return failed(completeKennelReset) ?? failed(uncompleteKennelReset);
      case "dewormerGiven":
        return failed(markDewormerGiven);
    }
  }

  // Cell contents shared by the desktop table and the phone cards.
  function renderActions(notification: Notification) {
    // A card closed with Cancel task keeps its message but drops its actions.
    const subActions = notification.dismissed ? [] : getSubActions(notification);
    return (
      <>
        {(notification.type === NotificationType.Manual ||
          notification.type === NotificationType.MedicalConcern ||
          notification.type === NotificationType.TransferredOut ||
          notification.type === NotificationType.TransferredIn) &&
          notification.message && <p className="text-muted-foreground">{notification.message}</p>}
        {notification.dismissed ? null : notification.type === NotificationType.ProbioticNeeded ? (
          <ProbioticStatus
            notification={notification}
            collapsed={collapsedIds.has(notification.id)}
            onToggle={() => toggleCollapsed(notification.id)}
            onLogDose={() => logProbioticDose.mutate(notification.cat!.id)}
            isLoggingDose={
              logProbioticDose.isPending && logProbioticDose.variables === notification.cat?.id
            }
            logDoseError={
              logProbioticDose.isError && logProbioticDose.variables === notification.cat?.id
                ? logProbioticDose.error
                : undefined
            }
            onStop={
              isAdmin && !notification.resolved
                ? () => {
                    stopProbiotic.reset();
                    setStoppingProbiotic({
                      catId: notification.cat!.id,
                      name: notification.cat!.name,
                    });
                  }
                : undefined
            }
          />
        ) : subActions.length === 0 ? null : notification.checklist && subActions.length > 1 ? (
          (() => {
            const collapsed = collapsedIds.has(notification.id);
            const doneCount = subActions.filter((a) => a.status === "done").length;
            return (
              <Collapsible open={!collapsed} onOpenChange={() => toggleCollapsed(notification.id)}>
                <CollapsibleTrigger className="flex items-center gap-1 text-sm font-medium">
                  {collapsed ? (
                    <ChevronRight className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                  {doneCount} of {subActions.length} steps done
                </CollapsibleTrigger>
                <CollapsibleContent className="mt-2 flex flex-col gap-2">
                  {subActions.map((action) => (
                    <ActionRow
                      key={`${action.kind}-${action.id}`}
                      action={action}
                      isBusy={isBusy(action.kind, action.id)}
                      onComplete={() => triggerComplete(action, notification)}
                      onUncomplete={() => triggerUncomplete(action)}
                      error={actionErrorFor(action.kind, action.id)}
                    />
                  ))}
                </CollapsibleContent>
              </Collapsible>
            );
          })()
        ) : (
          <div className="flex flex-col gap-2">
            {subActions.map((action) => (
              <ActionRow
                key={`${action.kind}-${action.id}`}
                action={action}
                isBusy={isBusy(action.kind, action.id)}
                onComplete={() => triggerComplete(action, notification)}
                onUncomplete={() => triggerUncomplete(action)}
                error={actionErrorFor(action.kind, action.id)}
              />
            ))}
          </div>
        )}
      </>
    );
  }

  function renderResolution(notification: Notification) {
    if (notification.dismissed) {
      return (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-start gap-1.5 text-sm text-muted-foreground">
            <CircleSlash className="mt-px size-3.5 shrink-0" aria-hidden="true" />
            <div className="min-w-0 break-words">
              <p>
                Cancelled
                {notification.dismissReason &&
                  ` — ${DISMISS_REASON_BADGES[notification.dismissReason].toLowerCase()}`}
                {notification.resolvedBy &&
                  `${notification.dismissReason ? "," : ""} by ${notification.resolvedBy.name}`}
                {notification.resolvedAt && `, ${formatWhen(notification.resolvedAt)}`}
              </p>
              {notification.dismissNote && <p>&ldquo;{notification.dismissNote}&rdquo;</p>}
            </div>
          </div>
          {isAdmin && (
            <Button
              variant="outline"
              size="sm"
              disabled={reopen.isPending && reopen.variables === notification.id}
              onClick={() => reopen.mutate(notification.id)}
            >
              Reopen
            </Button>
          )}
          {reopen.isError && reopen.variables === notification.id && (
            <div className="w-full">
              <ErrorAlert error={reopen.error} />
            </div>
          )}
        </div>
      );
    }
    // A system card with nothing to do was closed the moment it was posted, so
    // a "Done" line would just repeat (or, for older rows, misstate) that.
    if (isInformational(notification) && notification.type !== NotificationType.Manual) {
      return null;
    }
    // When every task row already says who did it and when, the footer would
    // only repeat it. A card with no tasks (an announcement marked done, a
    // medical concern handled), or one closed with a step left undone, still
    // says here who closed it.
    const subActions = getSubActions(notification);
    if (
      notification.resolvedAt &&
      subActions.length > 0 &&
      subActions.every((a) => a.status === "done" && a.completedByName)
    ) {
      return null;
    }
    if (notification.resolvedAt) {
      return (
        <p className="text-sm text-muted-foreground">
          Done {formatWhen(notification.resolvedAt)}
          {notification.resolvedBy && ` by ${notification.resolvedBy.name}`}
        </p>
      );
    }
    const isMedicalConcern = notification.type === NotificationType.MedicalConcern;
    // One way to close each card. A message-only announcement has nothing to
    // tick, so an Admin marks it done; a medical concern is marked handled (by
    // an Admin, with a note); anything else with an open step gets Cancel task,
    // which records why it wasn't done.
    const canMarkResolved =
      notification.type === NotificationType.Manual &&
      isAdmin &&
      getSubActions(notification).length === 0;
    const canMarkHandled = isMedicalConcern && isAdmin;
    // Volunteers only tick steps off; an Admin cancels what won't get done.
    // The probiotic card's close is its own Stop probiotic button.
    // An upcoming dewormer reminder isn't waiting on anyone yet, but an Admin
    // can still cancel it.
    const canDismiss =
      isAdmin &&
      (needsAttention(notification) || isNotYetDue(notification)) &&
      !isMedicalConcern &&
      notification.type !== NotificationType.ProbioticNeeded;
    if (!canMarkResolved && !canMarkHandled && !canDismiss) return null;
    return (
      <div className="flex flex-wrap items-center gap-2">
        {canMarkHandled && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              resolveManual.reset();
              setHandledNote("");
              setHandling({ id: notification.id, headline: notificationHeadline(notification) });
            }}
          >
            Mark handled
          </Button>
        )}
        {canMarkResolved && (
          <Button
            variant="outline"
            size="sm"
            disabled={resolveManual.isPending}
            onClick={() => resolveManual.mutate({ id: notification.id })}
          >
            Mark done
          </Button>
        )}
        {canDismiss && (
          <Button
            variant="ghost"
            size="sm"
            className="-ml-3 text-muted-foreground"
            title="It won't get done. If it was done, tick its box instead."
            onClick={() => {
              dismiss.reset();
              setDismissNote("");
              setDismissing({ id: notification.id, headline: notificationHeadline(notification) });
            }}
          >
            <CircleSlash className="size-4" aria-hidden="true" />
            Cancel task
          </Button>
        )}
      </div>
    );
  }

  function renderCard(notification: Notification) {
    const status = statusBadge(notification);
    const typeLabel = notificationTypeLabel(notification, partnerName);
    const headline = notificationHeadline(notification);
    const createdBy = createdByLabel(notification);
    return (
      <Card
        size="sm"
        className={cn(
          "flex-row items-start gap-3 px-3 sm:gap-4 sm:px-5",
          needsAttention(notification) && "border-l-4 border-l-gold bg-gold-wash",
        )}
      >
        {kennelNumberOf(notification) === null ? (
          // Not about a kennel (e.g. a general post): a plain notification mark
          // instead of an empty kennel tile.
          <div className="grid h-14 w-13 shrink-0 place-content-center rounded-lg bg-secondary text-brand">
            {notification.checklist ? (
              <ListChecks className="size-6" aria-hidden="true" />
            ) : (
              <Megaphone className="size-6" aria-hidden="true" />
            )}
          </div>
        ) : (
          <KennelTile number={kennelNumberOf(notification)} attention={isOverdue(notification)} />
        )}
        <div className="min-w-0 flex-1 space-y-2">
          <div>
            <div className="flex items-start justify-between gap-2">
              {/* Type and posted date share the top line to keep cards short;
                  on phones the date goes under the type instead of wrapping. */}
              <p className="flex min-w-0 flex-col gap-x-3 sm:flex-row sm:flex-wrap sm:items-baseline">
                <span className="flex items-center gap-1 text-sm font-bold text-action sm:self-center">
                  <NotificationTypeIcon notification={notification} />
                  {typeLabel}
                </span>
                <span
                  className="text-sm text-muted-foreground"
                  title={`Posted ${new Date(notification.createdAt).toLocaleString()}`}
                >
                  {formatWhen(notification.createdAt)}
                  {createdBy && (createdBy === "Automatic" ? `, ${createdBy}` : ` ${createdBy}`)}
                </span>
              </p>
              <Badge variant={status.variant} className="shrink-0">
                {status.label}
              </Badge>
            </div>
            {headline !== typeLabel && (
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2">
                <h2 className="flex min-w-0 items-center gap-2 text-lg leading-snug font-semibold">
                  {notification.cat && <CollarDot color={notification.cat.collarColor} />}
                  {notification.cat && notification.type !== NotificationType.Manual ? (
                    <Link
                      to={`/cats/${notification.cat.id}`}
                      className="min-w-0 break-words hover:underline"
                    >
                      {headline}
                    </Link>
                  ) : (
                    <span className="min-w-0 break-words">{headline}</span>
                  )}
                </h2>
                {/* Says what it does: a bare funnel icon gave no hint on phones. Outside
                  the heading, so the heading is just the cat's name. */}
                {notification.cat && notification.type !== NotificationType.Manual && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 shrink-0 gap-1 px-2 text-sm font-normal text-muted-foreground"
                    aria-label={`Show only ${notification.cat.name}`}
                    onClick={() =>
                      setCatFilter({ id: notification.cat!.id, name: notification.cat!.name })
                    }
                  >
                    <Filter className="size-4" aria-hidden="true" />
                    Only this cat
                  </Button>
                )}
                {notification.cat && notification.type !== NotificationType.Manual && (
                  <CatHistoryLink cat={notification.cat} className="px-2" />
                )}
              </div>
            )}
            {notification.cat?.kennelMates && notification.type !== NotificationType.Manual && (
              <p className="mt-0.5 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                {notification.cat.kennelMates.bonded && (
                  <Badge variant="secondary">Bonded pair</Badge>
                )}
                <span>
                  Kennel mates:{" "}
                  {notification.cat.kennelMates.cats
                    .filter((c) => c.id !== notification.cat!.id)
                    .map((c) => c.name)
                    .join(", ") || "—"}
                </span>
              </p>
            )}
          </div>
          <div className="space-y-2 text-sm">{renderActions(notification)}</div>
          {renderComment(notification)}
          {renderFooter(notification)}
        </div>
      </Card>
    );
  }

  // Only the latest pickup is recorded with its kennel; older ones (and any
  // made before undo existed) can only come back via Bring back to PetSmart.
  function canUndoPickup(notification: Notification): boolean {
    const cat = notification.cat;
    return (
      notification.type === NotificationType.PickedUp &&
      cat !== null &&
      cat.status === "PickedUp" &&
      !cat.active &&
      notification.kennel !== null &&
      (isAdmin || cat.pickedUpById === session?.user.id)
    );
  }

  // A finished card only offers the comment button to edit a comment it
  // already has; there's nothing left to note on it otherwise.
  function canComment(notification: Notification): boolean {
    const finished = notification.resolved || notification.dismissed;
    return (
      !isInformational(notification) &&
      !isCommentLocked(notification) &&
      (!finished || notification.comment !== null)
    );
  }

  // One row under the card: closing actions on the left, comment and Admin
  // icons on the right. Left out entirely when there's nothing to put in it.
  function renderFooter(notification: Notification) {
    const resolution = renderResolution(notification);
    const undo = canUndoPickup(notification);
    const commentButton = canComment(notification) && commentEditingId !== notification.id;
    const adminActions = isAdmin && notification.type === NotificationType.Manual;
    if (!resolution && !undo && !commentButton && !adminActions) return null;
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          {resolution}
          {undo && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                undoPickup.reset();
                setUndoingPickup(pickupTargetOf(notification));
              }}
            >
              Undo pickup
            </Button>
          )}
        </div>
        <div className="-mr-2 flex shrink-0 items-center gap-1">
          {commentButton && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={notification.comment ? "Edit comment" : "Add comment"}
              title={notification.comment ? "Edit comment" : "Add comment"}
              onClick={() => {
                setCommentEditingId(notification.id);
                setCommentDraft(notification.comment ?? "");
              }}
            >
              <MessageSquare className="h-4 w-4" />
            </Button>
          )}
          {adminActions && renderAdminActions(notification)}
        </div>
      </div>
    );
  }

  // A handled medical concern's comment is the Admin's note on what was done.
  function isCommentLocked(notification: Notification) {
    return (
      notification.type === NotificationType.MedicalConcern &&
      (notification.resolved || notification.dismissed) &&
      !isAdmin
    );
  }

  function renderComment(notification: Notification) {
    const isCommenting = commentEditingId === notification.id;
    return (
      <>
        {isCommenting ? (
          <div className="space-y-1">
            <Textarea
              className="min-h-16 px-2 py-1"
              aria-label="Comment"
              value={commentDraft}
              onChange={(e) => setCommentDraft(e.target.value)}
            />
            <div className="flex gap-1">
              <Button
                size="sm"
                disabled={saveComment.isPending}
                onClick={() =>
                  saveComment.mutate({
                    id: notification.id,
                    comment: commentDraft,
                  })
                }
              >
                Save
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setCommentEditingId(null)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : notification.comment ? (
          // Nothing to do on an informational card, so nothing to note either;
          // any comment it already had stays visible, read-only.
          <p className="flex items-start gap-1.5 text-sm">
            <MessageSquare
              className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <span className="min-w-0 break-words">
              {notification.comment}
              {notification.commentedBy && (
                <span className="text-muted-foreground">
                  {" "}
                  — {notification.commentedBy.name}
                  {notification.commentedAt ? `, ${formatWhen(notification.commentedAt)}` : ""}
                </span>
              )}
            </span>
          </p>
        ) : null}
      </>
    );
  }

  function renderAdminActions(notification: Notification) {
    return (
      <>
        {notification.type === NotificationType.Manual && (
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Edit announcement"
              onClick={() =>
                setDialog({
                  mode: "edit",
                  kind: notification.checklist ? "task" : "announcement",
                  notification: {
                    id: notification.id,
                    title: notification.title,
                    message: notification.message,
                  },
                })
              }
            >
              <Pencil className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Delete announcement"
              onClick={() =>
                setDeletingNotification({
                  id: notification.id,
                  title: notification.title,
                })
              }
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        )}
      </>
    );
  }

  const close = () => setDialog(null);

  return (
    <AppLayout width="3xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">Notifications</h1>
        <div className="flex flex-wrap gap-2">
          <ReportMedicalConcernButton />
          {/* Admins start every task here: an announcement (with optional
              checklist steps) or a standalone kennel move. */}
          {isAdmin && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button>
                  <Plus className="mr-1 h-4 w-4" />
                  New
                  <ChevronDown className="ml-1 h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onClick={() => setDialog({ mode: "create", kind: "announcement" })}
                >
                  <Megaphone className="h-4 w-4" />
                  Announcement
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setDialog({ mode: "create", kind: "task" })}>
                  <ListChecks className="h-4 w-4" />
                  Task
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setDialog({ mode: "move" })}>
                  <Move className="h-4 w-4" />
                  Kennel move
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {/* The kind chips are how people use this page, so they come first; dates,
          cat and sort sit on one row below (behind Filters on phones). */}
      <div className="mb-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <ToggleGroup
            type="single"
            variant="outline"
            aria-label="Kind"
            className="flex-wrap"
            value={kindFilter}
            // Re-clicking the selected chip yields "": go back to All.
            onValueChange={(next) => setKindFilter(next === "" ? "all" : (next as KindFilter))}
          >
            {kindFiltersFor(isAdmin).map(([value, label]) => (
              <ToggleGroupItem
                key={value}
                value={value}
                className="h-9 rounded-full bg-white px-3 text-foreground data-[state=on]:border-brand data-[state=on]:bg-brand data-[state=on]:text-white data-[state=on]:hover:bg-brand data-[state=on]:hover:text-white"
              >
                {value === "medical" && <Pill className="size-4" aria-hidden="true" />}
                {label}
                {value === "upcoming" && upcoming.length > 0 && (
                  <Badge variant="info" aria-label={`${upcoming.length} upcoming`}>
                    {upcoming.length}
                  </Badge>
                )}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <Button
            variant="outline"
            size="sm"
            className="sm:hidden"
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen((open) => !open)}
          >
            <SlidersHorizontal className="size-4" aria-hidden="true" />
            {filtersOpen ? "Hide filters" : "Filters"}
            {hiddenFilterCount > 0 && !filtersOpen && ` (${hiddenFilterCount})`}
          </Button>
        </div>
        <div className={cn("flex flex-wrap items-end gap-3 sm:gap-4", phoneHidden)}>
          <div className={cn("grid w-full grid-cols-2 gap-3 sm:flex sm:w-auto sm:gap-4")}>
            <div className="min-w-0 space-y-1">
              <Label htmlFor="dateFrom">From</Label>
              <Input
                id="dateFrom"
                type="date"
                className="min-w-0 w-full sm:w-auto"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
              />
            </div>
            <div className="min-w-0 space-y-1">
              <Label htmlFor="dateTo">To</Label>
              <Input
                id="dateTo"
                type="date"
                className="min-w-0 w-full sm:w-auto"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
              />
            </div>
          </div>
          <div className="w-full sm:w-auto">
            <div className="min-w-0 space-y-1">
              <Label htmlFor="catFilter">Cat</Label>
              <NativeSelect
                id="catFilter"
                value={catFilter?.id ?? ""}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  const cat = catOptions.find((option) => option.id === id);
                  setCatFilter(cat ?? null);
                }}
              >
                <NativeSelectOption value="">All cats</NativeSelectOption>
                {catOptions.map((cat) => (
                  <NativeSelectOption key={cat.id} value={cat.id}>
                    {cat.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
          </div>
          <div className="flex w-full items-end gap-2 sm:ml-auto sm:w-auto">
            <div className="flex-1 space-y-1">
              <Label htmlFor="sortBy">Sort by</Label>
              <NativeSelect
                id="sortBy"
                value={sort.column}
                onChange={(e) =>
                  setSort((prev) => ({ ...prev, column: e.target.value as SortColumn }))
                }
              >
                {SORT_COLUMNS.map(([column, label]) => (
                  <NativeSelectOption key={column} value={column}>
                    {label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
            <Button
              variant="outline"
              onClick={() =>
                setSort((prev) => ({
                  ...prev,
                  direction: prev.direction === "asc" ? "desc" : "asc",
                }))
              }
            >
              {sort.direction === "asc" ? "Ascending" : "Descending"}
            </Button>
          </div>
        </div>
        <p className={cn("text-sm text-muted-foreground", phoneHidden)}>
          Open tasks always show. The dates apply to everything else.
        </p>
      </div>

      {(catFilter || filtersActive) && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {catFilter && (
            <Badge variant="secondary" className="h-8 gap-1 pr-1 pl-3 text-sm">
              Cat: {catFilter.name}
              <button
                type="button"
                aria-label={`Clear cat filter ${catFilter.name}`}
                className="grid size-6 cursor-pointer place-content-center rounded-full hover:bg-black/10"
                onClick={() => setCatFilter(null)}
              >
                <X className="size-3.5" />
              </button>
            </Badge>
          )}
          {filtersActive && (
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              Clear filters
            </Button>
          )}
        </div>
      )}

      {error ? (
        <ErrorAlert message="Failed to fetch notifications" />
      ) : isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-36 w-full rounded-xl" />
          ))}
        </div>
      ) : sorted.length === 0 ? (
        <EmptyState
          // Celebrate only an empty Needs action / Medical / unfiltered list;
          // an empty result of the user's own filters stays plain.
          title={
            catFilter === null && kindFilter === "action"
              ? "All caught up!"
              : catFilter === null && kindFilter === "medical"
                ? "All clear"
                : "Nothing to do here"
          }
          illustration={
            catFilter !== null
              ? undefined
              : kindFilter === "medical"
                ? "sleeping"
                : kindFilter === "action" || !filtersActive
                  ? "heartCheck"
                  : undefined
          }
        >
          <p className="text-sm text-muted-foreground">
            {kindFilter === "upcoming"
              ? "No dewormer reminders coming up. Set one from a cat's ⋮ menu."
              : kindFilter === "action" && catFilter === null
                ? "No open tasks right now."
                : kindFilter === "medical" && catFilter === null
                  ? "No medical concerns or reminders right now."
                  : filtersActive
                    ? "No notifications match these filters."
                    : "No open tasks, and nothing else posted in these dates. Widen the dates to see older ones."}
          </p>
          {kindFilter === "action" && catFilter === null ? (
            <Button
              variant="outline"
              size="sm"
              className="mt-2"
              onClick={() => setKindFilter("all")}
            >
              Show all notifications
            </Button>
          ) : (
            filtersActive && (
              <Button variant="outline" size="sm" className="mt-2" onClick={clearFilters}>
                Clear filters
              </Button>
            )
          )}
        </EmptyState>
      ) : (
        <>
          <ul className="space-y-3">
            {paging.pageItems.map((notification) => (
              <li key={notification.id}>{renderCard(notification)}</li>
            ))}
          </ul>
          <Pagination
            page={paging.page}
            totalPages={paging.totalPages}
            totalItems={paging.total}
            onPageChange={paging.setPage}
            pageSize={paging.pageSize}
            onPageSizeChange={paging.setPageSize}
            pageSizeLabel="Notifications per page"
          />
        </>
      )}

      <Dialog
        open={dialog !== null}
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {dialog?.mode === "move"
                ? "Request Kennel Move"
                : `${dialog?.mode === "edit" ? "Edit" : "New"} ${
                    dialog?.kind === "task" ? "Task" : "Announcement"
                  }`}
            </DialogTitle>
          </DialogHeader>
          {dialog?.mode === "move" ? (
            <KennelMoveRequestForm onSuccess={close} />
          ) : (
            <NotificationForm
              key={dialog?.mode === "edit" ? dialog.notification.id : `create-${dialog?.kind}`}
              kind={dialog?.kind}
              notification={dialog?.mode === "edit" ? dialog.notification : undefined}
              onSuccess={close}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={handling !== null}
        onOpenChange={(open) => {
          if (!open) setHandling(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mark urgent medical or behavior concern handled</DialogTitle>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (handling) resolveManual.mutate({ id: handling.id, note: handledNote });
            }}
          >
            <p className="text-sm text-muted-foreground">
              The concern about {handling?.headline} will be closed.
            </p>
            <div className="space-y-2">
              <Label htmlFor="handledNote">What was done (optional)</Label>
              <Textarea
                id="handledNote"
                placeholder="e.g. Vet checked, on antibiotics"
                value={handledNote}
                onChange={(e) => setHandledNote(e.target.value)}
              />
            </div>
            {resolveManual.error && <ErrorAlert error={resolveManual.error} />}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setHandling(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={resolveManual.isPending}>
                {resolveManual.isPending ? "Saving..." : "Mark handled"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={dismissing !== null}
        onOpenChange={(open) => {
          if (!open) setDismissing(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel this task for {dismissing?.headline}?</DialogTitle>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (dismissing) dismiss.mutate({ id: dismissing.id, note: dismissNote });
            }}
          >
            <p className="text-sm text-muted-foreground">
              <span className="font-medium text-foreground">
                If it was done, tick its box instead.
              </span>{" "}
              Use this when it won&apos;t get done. Its open steps are cancelled and it moves to
              Done; you can reopen it later.
            </p>
            <div className="space-y-2">
              <Label htmlFor="dismissNote">Note (optional)</Label>
              <Textarea
                id="dismissNote"
                placeholder="e.g. Move no longer needed"
                value={dismissNote}
                onChange={(e) => setDismissNote(e.target.value)}
              />
            </div>
            {dismiss.error && <ErrorAlert error={dismiss.error} />}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setDismissing(null)}>
                Keep task
              </Button>
              <Button type="submit" disabled={dismiss.isPending}>
                {dismiss.isPending ? "Saving..." : "Cancel task"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={deletingNotification !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeletingNotification(null);
            deleteManual.reset();
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Announcement</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete &ldquo;
              {deletingNotification?.title ?? "this announcement"}
              &rdquo;? This can&apos;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteManual.isError && <ErrorAlert message="Failed to delete announcement" />}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deletingNotification && deleteManual.mutate(deletingNotification.id)}
            >
              Confirm
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={confirmingPickup !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmingPickup(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm pickup for {confirmingPickup?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmingPickup?.name} will be marked Picked Up
              {confirmingPickup?.kennelNumber != null &&
                ` and leave kennel ${confirmingPickup.kennelNumber}`}
              . Only confirm once the adopter has taken {confirmingPickup?.name} home.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {confirmPickup.isError && <ErrorAlert error={confirmPickup.error} />}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              disabled={confirmPickup.isPending}
              onClick={() => confirmingPickup && confirmPickup.mutate(confirmingPickup.catId)}
            >
              {confirmPickup.isPending ? "Saving..." : "Yes, picked up"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={undoingPickup !== null}
        onOpenChange={(open) => {
          if (!open) setUndoingPickup(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Undo pickup for {undoingPickup?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {undoingPickup?.name} goes back to Adopted
              {undoingPickup?.kennelNumber != null && ` in kennel ${undoingPickup.kennelNumber}`},
              and its Adopted card opens again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {undoPickup.isError && <ErrorAlert error={undoPickup.error} />}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              disabled={undoPickup.isPending}
              onClick={() => undoingPickup && undoPickup.mutate(undoingPickup.catId)}
            >
              {undoPickup.isPending ? "Saving..." : "Undo pickup"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={stoppingProbiotic !== null}
        onOpenChange={(open) => {
          if (!open) setStoppingProbiotic(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Stop probiotic for {stoppingProbiotic?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              The probiotic card is marked done. Its dose history is kept.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {stopProbiotic.isError && <ErrorAlert error={stopProbiotic.error} />}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              disabled={stopProbiotic.isPending}
              onClick={() => stoppingProbiotic && stopProbiotic.mutate(stoppingProbiotic.catId)}
            >
              {stopProbiotic.isPending ? "Saving..." : "Stop probiotic"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <NotificationPostedDialog
        notice={postedNotice}
        onClose={() => setPostedNotice(null)}
        showViewLink={false}
      />
    </AppLayout>
  );
}
