import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import { api } from "../lib/api";
import { Button, buttonVariants } from "./ui/button";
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
import UserForm from "./UserForm";
import UsersTable, {
  DEFAULT_USER_SORT,
  passwordLinkLabel,
  USER_SORT_COLUMNS,
  type User,
  type UserRoleFilter,
  type UserSort,
  type UserSortColumn,
  type UserStatusFilter,
} from "./UsersTable";
import { Role } from "shared/constants/role.ts";
import AppLayout from "./AppLayout";

interface EditingUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}

type DialogState = { mode: "create" } | { mode: "edit"; user: EditingUser } | null;

const ROLE_FILTERS: [UserRoleFilter, string][] = [
  ["all", "All roles"],
  [Role.Admin, "Admin"],
  [Role.Volunteer, "Volunteer"],
];

const STATUS_FILTERS: [UserStatusFilter, string][] = [
  ["active", "Active"],
  ["deleted", "Deleted"],
  ["all", "All"],
];

const CHIP_CLASS =
  "h-9 rounded-full bg-white px-3 text-foreground data-[state=on]:border-navy data-[state=on]:bg-navy data-[state=on]:text-white data-[state=on]:hover:bg-navy data-[state=on]:hover:text-white";

export default function UsersPage() {
  const [dialog, setDialog] = useState<DialogState>(null);
  const [deletingUser, setDeletingUser] = useState<User | null>(null);
  const [restoringUser, setRestoringUser] = useState<User | null>(null);
  const [linkUser, setLinkUser] = useState<User | null>(null);
  // Outcome of the last invite/reset email, shown above the list.
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [role, setRole] = useState<UserRoleFilter>("all");
  const [status, setStatus] = useState<UserStatusFilter>("active");
  const [sort, setSort] = useState<UserSort>(DEFAULT_USER_SORT);
  const queryClient = useQueryClient();

  const close = (message?: string) => {
    setDialog(null);
    if (message) setNotice(message);
  };
  const filtersActive = status !== "active" || role !== "all" || search.trim() !== "";
  function clearFilters() {
    setSearch("");
    setRole("all");
    setStatus("active");
  }

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/api/users/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
      setDeletingUser(null);
    },
  });

  const restoreMutation = useMutation({
    mutationFn: (id: string) => api.post(`/api/users/${id}/restore`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
      setRestoringUser(null);
    },
  });

  const linkMutation = useMutation({
    mutationFn: (user: User) => api.post(`/api/users/${user.id}/password-link`),
    onSuccess: (_data, user) => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
      setNotice(
        user.invitePending
          ? `Invite resent to ${user.email}.`
          : `Password reset link sent to ${user.email}.`,
      );
      setLinkUser(null);
    },
  });

  return (
    <AppLayout width="6xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">Users</h1>
        <Button onClick={() => setDialog({ mode: "create" })}>
          <Plus className="mr-1 h-4 w-4" />
          New User
        </Button>
      </div>
      <div className="mb-6 flex flex-wrap items-end gap-3">
        <div className="relative w-full sm:w-64">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label="Search users"
            placeholder="Search by name or email"
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex w-full items-end gap-2 sm:ml-auto sm:w-auto">
          <div className="flex-1 space-y-1">
            <Label htmlFor="userSortBy">Sort by</Label>
            <NativeSelect
              id="userSortBy"
              value={sort.column}
              onChange={(e) =>
                setSort((prev) => ({ ...prev, column: e.target.value as UserSortColumn }))
              }
            >
              {USER_SORT_COLUMNS.map(([column, label]) => (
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
        <div className="flex w-full flex-wrap items-center gap-3">
          <ToggleGroup
            type="single"
            variant="outline"
            aria-label="Role"
            className="flex-wrap"
            value={role}
            // Re-clicking the selected chip yields "": go back to the default.
            onValueChange={(next) => setRole(next === "" ? "all" : (next as UserRoleFilter))}
          >
            {ROLE_FILTERS.map(([value, label]) => (
              <ToggleGroupItem key={value} value={value} className={CHIP_CLASS}>
                {label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <ToggleGroup
            type="single"
            variant="outline"
            aria-label="Status"
            className="flex-wrap"
            value={status}
            onValueChange={(next) => setStatus(next === "" ? "active" : (next as UserStatusFilter))}
          >
            {STATUS_FILTERS.map(([value, label]) => (
              <ToggleGroupItem key={value} value={value} className={CHIP_CLASS}>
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
      </div>
      {notice && (
        <p role="status" className="mb-4 rounded-md bg-muted px-3 py-2 text-sm text-navy">
          {notice}
        </p>
      )}
      <UsersTable
        status={status}
        role={role}
        search={search}
        sort={sort}
        onClearFilters={clearFilters}
        onEdit={(user) => setDialog({ mode: "edit", user })}
        onDelete={(user) => setDeletingUser(user)}
        onRestore={(user) => setRestoringUser(user)}
        onSendPasswordLink={(user) => setLinkUser(user)}
      />
      <Dialog
        open={dialog !== null}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{dialog?.mode === "edit" ? "Edit User" : "Create User"}</DialogTitle>
          </DialogHeader>
          <UserForm
            key={dialog?.mode === "edit" ? dialog.user.id : "create"}
            user={dialog?.mode === "edit" ? dialog.user : undefined}
            onSuccess={close}
          />
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={deletingUser !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeletingUser(null);
            deleteMutation.reset();
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete User</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete {deletingUser?.name}? They will no longer be able to
              log in, but their account and past shift reports will be kept.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteMutation.isError && <ErrorAlert message="Failed to delete user" />}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deletingUser && deleteMutation.mutate(deletingUser.id)}
            >
              Confirm
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={restoringUser !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRestoringUser(null);
            restoreMutation.reset();
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Restore User</AlertDialogTitle>
            <AlertDialogDescription>
              Restore {restoringUser?.name}? They will be able to sign in again with their previous
              password (if they never set one, resend their invite).
            </AlertDialogDescription>
          </AlertDialogHeader>
          {restoreMutation.isError && <ErrorAlert message="Failed to restore user" />}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              // Not destructive, so the normal navy button rather than the red default.
              className={buttonVariants()}
              onClick={(e) => {
                // Stay open until the request succeeds, so a failure can be shown.
                e.preventDefault();
                if (restoringUser) restoreMutation.mutate(restoringUser.id);
              }}
              disabled={restoreMutation.isPending}
            >
              Restore
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={linkUser !== null}
        onOpenChange={(open) => {
          if (!open) {
            setLinkUser(null);
            linkMutation.reset();
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{linkUser && passwordLinkLabel(linkUser)}</AlertDialogTitle>
            <AlertDialogDescription>
              {linkUser?.invitePending
                ? `Email ${linkUser.name} a new link to set up their account at ${linkUser.email}? It's valid for 7 days, and any earlier invite stops working.`
                : `Email ${linkUser?.name} a link to choose a new password at ${linkUser?.email}? It's valid for 24 hours. Their current password keeps working until they use it.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {linkMutation.isError && (
            <ErrorAlert error={linkMutation.error} fallback="Failed to send the email" />
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              // Not destructive, so the normal navy button rather than the red default.
              className={buttonVariants()}
              onClick={(e) => {
                // Stay open until the request succeeds, so a failure can be shown.
                e.preventDefault();
                if (linkUser) linkMutation.mutate(linkUser);
              }}
              disabled={linkMutation.isPending}
            >
              {linkMutation.isPending ? "Sending..." : "Send"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppLayout>
  );
}
