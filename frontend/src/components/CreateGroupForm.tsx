import { useEffect } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createGroupSchema, type CreateGroupInput } from "shared/schemas/groups.ts";
import { api } from "../lib/api";
import { Button } from "./ui/button";
import { Label } from "./ui/label";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";
import { Checkbox } from "./ui/checkbox";
import ErrorAlert from "./ErrorAlert";
import ErrorMessage from "./ErrorMessage";
import type { Cat } from "./CatsTable";
import { KennelMateLabel, KennelMatesHelp, byKennelThenName } from "./KennelMatesParts";
import type { Kennel } from "./KennelsTable";

interface CreateGroupFormProps {
  /** Cats to start with ticked, e.g. the cat whose "Add Kennel Mates…" opened this. */
  initialCatIds?: number[];
  onSuccess: () => void;
}

export default function CreateGroupForm({ initialCatIds, onSuccess }: CreateGroupFormProps) {
  const queryClient = useQueryClient();

  const { data: cats } = useQuery({
    queryKey: ["cats"],
    queryFn: async () => {
      const { data } = await api.get<{ cats: Cat[] }>("/api/cats");
      return data.cats;
    },
  });

  const { data: kennels } = useQuery({
    queryKey: ["kennels"],
    queryFn: async () => {
      const { data } = await api.get<{ kennels: Kennel[] }>("/api/kennels");
      return data.kennels;
    },
  });

  const eligibleCats = (cats ?? []).filter((c) => c.groupId === null).sort(byKennelThenName);

  const form = useForm({
    resolver: zodResolver(createGroupSchema),
    defaultValues: { catIds: initialCatIds ?? [], kennelId: undefined, bonded: false },
  });

  const catIds = useWatch({ control: form.control, name: "catIds" }) ?? [];

  function toggleCat(id: number) {
    const next = catIds.includes(id) ? catIds.filter((x) => x !== id) : [...catIds, id];
    form.setValue("catIds", next, { shouldValidate: true });
    if (next.length !== 2) {
      form.setValue("bonded", false);
    }
    suggestKennel(next);
  }

  // If every picked cat that has a kennel is in the same one, suggest it.
  function suggestKennel(ids: readonly unknown[]) {
    const kennels = new Set(
      eligibleCats
        .filter((c) => ids.includes(c.id))
        .map((c) => c.kennelId)
        .filter((id): id is number => id !== null),
    );
    if (kennels.size === 1 && !form.getValues("kennelId")) {
      form.setValue("kennelId", [...kennels][0]!);
    }
  }

  // Opened from a cat's menu: once the roster loads, start in that cat's kennel.
  const catsLoaded = cats !== undefined;
  useEffect(() => {
    if (catsLoaded && initialCatIds) suggestKennel(initialCatIds);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on first load
  }, [catsLoaded]);

  const selectedCurrentKennelIds = eligibleCats
    .filter((c) => catIds.includes(c.id))
    .map((c) => c.kennelId)
    .filter((id): id is number => id !== null);

  const availableKennels = (kennels ?? []).filter(
    (k) =>
      (k.cats.length === 0 && k.groups.length === 0) || selectedCurrentKennelIds.includes(k.id),
  );

  const mutation = useMutation({
    mutationFn: async (payload: CreateGroupInput) => {
      const { data } = await api.post("/api/groups", payload);
      return data.group;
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
      onSubmit={form.handleSubmit((data) => mutation.mutate(data))}
      className="flex h-full min-h-0 flex-col"
    >
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto">
        <KennelMatesHelp />
        <div className="space-y-2">
          <Label>Cats (select 2 or more)</Label>
          <div className="max-h-48 space-y-1 overflow-y-auto rounded-md border border-input p-2">
            {eligibleCats.length === 0 && (
              <p className="text-sm text-muted-foreground">No ungrouped cats available.</p>
            )}
            {eligibleCats.map((cat) => (
              <label key={cat.id} className="flex items-center gap-2 py-0.5">
                <Checkbox
                  checked={catIds.includes(cat.id)}
                  onCheckedChange={() => toggleCat(cat.id)}
                />
                <KennelMateLabel cat={cat} />
              </label>
            ))}
          </div>
          <ErrorMessage message={form.formState.errors.catIds?.message} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="kennelId">Shared kennel</Label>
          <NativeSelect
            id="kennelId"
            aria-invalid={!!form.formState.errors.kennelId}
            {...form.register("kennelId")}
          >
            <NativeSelectOption value="">Select a kennel</NativeSelectOption>
            {availableKennels.map((k) => (
              <NativeSelectOption key={k.id} value={k.id}>
                {k.number}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <ErrorMessage message={form.formState.errors.kennelId?.message} />
        </div>
        <div className="flex items-center gap-2">
          <Controller
            control={form.control}
            name="bonded"
            render={({ field }) => (
              <Checkbox
                id="bonded"
                ref={field.ref}
                checked={field.value === true}
                onCheckedChange={(checked) => field.onChange(checked === true)}
                onBlur={field.onBlur}
                disabled={catIds.length !== 2}
              />
            )}
          />
          <Label htmlFor="bonded">Bonded pair — only for exactly 2 kennel mates</Label>
        </div>
        <ErrorMessage message={form.formState.errors.bonded?.message} />
      </div>
      <div className="shrink-0 space-y-4 pt-4">
        {mutation.error && (
          <ErrorAlert error={mutation.error} fallback="Failed to add kennel mates" />
        )}
        <div className="flex justify-end">
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? "Saving..." : "Save Kennel Mates"}
          </Button>
        </div>
      </div>
    </form>
  );
}
