import { useEffect, useId, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Label } from "./ui/label";
import CatMultiSelect, { type CatOption } from "./CatMultiSelect";
import type { UploadedPhotoSummary } from "./PhotoUploadSection";

// Short pause so picking several cats in a row is one request, not one each.
const SAVE_DEBOUNCE_MS = 500;

interface PhotoTagEditorProps {
  photoId: number;
  initialCatIds: number[];
  /** Cats offered in the picker (cats currently at PetSmart). */
  catOptions: CatOption[];
  /** The photo's current tags; always shown as chips even if not in `catOptions`. */
  initialTags?: { catId: number; cat: { name: string } }[];
  /**
   * Cats that have left PetSmart. When given, a checkbox lets the user add
   * them to the picker (Photos page only).
   */
  leftCatOptions?: CatOption[];
  /**
   * False keeps the photo list on screen as it is (the Photos page: a tagged
   * photo shouldn't vanish from "Unassigned" mid-edit); the cached lists are
   * still marked stale so the next filter/page change loads fresh data.
   */
  refreshPhotoList?: boolean;
  /** Called with the updated photo after each successful save. */
  onSaved?: (photo: UploadedPhotoSummary) => void;
  onDone: () => void;
}

// Shared by the shift-report photo section and the Photos browse page. Tag
// changes save on their own — there's no Save button to forget.
export default function PhotoTagEditor({
  photoId,
  initialCatIds,
  catOptions,
  initialTags = [],
  leftCatOptions,
  refreshPhotoList = true,
  onSaved,
  onDone,
}: PhotoTagEditorProps) {
  const queryClient = useQueryClient();
  const [catIds, setCatIds] = useState(initialCatIds);
  const [includeLeft, setIncludeLeft] = useState(false);
  const includeLeftId = useId();

  // CatMultiSelect only shows chips for cats it's offered, so a photo already
  // tagged with a cat outside the list (one that has left) still gets its chip.
  const offered = [...catOptions];
  if (includeLeft && leftCatOptions) {
    offered.push(...leftCatOptions.map((cat) => ({ id: cat.id, name: `${cat.name} (left)` })));
  }
  const offeredIds = new Set(offered.map((cat) => cat.id));
  for (const tag of initialTags) {
    if (!offeredIds.has(tag.catId)) {
      offered.push({ id: tag.catId, name: tag.cat.name });
      offeredIds.add(tag.catId);
    }
  }
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

  const pendingRef = useRef<number[] | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Saves run one after another so an older selection can't land last.
  const chainRef = useRef<Promise<void>>(Promise.resolve());
  const onSavedRef = useRef(onSaved);
  useEffect(() => {
    onSavedRef.current = onSaved;
  }, [onSaved]);

  function flush() {
    clearTimeout(timerRef.current);
    const ids = pendingRef.current;
    if (ids === null) return;
    pendingRef.current = null;
    setStatus("saving");
    chainRef.current = chainRef.current.then(async () => {
      try {
        const { data } = await api.put(`/api/photos/${photoId}/tags`, { catIds: ids });
        if (pendingRef.current === null) setStatus("saved");
        onSavedRef.current?.(data.photo as UploadedPhotoSummary);
        queryClient.invalidateQueries({ queryKey: ["shiftReports"] });
        queryClient.invalidateQueries({
          queryKey: ["photos"],
          ...(!refreshPhotoList && { refetchType: "none" }),
        });
        queryClient.invalidateQueries({ queryKey: ["catHistory"] });
      } catch {
        setStatus("error");
      }
    });
  }

  // Closing the editor (or leaving the page) mid-pause still saves.
  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  });
  useEffect(() => () => flushRef.current(), []);

  function handleChange(next: number[]) {
    setCatIds(next);
    pendingRef.current = next;
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(flush, SAVE_DEBOUNCE_MS);
  }

  return (
    <div className="mt-1 space-y-1">
      <CatMultiSelect cats={offered} selectedIds={catIds} onChange={handleChange} />
      {leftCatOptions && leftCatOptions.length > 0 && (
        <div className="flex items-center gap-2">
          <Checkbox
            id={includeLeftId}
            checked={includeLeft}
            onCheckedChange={(c) => setIncludeLeft(c === true)}
          />
          <Label htmlFor={includeLeftId} className="text-xs font-normal">
            Include cats that have left PetSmart
          </Label>
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        <span
          className={
            status === "error" ? "text-xs text-destructive" : "text-xs text-muted-foreground"
          }
          aria-live="polite"
        >
          {status === "saving"
            ? "Saving…"
            : status === "saved"
              ? "Saved"
              : status === "error"
                ? "Couldn't save tags"
                : null}
        </span>
        <Button
          type="button"
          variant="secondary"
          className="h-7 px-3 text-xs"
          onClick={() => {
            flush();
            onDone();
          }}
        >
          Done
        </Button>
      </div>
    </div>
  );
}
