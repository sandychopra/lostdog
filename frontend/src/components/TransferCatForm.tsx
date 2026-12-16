import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useActiveLocation } from "../lib/location";
import ErrorAlert from "./ErrorAlert";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Label } from "./ui/label";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";
import { Textarea } from "./ui/textarea";
import { postedFrom, type PostedNotice } from "./NotificationPostedDialog";

export interface TransferTarget {
  id: number;
  name: string;
  kennels: { id: number; number: number; state: string; occupants: string[] }[];
}

export const TRANSFER_TARGETS_KEY = ["cats", "transfer-targets"];

/** The organization's other locations an Admin here may move a cat to (none for most people). */
export function useTransferTargets(enabled: boolean) {
  return useQuery({
    queryKey: TRANSFER_TARGETS_KEY,
    queryFn: async () =>
      (await api.get<{ locations: TransferTarget[] }>("/api/cats/transfer-targets")).data.locations,
    enabled,
  });
}

/**
 * Moves an Available cat to another of the organization's locations, into one
 * of its kennels (with whoever is there, as kennel mates, if the Admin says
 * so). The cat stays the same record; its history stays where it happened.
 */
export default function TransferCatForm({
  cat,
  onSuccess,
}: {
  cat: { id: number; name: string };
  /** Gets what the move posted, for NotificationPostedDialog. */
  onSuccess: (notice: PostedNotice) => void;
}) {
  const here = useActiveLocation();
  const queryClient = useQueryClient();
  const { data: targets } = useTransferTargets(true);
  const [locationId, setLocationId] = useState("");
  const [kennelId, setKennelId] = useState("");
  const [shareKennel, setShareKennel] = useState(false);
  const [bonded, setBonded] = useState(false);
  const [note, setNote] = useState("");

  const target = targets?.find((t) => t.id === Number(locationId));
  const kennel = target?.kennels.find((k) => k.id === Number(kennelId));
  const occupied = (kennel?.occupants.length ?? 0) > 0;

  const transfer = useMutation({
    mutationFn: async () => {
      const { data } = await api.patch(`/api/cats/${cat.id}/transfer`, {
        toLocationId: Number(locationId),
        kennelId: Number(kennelId),
        ...(occupied && { shareKennel, bonded: bonded && kennel?.occupants.length === 1 }),
        ...(note.trim() && { note }),
      });
      return postedFrom(data);
    },
    onSuccess: (posted) => {
      queryClient.invalidateQueries({ queryKey: ["cats"] });
      queryClient.invalidateQueries({ queryKey: ["kennels"] });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      onSuccess({
        headline: `${cat.name} moved to ${target?.name ?? "another location"}`,
        catId: cat.id,
        catName: cat.name,
        posted,
      });
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    transfer.mutate();
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {cat.name} leaves {here?.name ?? "this location"}: their kennel there will need a reset, and
        the new location gets an &ldquo;Arrived from another location&rdquo; card. Their reports,
        photos and history come along.
      </p>
      {transfer.isError && (
        <ErrorAlert error={transfer.error} fallback={`Couldn't move ${cat.name}`} />
      )}
      <div className="space-y-2">
        <Label htmlFor="transferLocation">Move to</Label>
        <NativeSelect
          id="transferLocation"
          value={locationId}
          onChange={(e) => {
            setLocationId(e.target.value);
            setKennelId("");
          }}
        >
          <NativeSelectOption value="">Pick a location</NativeSelectOption>
          {targets?.map((t) => (
            <NativeSelectOption key={t.id} value={String(t.id)}>
              {t.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>
      {target && (
        <div className="space-y-2">
          <Label htmlFor="transferKennel">Kennel there</Label>
          <NativeSelect
            id="transferKennel"
            value={kennelId}
            onChange={(e) => {
              setKennelId(e.target.value);
              setShareKennel(false);
              setBonded(false);
            }}
          >
            <NativeSelectOption value="">Pick a kennel</NativeSelectOption>
            {target.kennels.map((k) => (
              <NativeSelectOption key={k.id} value={String(k.id)}>
                {`Kennel ${k.number}${k.occupants.length > 0 ? ` · ${k.occupants.join(", ")}` : " · empty"}`}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      )}
      {occupied && (
        <div className="space-y-2 rounded-md border p-3">
          <div className="flex items-center gap-2">
            <Checkbox
              id="transferShare"
              checked={shareKennel}
              onCheckedChange={(c) => setShareKennel(c === true)}
            />
            <Label htmlFor="transferShare" className="font-normal">
              Share it with {kennel!.occupants.join(", ")} as kennel mates
            </Label>
          </div>
          {shareKennel && kennel!.occupants.length === 1 && (
            <div className="flex items-center gap-2">
              <Checkbox
                id="transferBonded"
                checked={bonded}
                onCheckedChange={(c) => setBonded(c === true)}
              />
              <Label htmlFor="transferBonded" className="font-normal">
                Bonded pair
              </Label>
            </div>
          )}
        </div>
      )}
      <div className="space-y-2">
        <Label htmlFor="transferNote">Note (optional)</Label>
        <Textarea
          id="transferNote"
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Why it's moving"
        />
      </div>
      <Button
        type="submit"
        className="w-full"
        disabled={!kennel || (occupied && !shareKennel) || transfer.isPending}
      >
        {transfer.isPending ? "Moving..." : `Move ${cat.name}`}
      </Button>
    </form>
  );
}
