import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Search, Users2 } from "lucide-react";
import { api } from "../lib/api";
import { authClient } from "../lib/auth-client";
import { Role } from "shared/constants/role.ts";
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
import CreateGroupForm from "./CreateGroupForm";
import EditGroupForm from "./EditGroupForm";
import SiblingsForm from "./SiblingsForm";
import CatStatusForm from "./CatStatusForm";
import ReturnToRccForm from "./ReturnToRccForm";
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
  | { mode: "group"; cat?: Cat }
  | { mode: "edit-group"; cat: Cat }
  | { mode: "siblings"; cat: Cat }
  | { mode: "status"; cat: Cat }
  | { mode: "returned-to-rcc"; cat: Cat }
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
  const { data: session } = authClient.useSession();
  const isAdmin = session?.user.role === Role.Admin;

  const [dialog, setDialog] = useState<DialogState>(null);
  const [status, setStatus] = useState<CatStatusFilter>("current");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<CatSort>(DEFAULT_CAT_SORT);
  const [deletingCat, setDeletingCat] = useState<Cat | null>(null);
  const [removingFromGroup, setRemovingFromGroup] = useState<Cat | null>(null);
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

  const removeFromGroupMutation = useMutation({
    mutationFn: (cat: Cat) => api.delete(`/api/groups/${cat.groupId}/cats/${cat.id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cats"] });
      queryClient.invalidateQueries({ queryKey: ["kennels"] });
      setRemovingFromGroup(null);
    },
  });

  return (
    <AppLayout width="5xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">Cats</h1>
        {isAdmin && (
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setDialog({ mode: "group" })}>
              <Users2 className="mr-1 h-4 w-4" />
              New Kennel Mates
            </Button>
            <Button onClick={() => setDialog({ mode: "create" })}>
              <Plus className="mr-1 h-4 w-4" />
              New Cat
            </Button>
          </div>
        )}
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
        onRemoveFromGroup={(cat) => setRemovingFromGroup(cat)}
        onEditGroup={(cat) => setDialog({ mode: "edit-group", cat })}
        onAddKennelMates={(cat) => setDialog({ mode: "group", cat })}
        onManageSiblings={(cat) => setDialog({ mode: "siblings", cat })}
        onChangeStatus={(cat) => setDialog({ mode: "status", cat })}
        onReturnToRcc={(cat) => setDialog({ mode: "returned-to-rcc", cat })}
      />
      {isAdmin && (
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
                    : dialog?.mode === "group"
                      ? "Add Kennel Mates"
                      : dialog?.mode === "edit-group"
                        ? `Edit Kennel Mates${dialog.cat.group?.kennel ? ` · Kennel ${dialog.cat.group.kennel.number}` : ""}`
                        : dialog?.mode === "siblings"
                          ? `Siblings — ${dialog.cat.name}`
                          : dialog?.mode === "status"
                            ? `Change Status — ${dialog.cat.name}`
                            : dialog?.mode === "returned-to-rcc"
                              ? `Return to RCC — ${dialog.cat.name}`
                              : "Create Cat"}
                </DialogTitle>
              </DialogHeader>
              {dialog?.mode === "group" ? (
                <CreateGroupForm
                  initialCatIds={dialog.cat ? [dialog.cat.id] : undefined}
                  onSuccess={close}
                />
              ) : dialog?.mode === "edit-group" ? (
                <EditGroupForm groupId={dialog.cat.groupId!} />
              ) : dialog?.mode === "siblings" ? (
                <SiblingsForm catId={dialog.cat.id} />
              ) : dialog?.mode === "status" ? (
                <CatStatusForm cat={dialog.cat} onSuccess={close} />
              ) : dialog?.mode === "returned-to-rcc" ? (
                <ReturnToRccForm cat={dialog.cat} onSuccess={close} />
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
                  be deleted; use Returned to RCC to take it off the roster instead.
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
            open={removingFromGroup !== null}
            onOpenChange={(open) => {
              if (!open) {
                setRemovingFromGroup(null);
                removeFromGroupMutation.reset();
              }
            }}
          >
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Remove from Kennel Mates</AlertDialogTitle>
                <AlertDialogDescription>
                  {removingFromGroup && removeFromKennelMatesText(removingFromGroup)}
                </AlertDialogDescription>
              </AlertDialogHeader>
              {removeFromGroupMutation.isError && (
                <ErrorAlert
                  error={removeFromGroupMutation.error}
                  fallback="Failed to remove cat from kennel mates"
                />
              )}
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() =>
                    removingFromGroup && removeFromGroupMutation.mutate(removingFromGroup)
                  }
                >
                  Confirm
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </AppLayout>
  );
}
