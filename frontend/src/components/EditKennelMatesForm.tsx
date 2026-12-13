import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { UserMinus } from "lucide-react";
import { api } from "../lib/api";
import { Button } from "./ui/button";
import { Label } from "./ui/label";
import { Checkbox } from "./ui/checkbox";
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
import { removeFromKennelMatesText, type Cat } from "./CatsTable";
import { KennelMateLabel, KennelMatesHelp, byKennelThenName } from "./KennelMatesParts";

interface EditKennelMatesFormProps {
  kennelMatesId: number;
}

export default function EditKennelMatesForm({ kennelMatesId }: EditKennelMatesFormProps) {
  const queryClient = useQueryClient();
  const [selectedToAdd, setSelectedToAdd] = useState<number[]>([]);
  const [removing, setRemoving] = useState<Cat | null>(null);

  const { data: cats } = useQuery({
    queryKey: ["cats"],
    queryFn: async () => {
      const { data } = await api.get<{ cats: Cat[] }>("/api/cats");
      return data.cats;
    },
  });

  const members = (cats ?? []).filter((c) => c.kennelMatesId === kennelMatesId);
  const eligibleToAdd = (cats ?? []).filter((c) => c.kennelMatesId === null).sort(byKennelThenName);
  const bonded = members[0]?.kennelMates?.bonded ?? false;

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["cats"] });
    queryClient.invalidateQueries({ queryKey: ["kennels"] });
  };

  const addMutation = useMutation({
    mutationFn: async (targetIds: number[]) => {
      await Promise.all(
        targetIds.map((catId) => api.post(`/api/kennel-mates/${kennelMatesId}/cats`, { catId })),
      );
    },
    onSuccess: () => {
      setSelectedToAdd([]);
      invalidate();
    },
  });

  const removeMutation = useMutation({
    mutationFn: (catId: number) => api.delete(`/api/kennel-mates/${kennelMatesId}/cats/${catId}`),
    onSuccess: () => {
      setRemoving(null);
      invalidate();
    },
  });

  const bondedMutation = useMutation({
    mutationFn: (value: boolean) =>
      api.put(`/api/kennel-mates/${kennelMatesId}`, { bonded: value }),
    onSuccess: () => invalidate(),
  });

  // Removing one of a pair dissolves the group, leaving nobody to list here.
  if (cats && members.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        These cats are no longer kennel mates. Close this and pick a kennel for any cat that needs
        one.
      </p>
    );
  }
  if (members.length === 0) return null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto">
        <KennelMatesHelp />
        <div className="space-y-2">
          <Label>Kennel mates now</Label>
          <ul className="space-y-1">
            {members.map((member) => (
              <li key={member.id} className="flex items-center justify-between">
                <KennelMateLabel cat={member} />
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={removeMutation.isPending}
                  onClick={() => setRemoving(member)}
                  aria-label={`Remove ${member.name} from kennel mates`}
                >
                  <UserMinus className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
        </div>
        <div className="space-y-2">
          <Label>Add cats</Label>
          <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border border-input p-2">
            {eligibleToAdd.length === 0 && (
              <p className="text-sm text-muted-foreground">No ungrouped cats available.</p>
            )}
            {eligibleToAdd.map((candidate) => (
              <label key={candidate.id} className="flex items-center gap-2 py-0.5">
                <Checkbox
                  checked={selectedToAdd.includes(candidate.id)}
                  onCheckedChange={() =>
                    setSelectedToAdd((prev) =>
                      prev.includes(candidate.id)
                        ? prev.filter((id) => id !== candidate.id)
                        : [...prev, candidate.id],
                    )
                  }
                />
                <KennelMateLabel cat={candidate} />
              </label>
            ))}
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              variant="secondary"
              disabled={selectedToAdd.length === 0 || addMutation.isPending}
              onClick={() => addMutation.mutate(selectedToAdd)}
            >
              {addMutation.isPending ? "Adding..." : "Add Selected"}
            </Button>
          </div>
        </div>
        {addMutation.isError && (
          <ErrorAlert error={addMutation.error} fallback="Failed to add kennel mates" />
        )}
        <div className="flex items-center gap-2">
          <Checkbox
            id="bonded"
            checked={bonded}
            disabled={members.length !== 2 || bondedMutation.isPending}
            onCheckedChange={(checked) => bondedMutation.mutate(checked === true)}
          />
          <Label htmlFor="bonded">Bonded pair — only for exactly 2 kennel mates</Label>
        </div>
        {bondedMutation.isError && (
          <ErrorAlert error={bondedMutation.error} fallback="Failed to update bonded flag" />
        )}
        <p className="text-xs text-muted-foreground">Changes save as you make them.</p>
      </div>
      <AlertDialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRemoving(null);
            removeMutation.reset();
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove from Kennel Mates</AlertDialogTitle>
            <AlertDialogDescription>
              {removing && removeFromKennelMatesText(removing)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {removeMutation.isError && (
            <ErrorAlert
              error={removeMutation.error}
              fallback="Failed to remove cat from kennel mates"
            />
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                // Keep the dialog open until the removal succeeds (or shows its error).
                e.preventDefault();
                if (removing) removeMutation.mutate(removing.id);
              }}
            >
              Confirm
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
