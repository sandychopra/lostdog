import { useEffect, useMemo, useState } from "react";
import { X, Pencil, Image as ImageIcon, Camera } from "lucide-react";
import AuthenticatedImage from "./AuthenticatedImage";
import CatMultiSelect, { type CatOption } from "./CatMultiSelect";
import PhotoTagEditor from "./PhotoTagEditor";
import PhotoViewer, { type PhotoViewerItem } from "./PhotoViewer";
import DeletePhotoButton from "./DeletePhotoButton";
import { buttonVariants } from "./ui/button";
import { authClient } from "../lib/auth-client";
import { cn } from "../lib/utils";
import { useIsLocationAdmin } from "../lib/location";

// crypto.randomUUID only exists in secure contexts; getRandomValues works on a
// plain-http LAN address too (e.g. testing on a phone).
function newClientUploadId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

export interface QueuedPhoto {
  file: File;
  catIds: number[];
  /** Sent with the upload so a retried/duplicated send can't store it twice. */
  clientUploadId: string;
}

export interface UploadedPhotoSummary {
  id: number;
  tags: { catId: number; cat: { id: number; name: string } }[];
  uploadedBy: { id: string; name: string };
}

interface PhotoUploadSectionProps {
  queued: QueuedPhoto[];
  onQueuedChange: (next: QueuedPhoto[]) => void;
  uploaded?: UploadedPhotoSummary[];
  onUploadedDeleted?: (photoId: number) => void;
  onUploadedTagsSaved?: (photo: UploadedPhotoSummary) => void;
  catOptions: CatOption[];
  // Individual cat entries auto-tag server-side, so they don't need a tag
  // picker; group entries and the report-level section do (see photos.ts).
  showTagPicker?: boolean;
}

function QueuedThumb({
  photo,
  onRemove,
  onTagsChange,
  catOptions,
  showTagPicker,
  onOpen,
}: {
  photo: QueuedPhoto;
  onRemove: () => void;
  onTagsChange: (catIds: number[]) => void;
  catOptions: CatOption[];
  showTagPicker?: boolean;
  onOpen: () => void;
}) {
  const [editingTags, setEditingTags] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const previewUrl = useMemo(() => URL.createObjectURL(photo.file), [photo.file]);

  useEffect(() => {
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  return (
    <div className="relative w-28 rounded-md border border-input p-1.5">
      <button
        type="button"
        className="absolute -top-2 -right-2 flex h-7 w-7 items-center justify-center rounded-full bg-destructive text-white"
        onClick={onRemove}
        aria-label="Remove photo"
      >
        <X className="h-4 w-4" />
      </button>
      {previewFailed ? (
        <div className="flex h-24 w-full flex-col items-center justify-center gap-1 rounded bg-muted p-1 text-center">
          <ImageIcon className="h-6 w-6 text-muted-foreground" />
          <span className="w-full truncate text-xs text-muted-foreground">{photo.file.name}</span>
        </div>
      ) : (
        <button
          type="button"
          className="block w-full cursor-zoom-in rounded"
          aria-label="View photo"
          onClick={onOpen}
        >
          <img
            src={previewUrl}
            alt="Queued upload"
            className="h-24 w-full rounded object-cover"
            onError={() => setPreviewFailed(true)}
          />
        </button>
      )}
      {showTagPicker && (
        <div className="mt-1">
          <button
            type="button"
            className="text-xs text-blue hover:underline"
            onClick={() => setEditingTags((v) => !v)}
          >
            {photo.catIds.length > 0 ? `${photo.catIds.length} tagged` : "Tag cats"}
          </button>
          {editingTags && (
            <CatMultiSelect cats={catOptions} selectedIds={photo.catIds} onChange={onTagsChange} />
          )}
        </div>
      )}
    </div>
  );
}

function UploadedThumb({
  photo,
  catOptions,
  showTagPicker,
  onDeleted,
  onTagsSaved,
  onOpen,
}: {
  photo: UploadedPhotoSummary;
  catOptions: CatOption[];
  showTagPicker?: boolean;
  onDeleted?: () => void;
  onTagsSaved?: (photo: UploadedPhotoSummary) => void;
  onOpen: () => void;
}) {
  const [editingTags, setEditingTags] = useState(false);
  const { data: session } = authClient.useSession();
  const isAdmin = useIsLocationAdmin();
  const canDelete = isAdmin || photo.uploadedBy.id === session?.user.id;

  return (
    <div className="relative w-28 rounded-md border border-input p-1.5">
      {canDelete && (
        <DeletePhotoButton
          photoId={photo.id}
          onDeleted={onDeleted}
          className="absolute -top-2 -right-2 flex h-7 w-7 items-center justify-center rounded-full bg-destructive text-white [&_svg]:h-4 [&_svg]:w-4"
        />
      )}
      <button
        type="button"
        className="block w-full cursor-zoom-in rounded"
        aria-label="View photo"
        onClick={onOpen}
      >
        <AuthenticatedImage
          photoId={photo.id}
          alt="Shift report photo"
          className="h-24 w-full rounded object-cover"
        />
      </button>
      <div className="mt-1 flex items-center justify-between gap-1">
        <span className="truncate text-xs text-muted-foreground">
          {photo.tags.length > 0 ? photo.tags.map((t) => t.cat.name).join(", ") : "Unassigned"}
        </span>
        {showTagPicker && (
          <button
            type="button"
            className="shrink-0 text-blue"
            onClick={() => setEditingTags((v) => !v)}
            aria-label="Edit tags"
          >
            <Pencil className="h-3 w-3" />
          </button>
        )}
      </div>
      {editingTags && (
        <PhotoTagEditor
          photoId={photo.id}
          initialCatIds={photo.tags.map((t) => t.catId)}
          initialTags={photo.tags}
          catOptions={catOptions}
          onSaved={onTagsSaved}
          onDone={() => setEditingTags(false)}
        />
      )}
    </div>
  );
}

export default function PhotoUploadSection({
  queued,
  onQueuedChange,
  uploaded = [],
  onUploadedDeleted,
  onUploadedTagsSaved,
  catOptions,
  showTagPicker = true,
}: PhotoUploadSectionProps) {
  const [viewing, setViewing] = useState<number | null>(null);
  // Uploaded photos first, then queued ones, matching the thumbnail order.
  const untaggedLabel = showTagPicker ? "Unassigned" : "Photo";
  const catNames = new Map(catOptions.map((cat) => [cat.id, cat.name]));
  const viewerItems: PhotoViewerItem[] = [
    ...uploaded.map((photo) => ({
      key: `u${photo.id}`,
      photoId: photo.id,
      caption: photo.tags.length > 0 ? photo.tags.map((t) => t.cat.name).join(", ") : untaggedLabel,
    })),
    ...queued.map((photo) => {
      const names = photo.catIds.flatMap((id) => catNames.get(id) ?? []);
      return {
        key: `q${photo.clientUploadId}`,
        file: photo.file,
        caption: names.length > 0 ? names.join(", ") : untaggedLabel,
        detail: "Not uploaded yet",
      };
    }),
  ];

  function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    onQueuedChange([
      ...queued,
      ...Array.from(files).map((file) => ({
        file,
        catIds: [] as number[],
        clientUploadId: newClientUploadId(),
      })),
    ]);
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {uploaded.map((photo, index) => (
          <UploadedThumb
            key={photo.id}
            photo={photo}
            onOpen={() => setViewing(index)}
            catOptions={catOptions}
            showTagPicker={showTagPicker}
            onDeleted={() => onUploadedDeleted?.(photo.id)}
            onTagsSaved={onUploadedTagsSaved}
          />
        ))}
        {queued.map((photo, index) => (
          <QueuedThumb
            key={photo.clientUploadId}
            photo={photo}
            catOptions={catOptions}
            showTagPicker={showTagPicker}
            onOpen={() => setViewing(uploaded.length + index)}
            onRemove={() => onQueuedChange(queued.filter((_, i) => i !== index))}
            onTagsChange={(catIds) =>
              onQueuedChange(queued.map((p, i) => (i === index ? { ...p, catIds } : p)))
            }
          />
        ))}
      </div>
      <PhotoViewer
        items={viewerItems}
        index={viewing}
        onIndexChange={setViewing}
        onClose={() => setViewing(null)}
      />
      <div className="flex flex-wrap gap-2">
        <label className={cn(buttonVariants({ variant: "outline" }), "flex-1 sm:flex-none")}>
          <input
            type="file"
            accept="image/*,image/heic,image/heif"
            multiple
            className="hidden"
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <ImageIcon className="h-4 w-4" />
          Choose from Library
        </label>
        <label className={cn(buttonVariants({ variant: "outline" }), "flex-1 sm:flex-none")}>
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <Camera className="h-4 w-4" />
          Take Photo
        </label>
      </div>
    </div>
  );
}
