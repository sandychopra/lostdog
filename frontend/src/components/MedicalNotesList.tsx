import { useEffect, useRef, useState } from "react";
import { Controller, useFieldArray, useWatch } from "react-hook-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { MoreVertical, Pencil, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Label } from "./ui/label";
import { Textarea } from "./ui/textarea";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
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
import ErrorMessage from "./ErrorMessage";
import CollarDot from "./CollarDot";
import KennelTile from "./KennelTile";
import FormSection from "./FormSection";
import ErrorAlert from "./ErrorAlert";
import { alreadyReportedLabel, type RaisedConcern } from "./MedicalConcernDialog";
import type { Cat } from "./CatsTable";
import type { ShiftReportFormApi } from "../lib/shiftReportForm";
import { cn } from "../lib/utils";

interface MedicalNotesListProps {
  form: ShiftReportFormApi;
  /** Every cat, for showing a name already on a note. */
  cats: Cat[];
  /** The cats a note can be written about (in care). */
  pickableCats: Cat[];
  /** Called when an editor closes — a natural moment to autosave. */
  onEditDone: () => void;
}

function kennelNumberOf(cat: Cat | undefined): number | undefined {
  return cat?.kennel?.number ?? cat?.kennelMates?.kennel?.number;
}

function MedicalNoteCard({
  form,
  index,
  cats,
  pickableCats,
  takenCatIds,
  isNew,
  editing,
  onOpenEditor,
  onCloseEditor,
  onRemove,
}: {
  form: ShiftReportFormApi;
  index: number;
  cats: Cat[];
  pickableCats: Cat[];
  takenCatIds: Set<number>;
  isNew: boolean;
  editing: boolean;
  onOpenEditor: () => void;
  onCloseEditor: (discardIfNoCat: boolean) => void;
  onRemove: () => void;
}) {
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const queryClient = useQueryClient();
  const base = `medicalNotes.${index}` as const;
  const urgent = useWatch({ control: form.control, name: `${base}.urgent` as const }) === true;
  const concernId = useWatch({
    control: form.control,
    name: `${base}.concernNotificationId` as const,
  });
  // An urgent note raises an urgent medical or behavior concern as soon as its
  // editor closes (not on submit), so staff hear about it during the shift. Its
  // id is kept on the note so reopening and closing the note doesn't raise
  // another. If the cat was already reported (from Home, or another report),
  // the server returns that open concern instead and the note links to it.
  const [alreadyReported, setAlreadyReported] = useState<string | null>(null);
  const raiseConcern = useMutation({
    mutationFn: async (body: { catId: number; message: string }) => {
      const { data } = await api.post<RaisedConcern>("/api/notifications/medical-concerns", body);
      return data;
    },
    onSuccess: ({ notification, alreadyReported: already }) => {
      setAlreadyReported(already ? alreadyReportedLabel(notification) : null);
      form.setValue(`${base}.concernNotificationId` as const, notification.id, {
        shouldDirty: true,
      });
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      onCloseEditor(false);
    },
  });
  const rawCatId = useWatch({ control: form.control, name: `${base}.catId` as const });
  const note = useWatch({ control: form.control, name: `${base}.note` as const }) ?? "";
  // Native <select> values are strings until parsed.
  const catId = Number(rawCatId) || undefined;
  const cat = cats.find((c) => c.id === catId);
  const errors = form.formState.errors.medicalNotes?.[index];
  const error = errors?.catId?.message ?? errors?.note?.message ?? errors?.message;
  const title = cat?.name ?? "New medical note";

  // This note's own cat stays listed even if it's no longer pickable.
  const options = [
    ...pickableCats.filter((c) => c.id === catId || !takenCatIds.has(c.id)),
    ...(cat && !pickableCats.some((c) => c.id === cat.id) ? [cat] : []),
  ].sort((a, b) => a.name.localeCompare(b.name));

  function handleDone() {
    let ok = true;
    if (!catId) {
      form.setError(`${base}.catId` as const, { message: "Pick a cat" });
      ok = false;
    }
    if (!note.trim()) {
      form.setError(`${base}.note` as const, { message: "Write the note" });
      ok = false;
    }
    if (!ok) return;
    form.clearErrors(base);
    if (urgent && !concernId && catId) {
      raiseConcern.mutate({ catId, message: note.trim() });
      return;
    }
    onCloseEditor(false);
  }

  return (
    <div
      data-testid="medical-note-card"
      className={cn(
        "flex gap-3 rounded-md border bg-white p-3",
        error ? "border-destructive" : "border-input",
      )}
    >
      <KennelTile number={kennelNumberOf(cat)} />
      <button type="button" className="min-w-0 flex-1 space-y-1 text-left" onClick={onOpenEditor}>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold">{title}</span>
          {cat && <CollarDot color={cat.collarColor} />}
          {urgent && <Badge variant="destructive">Urgent</Badge>}
        </div>
        {note.trim() && <p className="line-clamp-2 text-sm text-muted-foreground">{note.trim()}</p>}
        {concernId ? (
          <p className="text-xs font-medium text-brand">
            {alreadyReported ? `${alreadyReported} — staff alerted` : "Staff alerted"}
          </p>
        ) : (
          urgent && (
            <p className="text-xs font-medium text-destructive">
              Alert not sent yet — open the note and click Done
            </p>
          )
        )}
        <ErrorMessage message={error} />
      </button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="shrink-0"
            aria-label={`Actions for medical note ${title}`}
          >
            <MoreVertical className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={onOpenEditor}>
            <Pencil className="h-4 w-4" />
            Edit
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => setConfirmingRemove(true)}>
            <Trash2 className="h-4 w-4" />
            Remove
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog
        open={editing}
        onOpenChange={(open) => {
          if (open) onOpenEditor();
          else {
            raiseConcern.reset();
            onCloseEditor(isNew);
          }
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="pr-6">
              {isNew ? "New medical note" : "Edit medical note"}
            </DialogTitle>
          </DialogHeader>
          <div className="-mx-6 min-h-0 flex-1 space-y-3 overflow-y-auto px-6 pb-1">
            <div className="space-y-2">
              <Label htmlFor={`${base}.catId`}>Cat</Label>
              <NativeSelect
                id={`${base}.catId`}
                aria-invalid={errors?.catId ? true : undefined}
                {...form.register(`${base}.catId` as const, {
                  onChange: () => form.clearErrors(`${base}.catId` as const),
                })}
              >
                <NativeSelectOption value="">Select a cat…</NativeSelectOption>
                {options.map((c) => (
                  <NativeSelectOption key={c.id} value={String(c.id)}>
                    {c.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <ErrorMessage message={errors?.catId?.message} />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${base}.note`}>Note</Label>
              <Textarea
                id={`${base}.note`}
                className="min-h-24"
                aria-invalid={errors?.note ? true : undefined}
                {...form.register(`${base}.note` as const, {
                  onChange: () => form.clearErrors(`${base}.note` as const),
                })}
              />
              <ErrorMessage message={errors?.note?.message} />
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Controller
                  control={form.control}
                  name={`${base}.urgent` as const}
                  render={({ field }) => (
                    <Checkbox
                      id={`${base}.urgent`}
                      checked={field.value === true}
                      onCheckedChange={(c) => field.onChange(c === true)}
                    />
                  )}
                />
                <Label htmlFor={`${base}.urgent`}>Urgent — alert staff now</Label>
              </div>
              <p className="text-xs text-muted-foreground">
                {concernId
                  ? "Staff were alerted. An Admin closes the urgent medical or behavior concern on Notifications."
                  : "Alerts staff once when you click Done. If this cat was already reported, it links to that report instead."}
              </p>
            </div>
            {raiseConcern.isError && (
              <ErrorAlert message="Couldn't send the alert. Please try again." />
            )}
          </div>
          <div className="mt-4 flex shrink-0 justify-end">
            <Button type="button" onClick={handleDone} disabled={raiseConcern.isPending}>
              {raiseConcern.isPending ? "Sending…" : "Done"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmingRemove} onOpenChange={setConfirmingRemove}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this medical note?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the medical note{cat ? ` for ${cat.name}` : ""} from this report.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={onRemove}>Remove</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/**
 * The report's medical notes: one note per cat, about any cat in care —
 * whether or not it has a Food card on this report. Starts empty.
 */
export default function MedicalNotesList({
  form,
  cats,
  pickableCats,
  onEditDone,
}: MedicalNotesListProps) {
  const fieldArray = useFieldArray({ control: form.control, name: "medicalNotes" });
  const values = useWatch({ control: form.control, name: "medicalNotes" }) ?? [];
  const takenCatIds = new Set(values.map((v) => Number(v.catId)).filter(Boolean));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [newIds, setNewIds] = useState<Set<string>>(new Set());
  const openNewRef = useRef(false);

  // append() doesn't hand back the new field's id; open its editor once it renders.
  const lastId = fieldArray.fields.at(-1)?.id;
  useEffect(() => {
    if (!openNewRef.current || !lastId) return;
    openNewRef.current = false;
    setEditingId(lastId);
    setNewIds((prev) => new Set(prev).add(lastId));
  }, [lastId]);

  function closeEditor(id: string, index: number, discardIfNoCat: boolean) {
    const catId = Number(form.getValues(`medicalNotes.${index}.catId` as const));
    setEditingId(null);
    setNewIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    // A new note closed before a cat was picked is discarded.
    if (discardIfNoCat && !catId) {
      fieldArray.remove(index);
      return;
    }
    onEditDone();
  }

  const allNoted = pickableCats.every((c) => takenCatIds.has(c.id));

  return (
    <FormSection
      title="Medical Notes"
      count={fieldArray.fields.length}
      anchorId="section-medical-notes"
      optional
      headerExtra={
        <Button
          type="button"
          variant="secondary"
          disabled={allNoted}
          onClick={() => {
            openNewRef.current = true;
            fieldArray.append({ catId: "" as unknown as number, note: "", urgent: false });
          }}
        >
          Add Medical Note
        </Button>
      }
    >
      {fieldArray.fields.map((field, index) => (
        <MedicalNoteCard
          key={field.id}
          form={form}
          index={index}
          cats={cats}
          pickableCats={pickableCats}
          takenCatIds={takenCatIds}
          isNew={newIds.has(field.id)}
          editing={editingId === field.id}
          onOpenEditor={() => setEditingId(field.id)}
          onCloseEditor={(discard) => closeEditor(field.id, index, discard)}
          onRemove={() => {
            fieldArray.remove(index);
            onEditDone();
          }}
        />
      ))}
    </FormSection>
  );
}
