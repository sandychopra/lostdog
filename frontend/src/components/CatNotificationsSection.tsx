import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { Circle, CircleCheck, CircleSlash } from "lucide-react";
import { NotificationType } from "shared/constants/notificationType.ts";
import { api } from "../lib/api";
import { usePartnerName } from "../lib/location";
import {
  createdByLabel,
  formatWhen,
  getSubActions,
  kennelNumberOf,
  notificationTypeLabel,
  statusBadge,
  type Notification,
  type SubAction,
} from "../lib/notifications";
import ErrorAlert from "./ErrorAlert";
import NotificationTypeIcon from "./NotificationTypeIcon";
import { Badge } from "./ui/badge";
import { Skeleton } from "./ui/skeleton";

const SHOWN = 10;

function StepRow({ step }: { step: SubAction }) {
  const Icon =
    step.status === "done" ? CircleCheck : step.status === "cancelled" ? CircleSlash : Circle;
  return (
    <li className="flex items-start gap-2">
      <Icon
        className={`mt-0.5 size-4 shrink-0 ${step.status === "done" ? "text-brand" : "text-muted-foreground"}`}
        aria-hidden="true"
      />
      <span>
        <span className={step.status === "cancelled" ? "text-muted-foreground line-through" : ""}>
          {step.label}
        </span>
        {step.status === "done" && step.completedByName && (
          <span className="text-muted-foreground">
            {" "}
            — {step.completedByName}
            {step.completedAt && `, ${formatWhen(step.completedAt)}`}
          </span>
        )}
        {step.status === "cancelled" && <span className="text-muted-foreground"> (not done)</span>}
      </span>
    </li>
  );
}

function NotificationRow({
  notification: n,
  partnerName,
}: {
  notification: Notification;
  partnerName: string;
}) {
  const status = statusBadge(n);
  const creator = createdByLabel(n);
  const steps = n.dismissed ? [] : getSubActions(n);
  const kennel = n.type === NotificationType.KennelNeedsReset ? kennelNumberOf(n) : null;
  return (
    <li className="space-y-1.5 p-3 text-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="flex items-center gap-1 font-bold text-action">
              <NotificationTypeIcon notification={n} />
              {notificationTypeLabel(n, partnerName)}
            </span>
            {kennel !== null && <span className="font-medium">Kennel {kennel}</span>}
          </p>
          <p className="text-muted-foreground">
            {formatWhen(n.createdAt)}
            {creator && (creator === "Automatic" ? `, ${creator}` : ` ${creator}`)}
          </p>
        </div>
        <Badge variant={status.variant} className="shrink-0">
          {status.label}
        </Badge>
      </div>

      {n.type === NotificationType.MedicalConcern && n.message && (
        <p className="whitespace-pre-line">{n.message}</p>
      )}

      {steps.length > 0 && (
        <ul className="space-y-1">
          {steps.map((step) => (
            <StepRow key={`${step.kind}-${step.id}`} step={step} />
          ))}
        </ul>
      )}

      {n.type === NotificationType.ProbioticNeeded && n.doses.length > 0 && (
        <div>
          <p className="font-medium">
            {n.doses.length} dose{n.doses.length === 1 ? "" : "s"} logged
          </p>
          <ul className="text-muted-foreground">
            {n.doses.map((dose, index) => (
              <li key={index}>
                {formatWhen(dose.loggedAt)} — {dose.loggedBy}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Who closed it, when no step row already says so. */}
      {n.dismissed ? (
        <p className="text-muted-foreground">
          Cancelled{n.resolvedBy && ` by ${n.resolvedBy.name}`}
          {n.resolvedAt && `, ${formatWhen(n.resolvedAt)}`}
          {n.dismissNote && <> — &ldquo;{n.dismissNote}&rdquo;</>}
        </p>
      ) : (
        n.resolved &&
        n.resolvedAt &&
        steps.length === 0 &&
        (n.type === NotificationType.MedicalConcern ||
          n.type === NotificationType.ProbioticNeeded) && (
          <p className="text-muted-foreground">
            {n.type === NotificationType.MedicalConcern ? "Handled" : "Stopped"}
            {n.resolvedBy && ` by ${n.resolvedBy.name}`}, {formatWhen(n.resolvedAt)}
          </p>
        )
      )}

      {n.comment && (
        <p className="text-muted-foreground">
          Comment{n.commentedBy && ` from ${n.commentedBy.name}`}: &ldquo;{n.comment}&rdquo;
        </p>
      )}
    </li>
  );
}

/**
 * A cat's notifications on its page, newest first: what each was, whether
 * it's done, and who did each step and when. Includes the kennel resets this
 * cat's leaving caused (recorded from Dec 2026 on).
 */
export default function CatNotificationsSection({
  catId,
  catName,
}: {
  catId: number;
  catName: string;
}) {
  const partnerName = usePartnerName();
  const { data, isLoading, error } = useQuery({
    queryKey: ["notifications", "cat", catId],
    queryFn: async () => {
      const { data } = await api.get<{ notifications: Notification[] }>("/api/notifications", {
        params: { catId },
      });
      return data.notifications;
    },
  });

  const viewAll = `/notifications?${new URLSearchParams({ cat: String(catId), catName })}`;

  return (
    <section aria-labelledby="cat-notifications" className="space-y-2">
      <h2 id="cat-notifications" className="text-lg font-semibold">
        Notifications
      </h2>
      {error ? (
        <ErrorAlert message="Failed to load notifications" />
      ) : isLoading ? (
        <Skeleton className="h-24 w-full" />
      ) : !data || data.length === 0 ? (
        <p className="text-sm text-muted-foreground">No notifications about {catName} yet.</p>
      ) : (
        <>
          <ul className="divide-y rounded-xl border bg-card">
            {data.slice(0, SHOWN).map((n) => (
              <NotificationRow key={n.id} notification={n} partnerName={partnerName} />
            ))}
          </ul>
          <Link to={viewAll} className="inline-block text-sm text-action hover:underline">
            {data.length > SHOWN
              ? `See all ${data.length} on Notifications`
              : "See them on Notifications"}
          </Link>
        </>
      )}
    </section>
  );
}
