import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router";
import { ArrowLeft, ImageIcon, Pencil, Trash2 } from "lucide-react";
import {
  FEEDBACK_STATUS_LABELS,
  FeedbackPriority,
  FeedbackStatus,
  MAX_FEEDBACK_ATTACHMENTS,
} from "shared/constants/feedback.ts";
import { api } from "../lib/api";
import { authClient } from "../lib/auth-client";
import { cn } from "../lib/utils";
import AppLayout from "./AppLayout";
import AuthenticatedImage from "./AuthenticatedImage";
import ErrorAlert from "./ErrorAlert";
import { uploadFeedbackScreenshot } from "./FeedbackFormPage";
import {
  FeedbackPriorityBadge,
  FeedbackStatusBadge,
  FeedbackTypeBadge,
  formatFeedbackDate,
  formatFeedbackDateTime,
  type FeedbackDetail,
} from "./feedbackShared";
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
import { Badge } from "./ui/badge";
import { Button, buttonVariants } from "./ui/button";
import { Card } from "./ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { Label } from "./ui/label";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";
import { Skeleton } from "./ui/skeleton";
import { Textarea } from "./ui/textarea";
import { useIsSuperAdmin } from "../lib/location";

const attachmentPath = (id: number) => `/api/feedback/attachments/${id}`;

function AdminPanel({ feedback }: { feedback: FeedbackDetail }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<string>(feedback.status);
  const [priority, setPriority] = useState<string>(feedback.priority ?? "");
  const [notes, setNotes] = useState(feedback.internalNotes ?? "");

  const dirty =
    status !== feedback.status ||
    priority !== (feedback.priority ?? "") ||
    notes.trim() !== (feedback.internalNotes ?? "");

  const save = useMutation({
    mutationFn: () =>
      api.patch(`/api/feedback/${feedback.id}/admin`, {
        status,
        priority: priority || null,
        internalNotes: notes,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["feedback"] }),
  });

  return (
    <Card className="gap-4 border-gold bg-gold-wash p-4">
      <h2 className="font-display text-lg font-semibold text-brand">Dev team</h2>
      <div className="flex flex-wrap gap-3">
        <div className="space-y-1">
          <Label htmlFor="adminStatus">Status</Label>
          <NativeSelect id="adminStatus" value={status} onChange={(e) => setStatus(e.target.value)}>
            {Object.values(FeedbackStatus).map((s) => (
              <NativeSelectOption key={s} value={s}>
                {FEEDBACK_STATUS_LABELS[s]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1">
          <Label htmlFor="adminPriority">Priority</Label>
          <NativeSelect
            id="adminPriority"
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
          >
            <NativeSelectOption value="">Not set</NativeSelectOption>
            {Object.values(FeedbackPriority).map((p) => (
              <NativeSelectOption key={p} value={p}>
                {p}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="adminNotes">Internal notes</Label>
        <Textarea
          id="adminNotes"
          rows={3}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Only Admins see these"
        />
      </div>
      {save.isError && <ErrorAlert error={save.error} fallback="Couldn't save" />}
      <div>
        <Button onClick={() => save.mutate()} disabled={!dirty || save.isPending}>
          {save.isPending ? "Saving…" : "Save"}
        </Button>
      </div>
    </Card>
  );
}

function Screenshots({ feedback, canEdit }: { feedback: FeedbackDetail; canEdit: boolean }) {
  const queryClient = useQueryClient();
  const [viewing, setViewing] = useState<number | null>(null);

  const upload = useMutation({
    mutationFn: (file: File) => uploadFeedbackScreenshot(feedback.id, file),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["feedback"] }),
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.delete(attachmentPath(id)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["feedback"] }),
  });

  if (feedback.attachments.length === 0 && !canEdit) return null;
  const canAdd = canEdit && feedback.attachments.length < MAX_FEEDBACK_ATTACHMENTS;

  return (
    <section className="space-y-2">
      <h2 className="font-display text-lg font-semibold text-brand">Screenshots</h2>
      <div className="flex flex-wrap gap-3">
        {feedback.attachments.map((attachment) => (
          <div key={attachment.id} className="relative">
            <button
              type="button"
              className="block cursor-zoom-in rounded-md"
              aria-label="View screenshot"
              onClick={() => setViewing(attachment.id)}
            >
              <AuthenticatedImage
                photoId={attachment.id}
                apiPath={attachmentPath(attachment.id)}
                alt="Screenshot"
                className="h-28 w-28 rounded-md border object-cover"
              />
            </button>
            {canEdit && (
              <button
                type="button"
                className="absolute -top-2 -right-2 grid size-7 place-content-center rounded-full border bg-white text-destructive shadow-sm"
                aria-label="Remove screenshot"
                disabled={remove.isPending}
                onClick={() => remove.mutate(attachment.id)}
              >
                <Trash2 className="size-3.5" />
              </button>
            )}
          </div>
        ))}
        {canAdd && (
          <label
            className={cn(
              buttonVariants({ variant: "outline" }),
              "h-28 w-28 cursor-pointer flex-col rounded-md",
              upload.isPending && "pointer-events-none opacity-60",
            )}
          >
            <input
              type="file"
              accept="image/*,image/heic,image/heif"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) upload.mutate(file);
                e.target.value = "";
              }}
            />
            <ImageIcon className="size-5" />
            {upload.isPending ? "Uploading…" : "Add"}
          </label>
        )}
      </div>
      {upload.isError && <ErrorAlert error={upload.error} fallback="Screenshot didn't upload" />}
      {remove.isError && <ErrorAlert error={remove.error} fallback="Couldn't remove screenshot" />}
      <Dialog open={viewing !== null} onOpenChange={(open) => !open && setViewing(null)}>
        <DialogContent className="max-w-4xl">
          <DialogHeader>
            <DialogTitle>Screenshot</DialogTitle>
          </DialogHeader>
          {viewing !== null && (
            <AuthenticatedImage
              photoId={viewing}
              apiPath={attachmentPath(viewing)}
              size="full"
              alt="Screenshot"
              className="max-h-[70dvh] w-full object-contain"
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function Thread({
  feedback,
  myId,
  isAdmin,
}: {
  feedback: FeedbackDetail;
  myId?: string;
  isAdmin: boolean;
}) {
  const queryClient = useQueryClient();
  const [body, setBody] = useState("");

  const reply = useMutation({
    mutationFn: () => api.post(`/api/feedback/${feedback.id}/comments`, { body }),
    onSuccess: () => {
      setBody("");
      void queryClient.invalidateQueries({ queryKey: ["feedback"] });
    },
  });
  const remove = useMutation({
    mutationFn: (commentId: number) =>
      api.delete(`/api/feedback/${feedback.id}/comments/${commentId}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["feedback"] }),
  });

  return (
    <section className="space-y-3">
      <h2 className="font-display text-lg font-semibold text-brand">Conversation</h2>
      {feedback.comments.length === 0 ? (
        <p className="text-sm text-muted-foreground">No replies yet.</p>
      ) : (
        <ol className="space-y-3">
          {feedback.comments.map((comment) => {
            const fromDevTeam = comment.author.isSuperAdmin;
            return (
              <li key={comment.id}>
                <Card
                  size="sm"
                  className={cn("gap-1 p-3", fromDevTeam && "border-action/30 bg-action/5")}
                >
                  <div className="flex items-center gap-2 text-sm">
                    <span className="font-bold text-brand">{comment.author.name}</span>
                    {fromDevTeam && <Badge variant="secondary">Dev team</Badge>}
                    <span className="text-muted-foreground">
                      {formatFeedbackDateTime(comment.createdAt)}
                    </span>
                    {(comment.authorId === myId || isAdmin) && (
                      <button
                        type="button"
                        className="ml-auto p-1 text-muted-foreground hover:text-destructive"
                        aria-label="Delete reply"
                        disabled={remove.isPending}
                        onClick={() => remove.mutate(comment.id)}
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    )}
                  </div>
                  <p className="text-sm whitespace-pre-wrap">{comment.body}</p>
                </Card>
              </li>
            );
          })}
        </ol>
      )}
      {remove.isError && <ErrorAlert error={remove.error} fallback="Couldn't delete reply" />}
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (body.trim()) reply.mutate();
        }}
      >
        <Label htmlFor="reply">Reply</Label>
        <Textarea
          id="reply"
          rows={3}
          value={body}
          maxLength={2000}
          onChange={(e) => setBody(e.target.value)}
          placeholder={isAdmin ? "Reply to the submitter" : "Add more detail or answer a question"}
        />
        {reply.isError && <ErrorAlert error={reply.error} fallback="Couldn't send reply" />}
        <Button type="submit" disabled={!body.trim() || reply.isPending}>
          {reply.isPending ? "Sending…" : "Send reply"}
        </Button>
      </form>
    </section>
  );
}

function DeleteFeedbackButton({ id }: { id: number }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const remove = useMutation({
    mutationFn: () => api.delete(`/api/feedback/${id}`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["feedback"] });
      navigate("/feedback");
    },
  });

  return (
    <>
      <Button variant="ghost" className="text-destructive" onClick={() => setConfirming(true)}>
        <Trash2 className="size-4" />
        Delete
      </Button>
      <AlertDialog
        open={confirming}
        onOpenChange={(open) => {
          if (!open) {
            setConfirming(false);
            remove.reset();
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete feedback</AlertDialogTitle>
            <AlertDialogDescription>
              This deletes the feedback, its replies and screenshots. It cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {remove.isError && <ErrorAlert error={remove.error} fallback="Couldn't delete" />}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={remove.isPending}
              onClick={(e) => {
                e.preventDefault();
                remove.mutate();
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export default function FeedbackDetailPage() {
  const { id } = useParams();
  const { data: session } = authClient.useSession();
  // The dev team (super admin) triages; location Admins only read their location's.
  const isAdmin = useIsSuperAdmin();
  const myId = session?.user.id;

  const {
    data: feedback,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["feedback", "detail", id],
    queryFn: async () => {
      const { data } = await api.get<{ feedback: FeedbackDetail }>(`/api/feedback/${id}`);
      return data.feedback;
    },
  });

  const canEdit =
    !!feedback &&
    (isAdmin || (feedback.submittedById === myId && feedback.status === FeedbackStatus.New));

  return (
    <AppLayout width="3xl">
      <Link
        to="/feedback"
        className="mb-4 inline-flex items-center gap-1 text-sm text-action hover:underline"
      >
        <ArrowLeft className="size-4" />
        All feedback
      </Link>
      {error ? (
        <ErrorAlert error={error} fallback="Failed to load feedback" />
      ) : isLoading || !feedback ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <div className="space-y-6">
          <header className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <FeedbackTypeBadge type={feedback.type} />
              <FeedbackStatusBadge status={feedback.status} />
              {isAdmin && <FeedbackPriorityBadge priority={feedback.priority} />}
            </div>
            <h1 className="text-3xl font-bold break-words">{feedback.title}</h1>
            <p className="text-sm text-muted-foreground">
              {feedback.submittedById === myId ? "You" : feedback.submittedBy.name} sent this on{" "}
              {formatFeedbackDate(feedback.createdAt)}
              {feedback.statusChangedAt &&
                ` · status updated ${formatFeedbackDate(feedback.statusChangedAt)}`}
            </p>
            {canEdit && (
              <div className="flex flex-wrap gap-2">
                <Link
                  to={`/feedback/${feedback.id}/edit`}
                  className={buttonVariants({ variant: "outline" })}
                >
                  <Pencil className="size-4" />
                  Edit
                </Link>
                <DeleteFeedbackButton id={feedback.id} />
              </div>
            )}
            {!isAdmin && feedback.submittedById === myId && !canEdit && (
              <p className="text-xs text-muted-foreground">
                The team has started on this, so it can&apos;t be edited. Add anything new as a
                reply.
              </p>
            )}
          </header>

          <p className="whitespace-pre-wrap break-words">{feedback.description}</p>

          {(feedback.pageUrl || (isAdmin && feedback.userAgent)) && (
            <dl className="grid gap-1 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-4">
              {feedback.pageUrl && (
                <>
                  <dt className="text-muted-foreground">Page</dt>
                  <dd className="break-all">{feedback.pageUrl}</dd>
                </>
              )}
              {isAdmin && feedback.userAgent && (
                <>
                  <dt className="text-muted-foreground">Device</dt>
                  <dd className="break-all text-muted-foreground">{feedback.userAgent}</dd>
                </>
              )}
            </dl>
          )}

          <Screenshots feedback={feedback} canEdit={canEdit} />

          {isAdmin && <AdminPanel key={feedback.updatedAt} feedback={feedback} />}

          <Thread feedback={feedback} myId={myId} isAdmin={isAdmin} />
        </div>
      )}
    </AppLayout>
  );
}
