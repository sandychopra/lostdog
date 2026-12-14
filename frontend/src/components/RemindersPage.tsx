import { useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Eye, EyeOff, MoreVertical, Pencil, Trash2 } from "lucide-react";
import { REMINDER_MAX_LENGTH, createReminderSchema } from "shared/schemas/reminders.ts";
import { api } from "../lib/api";
import type { Reminder } from "../lib/reminders";
import { cn } from "../lib/utils";
import AppLayout from "./AppLayout";
import EmptyState from "./EmptyState";
import ErrorAlert from "./ErrorAlert";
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
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Label } from "./ui/label";
import { Skeleton } from "./ui/skeleton";
import { Textarea } from "./ui/textarea";

const QUERY_KEY = ["reminders", "all"];

function AddReminderForm() {
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm({ resolver: zodResolver(createReminderSchema), defaultValues: { text: "" } });
  const create = useMutation({
    mutationFn: (text: string) => api.post("/api/reminders", { text }),
    onSuccess: () => {
      reset();
      void queryClient.invalidateQueries({ queryKey: ["reminders"] });
    },
  });

  return (
    <Card className="gap-3 p-4">
      <form onSubmit={handleSubmit(({ text }) => create.mutate(text))} className="space-y-3">
        <Label htmlFor="new-reminder">Add a reminder</Label>
        <Textarea
          id="new-reminder"
          rows={2}
          maxLength={REMINDER_MAX_LENGTH}
          placeholder="e.g. Refill the water bowls before you leave."
          aria-invalid={errors.text ? true : undefined}
          {...register("text")}
        />
        {errors.text && <p className="text-sm text-destructive">{errors.text.message}</p>}
        {create.isError && <ErrorAlert error={create.error} fallback="Couldn't add reminder" />}
        <Button type="submit" disabled={create.isPending}>
          Add reminder
        </Button>
      </form>
    </Card>
  );
}

function ReminderRow({
  reminder,
  isFirst,
  isLast,
  onDelete,
}: {
  reminder: Reminder;
  isFirst: boolean;
  isLast: boolean;
  onDelete: () => void;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<string | null>(null);
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["reminders"] });

  const update = useMutation({
    mutationFn: (data: { text?: string; active?: boolean }) =>
      api.put(`/api/reminders/${reminder.id}`, data),
    onSuccess: async () => {
      await invalidate();
      setDraft(null);
    },
  });
  const move = useMutation({
    mutationFn: (direction: "up" | "down") =>
      api.post(`/api/reminders/${reminder.id}/move`, { direction }),
    onSuccess: invalidate,
  });
  const busy = update.isPending || move.isPending;

  if (draft !== null) {
    const trimmed = draft.trim();
    return (
      <li className="space-y-2 py-3">
        <Label htmlFor={`reminder-${reminder.id}`} className="sr-only">
          Reminder text
        </Label>
        <Textarea
          id={`reminder-${reminder.id}`}
          rows={2}
          maxLength={REMINDER_MAX_LENGTH}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          autoFocus
        />
        {update.isError && <ErrorAlert error={update.error} fallback="Couldn't save reminder" />}
        <div className="flex gap-2">
          <Button
            size="sm"
            disabled={busy || trimmed.length === 0}
            onClick={() => update.mutate({ text: trimmed })}
          >
            Save
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setDraft(null);
              update.reset();
            }}
          >
            Cancel
          </Button>
        </div>
      </li>
    );
  }

  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="space-y-1">
        <p className={cn(!reminder.active && "text-muted-foreground")}>{reminder.text}</p>
        {!reminder.active && <Badge variant="secondary">Hidden</Badge>}
        {(update.isError || move.isError) && (
          <ErrorAlert error={update.error ?? move.error} fallback="Couldn't update reminder" />
        )}
      </div>
      <div className="flex shrink-0 gap-1">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Move up"
          disabled={busy || isFirst}
          onClick={() => move.mutate("up")}
        >
          <ArrowUp />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Move down"
          disabled={busy || isLast}
          onClick={() => move.mutate("down")}
        >
          <ArrowDown />
        </Button>
        {/* Reordering stays one tap; the rest are named, in a menu. */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Reminder actions" disabled={busy}>
              <MoreVertical />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => setDraft(reminder.text)}>
              <Pencil className="size-4" />
              Edit
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => update.mutate({ active: !reminder.active })}>
              {reminder.active ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              {reminder.active ? "Hide from Home" : "Show on Home"}
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onClick={onDelete}>
              <Trash2 className="size-4" />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  );
}

/** Admin-only: the friendly reminders that rotate on Home. */
export default function RemindersPage() {
  const queryClient = useQueryClient();
  const [deleting, setDeleting] = useState<Reminder | null>(null);
  const {
    data: reminders,
    isLoading,
    isError,
  } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const { data } = await api.get<{ reminders: Reminder[] }>("/api/reminders", {
        params: { includeInactive: "true" },
      });
      return data.reminders;
    },
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.delete(`/api/reminders/${id}`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["reminders"] });
      setDeleting(null);
    },
  });

  return (
    <AppLayout width="3xl">
      <h1 className="mb-2 text-3xl font-bold">Shift reminders</h1>
      <p className="mb-6 text-muted-foreground">
        Home shows one of these at a time, showing the next one each time someone opens Home. Hide a
        reminder to take it out of the rotation without losing it.
      </p>
      <div className="space-y-4">
        <AddReminderForm />
        {isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : isError ? (
          <ErrorAlert message="Couldn't load reminders" />
        ) : reminders && reminders.length > 0 ? (
          <Card className="px-4 py-1">
            <ul className="divide-y">
              {reminders.map((reminder, i) => (
                <ReminderRow
                  key={reminder.id}
                  reminder={reminder}
                  isFirst={i === 0}
                  isLast={i === reminders.length - 1}
                  onDelete={() => setDeleting(reminder)}
                />
              ))}
            </ul>
          </Card>
        ) : (
          <EmptyState title="No reminders yet" illustration="box">
            <p className="text-sm text-muted-foreground">
              Add a tip above and it will show on everyone&rsquo;s Home page.
            </p>
          </EmptyState>
        )}
      </div>
      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeleting(null);
            remove.reset();
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete reminder</AlertDialogTitle>
            <AlertDialogDescription>
              Delete “{deleting?.text}”? To take it off Home but keep it, hide it instead.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {remove.isError && <ErrorAlert message="Failed to delete reminder" />}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                if (deleting) remove.mutate(deleting.id);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppLayout>
  );
}
