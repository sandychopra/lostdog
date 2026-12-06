import { useEffect, useMemo, useRef } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import AuthenticatedImage from "./AuthenticatedImage";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";

export interface PhotoViewerItem {
  key: string;
  /** An uploaded photo, loaded through the photo endpoints. */
  photoId?: number;
  /** A photo picked in the form but not uploaded yet. */
  file?: File;
  /** Cat names, or a fallback such as "Unassigned". */
  caption: string;
  /** Extra line under the caption (e.g. the report date). */
  detail?: string;
}

interface PhotoViewerProps {
  items: PhotoViewerItem[];
  /** The photo shown; null keeps the viewer closed. */
  index: number | null;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}

// A swipe shorter than this is a tap or a wobble, not a page turn.
const SWIPE_MIN_PX = 50;

function LocalImage({ file, className }: { file: File; className: string }) {
  const url = useMemo(() => URL.createObjectURL(file), [file]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return <img src={url} alt="Photo" className={className} />;
}

function ViewerImage({ item, className }: { item: PhotoViewerItem; className: string }) {
  if (item.file) return <LocalImage file={item.file} className={className} />;
  if (item.photoId === undefined) return null;
  return (
    <AuthenticatedImage photoId={item.photoId} size="full" alt="Photo" className={className} />
  );
}

/** Enlarged photo with prev/next arrows, arrow keys and swipe through `items`. */
export default function PhotoViewer({ items, index, onIndexChange, onClose }: PhotoViewerProps) {
  const touchStartX = useRef<number | null>(null);
  const open = index !== null && index >= 0 && index < items.length;
  const item = open ? items[index] : undefined;
  const hasPrev = open && index > 0;
  const hasNext = open && index < items.length - 1;

  // The list can shrink underneath an open viewer (a photo deleted); close it.
  useEffect(() => {
    if (index !== null && !open) onClose();
  }, [index, open, onClose]);

  function go(delta: number) {
    if (index === null) return;
    const next = index + delta;
    if (next >= 0 && next < items.length) onIndexChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="max-h-[95dvh] max-w-4xl p-4 sm:p-6"
        aria-describedby={undefined}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") go(-1);
          else if (e.key === "ArrowRight") go(1);
        }}
        onTouchStart={(e) => {
          touchStartX.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          const start = touchStartX.current;
          touchStartX.current = null;
          const end = e.changedTouches[0]?.clientX;
          if (start === null || end === undefined) return;
          if (end - start > SWIPE_MIN_PX) go(-1);
          else if (start - end > SWIPE_MIN_PX) go(1);
        }}
      >
        {item && index !== null && (
          <>
            <DialogHeader className="mb-3 pr-8">
              <DialogTitle className="truncate">{item.caption}</DialogTitle>
              {item.detail && <p className="text-sm text-muted-foreground">{item.detail}</p>}
            </DialogHeader>
            <div className="flex min-h-0 items-center justify-center">
              <ViewerImage
                key={item.key}
                item={item}
                className="max-h-[70dvh] w-full rounded object-contain"
              />
            </div>
            {items.length > 1 && (
              <div className="mt-3 flex items-center justify-between gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => go(-1)}
                  disabled={!hasPrev}
                  aria-label="Previous photo"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <span className="text-sm text-muted-foreground">
                  {index + 1} of {items.length}
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => go(1)}
                  disabled={!hasNext}
                  aria-label="Next photo"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            )}
            {/* Load the neighbors now so the next turn is instant. */}
            <div className="hidden" aria-hidden>
              {hasPrev && <ViewerImage item={items[index - 1]!} className="" />}
              {hasNext && <ViewerImage item={items[index + 1]!} className="" />}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
