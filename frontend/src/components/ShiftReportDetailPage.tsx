import { catEntryLabel, foodSummary, litterBoxSummary } from "shared/constants/catEntrySummary.ts";
import KennelTile from "./KennelTile";
import {
  ALL_KENNELS_OCCUPIED,
  KENNEL_STATE_LABELS,
  isKennelStateWorthReporting,
} from "shared/constants/kennelState.ts";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";
import { api } from "../lib/api";
import ErrorAlert from "./ErrorAlert";
import { Badge } from "./ui/badge";
import { Skeleton } from "./ui/skeleton";
import { Card } from "./ui/card";
import AuthenticatedImage from "./AuthenticatedImage";
import PhotoViewer from "./PhotoViewer";
import ShiftReportHeader from "./ShiftReportHeader";
import type { CatEntry, ShiftReport } from "./ShiftReportsTable";
import AppLayout from "./AppLayout";

function SummaryText({ label, text }: { label: string; text: string }) {
  return (
    <>
      <span className="font-medium">{label}</span>
      {text && <span className="text-muted-foreground">: {text}</span>}
    </>
  );
}

function LitterBoxSection({ entries }: { entries: CatEntry[] }) {
  return (
    <section className="mt-6 space-y-2">
      <h2 className="text-lg font-semibold">Litter Box</h2>
      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">No cat entries logged.</p>
      ) : (
        <Card size="sm" className="gap-0 p-4">
          <ul className="space-y-1.5 text-sm">
            {entries.map((entry) => (
              <li key={entry.id}>
                <SummaryText {...litterBoxSummary(entry)} />
                {entry.kennelMates?.bonded && (
                  <Badge variant="secondary" className="ml-2">
                    Bonded pair
                  </Badge>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </section>
  );
}

function FoodSection({ entries }: { entries: CatEntry[] }) {
  const rows = entries.flatMap((entry) => {
    const summary = foodSummary(entry);
    return summary ? [{ id: entry.id, ...summary }] : [];
  });
  if (rows.length === 0) return null;
  return (
    <section className="mt-6 space-y-2">
      <h2 className="text-lg font-semibold">Food</h2>
      <Card size="sm" className="gap-0 p-4">
        <ul className="space-y-1.5 text-sm">
          {rows.map((row) => (
            <li key={row.id}>
              <SummaryText label={row.label} text={row.text} />
              {row.sub.length > 0 && (
                <ul className="mt-0.5 space-y-0.5 pl-4">
                  {row.sub.map((sub) => (
                    <li key={sub.label}>
                      <SummaryText label={sub.label} text={sub.text} />
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}

export default function ShiftReportDetailPage() {
  const { id } = useParams();
  const [viewing, setViewing] = useState<number | null>(null);

  const {
    data: report,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["shiftReports", id],
    queryFn: async () => {
      const { data } = await api.get<{ shiftReport: ShiftReport }>(`/api/shift-reports/${id}`);
      return data.shiftReport;
    },
  });

  // Report-level photos plus each cat entry's own, which the API nests under
  // the entry; untagged entry photos are captioned with the entry's cats.
  const photos = report
    ? [
        ...report.photos.map((photo) => ({ photo, fallbackLabel: "Unassigned" })),
        ...report.catEntries.flatMap((entry) =>
          entry.photos.map((photo) => ({ photo, fallbackLabel: catEntryLabel(entry) })),
        ),
      ]
    : [];
  const photoCaptions = photos.map(({ photo, fallbackLabel }) =>
    photo.tags.length > 0 ? photo.tags.map((t) => t.cat.name).join(", ") : fallbackLabel,
  );
  const kennelsToReport = (report?.kennelsStatus ?? []).filter((k) =>
    isKennelStateWorthReporting(k.reportedState),
  );

  return (
    <AppLayout width="3xl">
      {isLoading && (
        <div className="space-y-4">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-32 w-full" />
        </div>
      )}
      {error && <ErrorAlert message="Failed to load shift report" />}

      {report && (
        <>
          <ShiftReportHeader report={report} mode="view" />

          {report.kennelsStatus.length > 0 && (
            <section className="mt-6 space-y-2">
              <h2 className="text-lg font-semibold">Kennel Status</h2>
              {kennelsToReport.length === 0 ? (
                <p className="text-sm text-muted-foreground">{ALL_KENNELS_OCCUPIED}</p>
              ) : (
                // The same tiles as Home and Kennels, so a kennel looks the same everywhere.
                <ul className="flex flex-wrap gap-3">
                  {kennelsToReport.map((k) => (
                    <li
                      key={k.kennelId}
                      className="flex flex-col items-center gap-1"
                      aria-label={`Kennel ${k.kennel.number}: ${KENNEL_STATE_LABELS[k.reportedState]}`}
                    >
                      <KennelTile number={k.kennel.number} state={k.reportedState} />
                      <span className="text-sm text-muted-foreground" aria-hidden="true">
                        {KENNEL_STATE_LABELS[k.reportedState]}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          <LitterBoxSection entries={report.catEntries} />
          <FoodSection entries={report.catEntries} />

          {report.medicalNotes.length > 0 && (
            <section className="mt-6 space-y-2">
              <h2 className="text-lg font-semibold">Medical Notes</h2>
              {report.medicalNotes.map((m) => (
                <Card key={m.id} size="sm" className="gap-0 p-3">
                  <p className="flex items-center gap-2 font-medium">
                    {m.cat.name}
                    {m.urgent && <Badge variant="destructive">Urgent</Badge>}
                  </p>
                  <p className="whitespace-pre-line">{m.note}</p>
                </Card>
              ))}
            </section>
          )}

          {report.playGroups.length > 0 && (
            <section className="mt-6 space-y-2">
              <h2 className="text-lg font-semibold">Play Groups</h2>
              {report.playGroups.map((playGroup) => (
                <Card key={playGroup.id} size="sm" className="gap-0 p-3">
                  <p className="font-medium">{playGroup.cats.map((c) => c.cat.name).join(", ")}</p>
                  {playGroup.note && <p>{playGroup.note}</p>}
                </Card>
              ))}
            </section>
          )}

          {report.meetAndGreets.length > 0 && (
            <section className="mt-6 space-y-2">
              <h2 className="text-lg font-semibold">Meet & Greets</h2>
              {report.meetAndGreets.map((mg) => (
                <Card key={mg.id} size="sm" className="gap-0 p-3">
                  <p className="font-medium">{mg.cats.map((c) => c.cat.name).join(", ")}</p>
                  {mg.note && <p>{mg.note}</p>}
                </Card>
              ))}
            </section>
          )}

          {(report.cleaningNotes || report.suppliesNotes || report.otherNotes) && (
            <section className="mt-6 space-y-2">
              <h2 className="text-lg font-semibold">Overall Notes</h2>
              <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
                {report.cleaningNotes && (
                  <>
                    <dt className="text-muted-foreground">Cleaning</dt>
                    <dd>{report.cleaningNotes}</dd>
                  </>
                )}
                {report.suppliesNotes && (
                  <>
                    <dt className="text-muted-foreground">Supplies</dt>
                    <dd>{report.suppliesNotes}</dd>
                  </>
                )}
                {report.otherNotes && (
                  <>
                    <dt className="text-muted-foreground">Other</dt>
                    <dd>{report.otherNotes}</dd>
                  </>
                )}
              </dl>
            </section>
          )}

          {photos.length > 0 && (
            <section className="mt-6 space-y-2">
              <h2 className="text-lg font-semibold">Photos</h2>
              <div className="flex flex-wrap gap-2">
                {photos.map(({ photo }, index) => (
                  <div key={photo.id} className="w-24">
                    <button
                      type="button"
                      className="block w-full cursor-zoom-in rounded-md"
                      aria-label="View photo"
                      onClick={() => setViewing(index)}
                    >
                      <AuthenticatedImage
                        photoId={photo.id}
                        alt="Shift report photo"
                        className="h-24 w-full rounded-md object-cover"
                      />
                    </button>
                    <p className="truncate text-xs text-muted-foreground">{photoCaptions[index]}</p>
                  </div>
                ))}
              </div>
              <PhotoViewer
                items={photos.map(({ photo }, index) => ({
                  key: String(photo.id),
                  photoId: photo.id,
                  caption: photoCaptions[index]!,
                  detail: `by ${photo.uploadedBy.name}`,
                }))}
                index={viewing}
                onIndexChange={setViewing}
                onClose={() => setViewing(null)}
              />
            </section>
          )}
        </>
      )}
    </AppLayout>
  );
}
