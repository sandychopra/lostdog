import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import { api } from "../lib/api";
import { Button, buttonVariants } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";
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
  type UserCategoryFilter,
  type UserRoleFilter,
  type UserSort,
  type UserSortColumn,
  type UserStatusFilter,
} from "./UsersTable";
import { LocationRole } from "shared/constants/locationRole.ts";
import { USER_CATEGORIES, type UserCategory } from "shared/constants/userCategory.ts";
import AppLayout from "./AppLayout";

interface EditingUser {
  id: string;
  name: string;
  email: string;
  role: LocationRole;
  categories: UserCategory[];
}

type DialogState = { mode: "create" } | { mode: "edit"; user: EditingUser } | null;

const ROLE_FILTERS: [UserRoleFilter, string][] = [
  ["all", "All roles"],
  [LocationRole.Admin, "Admin"],
  [LocationRole.Volunteer, "Volunteer"],
];

const STATUS_FILTERS: [UserStatusFilter, string][] = [
  ["active", "Active"],
  ["inactive", "Inactive"],
  ["all", "All"],
];

const CATEGORY_FILTERS: [UserCategoryFilter, string][] = [
  ["all", "All categories"],
  ...USER_CATEGORIES.map((category): [UserCategoryFilter, string] => [category, category]),
];

/** A labelled dropdown for one of the list filters. */
function FilterSelect<T extends string>({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
}) {
  return (
    <div className="min-w-36 flex-1 space-y-1 sm:min-w-0 sm:flex-none">
      <Label htmlFor={id}>{label}</Label>
      <NativeSelect
        id={id}
        className="w-full sm:w-fit"
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
      >
        {options.map(([optionValue, optionLabel]) => (
          <NativeSelectOption key={optionValue} value={optionValue}>
            {optionLabel}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </div>
  );
}

export default function UsersPage() {
  const [dialog, setDialog] = useState<DialogState>(null);
  const [deactivatingUser, setDeactivatingUser] = useState<User | null>(null);
  const [reactivatingUser, setReactivatingUser] = useState<User | null>(null);
  const [linkUser, setLinkUser] = useState<User | null>(null);
  // Outcome of the last invite/reset email, shown above the list.
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [role, setRole] = useState<UserRoleFilter>("all");
  const [category, setCategory] = useState<UserCategoryFilter>("all");
  const [status, setStatus] = useState<UserStatusFilter>("active");
  const [sort, setSort] = useState<UserSort>(DEFAULT_USER_SORT);
  const queryClient = useQueryClient();

  const close = (message?: string) => {
    setDialog(null);
    if (message) setNotice(message);
  };
  const filtersActive =
    status !== "active" || role !== "all" || category !== "all" || search.trim() !== "";
  function clearFilters() {
    setSearch("");
    setRole("all");
    setCategory("all");
    setStatus("active");
  }

  const deactivateMutation = useMutation({
    mutationFn: (id: string) => api.post(`/api/users/${id}/deactivate`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
      setDeactivatingUser(null);
    },
  });

  const reactivateMutation = useMutation({
    mutationFn: (id: string) => api.post(`/api/users/${id}/reactivate`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
      setReactivatingUser(null);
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
          Add User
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
        <div className="flex w-full flex-wrap items-end gap-3">
          <FilterSelect
            id="userRole"
            label="Role"
            value={role}
            options={ROLE_FILTERS}
            onChange={setRole}
          />
          <FilterSelect
            id="userStatus"
            label="Status"
            value={status}
            options={STATUS_FILTERS}
            onChange={setStatus}
          />
          <FilterSelect
            id="userCategory"
            label="Category"
            value={category}
            options={CATEGORY_FILTERS}
            onChange={setCategory}
          />
          {filtersActive && (
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              Clear filters
            </Button>
          )}
        </div>
      </div>
      {notice && (
        <p role="status" className="mb-4 rounded-md bg-muted px-3 py-2 text-sm text-brand">
          {notice}
        </p>
      )}
      <UsersTable
        status={status}
        role={role}
        category={category}
        search={search}
        sort={sort}
        onClearFilters={clearFilters}
        onEdit={(user) => setDialog({ mode: "edit", user })}
        onDeactivate={(user) => setDeactivatingUser(user)}
        onReactivate={(user) => setReactivatingUser(user)}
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
            <DialogTitle>{dialog?.mode === "edit" ? "Edit User" : "Add User"}</DialogTitle>
          </DialogHeader>
          <UserForm
            key={dialog?.mode === "edit" ? dialog.user.id : "create"}
            user={dialog?.mode === "edit" ? dialog.user : undefined}
            onSuccess={close}
          />
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={deactivatingUser !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeactivatingUser(null);
            deactivateMutation.reset();
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Deactivate User</AlertDialogTitle>
            <AlertDialogDescription>
              {deactivatingUser?.name} won&apos;t be able to sign in. Their shift reports and photos
              stay, and you can reactivate them later.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deactivateMutation.isError && <ErrorAlert message="Failed to deactivate user" />}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                // Stay open until the request succeeds, so a failure can be shown.
                e.preventDefault();
                if (deactivatingUser) deactivateMutation.mutate(deactivatingUser.id);
              }}
              disabled={deactivateMutation.isPending}
            >
              Deactivate
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={reactivatingUser !== null}
        onOpenChange={(open) => {
          if (!open) {
            setReactivatingUser(null);
            reactivateMutation.reset();
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reactivate User</AlertDialogTitle>
            <AlertDialogDescription>
              Reactivate {reactivatingUser?.name}? They will be able to sign in again with their
              previous password (if they never set one, resend their invite).
            </AlertDialogDescription>
          </AlertDialogHeader>
          {reactivateMutation.isError && <ErrorAlert message="Failed to reactivate user" />}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              // Not destructive, so the normal brand button rather than the red default.
              className={buttonVariants()}
              onClick={(e) => {
                // Stay open until the request succeeds, so a failure can be shown.
                e.preventDefault();
                if (reactivatingUser) reactivateMutation.mutate(reactivatingUser.id);
              }}
              disabled={reactivateMutation.isPending}
            >
              Reactivate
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
              // Not destructive, so the normal brand button rather than the red default.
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
