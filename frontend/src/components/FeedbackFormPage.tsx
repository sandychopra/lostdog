import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { ImageIcon, X } from "lucide-react";
import { FeedbackType, MAX_FEEDBACK_ATTACHMENTS } from "shared/constants/feedback.ts";
import { updateFeedbackSchema } from "shared/schemas/feedback.ts";
import { api } from "../lib/api";
import { prepareImageForUpload } from "../lib/prepareImage";
import { cn } from "../lib/utils";
import AppLayout from "./AppLayout";
import ErrorAlert from "./ErrorAlert";
import ErrorMessage from "./ErrorMessage";
import type { FeedbackDetail, FeedbackLinkState } from "./feedbackShared";
import { Button, buttonVariants } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Skeleton } from "./ui/skeleton";
import { Textarea } from "./ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";

const TYPE_CLASS =
  "h-10 flex-1 rounded-md bg-white px-4 data-[state=on]:border-brand data-[state=on]:bg-brand data-[state=on]:text-white data-[state=on]:hover:bg-brand data-[state=on]:hover:text-white";

export async function uploadFeedbackScreenshot(feedbackId: number, file: File) {
  const formData = new FormData();
  formData.append("screenshot", await prepareImageForUpload(file));
  return api.post(`/api/feedback/${feedbackId}/attachments`, formData);
}

function FeedbackForm({ existing }: { existing?: FeedbackDetail }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const linkState = useLocation().state as FeedbackLinkState | null;
  const [screenshots, setScreenshots] = useState<File[]>([]);
  const [uploadFailed, setUploadFailed] = useState<number | null>(null);

  const form = useForm({
    resolver: zodResolver(updateFeedbackSchema),
    defaultValues: {
      type: existing?.type ?? FeedbackType.Bug,
      title: existing?.title ?? "",
      description: existing?.description ?? "",
      pageUrl: existing ? (existing.pageUrl ?? "") : (linkState?.from ?? ""),
    },
  });
  const { errors } = form.formState;

  const save = useMutation({
    mutationFn: async (values: ReturnType<typeof updateFeedbackSchema.parse>) => {
      if (existing) {
        await api.put(`/api/feedback/${existing.id}`, values);
        return { id: existing.id, failedUploads: 0 };
      }
      const { data } = await api.post<{ feedback: FeedbackDetail }>("/api/feedback", {
        ...values,
        userAgent: values.type === FeedbackType.Bug ? navigator.userAgent : undefined,
      });
      // The item exists now; a failed screenshot shouldn't lose it, so count
      // failures and let the detail page offer another try.
      const results = await Promise.allSettled(
        screenshots.map((file) => uploadFeedbackScreenshot(data.feedback.id, file)),
      );
      return {
        id: data.feedback.id,
        failedUploads: results.filter((r) => r.status === "rejected").length,
      };
    },
    onSuccess: ({ id, failedUploads }) => {
      void queryClient.invalidateQueries({ queryKey: ["feedback"] });
      if (failedUploads > 0) {
        setUploadFailed(id);
        return;
      }
      navigate(`/feedback/${id}`);
    },
  });

  if (uploadFailed !== null) {
    return (
      <div className="space-y-4">
        <ErrorAlert message="Your feedback was sent, but a screenshot didn't upload. You can add it again from the feedback page." />
        <Link to={`/feedback/${uploadFailed}`} className={buttonVariants()}>
          Go to feedback
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={form.handleSubmit((values) => save.mutate(values))} className="space-y-5">
      <div className="space-y-2">
        <Label id="feedbackTypeLabel">What kind of feedback?</Label>
        <Controller
          control={form.control}
          name="type"
          render={({ field }) => (
            <ToggleGroup
              type="single"
              variant="outline"
              aria-labelledby="feedbackTypeLabel"
              className="w-full"
              value={field.value}
              onValueChange={(next) => next && field.onChange(next)}
            >
              <ToggleGroupItem value={FeedbackType.Bug} className={TYPE_CLASS}>
                Something&apos;s broken
              </ToggleGroupItem>
              <ToggleGroupItem value={FeedbackType.Enhancement} className={TYPE_CLASS}>
                Idea / improvement
              </ToggleGroupItem>
            </ToggleGroup>
          )}
        />
        <ErrorMessage message={errors.type?.message} />
      </div>

      <div className="space-y-2">
        <Label htmlFor="title">Title</Label>
        <Input
          id="title"
          placeholder="A short summary"
          aria-invalid={!!errors.title}
          {...form.register("title")}
        />
        <ErrorMessage message={errors.title?.message} />
      </div>

      <div className="space-y-2">
        <Label htmlFor="description">Details</Label>
        <Textarea
          id="description"
          rows={6}
          placeholder="What happened, what you expected, or what you'd like to see"
          aria-invalid={!!errors.description}
          {...form.register("description")}
        />
        <ErrorMessage message={errors.description?.message} />
      </div>

      <div className="space-y-2">
        <Label htmlFor="pageUrl">Page (optional)</Label>
        <Input
          id="pageUrl"
          placeholder="e.g. /cats"
          aria-invalid={!!errors.pageUrl}
          {...form.register("pageUrl")}
        />
        <p className="text-xs text-muted-foreground">Where in the app this is about.</p>
        <ErrorMessage message={errors.pageUrl?.message} />
      </div>

      {!existing && (
        <div className="space-y-2">
          <Label>Screenshots (optional, up to {MAX_FEEDBACK_ATTACHMENTS})</Label>
          {screenshots.length > 0 && (
            <ul className="space-y-1 text-sm">
              {screenshots.map((file, index) => (
                <li key={`${file.name}-${index}`} className="flex items-center gap-2">
                  <ImageIcon className="size-4 text-muted-foreground" aria-hidden="true" />
                  <span className="truncate">{file.name}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove ${file.name}`}
                    onClick={() => setScreenshots(screenshots.filter((_, i) => i !== index))}
                  >
                    <X className="size-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {screenshots.length < MAX_FEEDBACK_ATTACHMENTS && (
            <label
              className={cn(buttonVariants({ variant: "outline" }), "flex w-fit cursor-pointer")}
            >
              <input
                type="file"
                accept="image/*,image/heic,image/heif"
                multiple
                className="hidden"
                onChange={(e) => {
                  const picked = Array.from(e.target.files ?? []);
                  setScreenshots((current) =>
                    [...current, ...picked].slice(0, MAX_FEEDBACK_ATTACHMENTS),
                  );
                  e.target.value = "";
                }}
              />
              <ImageIcon className="size-4" />
              Add screenshot
            </label>
          )}
        </div>
      )}

      {save.isError && <ErrorAlert error={save.error} fallback="Couldn't save your feedback" />}

      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? "Sending…" : existing ? "Save changes" : "Send feedback"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => navigate(existing ? `/feedback/${existing.id}` : "/feedback")}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** `/feedback/new` and `/feedback/:id/edit`. */
export default function FeedbackFormPage() {
  const { id } = useParams();
  const { data, isLoading, error } = useQuery({
    queryKey: ["feedback", "detail", id],
    queryFn: async () => {
      const { data } = await api.get<{ feedback: FeedbackDetail }>(`/api/feedback/${id}`);
      return data.feedback;
    },
    enabled: id !== undefined,
  });

  return (
    <AppLayout width="3xl">
      <h1 className="mb-6 text-3xl font-bold">{id ? "Edit feedback" : "New feedback"}</h1>
      {!id ? (
        <FeedbackForm />
      ) : error ? (
        <ErrorAlert error={error} fallback="Failed to load feedback" />
      ) : isLoading || !data ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <FeedbackForm existing={data} />
      )}
    </AppLayout>
  );
}
