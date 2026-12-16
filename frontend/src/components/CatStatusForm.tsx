import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { changeCatStatusSchema, type ChangeCatStatusInput } from "shared/schemas/catStatus.ts";
import { CatStatus, CAT_STATUS_LABELS } from "shared/constants/catStatus.ts";
import { VALID_STATUS_TRANSITIONS } from "shared/constants/catStatusTransitions.ts";
import { api } from "../lib/api";
import { toDateTimeInputValue } from "../lib/utils";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";
import ErrorAlert from "./ErrorAlert";
import ErrorMessage from "./ErrorMessage";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import { kennelNumberOf, type Cat } from "./CatsTable";
import { postedFrom, type PostedNotice } from "./NotificationPostedDialog";

// Only an Adopted cat has a pickup time. The pickup date and time are separate fields: on phones each opens a small
// native picker that closes after one choice, where a single datetime-local
// picker could cover the dialog's Save button. Time is optional (noon is
// assumed); they're combined into the API's single pickupAt on submit.
const statusFormSchema = z
  .object({
    status: changeCatStatusSchema.shape.status,
    pickupDate: z.string(),
    pickupTime: z.string(),
  })
  .refine((data) => data.pickupTime === "" || data.pickupDate !== "", {
    error: "Choose a pickup date for this time",
    path: ["pickupDate"],
  });
type StatusFormValues = z.infer<typeof statusFormSchema>;

const DEFAULT_PICKUP_TIME = "12:00";

function toPayload(values: StatusFormValues): ChangeCatStatusInput {
  if (values.status !== CatStatus.Adopted) return { status: values.status };
  // An explicit null clears a previously scheduled pickup (omitting it keeps it).
  if (values.pickupDate === "") return { status: values.status, pickupAt: null };
  const time = values.pickupTime || DEFAULT_PICKUP_TIME;
  return { status: values.status, pickupAt: new Date(`${values.pickupDate}T${time}`) };
}

interface CatStatusFormProps {
  cat: Cat;
  /** Gets what the change posted, for NotificationPostedDialog. */
  onSuccess: (notice: PostedNotice) => void;
}

export default function CatStatusForm({ cat, onSuccess }: CatStatusFormProps) {
  const queryClient = useQueryClient();
  // Picked Up takes the cat out of its kennel and off the Cats page, so Save
  // asks first, like the Adopted card's Confirm pickup.
  const [confirmingPickup, setConfirmingPickup] = useState(false);
  const kennelNumber = kennelNumberOf(cat);

  // The current status is included as an option when it's Adopted so the
  // pickup can be rescheduled without changing status (see changeCatStatus's
  // same-status path in backend/src/lib/catStatus.ts).
  const targets = VALID_STATUS_TRANSITIONS[cat.status];
  const options = [...(cat.status === CatStatus.Adopted ? [cat.status] : []), ...targets];

  const [initialDate = "", initialTime = ""] = toDateTimeInputValue(cat.pickupAt).split("T");
  const form = useForm({
    resolver: zodResolver(statusFormSchema),
    defaultValues: {
      // Never empty: Change Status is only offered when the cat has a transition.
      status: options[0]!,
      pickupDate: initialDate,
      pickupTime: initialTime,
    },
  });

  const selectedStatus = useWatch({ control: form.control, name: "status" });
  const showPickupAt = selectedStatus === CatStatus.Adopted;

  const mutation = useMutation({
    mutationFn: async (payload: ChangeCatStatusInput) => {
      const { data } = await api.patch(`/api/cats/${cat.id}/status`, payload);
      return postedFrom(data);
    },
    onSuccess: (posted, payload) => {
      queryClient.invalidateQueries({ queryKey: ["cats"] });
      queryClient.invalidateQueries({ queryKey: ["kennels"] });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      queryClient.invalidateQueries({ queryKey: ["sign-tasks"] });
      mutation.reset();
      setConfirmingPickup(false);
      onSuccess({
        headline:
          payload.status === CatStatus.PickedUp
            ? `${cat.name} was picked up`
            : `${cat.name} is now ${CAT_STATUS_LABELS[payload.status]}`,
        catId: cat.id,
        catName: cat.name,
        posted,
      });
    },
  });

  return (
    <form
      onSubmit={form.handleSubmit((values) => {
        if (values.status === CatStatus.PickedUp) setConfirmingPickup(true);
        else mutation.mutate(toPayload(values));
      })}
      className="flex h-full min-h-0 flex-col"
    >
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto">
        <div className="space-y-2">
          <Label htmlFor="status">New Status</Label>
          <NativeSelect id="status" {...form.register("status")}>
            {options.map((status) => (
              <NativeSelectOption key={status} value={status}>
                {CAT_STATUS_LABELS[status]}
                {status === cat.status ? " (no change — reschedule pickup below)" : ""}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <ErrorMessage message={form.formState.errors.status?.message} />
        </div>
        {showPickupAt && (
          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0 space-y-2">
              <Label htmlFor="pickupDate">Pickup Date</Label>
              <Input
                id="pickupDate"
                type="date"
                aria-invalid={!!form.formState.errors.pickupDate}
                {...form.register("pickupDate")}
              />
              <ErrorMessage message={form.formState.errors.pickupDate?.message} />
            </div>
            <div className="min-w-0 space-y-2">
              <Label htmlFor="pickupTime">Time (optional)</Label>
              <Input id="pickupTime" type="time" {...form.register("pickupTime")} />
            </div>
          </div>
        )}
      </div>
      <div className="shrink-0 space-y-4 pt-4">
        {mutation.error && !confirmingPickup && (
          <ErrorAlert error={mutation.error} fallback="Failed to change status" />
        )}
        <div className="flex justify-end">
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? "Saving..." : "Save"}
          </Button>
        </div>
      </div>
      <AlertDialog
        open={confirmingPickup}
        onOpenChange={(open) => {
          if (!open) {
            setConfirmingPickup(false);
            mutation.reset();
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm pickup for {cat.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {cat.name} will be marked Picked Up
              {kennelNumber !== null && ` and leave kennel ${kennelNumber}`}. Only confirm once the
              adopter has taken {cat.name} home.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {mutation.error && (
            <ErrorAlert error={mutation.error} fallback="Failed to confirm pickup" />
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              type="button"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate({ status: CatStatus.PickedUp })}
            >
              {mutation.isPending ? "Saving..." : "Yes, picked up"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  );
}
