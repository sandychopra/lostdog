import { useMemo } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { useQuery } from "@tanstack/react-query";
import { Mail, MoreVertical, Pencil, RotateCcw, UserX } from "lucide-react";
import { LocationRole } from "shared/constants/locationRole.ts";
import type { UserCategory } from "shared/constants/userCategory.ts";
import { api } from "../lib/api";
import { authClient } from "../lib/auth-client";
import { useClientPagination } from "../lib/usePagination";
import { cn } from "../lib/utils";
import ErrorAlert from "./ErrorAlert";
import Pagination from "./Pagination";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { Skeleton } from "./ui/skeleton";
import { Card } from "./ui/card";
import { DesktopOnly, MobileCardList } from "./ResponsiveList";

export interface User {
  id: string;
  name: string;
  email: string;
  role: LocationRole;
  createdAt: string;
  deactivatedAt: string | null;
  categories: UserCategory[];
  lastLoginAt: string | null;
  lastActiveAt: string | null;
  /** Hasn't used their invite link to set a password yet. */
  invitePending: boolean;
}

export type UserStatusFilter = "active" | "inactive" | "all";
export type UserRoleFilter = "all" | LocationRole;
export type UserCategoryFilter = "all" | UserCategory;

export type UserSortColumn = "name" | "email" | "role" | "created" | "lastLogin" | "lastActive";

export interface UserSort {
  column: UserSortColumn;
  direction: "asc" | "desc";
}

export const DEFAULT_USER_SORT: UserSort = { column: "name", direction: "asc" };

export const USER_SORT_COLUMNS: [UserSortColumn, string][] = [
  ["name", "Name"],
  ["email", "Email"],
  ["role", "Role"],
  ["created", "Created"],
  ["lastLogin", "Last sign-in"],
  ["lastActive", "Last active"],
];

interface UserActionHandlers {
  onEdit: (user: User) => void;
  onDeactivate: (user: User) => void;
  onReactivate?: (user: User) => void;
  /** Email a fresh invite (no password yet) or a password reset link. */
  onSendPasswordLink?: (user: User) => void;
}

interface UsersTableProps extends UserActionHandlers {
  status?: UserStatusFilter;
  role?: UserRoleFilter;
  category?: UserCategoryFilter;
  search?: string;
  sort?: UserSort;
  /** Shown as a button when filters hide every user. */
  onClearFilters?: () => void;
}

const timestamp = (value: string | null) => (value ? new Date(value).getTime() : null);

// null means "never" (no sign-in or activity yet); those always sort last.
function sortValue(user: User, column: UserSortColumn): string | number | null {
  switch (column) {
    case "name":
      return user.name.toLocaleLowerCase();
    case "email":
      return user.email.toLocaleLowerCase();
    case "role":
      return user.role;
    case "created":
      return timestamp(user.createdAt);
    case "lastLogin":
      return timestamp(user.lastLoginAt);
    case "lastActive":
      return timestamp(user.lastActiveAt);
  }
}

function compareUsers(a: User, b: User, sort: UserSort): number {
  const av = sortValue(a, sort.column);
  const bv = sortValue(b, sort.column);
  if (av !== bv) {
    if (av === null) return 1;
    if (bv === null) return -1;
    const cmp = av < bv ? -1 : 1;
    return sort.direction === "asc" ? cmp : -cmp;
  }
  return a.name.localeCompare(b.name);
}

function matchesStatus(user: User, status: UserStatusFilter): boolean {
  if (status === "all") return true;
  return status === "inactive" ? user.deactivatedAt !== null : user.deactivatedAt === null;
}

function formatDateTime(value: string | null): string {
  if (!value) return "Never";
  return new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export default function UsersTable({
  status = "active",
  role = "all",
  category = "all",
  search = "",
  sort = DEFAULT_USER_SORT,
  onClearFilters,
  ...handlers
}: UsersTableProps) {
  const { data: session } = authClient.useSession();
  // Deactivated users only come back when asked for.
  const includeInactive = status !== "active";

  const {
    data: users,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["users", { includeInactive }],
    queryFn: async () => {
      const { data } = await api.get<{ users: User[] }>("/api/users", {
        params: includeInactive ? { includeInactive: "true" } : {},
      });
      return data.users;
    },
  });

  const shown = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return (users ?? [])
      .filter(
        (user) =>
          matchesStatus(user, status) &&
          (role === "all" || user.role === role) &&
          (category === "all" || (user.categories ?? []).includes(category)) &&
          (!query ||
            user.name.toLocaleLowerCase().includes(query) ||
            user.email.toLocaleLowerCase().includes(query)),
      )
      .sort((a, b) => compareUsers(a, b, sort));
  }, [users, status, role, category, search, sort]);

  // Any filter or sort change goes back to page 1.
  const paging = useClientPagination(
    shown,
    "users.pageSize",
    JSON.stringify([status, role, category, search, sort]),
  );
  const filtersActive =
    status !== "active" || role !== "all" || category !== "all" || search.trim() !== "";

  if (error) {
    return <ErrorAlert message="Failed to fetch users" />;
  }

  if (!isLoading && shown.length === 0) {
    return (
      <Card className="items-center px-4 py-10 text-center">
        <p className="font-display text-lg font-semibold text-brand">
          {filtersActive ? "No users match" : "No users yet"}
        </p>
        {filtersActive && (
          <>
            <p className="text-sm text-muted-foreground">
              Try a different name, email, role, category or status.
            </p>
            {onClearFilters && (
              <Button variant="outline" size="sm" className="mt-2" onClick={onClearFilters}>
                Clear filters
              </Button>
            )}
          </>
        )}
      </Card>
    );
  }

  const isSelf = (user: User) => user.id === session?.user.id;

  return (
    <>
      <MobileCardList isLoading={isLoading}>
        {paging.pageItems.map((user) => (
          <Card
            key={user.id}
            className={cn(
              "flex-row items-start justify-between gap-3 px-4",
              user.deactivatedAt && "opacity-60",
            )}
          >
            <div className="min-w-0 space-y-1">
              <p className="font-medium text-brand">{user.name}</p>
              <p className="truncate">{user.email}</p>
              <div className="flex flex-wrap gap-1">
                <RoleBadge role={user.role} />
                <StatusBadges user={user} />
                <CategoryBadges categories={user.categories} />
              </div>
              <p className="text-sm text-muted-foreground">
                Last sign-in: {formatDateTime(user.lastLoginAt)}
              </p>
              <p className="text-sm text-muted-foreground">
                Last active: {formatDateTime(user.lastActiveAt)}
              </p>
            </div>
            <UserActions user={user} isSelf={isSelf(user)} className="shrink-0" {...handlers} />
          </Card>
        ))}
      </MobileCardList>
      <DesktopOnly>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Categories</TableHead>
              <TableHead>Created</TableHead>
              <TableHead>Last sign-in</TableHead>
              <TableHead>Last active</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading
              ? Array.from({ length: 5 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell>
                      <Skeleton className="h-4 w-24" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-40" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-5 w-14 rounded-full" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-5 w-16 rounded-full" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-20" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-28" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-28" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-8 w-8 rounded" />
                    </TableCell>
                  </TableRow>
                ))
              : paging.pageItems.map((user) => (
                  <TableRow key={user.id} className={cn(user.deactivatedAt && "opacity-60")}>
                    <TableCell>{user.name}</TableCell>
                    <TableCell>{user.email}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        <RoleBadge role={user.role} />
                        <StatusBadges user={user} />
                      </div>
                    </TableCell>
                    <TableCell>
                      {user.categories?.length ? (
                        <div className="flex flex-wrap gap-1">
                          <CategoryBadges categories={user.categories} />
                        </div>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell>{new Date(user.createdAt).toLocaleDateString()}</TableCell>
                    <TableCell className="whitespace-nowrap">
                      {formatDateTime(user.lastLoginAt)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {formatDateTime(user.lastActiveAt)}
                    </TableCell>
                    <TableCell>
                      <UserActions user={user} isSelf={isSelf(user)} {...handlers} />
                    </TableCell>
                  </TableRow>
                ))}
          </TableBody>
        </Table>
      </DesktopOnly>
      {!isLoading && (
        <Pagination
          page={paging.page}
          totalPages={paging.totalPages}
          totalItems={paging.total}
          onPageChange={paging.setPage}
          pageSize={paging.pageSize}
          onPageSizeChange={paging.setPageSize}
          pageSizeLabel="Users per page"
        />
      )}
    </>
  );
}

function StatusBadges({ user }: { user: User }) {
  if (user.deactivatedAt) return <Badge variant="outline">Inactive</Badge>;
  if (user.invitePending) return <Badge variant="outline">Invite pending</Badge>;
  return null;
}

/** "Resend invite" until they've set a password, then "Send password reset link". */
export function passwordLinkLabel(user: User): string {
  return user.invitePending ? "Resend invite" : "Send password reset link";
}

function CategoryBadges({ categories = [] }: { categories?: UserCategory[] }) {
  return categories.map((category) => (
    <Badge key={category} variant="outline">
      {category}
    </Badge>
  ));
}

function RoleBadge({ role }: { role: LocationRole }) {
  return <Badge variant={role === LocationRole.Admin ? "default" : "secondary"}>{role}</Badge>;
}

function UserActions({
  user,
  isSelf,
  onEdit,
  onDeactivate,
  onReactivate,
  onSendPasswordLink,
  className,
}: UserActionHandlers & { user: User; isSelf: boolean; className?: string }) {
  // A deactivated user can only be reactivated; editing them waits until then.
  if (user.deactivatedAt) {
    return (
      <div className={className}>
        {onReactivate && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => onReactivate(user)}
            aria-label={`Reactivate ${user.name}`}
          >
            <RotateCcw className="h-4 w-4" />
            Reactivate
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className={className}>
      {/* Named actions in a menu, as on Cats and Kennels, rather than a row of
          bare icons; deactivating takes a deliberate second tap. */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={`Actions for ${user.name}`}>
            <MoreVertical className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => onEdit(user)}>
            <Pencil className="h-4 w-4" />
            Edit
          </DropdownMenuItem>
          {/* Your own password is changed from the account menu instead. */}
          {!isSelf && onSendPasswordLink && (
            <DropdownMenuItem onClick={() => onSendPasswordLink(user)}>
              <Mail className="h-4 w-4" />
              {passwordLinkLabel(user)}
            </DropdownMenuItem>
          )}
          {!isSelf && (
            <DropdownMenuItem variant="destructive" onClick={() => onDeactivate(user)}>
              <UserX className="h-4 w-4" />
              Deactivate
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
