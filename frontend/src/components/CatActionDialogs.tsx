import { useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { usePartnerName } from "../lib/location";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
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
import ErrorAlert from "./ErrorAlert";
import CatForm from "./CatForm";
import EditKennelMatesForm from "./EditKennelMatesForm";
import SiblingsForm from "./SiblingsForm";
import CatStatusForm from "./CatStatusForm";
import ReturnToPartnerForm from "./ReturnToPartnerForm";
import ReadmitCatForm from "./ReadmitCatForm";
import TransferCatForm from "./TransferCatForm";
import { removeFromKennelMatesText, type Cat, type CatActionHandlers } from "./CatsTable";

type DialogState =
  | { mode: "create" }
  | { mode: "edit"; cat: Cat }
  | { mode: "edit-kennel-mates"; cat: Cat }
  | { mode: "siblings"; cat: Cat }
  | { mode: "status"; cat: Cat }
  | { mode: "returned-to-partner"; cat: Cat }
  | { mode: "readmit"; cat: Cat }
  | { mode: "transfer"; cat: Cat }
  | null;

/**
 * Everything a cat's ⋮ menu opens (edit, kennel mates, siblings, status,
 * return, bring back, move, remove, delete), shared by the Cats list and a
 * cat's own page. Render `dialogs` once and pass `handlers` to the menu.
 */
export function useCatActionDialogs({ onDeleted }: { onDeleted?: () => void } = {}): {
  handlers: CatActionHandlers;
  openCreate: () => void;
  dialogs: ReactNode;
} {
  const partnerName = usePartnerName();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<DialogState>(null);
  const [deletingCat, setDeletingCat] = useState<Cat | null>(null);
  const [removingFromKennelMates, setRemovingFromKennelMates] = useState<Cat | null>(null);
  const close = () => setDialog(null);

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/api/cats/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cats"] });
      queryClient.invalidateQueries({ queryKey: ["kennels"] });
      setDeletingCat(null);
      onDeleted?.();
    },
  });

  const removeFromKennelMatesMutation = useMutation({
    mutationFn: (cat: Cat) => api.delete(`/api/kennel-mates/${cat.kennelMatesId}/cats/${cat.id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cats"] });
      queryClient.invalidateQueries({ queryKey: ["kennels"] });
      setRemovingFromKennelMates(null);
    },
  });

  const handlers: CatActionHandlers = {
    onEdit: (cat) => setDialog({ mode: "edit", cat }),
    onDelete: (cat) => setDeletingCat(cat),
    onRemoveFromKennelMates: (cat) => setRemovingFromKennelMates(cat),
    onEditKennelMates: (cat) => setDialog({ mode: "edit-kennel-mates", cat }),
    onManageSiblings: (cat) => setDialog({ mode: "siblings", cat }),
    onChangeStatus: (cat) => setDialog({ mode: "status", cat }),
    onReturnToPartner: (cat) => setDialog({ mode: "returned-to-partner", cat }),
    onReadmit: (cat) => setDialog({ mode: "readmit", cat }),
    onTransfer: (cat) => setDialog({ mode: "transfer", cat }),
  };

  const title =
    dialog?.mode === "edit"
      ? "Edit Cat"
      : dialog?.mode === "edit-kennel-mates"
        ? `Edit Kennel Mates${dialog.cat.kennelMates?.kennel ? `, Kennel ${dialog.cat.kennelMates.kennel.number}` : ""}`
        : dialog?.mode === "siblings"
          ? `Siblings of ${dialog.cat.name}`
          : dialog?.mode === "status"
            ? `Change ${dialog.cat.name}'s status`
            : dialog?.mode === "returned-to-partner"
              ? `Return ${dialog.cat.name} to ${partnerName}`
              : dialog?.mode === "readmit"
                ? `Bring ${dialog.cat.name} back to PetSmart`
                : dialog?.mode === "transfer"
                  ? `Move ${dialog.cat.name} to another location`
                  : "Create Cat";

  const dialogs = (
    <>
      <Dialog
        open={dialog !== null}
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          {dialog?.mode === "edit-kennel-mates" ? (
            <EditKennelMatesForm kennelMatesId={dialog.cat.kennelMatesId!} />
          ) : dialog?.mode === "siblings" ? (
            <SiblingsForm catId={dialog.cat.id} />
          ) : dialog?.mode === "status" ? (
            <CatStatusForm cat={dialog.cat} onSuccess={close} />
          ) : dialog?.mode === "returned-to-partner" ? (
            <ReturnToPartnerForm cat={dialog.cat} onSuccess={close} />
          ) : dialog?.mode === "readmit" ? (
            <ReadmitCatForm cat={dialog.cat} onSuccess={close} />
          ) : dialog?.mode === "transfer" ? (
            <TransferCatForm cat={dialog.cat} onSuccess={close} />
          ) : (
            <CatForm
              key={dialog?.mode === "edit" ? dialog.cat.id : "create"}
              cat={dialog?.mode === "edit" ? dialog.cat : undefined}
              onSuccess={close}
            />
          )}
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={deletingCat !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeletingCat(null);
            deleteMutation.reset();
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Cat</AlertDialogTitle>
            <AlertDialogDescription>
              Delete {deletingCat?.name} permanently? This is for a cat added by mistake and
              can&apos;t be undone. A cat with shift reports, photos or other history can&apos;t be
              deleted; use Return to {partnerName} to take it off the roster instead.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteMutation.isError && (
            <ErrorAlert error={deleteMutation.error} fallback="Failed to delete cat" />
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => deletingCat && deleteMutation.mutate(deletingCat.id)}>
              Confirm
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={removingFromKennelMates !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRemovingFromKennelMates(null);
            removeFromKennelMatesMutation.reset();
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove from Kennel Mates</AlertDialogTitle>
            <AlertDialogDescription>
              {removingFromKennelMates && removeFromKennelMatesText(removingFromKennelMates)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {removeFromKennelMatesMutation.isError && (
            <ErrorAlert
              error={removeFromKennelMatesMutation.error}
              fallback="Failed to remove cat from kennel mates"
            />
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                removingFromKennelMates &&
                removeFromKennelMatesMutation.mutate(removingFromKennelMates)
              }
            >
              Confirm
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );

  return { handlers, openCreate: () => setDialog({ mode: "create" }), dialogs };
}
