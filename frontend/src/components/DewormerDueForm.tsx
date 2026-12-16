import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { localToday } from "../lib/notifications";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import ErrorAlert from "./ErrorAlert";
import ErrorMessage from "./ErrorMessage";
import type { PostedNotice } from "./NotificationPostedDialog";

/** "2026-12-20" → "Sun, Dec 20", read as a calendar day (no time zone shift). */
export function formatDueDay(day: string): string {
  return new Date(`${day}T00:00`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

/** What the "reminder set" message says for a due date. */
export function dewormerReminderLines(day: string): string[] {
  return day > localToday()
    ? [`It will appear on Notifications on ${formatDueDay(day)}. It isn't emailed.`]
    : ["It's on Notifications now. It isn't emailed."];
}

/**
 * An Admin's "Dewormer due…" from the cat's ⋮ menu: one date, on which the
 * Dewormer due card appears on Notifications (until then it's under Upcoming).
 */
export default function DewormerDueForm({
  cat,
  onSuccess,
}: {
  cat: { id: number; name: string; dewormerStatus: string; dewormerDueDate: string | null };
  onSuccess: (notice: PostedNotice) => void;
}) {
  const queryClient = useQueryClient();
  const [dueDate, setDueDate] = useState(
    cat.dewormerStatus === "Due" && cat.dewormerDueDate ? cat.dewormerDueDate.slice(0, 10) : "",
  );
  const [missing, setMissing] = useState(false);

  const mutation = useMutation({
    mutationFn: (day: string) => api.patch(`/api/cats/${cat.id}/dewormer-due`, { dueDate: day }),
    onSuccess: (_data, day) => {
      queryClient.invalidateQueries({ queryKey: ["cats"] });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      queryClient.invalidateQueries({ queryKey: ["activity"] });
      onSuccess({
        headline: `Dewormer reminder set for ${cat.name}`,
        catId: cat.id,
        catName: cat.name,
        posted: [],
        lines: dewormerReminderLines(day),
        // A reminder not due yet is only listed under Admins' Upcoming.
        viewUrl: `/notifications?${new URLSearchParams({
          ...(day > localToday() && { kind: "upcoming" }),
          cat: String(cat.id),
          catName: cat.name,
        })}`,
      });
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!dueDate) {
      setMissing(true);
      return;
    }
    mutation.mutate(dueDate);
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="text-sm text-muted-foreground">
        The Dewormer due card appears on Notifications on this date, for anyone to mark given.
      </p>
      <div className="space-y-2">
        <Label htmlFor="dewormerDueDate">Due date</Label>
        <Input
          id="dewormerDueDate"
          type="date"
          value={dueDate}
          aria-invalid={missing}
          onChange={(e) => {
            setDueDate(e.target.value);
            setMissing(false);
          }}
        />
        <ErrorMessage message={missing ? "Choose a due date" : undefined} />
      </div>
      {mutation.isError && (
        <ErrorAlert error={mutation.error} fallback="Couldn't set the dewormer reminder" />
      )}
      <div className="flex justify-end">
        <Button type="submit" disabled={mutation.isPending}>
          {mutation.isPending ? "Saving..." : "Save"}
        </Button>
      </div>
    </form>
  );
}
