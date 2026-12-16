import { useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { readmitCatSchema, type ReadmitCatInput } from "shared/schemas/cats.ts";
import { CatStatus } from "shared/constants/catStatus.ts";
import { DEWORMER_STATUS_LABELS, DewormerStatus } from "shared/constants/dewormerStatus.ts";
import { api } from "../lib/api";
import { usePartnerName } from "../lib/location";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";
import { Checkbox } from "./ui/checkbox";
import ErrorAlert from "./ErrorAlert";
import ErrorMessage from "./ErrorMessage";
import CollarDot from "./CollarDot";
import { kennelOccupants, kennelOptionLabel } from "./CatForm";
import type { Cat } from "./CatsTable";
import type { Kennel } from "./KennelsTable";
import { postedFrom, type PostedNotice } from "./NotificationPostedDialog";

const listFormat = new Intl.ListFormat("en", { type: "conjunction" });
const joinNames = (cats: readonly { name: string }[]) => listFormat.format(cats.map((c) => c.name));

interface ReadmitCatFormProps {
  /** A cat that has left PetSmart (returned to the partner rescue or picked up). */
  cat: Pick<
    Cat,
    "id" | "name" | "status" | "dewormerStatus" | "dewormerDueDate" | "needsProbiotic"
  >;
  /** Gets what the bring-back posted, for NotificationPostedDialog. */
  onSuccess: (notice: PostedNotice) => void;
}

/**
 * Admin-only: brings a cat that left back onto the roster as the same record,
 * Available, in the chosen kennel, with its dewormer/probiotic status set again.
 */
export default function ReadmitCatForm({ cat, onSuccess }: ReadmitCatFormProps) {
  const queryClient = useQueryClient();
  const partnerName = usePartnerName();
  const leftAs = cat.status === CatStatus.PickedUp ? "picked up" : `returned to ${partnerName}`;

  const { data: kennels } = useQuery({
    queryKey: ["kennels"],
    queryFn: async () => {
      const { data } = await api.get<{ kennels: Kennel[] }>("/api/kennels");
      return data.kennels;
    },
  });

  const form = useForm({
    resolver: zodResolver(readmitCatSchema),
    defaultValues: {
      kennelId: undefined,
      dewormerStatus: cat.dewormerStatus,
      dewormerDueDate: cat.dewormerDueDate ? cat.dewormerDueDate.slice(0, 10) : "",
      needsProbiotic: cat.needsProbiotic,
    },
  });
  const dewormerStatus = useWatch({ control: form.control, name: "dewormerStatus" });
  const selectedKennelId = Number(useWatch({ control: form.control, name: "kennelId" }) ?? 0);

  // Picking an occupied kennel makes this cat its occupants' kennel mate.
  const selectedKennel = (kennels ?? []).find((k) => k.id === selectedKennelId);
  const occupants = selectedKennel ? kennelOccupants(selectedKennel, cat.id) : null;
  const sharedWith = occupants && occupants.cats.length > 0 ? occupants : null;
  // Bonded is pairwise: only offered when this cat joins one individual cat.
  const canBond = !!sharedWith && !sharedWith.kennelMates && sharedWith.cats.length === 1;
  const [bonded, setBonded] = useState(false);

  const mutation = useMutation({
    mutationFn: async (payload: ReadmitCatInput) => {
      const { data } = await api.patch(`/api/cats/${cat.id}/readmit`, payload);
      return postedFrom(data);
    },
    onSuccess: (posted) => {
      queryClient.invalidateQueries({ queryKey: ["cats"] });
      queryClient.invalidateQueries({ queryKey: ["kennels"] });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      queryClient.invalidateQueries({ queryKey: ["activity"] });
      mutation.reset();
      onSuccess({
        headline: `${cat.name} is back at PetSmart`,
        catId: cat.id,
        catName: cat.name,
        posted,
      });
    },
  });

  return (
    <form
      onSubmit={form.handleSubmit((data) =>
        mutation.mutate({
          ...data,
          shareKennel: !!sharedWith,
          bonded: canBond && bonded,
        }),
      )}
      className="flex h-full min-h-0 flex-col"
    >
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto">
        <p className="text-sm text-muted-foreground">
          {cat.name} was {leftAs}. Bringing {cat.name} back puts them on the roster again as
          Available, with their past shift reports and photos kept.
        </p>
        <div className="space-y-2">
          <Label htmlFor="readmitKennelId">Kennel</Label>
          <NativeSelect
            id="readmitKennelId"
            aria-invalid={!!form.formState.errors.kennelId}
            {...form.register("kennelId")}
          >
            <NativeSelectOption value="">Select a kennel</NativeSelectOption>
            {(kennels ?? []).map((k) => (
              <NativeSelectOption key={k.id} value={k.id}>
                {kennelOptionLabel(k)}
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
                in kennel {selectedKennel.number}. {cat.name} will become their kennel mate.
                {sharedWith.kennelMates?.bonded && " Adding a third cat removes the bonded label."}
              </span>
            </p>
          )}
          {canBond && (
            <div className="flex items-center gap-2">
              <Checkbox
                id="readmitBonded"
                checked={bonded}
                onCheckedChange={(checked) => setBonded(checked === true)}
              />
              <Label htmlFor="readmitBonded">Bonded pair (must always stay together)</Label>
            </div>
          )}
          <ErrorMessage message={form.formState.errors.kennelId?.message} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="readmitDewormerStatus">Dewormer</Label>
          <NativeSelect id="readmitDewormerStatus" {...form.register("dewormerStatus")}>
            {Object.values(DewormerStatus).map((status) => (
              <NativeSelectOption key={status} value={status}>
                {DEWORMER_STATUS_LABELS[status]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        {dewormerStatus === DewormerStatus.Due && (
          <div className="space-y-2">
            <Label htmlFor="readmitDewormerDueDate">Dewormer Due Date</Label>
            <Input
              id="readmitDewormerDueDate"
              type="date"
              aria-invalid={!!form.formState.errors.dewormerDueDate}
              {...form.register("dewormerDueDate")}
            />
            <ErrorMessage message={form.formState.errors.dewormerDueDate?.message} />
          </div>
        )}
        <div className="flex items-center gap-2">
          <Controller
            control={form.control}
            name="needsProbiotic"
            render={({ field }) => (
              <Checkbox
                id="readmitNeedsProbiotic"
                ref={field.ref}
                checked={field.value === true}
                onCheckedChange={(checked) => field.onChange(checked === true)}
                onBlur={field.onBlur}
              />
            )}
          />
          <Label htmlFor="readmitNeedsProbiotic">Needs Probiotic</Label>
        </div>
      </div>
      <div className="shrink-0 space-y-4 pt-4">
        {mutation.error && (
          <ErrorAlert error={mutation.error} fallback="Failed to bring the cat back" />
        )}
        <div className="flex justify-end">
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? "Saving..." : "Bring back to PetSmart"}
          </Button>
        </div>
      </div>
    </form>
  );
}
