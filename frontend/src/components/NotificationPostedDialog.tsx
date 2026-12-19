import { Link } from "react-router";
import { CircleCheck } from "lucide-react";
import { PostedEmail, type PostedNotification } from "shared/constants/postedNotification.ts";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import { Button, buttonVariants } from "./ui/button";

/** What a cat action did, and the cards it posted (from the API's `posted`). */
export interface PostedNotice {
  /** e.g. "Whiskers is now Adopted". */
  headline: string;
  catId: number;
  catName: string;
  posted: PostedNotification[];
  /** Where "View notification" goes; by default that cat's notifications. */
  viewUrl?: string;
  /** Says this instead of what was posted, and shows even when nothing was (a dewormer reminder not yet due). */
  lines?: string[];
}

/** The API's `posted` list, tolerating an older server that doesn't send one. */
export function postedFrom(data: unknown): PostedNotification[] {
  const posted = (data as { posted?: PostedNotification[] } | undefined)?.posted;
  return Array.isArray(posted) ? posted : [];
}

function emailClause(email: PostedEmail, here: boolean): string {
  const whose = here ? "this location's" : "its";
  switch (email) {
    case PostedEmail.WillSend:
      return ` and will be emailed to ${whose} recipients.`;
    case PostedEmail.Off:
      return `. It won't be emailed: this kind of email is turned off in ${whose} Email settings.`;
    case PostedEmail.NoRecipients:
      return `. It won't be emailed: no email recipients are set for ${here ? "this location" : "it"}.`;
    case PostedEmail.NotEmailed:
      return ". It isn't emailed.";
  }
}

/** One sentence per card: a move posts one here and one at the other location. */
export function postedSentences(posted: PostedNotification[]): string[] {
  if (posted.length === 1) {
    return [`A notification was posted to Notifications${emailClause(posted[0]!.email, true)}`];
  }
  return posted.map(
    (p) => `${p.locationName}: a notification was posted${emailClause(p.email, false)}`,
  );
}

/**
 * Shown after a status change, return, bring-back, move or pickup, saying the
 * notification it posted and whether that will be emailed (which the
 * location's Email settings and recipients decide). Nothing is shown when the
 * action posted no card (a pickup reschedule).
 */
export default function NotificationPostedDialog({
  notice,
  onClose,
  showViewLink = true,
}: {
  notice: PostedNotice | null;
  onClose: () => void;
  /** Off on the Notifications page itself. */
  showViewLink?: boolean;
}) {
  const lines = notice?.lines ?? postedSentences(notice?.posted ?? []);
  const open = notice !== null && lines.length > 0;
  const viewUrl =
    notice?.viewUrl ??
    (notice
      ? `/notifications?${new URLSearchParams({ cat: String(notice.catId), catName: notice.catName })}`
      : "/notifications");

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <CircleCheck className="size-5 shrink-0 text-brand" aria-hidden />
            {notice?.headline}
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2">
              {lines.map((sentence) => (
                <p key={sentence}>{sentence}</p>
              ))}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          {showViewLink && (
            <Link to={viewUrl} onClick={onClose} className={buttonVariants({ variant: "outline" })}>
              View notification
            </Link>
          )}
          {/* A plain button: this repo's AlertDialogAction is styled destructive. */}
          <Button onClick={onClose}>OK</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
