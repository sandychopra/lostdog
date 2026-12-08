import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Stethoscope } from "lucide-react";
import { Link } from "react-router";
import { createMedicalConcernSchema } from "shared/schemas/notifications.ts";
import { api } from "../lib/api";
import { useCatOptions } from "../lib/useCatOptions";
import CatCombobox from "./CatCombobox";
import ErrorAlert from "./ErrorAlert";
import ErrorMessage from "./ErrorMessage";
import { Button, buttonVariants } from "./ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { Label } from "./ui/label";
import { Textarea } from "./ui/textarea";

/** What the server sends back: the new concern, or the cat's open one. */
export interface RaisedConcern {
  notification: {
    id: number;
    message: string | null;
    createdAt: string;
    createdBy: { id: string; name: string } | null;
  };
  /** The cat already had an open concern, so nothing new was sent. */
  alreadyReported: boolean;
}

/** "Already reported by Vera at Dec 6, 2:15 PM" for a cat's open concern. */
export function alreadyReportedLabel(concern: RaisedConcern["notification"]): string {
  const when = new Date(concern.createdAt).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  return `Already reported${concern.createdBy ? ` by ${concern.createdBy.name}` : ""} on ${when}`;
}

interface MedicalConcernDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pre-filled from a shift report's medical note. */
  initialCatId?: number | null;
  initialMessage?: string;
  onRaised?: () => void;
}

/**
 * Anyone can flag something wrong with a cat. It's emailed, listed under
 * Medical on Notifications and Home, and stays open until an Admin marks it
 * handled.
 */
export default function MedicalConcernDialog({
  open,
  onOpenChange,
  ...formProps
}: MedicalConcernDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Report an urgent medical or behavior concern</DialogTitle>
        </DialogHeader>
        {/* Mounted only while open, so each opening starts from the pre-fill. */}
        <ConcernForm {...formProps} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function ConcernForm({
  initialCatId = null,
  initialMessage = "",
  onRaised,
  onClose,
}: Omit<MedicalConcernDialogProps, "open" | "onOpenChange"> & { onClose: () => void }) {
  const queryClient = useQueryClient();
  const { data: cats } = useCatOptions();
  const [catId, setCatId] = useState<number | null>(initialCatId);
  const [message, setMessage] = useState(initialMessage);
  const [errors, setErrors] = useState<{ catId?: string; message?: string }>({});
  // Set when the cat already had an open concern: say so instead of closing.
  const [existing, setExisting] = useState<RaisedConcern["notification"] | null>(null);

  const raise = useMutation({
    mutationFn: async (body: { catId: number; message: string }) => {
      const { data } = await api.post<RaisedConcern>("/api/notifications/medical-concerns", body);
      return data;
    },
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      onRaised?.();
      if (data?.alreadyReported) setExisting(data.notification);
      else onClose();
    },
  });

  if (existing) {
    return (
      <>
        <div role="status" className="space-y-1 rounded-md bg-muted px-3 py-2 text-sm">
          <p className="font-medium text-navy">{alreadyReportedLabel(existing)}.</p>
          {existing.message && <p className="whitespace-pre-line">{existing.message}</p>}
          <p className="text-muted-foreground">
            Staff have been alerted, so nothing new was sent. To add what you&apos;ve seen, comment
            on the concern. It stays open until an Admin marks it handled.
          </p>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Link
            to="/notifications?kind=medical"
            className={buttonVariants({ variant: "outline" })}
            onClick={onClose}
          >
            View concern
          </Link>
          <Button onClick={onClose}>OK</Button>
        </div>
      </>
    );
  }

  function submit() {
    const parsed = createMedicalConcernSchema.safeParse({ catId: catId ?? undefined, message });
    if (!parsed.success) {
      const errorFor = (field: string) =>
        parsed.error.issues.find((issue) => issue.path[0] === field)?.message;
      setErrors({ catId: errorFor("catId"), message: errorFor("message") });
      return;
    }
    setErrors({});
    raise.mutate(parsed.data);
  }

  return (
    <>
      <p className="text-sm text-muted-foreground">
        Staff are emailed, and it stays under Medical until an Admin marks it handled. On shift?
        Ticking Urgent on the cat&apos;s medical note in your report does the same; a cat is only
        reported once while its concern is open.
      </p>
      <div className="space-y-3">
        <div className="space-y-2">
          <Label htmlFor="medicalConcernCat">Cat</Label>
          <CatCombobox
            id="medicalConcernCat"
            cats={(cats ?? []).filter((c) => c.active)}
            value={catId}
            onChange={(id) => {
              setCatId(id);
              setErrors((e) => ({ ...e, catId: undefined }));
            }}
            placeholder="Select a cat…"
          />
          <ErrorMessage message={errors.catId} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="medicalConcernMessage">What&apos;s wrong?</Label>
          <Textarea
            id="medicalConcernMessage"
            className="min-h-24"
            value={message}
            aria-invalid={errors.message ? true : undefined}
            onChange={(e) => {
              setMessage(e.target.value);
              setErrors((er) => ({ ...er, message: undefined }));
            }}
          />
          <ErrorMessage message={errors.message} />
        </div>
      </div>
      {raise.isError && <ErrorAlert error={raise.error} />}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="outline" disabled={raise.isPending} onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={raise.isPending} onClick={submit}>
          {raise.isPending ? "Sending…" : "Report urgent concern"}
        </Button>
      </div>
    </>
  );
}

/** "Report urgent medical or behavior concern" button that opens the dialog. */
export function ReportMedicalConcernButton({
  variant = "outline",
  size,
}: {
  variant?: "outline" | "default" | "secondary";
  size?: "sm" | "default";
}) {
  const [open, setOpen] = useState(false);
  const label = "Report urgent medical or behavior concern";
  return (
    <>
      <Button
        variant={variant}
        size={size}
        // Blue icon and text pick it out without a second solid-blue button
        // beside New on Notifications.
        className={variant === "outline" ? "text-primary hover:text-primary" : undefined}
        // Short on screen so it sits neatly in a header; the full meaning
        // stays in the accessible name and the hover tooltip.
        aria-label={label}
        title={label}
        onClick={() => setOpen(true)}
      >
        <Stethoscope className="mr-1 h-4 w-4" />
        Report concern
      </Button>
      <MedicalConcernDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
