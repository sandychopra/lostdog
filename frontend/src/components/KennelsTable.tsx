import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import CatHistoryLink from "./CatHistoryLink";
import { MoreVertical, Pencil, Trash2 } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { KennelState, KENNEL_STATE_LABELS } from "shared/constants/kennelState.ts";
import { api } from "../lib/api";
import ErrorAlert from "./ErrorAlert";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Skeleton } from "./ui/skeleton";
import { Card } from "./ui/card";
import CollarDot from "./CollarDot";
import EmptyState from "./EmptyState";
import KennelTile from "./KennelTile";
import { useIsLocationAdmin } from "../lib/location";

interface KennelCat {
  id: number;
  name: string;
  collarColor?: string | null;
}

interface KennelGroup {
  id: number;
  bonded: boolean;
  cats: KennelCat[];
}

export interface Kennel {
  id: number;
  number: number;
  state: KennelState;
  /** Set when an Admin archived ("deleted") the kennel; only returned with ?includeArchived=true. */
  deletedAt: string | null;
  cats: KennelCat[];
  kennelMates: KennelGroup[];
}

export interface KennelMoveRequest {
  id: number;
  cat: { id: number; name: string } | null;
  kennelMates: { id: number; cats: { id: number; name: string }[] } | null;
  fromKennel: { id: number; number: number };
  toKennel: { id: number; number: number };
}

interface KennelsTableProps {
  onEdit: (kennel: Kennel) => void;
  onDelete: (kennel: Kennel) => void;
}

export function kennelStateBadgeVariant(
  state: KennelState,
): "default" | "outline" | "warning" | "secondary" {
  switch (state) {
    case KennelState.Occupied:
      return "default";
    case KennelState.Ready:
      return "outline";
    case KennelState.NeedsReset:
      return "warning";
    case KennelState.Planned:
      return "secondary";
  }
}

// Same order and colors as the tiles, so the legend reads as a key to the grid.
const LEGEND: KennelState[] = [
  KennelState.Occupied,
  KennelState.Ready,
  KennelState.NeedsReset,
  KennelState.Planned,
];

const LEGEND_SWATCH: Record<KennelState, string> = {
  [KennelState.Occupied]: "border-action bg-action",
  [KennelState.Ready]: "border-brand bg-white",
  [KennelState.NeedsReset]: "border-gold bg-gold",
  [KennelState.Planned]: "border-dashed border-brand/45 bg-mist",
};

export function occupantLabel(kennel: Kennel): string {
  const names = [
    ...kennel.cats.map((c) => c.name),
    ...kennel.kennelMates.flatMap((g) => g.cats.map((c) => c.name)),
  ];
  return names.length > 0 ? names.join(", ") : "—";
}

/** A cat in a kennel card: collar ring and name, linking to the cat's page. */
function OccupantRow({ cat }: { cat: KennelCat }) {
  return (
    <li className="flex flex-wrap items-center gap-x-2 font-bold">
      <CollarDot color={cat.collarColor} />
      <Link to={`/cats/${cat.id}`} className="hover:underline">
        {cat.name}
      </Link>
      <CatHistoryLink cat={cat} />
    </li>
  );
}

export default function KennelsTable({ onEdit, onDelete }: KennelsTableProps) {
  const isAdmin = useIsLocationAdmin();

  const {
    data: kennels,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["kennels"],
    queryFn: async () => {
      const { data } = await api.get<{ kennels: Kennel[] }>("/api/kennels");
      return data.kennels;
    },
  });

  const { data: openMoveRequests } = useQuery({
    queryKey: ["kennel-move-requests", "open"],
    queryFn: async () => {
      const { data } = await api.get<{ kennelMoveRequests: KennelMoveRequest[] }>(
        "/api/kennel-move-requests",
      );
      return data.kennelMoveRequests;
    },
  });

  const moveRequestByFromKennelId = new Map(
    (openMoveRequests ?? []).map((request) => [request.fromKennel.id, request]),
  );

  if (error) {
    return <ErrorAlert message="Failed to fetch kennels" />;
  }

  const counts = new Map<KennelState, number>();
  for (const kennel of kennels ?? []) counts.set(kennel.state, (counts.get(kennel.state) ?? 0) + 1);

  return (
    <div className="space-y-4">
      <ul className="flex flex-wrap gap-x-4 gap-y-2 text-sm" aria-label="Kennel states">
        {LEGEND.map((state) => (
          <li key={state} className="flex items-center gap-2">
            <span className={`size-4 rounded border-2 ${LEGEND_SWATCH[state]}`} />
            {KENNEL_STATE_LABELS[state]}
            {kennels && (
              <span className="text-muted-foreground tabular-nums">{counts.get(state) ?? 0}</span>
            )}
          </li>
        ))}
      </ul>

      {isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full rounded-xl" />
          ))}
        </div>
      ) : !kennels || kennels.length === 0 ? (
        <EmptyState title="No kennels yet" illustration="box">
          {isAdmin && (
            <p className="text-sm text-muted-foreground">Add the kennels at your site to start.</p>
          )}
        </EmptyState>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {kennels.map((kennel) => {
            const occupants = [...kennel.cats, ...kennel.kennelMates.flatMap((g) => g.cats)];
            return (
              <li key={kennel.id}>
                <Card className="h-full flex-row items-start gap-3 px-3">
                  <KennelTile number={kennel.number} state={kennel.state} size="lg" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <Link
                        to={`/kennels/${kennel.id}`}
                        className="font-display text-lg font-semibold text-brand hover:underline"
                      >
                        Kennel {kennel.number}
                      </Link>
                      <span className="shrink-0 text-sm text-muted-foreground">
                        {KENNEL_STATE_LABELS[kennel.state]}
                      </span>
                    </div>
                    {occupants.length > 0 ? (
                      <ul className="space-y-1">
                        {kennel.cats.map((cat) => (
                          <OccupantRow key={cat.id} cat={cat} />
                        ))}
                        {kennel.kennelMates.map((kennelMates) => (
                          <li key={`group-${kennelMates.id}`} className="space-y-1">
                            <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                              Kennel mates
                              {kennelMates.bonded && <Badge variant="secondary">Bonded pair</Badge>}
                            </p>
                            <ul className="space-y-1">
                              {kennelMates.cats.map((cat) => (
                                <OccupantRow key={cat.id} cat={cat} />
                              ))}
                            </ul>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-muted-foreground">Empty</p>
                    )}
                    {isAdmin && (
                      <div className="-ml-2">
                        <KennelActions
                          kennel={kennel}
                          moveRequest={moveRequestByFromKennelId.get(kennel.id)}
                          onEdit={onEdit}
                          onDelete={onDelete}
                        />
                      </div>
                    )}
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function KennelActions({
  kennel,
  moveRequest,
  onEdit,
  onDelete,
}: KennelsTableProps & { kennel: Kennel; moveRequest: KennelMoveRequest | undefined }) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      {/* Named actions in a menu, as on the Cats page, rather than a bare
          pencil and bin, so deleting takes a deliberate second tap. */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={`Actions for kennel ${kennel.number}`}>
            <MoreVertical className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onClick={() => onEdit(kennel)}>
            <Pencil className="h-4 w-4" />
            Edit kennel
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onClick={() => onDelete(kennel)}>
            <Trash2 className="h-4 w-4" />
            Delete kennel
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {/* Moves are started and cancelled from Notifications; this just says one is open. */}
      {moveRequest && (
        <span className="text-sm text-muted-foreground">
          Move requested → Kennel {moveRequest.toKennel.number}
        </span>
      )}
    </div>
  );
}
