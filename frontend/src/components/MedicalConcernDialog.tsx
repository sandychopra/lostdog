import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Stethoscope } from "lucide-react";
import { createMedicalConcernSchema } from "shared/schemas/notifications.ts";
import { api } from "../lib/api";
import { useCatOptions } from "../lib/useCatOptions";
import CatCombobox from "./CatCombobox";
import ErrorAlert from "./ErrorAlert";
import ErrorMessage from "./ErrorMessage";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { Label } from "./ui/label";
import { Textarea } from "./ui/textarea";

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
          <DialogTitle>Report a medical concern</DialogTitle>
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

  const raise = useMutation({
    mutationFn: (body: { catId: number; message: string }) =>
      api.post("/api/notifications/medical-concerns", body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      onClose();
      onRaised?.();
    },
  });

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
        Staff are emailed, and it stays under Medical until an Admin marks it handled.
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
          {raise.isPending ? "Sending…" : "Report concern"}
        </Button>
      </div>
    </>
  );
}

/** "Report medical concern" button that opens the dialog. */
export function ReportMedicalConcernButton({
  variant = "outline",
  size,
}: {
  variant?: "outline" | "default" | "secondary";
  size?: "sm" | "default";
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} size={size} onClick={() => setOpen(true)}>
        <Stethoscope className="mr-1 h-4 w-4" />
        Report medical concern
      </Button>
      <MedicalConcernDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
