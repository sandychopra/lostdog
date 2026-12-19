import {
  catEntryLabel,
  foodRow,
  litterBoxRow,
  type FoodRow,
  type LitterBoxRow,
} from "shared/constants/catEntrySummary.ts";
import KennelTile from "./KennelTile";
import {
  ALL_KENNELS_OCCUPIED,
  KENNEL_STATE_LABELS,
  isKennelStateWorthReporting,
} from "shared/constants/kennelState.ts";
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { api } from "../lib/api";
import ErrorAlert from "./ErrorAlert";
import { Badge } from "./ui/badge";
import { Skeleton } from "./ui/skeleton";
import { Card } from "./ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { DesktopOnly, MobileCardList } from "./ResponsiveList";
import AuthenticatedImage from "./AuthenticatedImage";
import PhotoViewer from "./PhotoViewer";
import ShiftReportHeader from "./ShiftReportHeader";
import type { CatEntry, ShiftReport } from "./ShiftReportsTable";
import AppLayout from "./AppLayout";

// Litter box and Food share these widths so their columns line up, one
// table above the other: Cat, two answers, Notes.
function SummaryColumns() {
  return (
    <colgroup>
      <col className="w-[30%]" />
      <col className="w-[18%]" />
      <col className="w-[18%]" />
      <col className="w-[34%]" />
    </colgroup>
  );
}

// A blank cell reads as "not recorded" without shouting it.
function Value({ value }: { value: string | null }) {
  return value === null ? (
    <span className="text-muted-foreground" aria-label="Not recorded">
      —
    </span>
  ) : (
    <>{value}</>
  );
}

// The entry's cats, each linking to its page: "Obsidian & Dovey".
function entryCats(entry: CatEntry): { id: number; name: string }[] {
  return entry.kennelMates ? entry.kennelMates.cats : entry.cat ? [entry.cat] : [];
}

function CatCell({
  label,
  bonded,
  cats,
}: {
  label: string;
  bonded: boolean;
  cats: { id: number; name: string }[];
}) {
  return (
    <span className="inline-flex flex-wrap items-center gap-2 font-medium">
      <span>
        {cats.length === 0
          ? label
          : cats.map((c, i) => (
              <span key={c.id}>
                {i > 0 && (i === cats.length - 1 ? " & " : ", ")}
                <Link to={`/cats/${c.id}`} className="text-action underline">
                  {c.name}
                </Link>
              </span>
            ))}
      </span>
      {bonded && <Badge variant="secondary">Bonded pair</Badge>}
    </span>
  );
}

// One labeled line on a phone card ("Pee  Yes").
function CardLine({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7rem_1fr] gap-x-3 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function LitterBoxSection({ entries }: { entries: CatEntry[] }) {
  const rows = entries.map((entry) => ({
    id: entry.id,
    cats: entryCats(entry),
    ...litterBoxRow(entry),
  }));
  // Submitting requires fecal and pee, so only a draft has a blank row.
  const isBlank = (r: LitterBoxRow) => r.fecal === null && r.pee === null && r.notes === null;
  return (
    <section className="mt-6 space-y-2">
      <h2 className="text-lg font-semibold">Litter box</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No cat entries logged.</p>
      ) : (
        <>
          <MobileCardList>
            {rows.map((row) => (
              <Card key={row.id} size="sm" className="gap-2 p-3">
                <CatCell label={row.label} bonded={row.bonded} cats={row.cats} />
                {isBlank(row) ? (
                  <p className="text-sm text-muted-foreground">Not recorded</p>
                ) : (
                  <dl className="space-y-1">
                    <CardLine label="Fecal score">
                      <Value value={row.fecal} />
                    </CardLine>
                    <CardLine label="Pee">
                      <Value value={row.pee} />
                    </CardLine>
                    {row.notes && <CardLine label="Notes">{row.notes}</CardLine>}
                  </dl>
                )}
              </Card>
            ))}
          </MobileCardList>
          <DesktopOnly>
            <Table aria-label="Litter box" className="table-fixed [&_td]:break-words">
              <SummaryColumns />
              <TableHeader>
                <TableRow>
                  <TableHead>Cat</TableHead>
                  <TableHead>Fecal score</TableHead>
                  <TableHead>Pee</TableHead>
                  <TableHead>Notes</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>
                      <CatCell label={row.label} bonded={row.bonded} cats={row.cats} />
                    </TableCell>
                    {isBlank(row) ? (
                      <TableCell colSpan={3} className="text-muted-foreground">
                        Not recorded
                      </TableCell>
                    ) : (
                      <>
                        <TableCell>
                          <Value value={row.fecal} />
                        </TableCell>
                        <TableCell>
                          <Value value={row.pee} />
                        </TableCell>
                        <TableCell className="whitespace-pre-line">
                          <Value value={row.notes} />
                        </TableCell>
                      </>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </DesktopOnly>
        </>
      )}
    </section>
  );
}

// Kennel mates' wet food is per cat ("Obsidian: Some"), one per line.
function WetFood({ row }: { row: FoodRow }) {
  const perCat = row.perCat.filter((c) => c.wet !== null);
  if (perCat.length === 0) return <Value value={row.wet} />;
  return (
    <ul>
      {perCat.map((c) => (
        <li key={c.name}>
          {c.name}: {c.wet}
        </li>
      ))}
    </ul>
  );
}

// The shared food note, then each kennel mate's own ("Obsidian: …").
function foodNotes(row: FoodRow): string[] {
  return [
    ...(row.notes ? [row.notes] : []),
    ...row.perCat.filter((c) => c.notes !== null).map((c) => `${c.name}: ${c.notes}`),
  ];
}

function FoodNotes({ row }: { row: FoodRow }) {
  const notes = foodNotes(row);
  if (notes.length === 0) return <Value value={null} />;
  return (
    <ul className="whitespace-pre-line">
      {notes.map((note) => (
        <li key={note}>{note}</li>
      ))}
    </ul>
  );
}

function FoodSection({ entries }: { entries: CatEntry[] }) {
  const rows = entries.flatMap((entry) => {
    const row = foodRow(entry);
    return row ? [{ id: entry.id, cats: entryCats(entry), ...row }] : [];
  });
  if (rows.length === 0) return null;
  return (
    <section className="mt-6 space-y-2">
      <h2 className="text-lg font-semibold">Food</h2>
      <MobileCardList>
        {rows.map((row) => (
          <Card key={row.id} size="sm" className="gap-2 p-3">
            <CatCell label={row.label} bonded={row.bonded} cats={row.cats} />
            <dl className="space-y-1">
              <CardLine label="Dry food">
                <Value value={row.dry} />
              </CardLine>
              <CardLine label="Wet food">
                <WetFood row={row} />
              </CardLine>
              {foodNotes(row).length > 0 && (
                <CardLine label="Notes">
                  <FoodNotes row={row} />
                </CardLine>
              )}
            </dl>
          </Card>
        ))}
      </MobileCardList>
      <DesktopOnly>
        <Table aria-label="Food" className="table-fixed [&_td]:break-words">
          <SummaryColumns />
          <TableHeader>
            <TableRow>
              <TableHead>Cat</TableHead>
              <TableHead>Dry food</TableHead>
              <TableHead>Wet food</TableHead>
              <TableHead>Notes</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell>
                  <CatCell label={row.label} bonded={row.bonded} cats={row.cats} />
                </TableCell>
                <TableCell>
                  <Value value={row.dry} />
                </TableCell>
                <TableCell>
                  <WetFood row={row} />
                </TableCell>
                <TableCell>
                  <FoodNotes row={row} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </DesktopOnly>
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
              <h2 className="text-lg font-semibold">Kennel status</h2>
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
              <h2 className="text-lg font-semibold">Medical notes</h2>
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
              <h2 className="text-lg font-semibold">Play groups</h2>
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
              <h2 className="text-lg font-semibold">Meet & greets</h2>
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
              <h2 className="text-lg font-semibold">Overall notes</h2>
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
                    <p className="truncate text-sm text-muted-foreground">{photoCaptions[index]}</p>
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
