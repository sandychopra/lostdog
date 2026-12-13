import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import { api } from "../lib/api";
import { CatStatus } from "shared/constants/catStatus.ts";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";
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
import { usePartnerName } from "../lib/location";
import TransferCatForm from "./TransferCatForm";
import CatsTable, {
  CAT_SORT_COLUMNS,
  removeFromKennelMatesText,
  CAT_STATUS_LABELS,
  DEFAULT_CAT_SORT,
  type Cat,
  type CatSort,
  type CatSortColumn,
  type CatStatusFilter,
} from "./CatsTable";
import AppLayout from "./AppLayout";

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

const STATUS_FILTERS: [CatStatusFilter, string][] = [
  ["current", "At PetSmart"],
  [CatStatus.Available, CAT_STATUS_LABELS[CatStatus.Available]],
  [CatStatus.PendingAdoption, CAT_STATUS_LABELS[CatStatus.PendingAdoption]],
  [CatStatus.Adopted, CAT_STATUS_LABELS[CatStatus.Adopted]],
  ["left", "Left PetSmart"],
  ["all", "All"],
];

export default function CatsPage() {
  const partnerName = usePartnerName();
  const [dialog, setDialog] = useState<DialogState>(null);
  const [status, setStatus] = useState<CatStatusFilter>("current");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<CatSort>(DEFAULT_CAT_SORT);
  const [deletingCat, setDeletingCat] = useState<Cat | null>(null);
  const [removingFromKennelMates, setRemovingFromKennelMates] = useState<Cat | null>(null);
  const queryClient = useQueryClient();

  const close = () => setDialog(null);
  const filtersActive = status !== "current" || search.trim() !== "";
  function clearFilters() {
    setStatus("current");
    setSearch("");
  }

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/api/cats/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cats"] });
      queryClient.invalidateQueries({ queryKey: ["kennels"] });
      setDeletingCat(null);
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

  return (
    <AppLayout width="5xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">Cats</h1>
        <div className="flex gap-2">
          <Button onClick={() => setDialog({ mode: "create" })}>
            <Plus className="mr-1 h-4 w-4" />
            New Cat
          </Button>
        </div>
      </div>
      <div className="mb-6 flex flex-wrap items-end gap-3">
        <div className="relative w-full sm:w-64">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label="Search cats"
            placeholder="Search by name"
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex w-full items-end gap-2 sm:ml-auto sm:w-auto">
          <div className="flex-1 space-y-1">
            <Label htmlFor="catSortBy">Sort by</Label>
            <NativeSelect
              id="catSortBy"
              value={sort.column}
              onChange={(e) =>
                setSort((prev) => ({ ...prev, column: e.target.value as CatSortColumn }))
              }
            >
              {CAT_SORT_COLUMNS.map(([column, label]) => (
                <NativeSelectOption key={column} value={column}>
                  {label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <Button
            variant="outline"
            onClick={() =>
              setSort((prev) => ({
                ...prev,
                direction: prev.direction === "asc" ? "desc" : "asc",
              }))
            }
          >
            {sort.direction === "asc" ? "Ascending" : "Descending"}
          </Button>
        </div>
        <ToggleGroup
          type="single"
          variant="outline"
          aria-label="Status"
          className="w-full flex-wrap"
          value={status}
          // Re-clicking the selected chip yields "": go back to All.
          onValueChange={(next) => setStatus(next === "" ? "current" : (next as CatStatusFilter))}
        >
          {STATUS_FILTERS.map(([value, label]) => (
            <ToggleGroupItem
              key={value}
              value={value}
              className="h-9 rounded-full bg-white px-3 text-foreground data-[state=on]:border-navy data-[state=on]:bg-navy data-[state=on]:text-white data-[state=on]:hover:bg-navy data-[state=on]:hover:text-white"
            >
              {label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {filtersActive && (
          <Button variant="ghost" size="sm" onClick={clearFilters}>
            Clear filters
          </Button>
        )}
      </div>
      <CatsTable
        status={status}
        search={search}
        sort={sort}
        onClearFilters={clearFilters}
        onEdit={(cat) => setDialog({ mode: "edit", cat })}
        onDelete={(cat) => setDeletingCat(cat)}
        onRemoveFromKennelMates={(cat) => setRemovingFromKennelMates(cat)}
        onEditKennelMates={(cat) => setDialog({ mode: "edit-kennel-mates", cat })}
        onManageSiblings={(cat) => setDialog({ mode: "siblings", cat })}
        onChangeStatus={(cat) => setDialog({ mode: "status", cat })}
        onReturnToPartner={(cat) => setDialog({ mode: "returned-to-partner", cat })}
        onReadmit={(cat) => setDialog({ mode: "readmit", cat })}
        onTransfer={(cat) => setDialog({ mode: "transfer", cat })}
      />
      <>
        <Dialog
          open={dialog !== null}
          onOpenChange={(open) => {
            if (!open) close();
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {dialog?.mode === "edit"
                  ? "Edit Cat"
                  : dialog?.mode === "edit-kennel-mates"
                    ? `Edit Kennel Mates${dialog.cat.kennelMates?.kennel ? ` · Kennel ${dialog.cat.kennelMates.kennel.number}` : ""}`
                    : dialog?.mode === "siblings"
                      ? `Siblings — ${dialog.cat.name}`
                      : dialog?.mode === "status"
                        ? `Change Status — ${dialog.cat.name}`
                        : dialog?.mode === "returned-to-partner"
                          ? `Return to ${partnerName} — ${dialog.cat.name}`
                          : dialog?.mode === "readmit"
                            ? `Bring Back — ${dialog.cat.name}`
                            : dialog?.mode === "transfer"
                              ? `Move ${dialog.cat.name} to another location`
                              : "Create Cat"}
              </DialogTitle>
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
                can&apos;t be undone. A cat with shift reports, photos or other history can&apos;t
                be deleted; use Return to {partnerName} to take it off the roster instead.
              </AlertDialogDescription>
            </AlertDialogHeader>
            {deleteMutation.isError && (
              <ErrorAlert error={deleteMutation.error} fallback="Failed to delete cat" />
            )}
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => deletingCat && deleteMutation.mutate(deletingCat.id)}
              >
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
    </AppLayout>
  );
}
