import { useState } from "react";
import { PhoneFiltersButton, usePhoneFilters } from "./PhoneFilters";
import { shiftTypeLabel } from "shared/constants/shiftType.ts";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { Download, Pencil } from "lucide-react";
import { api } from "../lib/api";
import { authClient } from "../lib/auth-client";
import { downloadFromApi } from "../lib/download";
import { useCatOptions, type CatOption } from "../lib/useCatOptions";
import { usePageSize } from "../lib/usePagination";
import { cn } from "../lib/utils";
import CatCombobox from "./CatCombobox";
import Pagination from "./Pagination";
import AuthenticatedImage from "./AuthenticatedImage";
import DeletePhotoButton from "./DeletePhotoButton";
import ErrorAlert from "./ErrorAlert";
import AppLayout from "./AppLayout";
import PhotoTagEditor from "./PhotoTagEditor";
import PhotoUploadDialog from "./PhotoUploadDialog";
import PhotoViewer, { type PhotoViewerItem } from "./PhotoViewer";
import type { UploadedPhotoSummary } from "./PhotoUploadSection";
import { formatReportDate, type ShiftReportPhoto } from "./ShiftReportsTable";
import { Button } from "./ui/button";
import { Label } from "./ui/label";
import { Skeleton } from "./ui/skeleton";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";
import { Input } from "./ui/input";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";
import { Card } from "./ui/card";
import { useIsLocationAdmin } from "../lib/location";

const PHOTO_PAGE_SIZE_OPTIONS = [24, 48, 96] as const;
const DEFAULT_PHOTO_PAGE_SIZE = 48;

interface BrowsePhoto extends ShiftReportPhoto {
  /** Null for a standalone photo uploaded from this page. */
  shiftReport: { id: number; date: string; shiftType: string | null } | null;
}

type PhotoTags = BrowsePhoto["tags"];

function tagLabel(tags: PhotoTags): string {
  return tags.length > 0 ? tags.map((t) => t.cat.name).join(", ") : "Unassigned";
}

function photoDetail(photo: BrowsePhoto): string {
  const when = photo.shiftReport
    ? `${formatReportDate(photo.shiftReport.date)} · ${shiftTypeLabel(photo.shiftReport.shiftType)}`
    : `Uploaded ${formatUploadDate(photo.uploadedAt)}`;
  return `${when} · by ${photo.uploadedBy.name}`;
}

function PhotoTile({
  photo,
  tags,
  canEditTags,
  canDownload,
  canDelete,
  catOptions,
  leftCatOptions,
  onTagsSaved,
  onOpen,
}: {
  photo: BrowsePhoto;
  /** The photo's tags, including any saved since the list loaded. */
  tags: PhotoTags;
  canEditTags: boolean;
  canDownload: boolean;
  canDelete: boolean;
  catOptions: CatOption[];
  leftCatOptions: CatOption[];
  onTagsSaved: (saved: UploadedPhotoSummary) => void;
  onOpen: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [downloadError, setDownloadError] = useState(false);

  return (
    <Card size="sm" className="gap-0 p-2 text-xs">
      <button
        type="button"
        className="block w-full cursor-zoom-in rounded"
        aria-label="View photo"
        onClick={onOpen}
      >
        <AuthenticatedImage
          photoId={photo.id}
          alt={photo.shiftReport ? "Shift report photo" : "Cat photo"}
          className="h-40 w-full rounded object-cover"
        />
      </button>
      <div className="mt-1 space-y-0.5">
        {photo.shiftReport ? (
          <Link
            to={`/shift-reports/${photo.shiftReport.id}`}
            className="text-action hover:underline"
          >
            {formatReportDate(photo.shiftReport.date)} ·{" "}
            {shiftTypeLabel(photo.shiftReport.shiftType)}
          </Link>
        ) : (
          <p>Uploaded {formatUploadDate(photo.uploadedAt)}</p>
        )}
        <p className="text-muted-foreground">by {photo.uploadedBy.name}</p>
        <div className="flex items-center justify-between gap-1">
          <span className="truncate">{tagLabel(tags)}</span>
          <span className="flex shrink-0 gap-2">
            {canEditTags && (
              <button
                type="button"
                className="-m-1.5 p-1.5 text-action"
                onClick={() => setEditing((v) => !v)}
                aria-label="Edit tags"
              >
                <Pencil className="h-3 w-3" />
              </button>
            )}
            {canDownload && (
              <button
                type="button"
                className="-m-1.5 p-1.5 text-action"
                onClick={() =>
                  downloadFromApi(
                    `/api/photos/${photo.id}/download`,
                    `photo-${photo.id}.jpg`,
                  ).catch(() => setDownloadError(true))
                }
                aria-label="Download original"
              >
                <Download className="h-3 w-3" />
              </button>
            )}
            {canDelete && <DeletePhotoButton photoId={photo.id} className="-m-1.5 p-1.5" />}
          </span>
        </div>
        {downloadError && <p className="text-destructive">Download failed</p>}
      </div>
      {editing && (
        <PhotoTagEditor
          photoId={photo.id}
          initialCatIds={tags.map((t) => t.catId)}
          initialTags={tags}
          catOptions={catOptions}
          leftCatOptions={leftCatOptions}
          // Keep the grid as it is so a photo tagged under "Unassigned" (or
          // untagged under a cat) stays put until the filters or page change.
          refreshPhotoList={false}
          onSaved={onTagsSaved}
          onDone={() => setEditing(false)}
        />
      )}
    </Card>
  );
}

/** "Dec 5, 2026" in the viewer's own time zone. */
function formatUploadDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

type PhotoScope = "current" | "left" | "unassigned" | "all";

const SCOPES: [PhotoScope, string][] = [
  ["current", "At PetSmart"],
  ["left", "Left PetSmart"],
  ["unassigned", "Unassigned"],
  ["all", "All"],
];

const CHIP_CLASS =
  "h-9 rounded-full bg-white px-3 text-foreground data-[state=on]:border-brand data-[state=on]:bg-brand data-[state=on]:text-white data-[state=on]:hover:bg-brand data-[state=on]:hover:text-white";

/** The cats the picker offers under each chip. */
function catFitsScope(cat: CatOption, scope: PhotoScope): boolean {
  if (scope === "current") return cat.active;
  if (scope === "left") return !cat.active;
  return scope === "all";
}

export default function PhotosPage() {
  const { data: session } = authClient.useSession();
  const isAdmin = useIsLocationAdmin();
  const myId = session?.user.id;

  // A cat's page links here with ?catId=, across all its photos (a cat that
  // has left keeps them). Read once; the filters are ordinary state after.
  const [searchParams] = useSearchParams();
  const linkedCatId = Number(searchParams.get("catId")) || null;
  const [scope, setScope] = useState<PhotoScope>(linkedCatId ? "all" : "current");
  const [catId, setCatId] = useState<number | null>(linkedCatId);
  const [from, setFrom] = useState("");
  const phoneFilters = usePhoneFilters();
  const [to, setTo] = useState("");
  const [uploadedById, setUploadedById] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = usePageSize(
    "photos.pageSize",
    PHOTO_PAGE_SIZE_OPTIONS,
    DEFAULT_PHOTO_PAGE_SIZE,
  );
  const [zipError, setZipError] = useState(false);

  const { data: cats } = useCatOptions();
  const activeCats = (cats ?? []).filter((cat) => cat.active);
  const leftCats = (cats ?? []).filter((cat) => !cat.active);
  // Tags saved on this page since the list loaded, by photo id.
  const [savedTags, setSavedTags] = useState<Record<number, PhotoTags>>({});
  const [viewing, setViewing] = useState<number | null>(null);
  const pickerCats = (cats ?? []).filter((cat) => catFitsScope(cat, scope));

  const { data: uploaders } = useQuery({
    queryKey: ["photos", "uploaders"],
    queryFn: async () => {
      const { data } = await api.get<{ uploaders: { id: string; name: string }[] }>(
        "/api/photos/uploaders",
      );
      return data.uploaders;
    },
  });
  const otherUploaders = (uploaders ?? []).filter((u) => u.id !== myId);

  const filters: Record<string, string> = {
    scope,
    ...(catId !== null && { catId: String(catId) }),
    ...(from && { from }),
    ...(to && { to }),
    ...(uploadedById && { uploadedById }),
  };
  const filtersActive = scope !== "current" || catId !== null || !!from || !!to || !!uploadedById;

  const { data, isLoading, isPlaceholderData, error } = useQuery({
    queryKey: ["photos", filters, page, pageSize],
    queryFn: async () => {
      const { data } = await api.get<{ photos: BrowsePhoto[]; total: number }>("/api/photos", {
        params: { ...filters, limit: pageSize, offset: (page - 1) * pageSize },
      });
      return data;
    },
    placeholderData: keepPreviousData,
    // Coming back to the tab mustn't reload the grid out from under someone
    // tagging photos (see refreshPhotoList on PhotoTagEditor).
    refetchOnWindowFocus: false,
  });
  const photos = data?.photos;
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const tagsOf = (photo: BrowsePhoto) => savedTags[photo.id] ?? photo.tags;
  const viewerItems: PhotoViewerItem[] = (photos ?? []).map((photo) => ({
    key: String(photo.id),
    photoId: photo.id,
    caption: tagLabel(tagsOf(photo)),
    detail: photoDetail(photo),
  }));

  function resetPaging<T>(setter: (v: T) => void) {
    return (v: T) => {
      setter(v);
      setPage(1);
    };
  }

  function changeScope(next: PhotoScope) {
    setScope(next);
    setPage(1);
    // Keep the picked cat only if it still belongs under the new chip.
    const picked = cats?.find((cat) => cat.id === catId);
    if (picked && !catFitsScope(picked, next)) setCatId(null);
  }

  function clearFilters() {
    setScope("current");
    setCatId(null);
    setFrom("");
    setTo("");
    setUploadedById("");
    setPage(1);
  }

  return (
    <AppLayout width="5xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">Photos</h1>
        <PhotoUploadDialog cats={activeCats} />
      </div>

      <div className="mb-6 flex flex-wrap items-end gap-3">
        <ToggleGroup
          type="single"
          variant="outline"
          aria-label="Which cats"
          className="w-full flex-wrap"
          value={scope}
          // Re-clicking the selected chip yields "": go back to the default.
          onValueChange={(next) => changeScope(next === "" ? "current" : (next as PhotoScope))}
        >
          {SCOPES.map(([value, label]) => (
            <ToggleGroupItem key={value} value={value} className={CHIP_CLASS}>
              {label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <PhoneFiltersButton
          open={phoneFilters.open}
          onToggle={phoneFilters.toggle}
          activeCount={[catId, from, to, uploadedById].filter(Boolean).length}
        />
        <div className={cn("w-full space-y-1 sm:w-auto", phoneFilters.hiddenClass)}>
          <Label htmlFor="photoCat">Cat</Label>
          <CatCombobox
            id="photoCat"
            cats={pickerCats}
            value={catId}
            disabled={scope === "unassigned"}
            onChange={resetPaging(setCatId)}
          />
        </div>
        <div className={cn("w-full space-y-1 sm:w-auto", phoneFilters.hiddenClass)}>
          <Label htmlFor="photoFrom">From</Label>
          <Input
            id="photoFrom"
            type="date"
            className="w-full sm:w-auto"
            value={from}
            onChange={(e) => resetPaging(setFrom)(e.target.value)}
          />
        </div>
        <div className={cn("w-full space-y-1 sm:w-auto", phoneFilters.hiddenClass)}>
          <Label htmlFor="photoTo">To</Label>
          <Input
            id="photoTo"
            type="date"
            className="w-full sm:w-auto"
            value={to}
            onChange={(e) => resetPaging(setTo)(e.target.value)}
          />
        </div>
        <div className={cn("w-full space-y-1 sm:w-auto", phoneFilters.hiddenClass)}>
          <Label htmlFor="photoUploader">Uploaded by</Label>
          <NativeSelect
            id="photoUploader"
            className="w-full sm:w-fit"
            value={uploadedById}
            onChange={(e) => resetPaging(setUploadedById)(e.target.value)}
          >
            <NativeSelectOption value="">Anyone</NativeSelectOption>
            {myId && <NativeSelectOption value={myId}>Me</NativeSelectOption>}
            {otherUploaders.map((u) => (
              <NativeSelectOption key={u.id} value={u.id}>
                {u.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        {filtersActive && (
          <Button variant="ghost" onClick={clearFilters}>
            Clear filters
          </Button>
        )}
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {data ? `${total} ${total === 1 ? "photo" : "photos"}` : "\u00a0"}
        </p>
        {isAdmin && (
          <Button
            variant="secondary"
            disabled={total === 0}
            onClick={() => {
              setZipError(false);
              downloadFromApi(
                `/api/photos/download-zip?${new URLSearchParams(filters).toString()}`,
                "photos.zip",
              ).catch(() => setZipError(true));
            }}
          >
            <Download className="mr-1 h-4 w-4" />
            Download all (zip)
          </Button>
        )}
      </div>
      {zipError && <ErrorAlert message="Couldn't download the zip" />}

      {error ? (
        <ErrorAlert message="Failed to fetch photos" />
      ) : isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : photos && photos.length > 0 ? (
        <>
          <div
            className={cn(
              "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4",
              isPlaceholderData && "opacity-60",
            )}
          >
            {photos.map((photo, index) => (
              <PhotoTile
                key={photo.id}
                photo={photo}
                tags={tagsOf(photo)}
                onOpen={() => setViewing(index)}
                onTagsSaved={(saved) =>
                  setSavedTags((prev) => ({ ...prev, [saved.id]: saved.tags }))
                }
                leftCatOptions={leftCats}
                canDownload={isAdmin}
                canEditTags={isAdmin || photo.uploadedBy.id === myId}
                canDelete={isAdmin || photo.uploadedBy.id === myId}
                catOptions={activeCats}
              />
            ))}
          </div>
          <PhotoViewer
            items={viewerItems}
            index={viewing}
            onIndexChange={setViewing}
            onClose={() => setViewing(null)}
          />
          <Pagination
            page={page}
            totalPages={totalPages}
            onPageChange={(next) => {
              setPage(next);
              window.scrollTo({ top: 0 });
            }}
            pageSize={pageSize}
            onPageSizeChange={resetPaging(setPageSize)}
            pageSizeLabel="Photos per page"
            pageSizeOptions={PHOTO_PAGE_SIZE_OPTIONS}
            pending={isPlaceholderData}
          />
        </>
      ) : (
        <div className="space-y-2 text-sm text-muted-foreground">
          <p>No photos match.</p>
          {filtersActive && (
            <Button variant="secondary" size="sm" onClick={clearFilters}>
              Clear filters
            </Button>
          )}
        </div>
      )}
    </AppLayout>
  );
}
