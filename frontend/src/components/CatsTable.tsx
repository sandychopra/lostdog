import { useMemo } from "react";
import { formatWhen } from "../lib/notifications";
import { useQuery } from "@tanstack/react-query";
import Pagination from "./Pagination";
import { useClientPagination } from "../lib/usePagination";
import { Link, useNavigate } from "react-router";
import CatHistoryLink from "./CatHistoryLink";
import {
  Pencil,
  Trash2,
  Users2,
  UserMinus,
  LogOut,
  ArrowRightLeft,
  MoreVertical,
  Undo2,
  MapPin,
  CalendarClock,
  CircleCheck,
  Pill,
  PillBottle,
  History,
} from "lucide-react";
import { DewormerStatus } from "shared/constants/dewormerStatus.ts";
import { CatStatus, CAT_STATUS_LABELS } from "shared/constants/catStatus.ts";
import { VALID_STATUS_TRANSITIONS } from "shared/constants/catStatusTransitions.ts";
import { api } from "../lib/api";
import { cn } from "../lib/utils";
import ErrorAlert from "./ErrorAlert";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Skeleton } from "./ui/skeleton";
import { Card } from "./ui/card";
import CollarDot from "./CollarDot";
import EmptyState from "./EmptyState";
import KennelTile from "./KennelTile";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { useIsLocationAdmin, usePartnerName } from "../lib/location";
import { useTransferTargets } from "./TransferCatForm";

export interface Cat {
  id: number;
  name: string;
  ageYears: number | null;
  ageMonths: number | null;
  sex: string | null;
  colorPattern: string | null;
  collarColor: string | null;
  microchipNumber: string | null;
  kennelId: number | null;
  kennelMatesId: number | null;
  litterId: number | null;
  status: CatStatus;
  active: boolean;
  // Not shown in this table: Admins set dewormer/probiotic from the cat's ⋮
  // menu (and Add cat at intake); everyone ticks them off on Notifications.
  dewormerStatus: DewormerStatus;
  dewormerDueDate: string | null;
  needsProbiotic: boolean;
  pickupAt: string | null;
  kennel: { id: number; number: number } | null;
  kennelMates: {
    id: number;
    bonded: boolean;
    kennel: { id: number; number: number } | null;
    cats: { id: number; name: string }[];
  } | null;
  litter: { id: number; cats: { id: number; name: string }[] } | null;
}

export interface CatActionHandlers {
  onEdit: (cat: Cat) => void;
  onDelete: (cat: Cat) => void;
  onRemoveFromKennelMates: (cat: Cat) => void;
  onEditKennelMates: (cat: Cat) => void;
  onManageSiblings: (cat: Cat) => void;
  onChangeStatus: (cat: Cat) => void;
  onReturnToPartner: (cat: Cat) => void;
  /** Admin-only, for a cat that has left PetSmart. */
  onReadmit: (cat: Cat) => void;
  /** Organization admins: move an Available cat to another location. */
  onTransfer: (cat: Cat) => void;
  /** Admin-only: set (or change) the date the dewormer reminder appears. */
  onSetDewormerDue: (cat: Cat) => void;
  /** Admin-only, for a cat whose dewormer is due. */
  onMarkDewormerGiven: (cat: Cat) => void;
  /** Admin-only: start or stop the probiotic. */
  onStartProbiotic: (cat: Cat) => void;
  onStopProbiotic: (cat: Cat) => void;
}

/**
 * The cats at PetSmart now (the default), one roster status, the cats that
 * have left, or every cat ever.
 */
export type CatStatusFilter =
  | "current"
  | typeof CatStatus.Available
  | typeof CatStatus.PendingAdoption
  | typeof CatStatus.Adopted
  | "left"
  | "all";

export type CatSortColumn = "kennel" | "name" | "age" | "status" | "pickup";

export interface CatSort {
  column: CatSortColumn;
  direction: "asc" | "desc";
}

export const DEFAULT_CAT_SORT: CatSort = { column: "kennel", direction: "asc" };

export const CAT_SORT_COLUMNS: [CatSortColumn, string][] = [
  ["kennel", "Kennel"],
  ["name", "Name"],
  ["age", "Age"],
  ["status", "Status"],
  ["pickup", "Pickup"],
];

interface CatsTableProps extends CatActionHandlers {
  status?: CatStatusFilter;
  search?: string;
  sort?: CatSort;
  /** Shown as a button when filters hide every cat. */
  onClearFilters?: () => void;
}

export { CAT_STATUS_LABELS };

export function catStatusBadgeVariant(
  status: CatStatus,
): "default" | "outline" | "info" | "secondary" {
  switch (status) {
    case CatStatus.Available:
      return "outline";
    // Not gold: gold means something needs doing, and a pending adoption is
    // just a status.
    case CatStatus.PendingAdoption:
      return "info";
    case CatStatus.Adopted:
      return "default";
    case CatStatus.PickedUp:
      return "secondary";
  }
}

export function kennelNumberOf(cat: Cat): number | null {
  return cat.kennel?.number ?? cat.kennelMates?.kennel?.number ?? null;
}

function ageLabel(cat: Cat): string | null {
  const parts = [];
  if (cat.ageYears) parts.push(`${cat.ageYears} yr`);
  if (cat.ageMonths) parts.push(`${cat.ageMonths} mo`);
  return parts.length > 0 ? parts.join(" ") : null;
}

function detailsLabel(cat: Cat): string {
  return [
    ageLabel(cat),
    cat.sex,
    cat.colorPattern,
    cat.collarColor ? `${cat.collarColor.toLowerCase()} collar` : "no collar",
  ]
    .filter(Boolean)
    .join(", ");
}

/** The other cats sharing this cat's kennel (its KennelMates), by name. */
export function kennelMatesLabel(cat: Cat): string {
  return (cat.kennelMates?.cats ?? [])
    .filter((c) => c.id !== cat.id)
    .map((c) => c.name)
    .join(", ");
}

/**
 * Keeps kennel mates next to each other: each group is placed where its
 * first-sorted member falls, with its other shown members right after it.
 */
function keepKennelMatesTogether(sorted: Cat[]): Cat[] {
  const byKennelMates = new Map<number, Cat[]>();
  for (const cat of sorted) {
    if (cat.kennelMatesId === null) continue;
    byKennelMates.set(cat.kennelMatesId, [...(byKennelMates.get(cat.kennelMatesId) ?? []), cat]);
  }
  const placed = new Set<number>();
  const result: Cat[] = [];
  for (const cat of sorted) {
    if (cat.kennelMatesId === null) {
      result.push(cat);
    } else if (!placed.has(cat.kennelMatesId)) {
      placed.add(cat.kennelMatesId);
      result.push(...byKennelMates.get(cat.kennelMatesId)!);
    }
  }
  return result;
}

/**
 * What removing a cat from its kennel mates does — shared by the Cats page's
 * menu action and the Edit Kennel Mates dialog so both confirm the same way.
 */
export function removeFromKennelMatesText(cat: Cat): string {
  const others = kennelMatesLabel(cat);
  const kennel = cat.kennelMates?.kennel
    ? `kennel ${cat.kennelMates.kennel.number}`
    : "their kennel";
  const leftAlone = (cat.kennelMates?.cats.length ?? 0) <= 2;
  return (
    `Remove ${cat.name} from ${kennel}? ${cat.name} will have no kennel — give them one from Edit afterward. ` +
    (leftAlone && others
      ? `${others} will stay in ${kennel} on their own.`
      : `${others} will stay in ${kennel}.`)
  );
}

function siblingsLabel(cat: Cat): string {
  const names = cat.litter?.cats.filter((c) => c.id !== cat.id).map((c) => c.name) ?? [];
  return names.length > 0 ? names.join(", ") : "—";
}

function matchesStatus(cat: Cat, filter: CatStatusFilter): boolean {
  if (filter === "all") return true;
  if (filter === "left") return !cat.active;
  return cat.active && (filter === "current" || cat.status === filter);
}

// Lifecycle order for the Status sort; a cat returned to the partner rescue comes last.
const STATUS_RANK: Partial<Record<CatStatus, number>> = {
  [CatStatus.Available]: 0,
  [CatStatus.PendingAdoption]: 1,
  [CatStatus.Adopted]: 2,
  [CatStatus.PickedUp]: 3,
};
const returnedToPartner = (cat: Cat) => !cat.active && cat.status !== CatStatus.PickedUp;

// null means "not set" (no kennel, age or pickup); those always sort last.
function sortValue(cat: Cat, column: CatSortColumn): string | number | null {
  switch (column) {
    case "kennel":
      return kennelNumberOf(cat);
    case "name":
      return cat.name.toLocaleLowerCase();
    case "age":
      return cat.ageYears === null && cat.ageMonths === null
        ? null
        : (cat.ageYears ?? 0) * 12 + (cat.ageMonths ?? 0);
    case "status":
      return returnedToPartner(cat) ? 4 : (STATUS_RANK[cat.status] ?? 0);
    case "pickup":
      return cat.pickupAt ? new Date(cat.pickupAt).getTime() : null;
  }
}

function compareCats(a: Cat, b: Cat, sort: CatSort): number {
  // Under "All", cats still at PetSmart come first whatever the sort.
  if (a.active !== b.active) return a.active ? -1 : 1;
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

// A cat that has left shows why instead of its (now frozen) adoption status.
export function statusBadge(
  cat: Cat,
  partnerName: string,
): {
  label: string;
  variant: ReturnType<typeof catStatusBadgeVariant>;
} {
  if (returnedToPartner(cat)) {
    return { label: `Returned to ${partnerName}`, variant: "secondary" };
  }
  return { label: CAT_STATUS_LABELS[cat.status], variant: catStatusBadgeVariant(cat.status) };
}

export default function CatsTable({
  status = "current",
  search = "",
  sort = DEFAULT_CAT_SORT,
  onClearFilters,
  ...handlers
}: CatsTableProps) {
  const isAdmin = useIsLocationAdmin();
  const partnerName = usePartnerName();
  // Shown only to Admins with another location to move cats to.
  const { data: transferTargets } = useTransferTargets(isAdmin);
  const canTransfer = (transferTargets?.length ?? 0) > 0;
  // Cats that left PetSmart only come back when asked for.
  const includeInactive = status === "left" || status === "all";

  const {
    data: cats,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["cats", { includeInactive }],
    queryFn: async () => {
      const { data } = await api.get<{ cats: Cat[] }>("/api/cats", {
        params: includeInactive ? { includeInactive: "true" } : {},
      });
      return data.cats;
    },
  });

  const shown = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return keepKennelMatesTogether(
      (cats ?? [])
        .filter(
          (cat) =>
            matchesStatus(cat, status) && (!query || cat.name.toLocaleLowerCase().includes(query)),
        )
        .sort((a, b) => compareCats(a, b, sort)),
    );
  }, [cats, status, search, sort]);

  // Any filter or sort change goes back to page 1.
  const paging = useClientPagination(
    shown,
    "cats.pageSize",
    JSON.stringify([status, search, sort]),
  );
  const filtersActive = status !== "current" || search.trim() !== "";

  if (error) {
    return <ErrorAlert message="Failed to fetch cats" />;
  }

  if (isLoading) {
    return (
      <div className="grid gap-3 lg:grid-cols-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-24 w-full rounded-xl" />
        ))}
      </div>
    );
  }

  if (shown.length === 0 && filtersActive) {
    return (
      <Card className="items-center px-4 py-10 text-center">
        <p className="font-display text-lg font-semibold text-brand">No cats match</p>
        <p className="text-sm text-muted-foreground">Try a different name or status.</p>
        {onClearFilters && (
          <Button variant="outline" size="sm" className="mt-2" onClick={onClearFilters}>
            Clear filters
          </Button>
        )}
      </Card>
    );
  }

  if (shown.length === 0) {
    return (
      <EmptyState title="No cats on the roster" illustration="box">
        <p className="text-sm text-muted-foreground">Add a cat when one arrives.</p>
      </EmptyState>
    );
  }

  return (
    <>
      <ul className="grid gap-3 lg:grid-cols-2">
        {paging.pageItems.map((cat) => (
          <li key={cat.id}>
            <Card
              className={cn(
                "h-full flex-row items-start gap-3 px-3 sm:px-4",
                !cat.active && "opacity-70",
              )}
            >
              <KennelTile number={kennelNumberOf(cat)} />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <Link
                    to={`/cats/${cat.id}`}
                    className="flex min-w-0 items-center gap-2 font-display text-lg leading-snug font-semibold text-brand hover:underline"
                  >
                    <CollarDot color={cat.collarColor} />
                    <span className="min-w-0 break-words">{cat.name}</span>
                  </Link>
                  <div className="-mt-1 -mr-2 flex shrink-0 items-center gap-1">
                    <Badge variant={statusBadge(cat, partnerName).variant}>
                      {statusBadge(cat, partnerName).label}
                    </Badge>
                    {cat.active ? (
                      <CatActions
                        cat={cat}
                        canDelete={isAdmin}
                        canTransfer={canTransfer}
                        {...handlers}
                      />
                    ) : (
                      isAdmin && <LeftCatActions cat={cat} onReadmit={handlers.onReadmit} />
                    )}
                  </div>
                </div>
                <p className="text-sm text-muted-foreground">{detailsLabel(cat)}</p>
                {cat.kennelMatesId !== null && (
                  <p className="flex flex-wrap items-center gap-2 text-sm">
                    {cat.kennelMates?.bonded && <Badge variant="secondary">Bonded pair</Badge>}
                    <span>Kennel mates: {kennelMatesLabel(cat) || "—"}</span>
                  </p>
                )}
                <CatFlags cat={cat} />
                <CatHistoryLink cat={cat} />
              </div>
            </Card>
          </li>
        ))}
      </ul>
      <Pagination
        page={paging.page}
        totalPages={paging.totalPages}
        totalItems={paging.total}
        onPageChange={paging.setPage}
        pageSize={paging.pageSize}
        onPageSizeChange={paging.setPageSize}
        pageSizeLabel="Cats per page"
      />
    </>
  );
}

function CatFlags({ cat }: { cat: Cat }) {
  return (
    <>
      {(cat.pickupAt || cat.litter) && (
        <div className="flex flex-col gap-1 text-sm">
          {cat.pickupAt && (
            <span className="text-muted-foreground">Pickup: {formatWhen(cat.pickupAt)}</span>
          )}
          {cat.litter && (
            <span className="text-muted-foreground">Siblings: {siblingsLabel(cat)}</span>
          )}
        </div>
      )}
    </>
  );
}

// A cat that has left PetSmart is read-only; an Admin can only bring it back.
export function LeftCatActions({ cat, onReadmit }: { cat: Cat; onReadmit: (cat: Cat) => void }) {
  const navigate = useNavigate();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Actions for ${cat.name}`}>
          <MoreVertical className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem onClick={() => navigate(`/cats/${cat.id}`)}>
          <History className="h-4 w-4" />
          View history
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onReadmit(cat)}>
          <Undo2 className="h-4 w-4" />
          Bring back to PetSmart
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function CatActions({
  cat,
  onEdit,
  onDelete,
  onRemoveFromKennelMates,
  onEditKennelMates,
  onManageSiblings,
  onChangeStatus,
  onReturnToPartner,
  onTransfer,
  onSetDewormerDue,
  onMarkDewormerGiven,
  onStartProbiotic,
  onStopProbiotic,
  canDelete,
  canTransfer,
  showHistory = true,
}: CatActionHandlers & {
  cat: Cat;
  canDelete: boolean;
  canTransfer: boolean;
  /** Off on the cat's own page. */
  showHistory?: boolean;
}) {
  const partnerName = usePartnerName();
  const navigate = useNavigate();
  const isAdmin = useIsLocationAdmin();
  const dewormerDue = cat.dewormerStatus === DewormerStatus.Due;
  return (
    <div className="flex items-center gap-1">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={`Actions for ${cat.name}`}>
            <MoreVertical className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {showHistory && (
            <DropdownMenuItem onClick={() => navigate(`/cats/${cat.id}`)}>
              <History className="h-4 w-4" />
              View history
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={() => onEdit(cat)}>
            <Pencil className="h-4 w-4" />
            Edit
          </DropdownMenuItem>
          {cat.kennelMatesId !== null && (
            <DropdownMenuItem onClick={() => onEditKennelMates(cat)}>
              <Users2 className="h-4 w-4" />
              Edit Kennel Mates
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={() => onManageSiblings(cat)}>
            <Users2 className="h-4 w-4" />
            Manage Siblings
          </DropdownMenuItem>
          {VALID_STATUS_TRANSITIONS[cat.status].length > 0 && (
            <DropdownMenuItem onClick={() => onChangeStatus(cat)}>
              <ArrowRightLeft className="h-4 w-4" />
              Change Status
            </DropdownMenuItem>
          )}
          {canTransfer && cat.status === CatStatus.Available && (
            <DropdownMenuItem onClick={() => onTransfer(cat)}>
              <MapPin className="h-4 w-4" />
              Move to another location
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={() => onReturnToPartner(cat)}>
            <LogOut className="h-4 w-4" />
            Return to {partnerName}
          </DropdownMenuItem>
          {isAdmin && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => onSetDewormerDue(cat)}>
                <CalendarClock className="h-4 w-4" />
                {dewormerDue ? "Change dewormer due date" : "Dewormer due"}
              </DropdownMenuItem>
              {dewormerDue && (
                <DropdownMenuItem onClick={() => onMarkDewormerGiven(cat)}>
                  <CircleCheck className="h-4 w-4" />
                  Mark dewormer given
                </DropdownMenuItem>
              )}
              {cat.needsProbiotic ? (
                <DropdownMenuItem onClick={() => onStopProbiotic(cat)}>
                  <PillBottle className="h-4 w-4" />
                  Stop probiotic
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem onClick={() => onStartProbiotic(cat)}>
                  <Pill className="h-4 w-4" />
                  Start probiotic
                </DropdownMenuItem>
              )}
            </>
          )}
          {(canDelete || cat.kennelMatesId !== null) && <DropdownMenuSeparator />}
          {cat.kennelMatesId !== null && (
            <DropdownMenuItem variant="destructive" onClick={() => onRemoveFromKennelMates(cat)}>
              <UserMinus className="h-4 w-4" />
              Remove from Kennel Mates
            </DropdownMenuItem>
          )}
          {canDelete && (
            <DropdownMenuItem
              variant="destructive"
              disabled={cat.kennelMatesId !== null}
              onClick={() => onDelete(cat)}
            >
              <Trash2 className="h-4 w-4" />
              {cat.kennelMatesId !== null ? (
                <span className="flex flex-col">
                  Delete
                  <span className="text-xs text-muted-foreground">
                    Remove from kennel mates first
                  </span>
                </span>
              ) : (
                "Delete"
              )}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
