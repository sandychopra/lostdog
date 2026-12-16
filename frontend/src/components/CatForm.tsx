import { useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createCatSchema,
  updateCatSchema,
  updateGroupedCatSchema,
  type CreateCatInput,
  type UpdateCatInput,
} from "shared/schemas/cats.ts";
import { CatSex } from "shared/constants/catSex.ts";
import { CatStatus } from "shared/constants/catStatus.ts";
import { DEWORMER_STATUS_LABELS, DewormerStatus } from "shared/constants/dewormerStatus.ts";
import { CAT_COLOR_PATTERNS } from "shared/constants/catColorPattern.ts";
import { COLLAR_COLORS, matchCollarColor } from "shared/constants/collarColor.ts";
import { KennelState } from "shared/constants/kennelState.ts";
import { api } from "../lib/api";
import { useIsLocationAdmin } from "../lib/location";
import { toDateTimeInputValue } from "../lib/utils";
import { Button, buttonVariants } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";
import { Checkbox } from "./ui/checkbox";
import ErrorAlert from "./ErrorAlert";
import ErrorMessage from "./ErrorMessage";
import CollarDot from "./CollarDot";
import SearchableSelect from "./SearchableSelect";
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
import type { Cat } from "./CatsTable";
import type { Kennel } from "./KennelsTable";

// "No collar" is stored as null, like an unset collar; this picker-only value
// lets the form tell an explicit "No collar" apart from "not picked yet".
const NO_COLLAR = "__none__";

function toDateInputValue(value: string | null | undefined): string {
  return value ? value.slice(0, 10) : "";
}

const listFormat = new Intl.ListFormat("en", { type: "conjunction" });
const joinNames = (cats: readonly { name: string }[]) => listFormat.format(cats.map((c) => c.name));

/** Who is in a kennel now, leaving out the cat being edited. */
export function kennelOccupants(kennel: Kennel, excludeCatId?: number) {
  const kennelMates = kennel.kennelMates[0] ?? null;
  const cats = [
    ...kennel.cats.filter((c) => c.id !== excludeCatId),
    ...kennel.kennelMates.flatMap((g) => g.cats),
  ];
  return { cats, kennelMates };
}

/** A kennel dropdown option: number, who's there, and any state worth flagging. */
export function kennelOptionLabel(kennel: Kennel, currentKennelId?: number | null): string {
  const { cats, kennelMates } = kennelOccupants(kennel);
  const who =
    cats.length === 0 ? "empty" : `${joinNames(cats)}${kennelMates ? " (kennel mates)" : ""}`;
  const state =
    kennel.state === KennelState.NeedsReset
      ? " · needs reset"
      : kennel.state === KennelState.Planned
        ? " · planned"
        : "";
  const current = kennel.id === currentKennelId ? " (current)" : "";
  return `${kennel.number} — ${who}${state}${current}`;
}

interface CatFormProps {
  cat?: Cat;
  onSuccess: () => void;
}

export default function CatForm({ cat, onSuccess }: CatFormProps) {
  const isEdit = !!cat;
  const isAdmin = useIsLocationAdmin();
  const hasKennelMates = !!cat && cat.kennelMatesId !== null;
  const queryClient = useQueryClient();

  // "No collar" and "not picked yet" are both stored as null; this only tracks
  // which one the picker shows. Editing a cat with none shows "No collar".
  const [noCollarChosen, setNoCollarChosen] = useState(() => !!cat && !cat.collarColor);

  const { data: kennels } = useQuery({
    queryKey: ["kennels"],
    queryFn: async () => {
      const { data } = await api.get<{ kennels: Kennel[] }>("/api/kennels");
      return data.kennels;
    },
  });

  // Typed against createCatSchema, whose fields are a superset of the update
  // schemas' (kennelId is optional there), so one form type covers all three.
  const form = useForm({
    resolver: zodResolver(
      (hasKennelMates
        ? updateGroupedCatSchema
        : isEdit
          ? updateCatSchema
          : createCatSchema) as typeof createCatSchema,
    ),
    defaultValues: {
      name: cat?.name ?? "",
      ageYears: cat?.ageYears ?? undefined,
      ageMonths: cat?.ageMonths ?? undefined,
      sex: (cat?.sex ?? "") as CatSex,
      colorPattern: cat?.colorPattern ?? "",
      collarColor: matchCollarColor(cat?.collarColor) ?? cat?.collarColor ?? "",
      microchipNumber: cat?.microchipNumber ?? "",
      // As text, like the select's option values; the schema turns it back into a number.
      kennelId: cat?.kennelId != null ? String(cat.kennelId) : undefined,
      dewormerStatus: cat?.dewormerStatus ?? DewormerStatus.NotNeeded,
      dewormerDueDate: toDateInputValue(cat?.dewormerDueDate),
      needsProbiotic: cat?.needsProbiotic ?? false,
      pickupAt: toDateTimeInputValue(cat?.pickupAt),
    },
  });

  const colorPattern = useWatch({ control: form.control, name: "colorPattern" });
  const dewormerStatus = useWatch({ control: form.control, name: "dewormerStatus" });
  const collarColor = useWatch({ control: form.control, name: "collarColor" });
  const selectedKennelId = Number(useWatch({ control: form.control, name: "kennelId" }) ?? 0);
  const catName = useWatch({ control: form.control, name: "name" });

  // The picked kennel's current occupants, if it isn't this cat's own kennel:
  // saving there makes this cat their kennel mate, after a confirmation.
  const selectedKennel = (kennels ?? []).find((k) => k.id === selectedKennelId);
  const sharing =
    selectedKennel && selectedKennel.id !== cat?.kennelId
      ? kennelOccupants(selectedKennel, cat?.id)
      : null;
  const sharedWith = sharing && sharing.cats.length > 0 ? sharing : null;

  type SubmitData = Parameters<Parameters<typeof form.handleSubmit>[0]>[0];
  const [pendingShare, setPendingShare] = useState<SubmitData | null>(null);
  const [bonded, setBonded] = useState(false);
  // Bonded is pairwise: only offered when this cat joins one individual cat.
  const canBond = !!sharedWith && !sharedWith.kennelMates && sharedWith.cats.length === 1;

  const mutation = useMutation({
    mutationFn: async (payload: CreateCatInput | UpdateCatInput) => {
      if (isEdit) {
        const { data } = await api.put(`/api/cats/${cat.id}`, payload);
        return data.cat;
      }
      const { data } = await api.post("/api/cats", payload);
      return data.cat;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cats"] });
      queryClient.invalidateQueries({ queryKey: ["kennels"] });
      form.reset();
      mutation.reset();
      onSuccess();
    },
  });

  return (
    <form
      onSubmit={form.handleSubmit((data) => {
        if (sharedWith) {
          setBonded(false);
          setPendingShare(data);
        } else mutation.mutate(data);
      })}
      className="flex h-full min-h-0 flex-col"
    >
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto">
        <div className="space-y-2">
          <Label htmlFor="name">Name</Label>
          <Input
            id="name"
            placeholder="Cat's name"
            aria-invalid={!!form.formState.errors.name}
            {...form.register("name")}
          />
          <ErrorMessage message={form.formState.errors.name?.message} />
        </div>
        {!hasKennelMates && (
          <div className="space-y-2">
            <Label htmlFor="kennelId">Kennel</Label>
            <NativeSelect
              // The kennel list arrives after the form opens, when this select
              // has only its placeholder and can't show the cat's kennel.
              // Remounting it once the options exist lets the form set it.
              key={kennels ? "loaded" : "loading"}
              id="kennelId"
              aria-invalid={!!form.formState.errors.kennelId}
              {...form.register("kennelId")}
            >
              <NativeSelectOption value="">Select a kennel</NativeSelectOption>
              {(kennels ?? []).map((k) => (
                <NativeSelectOption key={k.id} value={k.id}>
                  {kennelOptionLabel(k, cat?.kennelId)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            {sharedWith && selectedKennel && (
              <p className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
                {sharedWith.cats.map((c) => (
                  <CollarDot key={c.id} color={c.collarColor ?? null} />
                ))}
                <span>
                  {joinNames(sharedWith.cats)} {sharedWith.cats.length === 1 ? "is" : "are"} already
                  in kennel {selectedKennel.number}. Saving makes this cat their kennel mate.
                </span>
              </p>
            )}
            <ErrorMessage message={form.formState.errors.kennelId?.message} />
          </div>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="ageYears">Age (years)</Label>
            <Input
              id="ageYears"
              type="number"
              placeholder="Optional"
              aria-invalid={!!form.formState.errors.ageYears}
              {...form.register("ageYears")}
            />
            <ErrorMessage message={form.formState.errors.ageYears?.message} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="ageMonths">Age (months)</Label>
            <Input
              id="ageMonths"
              type="number"
              placeholder="Optional, 0–11"
              aria-invalid={!!form.formState.errors.ageMonths}
              {...form.register("ageMonths")}
            />
            <ErrorMessage message={form.formState.errors.ageMonths?.message} />
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="sex">Sex</Label>
          <NativeSelect
            id="sex"
            aria-invalid={!!form.formState.errors.sex}
            {...form.register("sex")}
          >
            <NativeSelectOption value="">Optional</NativeSelectOption>
            <NativeSelectOption value={CatSex.Male}>Male</NativeSelectOption>
            <NativeSelectOption value={CatSex.Female}>Female</NativeSelectOption>
          </NativeSelect>
          <ErrorMessage message={form.formState.errors.sex?.message} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="colorPatternSelect">Color/Pattern</Label>
          <SearchableSelect
            id="colorPatternSelect"
            options={CAT_COLOR_PATTERNS}
            value={colorPattern ?? ""}
            onChange={(value) => form.setValue("colorPattern", value, { shouldValidate: true })}
            placeholder="Optional"
            searchPlaceholder="Search or type a color/pattern…"
            invalid={!!form.formState.errors.colorPattern}
          />
          <ErrorMessage message={form.formState.errors.colorPattern?.message} />
        </div>
        <div className="space-y-2">
          {/* The chosen collar's dot shows inside the picker. */}
          <Label htmlFor="collarColorSelect">Collar Color</Label>
          <SearchableSelect
            id="collarColorSelect"
            options={COLLAR_COLORS}
            value={collarColor ?? ""}
            onChange={(value) => {
              setNoCollarChosen(false);
              form.setValue("collarColor", value, { shouldValidate: true });
            }}
            leadingOptions={[
              { value: NO_COLLAR, label: "No collar", icon: <CollarDot color={null} /> },
            ]}
            selectedLeading={noCollarChosen ? NO_COLLAR : undefined}
            onLeadingSelect={() => {
              setNoCollarChosen(true);
              form.setValue("collarColor", "", { shouldValidate: true });
            }}
            renderIcon={(value) => <CollarDot color={value} />}
            placeholder="Optional"
            searchPlaceholder="Search or type a collar color…"
            invalid={!!form.formState.errors.collarColor}
          />
          <ErrorMessage message={form.formState.errors.collarColor?.message} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="microchipNumber">Microchip Number</Label>
          <Input
            id="microchipNumber"
            placeholder="Optional"
            {...form.register("microchipNumber")}
          />
          <ErrorMessage message={form.formState.errors.microchipNumber?.message} />
        </div>
        {/* After intake, an Admin sets these from the cat's ⋮ menu. */}
        {isEdit ? (
          isAdmin && (
            <p className="text-sm text-muted-foreground">
              Dewormer and probiotic are set from the cat&apos;s ⋮ menu.
            </p>
          )
        ) : (
          <>
            <div className="space-y-2">
              <Label htmlFor="dewormerStatus">Dewormer</Label>
              <NativeSelect id="dewormerStatus" {...form.register("dewormerStatus")}>
                {Object.values(DewormerStatus).map((status) => (
                  <NativeSelectOption key={status} value={status}>
                    {DEWORMER_STATUS_LABELS[status]}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <ErrorMessage message={form.formState.errors.dewormerStatus?.message} />
            </div>
            {dewormerStatus === DewormerStatus.Due && (
              <div className="space-y-2">
                <Label htmlFor="dewormerDueDate">Dewormer Due Date</Label>
                <Input
                  id="dewormerDueDate"
                  type="date"
                  aria-invalid={!!form.formState.errors.dewormerDueDate}
                  {...form.register("dewormerDueDate")}
                />
                <p className="text-xs text-muted-foreground">
                  A reminder appears on the Notifications page on this date.
                </p>
                <ErrorMessage message={form.formState.errors.dewormerDueDate?.message} />
              </div>
            )}
            <div className="flex items-center gap-2">
              <Controller
                control={form.control}
                name="needsProbiotic"
                render={({ field }) => (
                  <Checkbox
                    id="needsProbiotic"
                    ref={field.ref}
                    checked={field.value === true}
                    onCheckedChange={(checked) => field.onChange(checked === true)}
                    onBlur={field.onBlur}
                  />
                )}
              />
              <Label htmlFor="needsProbiotic">Needs Probiotic</Label>
            </div>
          </>
        )}
        {/* Only an Adopted cat has a pickup time. */}
        {cat?.status === CatStatus.Adopted && (
          <div className="space-y-2">
            <Label htmlFor="pickupAt">Pickup Date/Time</Label>
            <Input
              id="pickupAt"
              type="datetime-local"
              aria-invalid={!!form.formState.errors.pickupAt}
              {...form.register("pickupAt")}
            />
            <ErrorMessage message={form.formState.errors.pickupAt?.message} />
          </div>
        )}
      </div>
      <div className="shrink-0 space-y-4 pt-4">
        {mutation.error && (
          <ErrorAlert
            error={mutation.error}
            fallback={`Failed to ${isEdit ? "update" : "create"} cat`}
          />
        )}
        <div className="flex justify-end">
          <Button type="submit" disabled={mutation.isPending}>
            {isEdit
              ? mutation.isPending
                ? "Saving..."
                : "Save Changes"
              : mutation.isPending
                ? "Creating..."
                : "Create Cat"}
          </Button>
        </div>
      </div>
      <AlertDialog
        open={pendingShare !== null}
        onOpenChange={(open) => {
          if (!open) setPendingShare(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Share kennel {selectedKennel?.number}?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3">
                <p>Kennel {selectedKennel?.number} already has:</p>
                <ul className="space-y-1">
                  {sharedWith?.cats.map((c) => (
                    <li key={c.id} className="flex items-center gap-2 font-medium text-foreground">
                      <CollarDot color={c.collarColor ?? null} />
                      {c.name}
                    </li>
                  ))}
                </ul>
                <p>
                  {catName?.trim() || "This cat"} will become{" "}
                  {sharedWith ? joinNames(sharedWith.cats) : ""}&rsquo;s kennel mate. Kennel mates
                  are logged together on shift reports.
                </p>
                {sharedWith?.kennelMates?.bonded && (
                  <p className="font-medium text-foreground">
                    {joinNames(sharedWith.cats)} are a bonded pair. Adding a third cat removes the
                    bonded label.
                  </p>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          {canBond && (
            <div className="flex items-center gap-2">
              <Checkbox
                id="shareBonded"
                checked={bonded}
                onCheckedChange={(checked) => setBonded(checked === true)}
              />
              <Label htmlFor="shareBonded">Bonded pair (must always stay together)</Label>
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className={buttonVariants()}
              onClick={() => {
                if (pendingShare) {
                  mutation.mutate({
                    ...pendingShare,
                    shareKennel: true,
                    bonded: canBond && bonded,
                  });
                }
                setPendingShare(null);
              }}
            >
              Share kennel
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  );
}
