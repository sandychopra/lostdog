import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { returnToPartnerSchema, type ReturnToPartnerInput } from "shared/schemas/catStatus.ts";
import { api } from "../lib/api";
import { usePartnerName } from "../lib/location";
import { Button } from "./ui/button";
import { Label } from "./ui/label";
import { Textarea } from "./ui/textarea";
import ErrorAlert from "./ErrorAlert";
import { kennelMatesLabel, type Cat } from "./CatsTable";
import { postedFrom, type PostedNotice } from "./NotificationPostedDialog";

interface ReturnToPartnerFormProps {
  cat: Cat;
  /** Gets what the return posted, for NotificationPostedDialog. */
  onSuccess: (notice: PostedNotice) => void;
}

export default function ReturnToPartnerForm({ cat, onSuccess }: ReturnToPartnerFormProps) {
  const partnerName = usePartnerName();
  const queryClient = useQueryClient();
  const mates = cat.kennelMatesId !== null ? kennelMatesLabel(cat) : "";
  const kennel = cat.kennelMates?.kennel ? `kennel ${cat.kennelMates.kennel.number}` : "the kennel";

  const form = useForm({
    resolver: zodResolver(returnToPartnerSchema),
    defaultValues: { reason: "" },
  });

  const mutation = useMutation({
    mutationFn: async (payload: ReturnToPartnerInput) => {
      const { data } = await api.patch(`/api/cats/${cat.id}/returned-to-partner`, payload);
      return postedFrom(data);
    },
    onSuccess: (posted) => {
      queryClient.invalidateQueries({ queryKey: ["cats"] });
      queryClient.invalidateQueries({ queryKey: ["kennels"] });
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      mutation.reset();
      onSuccess({
        headline: `${cat.name} was returned to ${partnerName}`,
        catId: cat.id,
        catName: cat.name,
        posted,
      });
    },
  });

  return (
    <form
      onSubmit={form.handleSubmit((data) => mutation.mutate(data))}
      className="flex h-full min-h-0 flex-col"
    >
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto">
        <p className="text-sm text-muted-foreground">
          {cat.name} will be removed from the active roster.{" "}
          {mates
            ? `This also removes ${cat.name} from ${kennel}'s kennel mates; ${mates} will stay in ${kennel}${cat.kennelMates!.cats.length <= 2 ? " on their own" : ""}.`
            : "Its kennel will be marked as needing reset."}{" "}
          This reason is only visible to Admins.
        </p>
        <div className="space-y-2">
          <Label htmlFor="reason">Reason (optional)</Label>
          <Textarea id="reason" placeholder="e.g. for observation" {...form.register("reason")} />
        </div>
      </div>
      <div className="shrink-0 space-y-4 pt-4">
        {mutation.error && (
          <ErrorAlert error={mutation.error} fallback={`Failed to return cat to ${partnerName}`} />
        )}
        <div className="flex justify-end">
          <Button type="submit" variant="destructive" disabled={mutation.isPending}>
            {mutation.isPending ? "Saving..." : `Return to ${partnerName}`}
          </Button>
        </div>
      </div>
    </form>
  );
}
