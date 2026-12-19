import { useState } from "react";
import { formatWhen } from "../lib/notifications";
import { useQuery } from "@tanstack/react-query";
import { shiftTypeLabel } from "shared/constants/shiftType.ts";
import { formatFecalScore } from "shared/constants/fecalScore.ts";
import { Link, useNavigate, useParams } from "react-router";
import { ActivityEntityType } from "shared/constants/activityLog.ts";
import { DEWORMER_STATUS_LABELS } from "shared/constants/dewormerStatus.ts";
import { api } from "../lib/api";
import ActivitySection from "./ActivitySection";
import CatNotificationsSection from "./CatNotificationsSection";
import AuthenticatedImage from "./AuthenticatedImage";
import ErrorAlert from "./ErrorAlert";
import AppLayout from "./AppLayout";
import CollarDot from "./CollarDot";
import PhotoViewer from "./PhotoViewer";
import { CatActions, statusBadge, type Cat } from "./CatsTable";
import { useCatActionDialogs } from "./CatActionDialogs";
import { useTransferTargets } from "./TransferCatForm";
import KennelTile from "./KennelTile";
import { Button } from "./ui/button";
import { formatReportDay } from "./ShiftReportsTable";
import { Images, ListChecks, Pill } from "lucide-react";
import { Badge } from "./ui/badge";
import { Skeleton } from "./ui/skeleton";
import { Card } from "./ui/card";
import { useActiveLocation, useIsLocationAdmin, usePartnerName } from "../lib/location";

interface NamedCat {
  id: number;
  name: string;
}

interface HistoryEntry {
  id: number;
  entryType: "Individual" | "KennelMates";
  fecalScores: number[];
  fecalEmpty: boolean;
  pee: boolean | null;
  peePoopNotes: string | null;
  dryFoodAmount: string | null;
  wetFoodAmount: string | null;
  foodNotes: string | null;
  kennelMates: { id: number; cats: NamedCat[] } | null;
  kennelMatesDetails: {
    wetFoodAmount: string | null;
    foodNotes: string | null;
  }[];
}

interface NoteGroup {
  id: number;
  note: string | null;
  cats: { cat: NamedCat }[];
}

interface HistoryReport {
  id: number;
  date: string;
  shiftType: string | null;
  /** Where it was written: another location, for a cat that has moved. */
  location: { id: number; name: string };
  author: { id: string; name: string };
  catEntries: HistoryEntry[];
  meetAndGreets: NoteGroup[];
  playGroups: NoteGroup[];
  medicalNotes: { id: number; note: string }[];
  photos: { id: number }[];
}

function Detail({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null;
  return (
    <p>
      <span className="text-muted-foreground">{label}: </span>
      {value}
    </p>
  );
}

function EntryDetails({ entry, catId }: { entry: HistoryEntry; catId: number }) {
  // A group entry carries shared fields plus this cat's own per-cat details.
  const own = entry.entryType === "KennelMates" ? entry.kennelMatesDetails[0] : entry;
  return (
    <div className="space-y-0.5 text-sm">
      {entry.kennelMates && (
        <p className="text-muted-foreground">
          Logged with kennel mates{" "}
          {entry.kennelMates.cats
            .filter((c) => c.id !== catId)
            .map((c) => c.name)
            .join(", ")}
        </p>
      )}
      <Detail label="Fecal score" value={formatFecalScore(entry) ?? undefined} />
      <Detail label="Pee" value={entry.pee === true ? "Yes" : entry.pee === false ? "No" : null} />
      <Detail label="Pee/poop notes" value={entry.peePoopNotes} />
      <Detail label="Dry food" value={entry.dryFoodAmount} />
      <Detail label="Wet food" value={own?.wetFoodAmount} />
      <Detail label="Food notes" value={own?.foodNotes ?? entry.foodNotes} />
    </div>
  );
}

function ReportPhotos({
  photos,
  catName,
  detail,
}: {
  photos: { id: number }[];
  catName: string;
  detail: string;
}) {
  const [viewing, setViewing] = useState<number | null>(null);
  return (
    <div className="flex flex-wrap gap-2">
      {photos.map((photo, index) => (
        <button
          key={photo.id}
          type="button"
          className="cursor-zoom-in rounded"
          aria-label="View photo"
          onClick={() => setViewing(index)}
        >
          <AuthenticatedImage
            photoId={photo.id}
            alt={`Photo of ${catName}`}
            className="h-24 w-24 rounded object-cover"
          />
        </button>
      ))}
      <PhotoViewer
        items={photos.map((photo) => ({
          key: String(photo.id),
          photoId: photo.id,
          caption: catName,
          detail,
        }))}
        index={viewing}
        onIndexChange={setViewing}
        onClose={() => setViewing(null)}
      />
    </div>
  );
}

/** "Morning, Fri, Dec 11" for a report in this cat's history. */
function reportLabel(report: HistoryReport): string {
  return `${shiftTypeLabel(report.shiftType)}, ${formatReportDay(report.date)}`;
}

const RECENT_SHIFTS = 10;

/**
 * The last few shifts side by side (poop, pee, food, medical), so a trend
 * shows at a glance; the full reports follow below.
 */
function RecentShifts({ history }: { history: HistoryReport[] }) {
  const rows = history
    .filter((report) => report.catEntries.length > 0 || report.medicalNotes.length > 0)
    .slice(0, RECENT_SHIFTS);
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="recent-shifts" className="space-y-2">
      <h2 id="recent-shifts" className="text-lg font-semibold">
        Recent shifts
      </h2>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-secondary text-left text-brand">
            <tr>
              <th className="px-3 py-2 font-semibold">Shift</th>
              <th className="px-2 py-2 font-semibold">Poop</th>
              <th className="px-2 py-2 font-semibold">Pee</th>
              <th className="px-2 py-2 font-semibold">Dry</th>
              <th className="px-2 py-2 font-semibold">Wet</th>
              <th className="px-2 py-2 font-semibold">
                <span className="sr-only">Medical note</span>
                <Pill className="size-4" aria-hidden="true" />
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((report) => {
              const entry = report.catEntries[0];
              const own = entry?.entryType === "KennelMates" ? entry.kennelMatesDetails[0] : entry;
              return (
                <tr key={report.id}>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {formatReportDay(report.date)}
                    <span className="block text-muted-foreground">
                      {shiftTypeLabel(report.shiftType)}
                    </span>
                  </td>
                  <td className="px-2 py-2">{(entry && formatFecalScore(entry)) ?? "—"}</td>
                  <td className="px-2 py-2">
                    {entry?.pee === true ? "Yes" : entry?.pee === false ? "No" : "—"}
                  </td>
                  <td className="px-2 py-2">{entry?.dryFoodAmount ?? "—"}</td>
                  <td className="px-2 py-2">{own?.wetFoodAmount ?? "—"}</td>
                  <td className="px-2 py-2">
                    {report.medicalNotes.length > 0 ? (
                      <a
                        href={`#report-${report.id}`}
                        className="font-medium text-action hover:underline"
                        aria-label={`Medical note on ${reportLabel(report)}`}
                      >
                        Note
                      </a>
                    ) : (
                      <span aria-hidden="true">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ageLabel(cat: Cat): string {
  const parts = [
    cat.ageYears ? `${cat.ageYears}y` : null,
    cat.ageMonths ? `${cat.ageMonths}m` : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" ") : "—";
}

export default function CatDetailPage() {
  const id = Number(useParams().id);

  const catQuery = useQuery({
    queryKey: ["cats", id],
    queryFn: async () =>
      (await api.get<{ cat: Cat & { active: boolean } }>(`/api/cats/${id}`)).data.cat,
  });
  const historyQuery = useQuery({
    queryKey: ["catHistory", id],
    queryFn: async () =>
      (await api.get<{ history: HistoryReport[] }>(`/api/cats/${id}/history`)).data.history,
  });

  const cat = catQuery.data;
  const isAdmin = useIsLocationAdmin();
  const activeLocationId = useActiveLocation()?.id;
  const partnerName = usePartnerName();
  const navigate = useNavigate();
  // The same ⋮ menu and dialogs as the Cats list, so nothing needs a trip back there.
  const catDialogs = useCatActionDialogs({ onDeleted: () => navigate("/cats") });
  const { data: transferTargets } = useTransferTargets(isAdmin);
  const kennel = cat ? (cat.kennel ?? cat.kennelMates?.kennel ?? null) : null;

  return (
    <AppLayout width="4xl" className="space-y-8">
      {catQuery.error ? (
        <ErrorAlert message="Cat not found" />
      ) : !cat ? (
        <Skeleton className="h-24 w-full" />
      ) : (
        <section className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="flex items-center gap-3 text-3xl font-bold">
              <CollarDot color={cat.collarColor} className="size-5 border-4" />
              {cat.name}
            </h1>
            <Badge variant={statusBadge(cat, partnerName).variant}>
              {statusBadge(cat, partnerName).label}
            </Badge>
            {!cat.active && <Badge variant="outline">Left PetSmart</Badge>}
            {!cat.active && isAdmin && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => catDialogs.handlers.onReadmit(cat)}
              >
                Bring back to PetSmart
              </Button>
            )}
            {cat.active && isAdmin && (
              <div className="ml-auto">
                <CatActions
                  cat={cat}
                  showHistory={false}
                  canDelete={isAdmin}
                  canTransfer={(transferTargets?.length ?? 0) > 0}
                  {...catDialogs.handlers}
                />
              </div>
            )}
          </div>
          {catDialogs.dialogs}
          <div className="flex items-start gap-4">
            {kennel && (
              <Link
                to={`/kennels/${kennel.id}`}
                aria-label={`Kennel ${kennel.number}`}
                className="shrink-0 rounded-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <KennelTile number={kennel.number} size="lg" />
              </Link>
            )}
            <div className="grid flex-1 gap-x-8 gap-y-1 text-sm sm:grid-cols-2">
              <Detail label="Age" value={ageLabel(cat)} />
              <Detail label="Sex" value={cat.sex} />
              <Detail label="Color/pattern" value={cat.colorPattern} />
              <Detail label="Collar" value={cat.collarColor || "No collar"} />
              <Detail label="Microchip" value={cat.microchipNumber} />
              <Detail
                label="Dewormer"
                value={
                  DEWORMER_STATUS_LABELS[cat.dewormerStatus] +
                  (cat.dewormerStatus === "Due" && cat.dewormerDueDate
                    ? ` ${formatReportDay(cat.dewormerDueDate)}`
                    : "")
                }
              />
              <Detail label="Needs probiotic" value={cat.needsProbiotic ? "Yes" : null} />
              <Detail label="Pickup" value={cat.pickupAt ? formatWhen(cat.pickupAt) : null} />
              {cat.kennelMates && cat.kennelMates.cats.some((c) => c.id !== cat.id) && (
                <p>
                  <span className="text-muted-foreground">Kennel mates: </span>
                  {cat.kennelMates.cats
                    .filter((c) => c.id !== cat.id)
                    .map((c, i) => (
                      <span key={c.id}>
                        {i > 0 && ", "}
                        <Link to={`/cats/${c.id}`} className="text-action underline">
                          {c.name}
                        </Link>
                      </span>
                    ))}
                  {cat.kennelMates.bonded && " (bonded pair)"}
                </p>
              )}
              {cat.litter && cat.litter.cats.some((c) => c.id !== cat.id) && (
                <p>
                  <span className="text-muted-foreground">Siblings: </span>
                  {cat.litter.cats
                    .filter((c) => c.id !== cat.id)
                    .map((c, i) => (
                      <span key={c.id}>
                        {i > 0 && ", "}
                        <Link to={`/cats/${c.id}`} className="text-action underline">
                          {c.name}
                        </Link>
                      </span>
                    ))}
                </p>
              )}
            </div>
          </div>
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <Link
              to={`/shift-reports?catId=${cat.id}`}
              className="inline-flex items-center gap-1 text-action hover:underline"
            >
              <ListChecks className="size-4" aria-hidden="true" />
              All shift reports for {cat.name}
            </Link>
            <Link
              to={`/photos?catId=${cat.id}`}
              className="inline-flex items-center gap-1 text-action hover:underline"
            >
              <Images className="size-4" aria-hidden="true" />
              All photos of {cat.name}
            </Link>
          </p>
        </section>
      )}

      {historyQuery.data && <RecentShifts history={historyQuery.data} />}

      {cat && <CatNotificationsSection catId={cat.id} catName={cat.name} />}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Report history</h2>
        {historyQuery.error ? (
          <ErrorAlert message="Failed to fetch report history" />
        ) : historyQuery.isLoading ? (
          <Skeleton className="h-32 w-full" />
        ) : historyQuery.data && historyQuery.data.length > 0 ? (
          historyQuery.data.map((report) => (
            <Card
              key={report.id}
              id={`report-${report.id}`}
              size="sm"
              className="scroll-mt-24 gap-2 p-3 text-base"
            >
              <header className="flex flex-wrap items-baseline gap-x-3 text-sm">
                {/* A report from another location belongs to it, so it isn't opened from here. */}
                {report.location.id === activeLocationId ? (
                  <Link
                    to={`/shift-reports/${report.id}`}
                    className="font-medium text-action hover:underline"
                  >
                    {reportLabel(report)}
                  </Link>
                ) : (
                  <span className="font-medium">{reportLabel(report)}</span>
                )}
                <span className="text-muted-foreground">by {report.author.name}</span>
                {report.location.id !== activeLocationId && (
                  <Badge variant="outline">at {report.location.name}</Badge>
                )}
              </header>
              {report.catEntries.map((entry) => (
                <EntryDetails key={entry.id} entry={entry} catId={id} />
              ))}
              {/* Medical notes stand out from the food and litter lines. */}
              {report.medicalNotes.map((m) => (
                <p
                  key={`med${m.id}`}
                  className="flex items-start gap-1.5 rounded-md bg-action/10 px-2 py-1.5 text-sm"
                >
                  <Pill className="mt-0.5 size-4 shrink-0 text-action" aria-hidden="true" />
                  <span>
                    <span className="font-semibold text-brand">Medical: </span>
                    {m.note}
                  </span>
                </p>
              ))}
              {report.meetAndGreets.map((m) => (
                <p key={`m${m.id}`} className="text-sm">
                  <span className="text-muted-foreground">Meet &amp; greet: </span>
                  {m.note}
                </p>
              ))}
              {report.playGroups.map((p) => (
                <p key={`p${p.id}`} className="text-sm">
                  <span className="text-muted-foreground">
                    Play with {p.cats.map((c) => c.cat.name).join(", ")}:{" "}
                  </span>
                  {p.note}
                </p>
              ))}
              {report.photos.length > 0 && (
                <ReportPhotos
                  photos={report.photos}
                  catName={cat?.name ?? "Cat"}
                  detail={reportLabel(report)}
                />
              )}
            </Card>
          ))
        ) : (
          <p className="text-sm text-muted-foreground">
            No submitted reports mention this cat yet.
          </p>
        )}
      </section>

      <ActivitySection entityType={ActivityEntityType.Cat} entityId={id} />
    </AppLayout>
  );
}
