import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Upload } from "lucide-react";
import { uploadPhoto } from "../lib/photoUpload";
import type { CatOption } from "../lib/useCatOptions";
import ErrorAlert from "./ErrorAlert";
import PhotoUploadSection, { type QueuedPhoto } from "./PhotoUploadSection";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";

/**
 * "Upload photos" on the Photos page: standalone photos that belong to no
 * shift report. Photos taken during a shift still go on the report itself.
 */
export default function PhotoUploadDialog({ cats }: { cats: CatOption[] }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [queued, setQueued] = useState<QueuedPhoto[]>([]);
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  function openChange(next: boolean) {
    if (uploading) return;
    setOpen(next);
    if (next) {
      setQueued([]);
      setFailed(false);
    }
  }

  async function handleUpload() {
    const batch = queued;
    setFailed(false);
    setNotice(null);
    setUploading({ done: 0, total: batch.length });
    // One at a time; each finished photo leaves the queue, so a failure leaves
    // only the unsent ones for a retry (clientUploadId stops duplicates).
    let remaining = batch;
    for (const photo of batch) {
      try {
        await uploadPhoto(photo);
      } catch {
        setFailed(true);
        break;
      }
      remaining = remaining.filter((p) => p !== photo);
      setQueued(remaining);
      setUploading((u) => u && { ...u, done: u.done + 1 });
    }
    setUploading(null);

    const sent = batch.length - remaining.length;
    if (sent > 0) {
      void queryClient.invalidateQueries({ queryKey: ["photos"] });
      void queryClient.invalidateQueries({ queryKey: ["catHistory"] });
    }
    if (remaining.length === 0) {
      setOpen(false);
      const untagged = batch.some((p) => p.catIds.length === 0);
      setNotice(
        `Uploaded ${sent} ${sent === 1 ? "photo" : "photos"}.` +
          (untagged ? " Photos without a cat tag are under Unassigned." : ""),
      );
    }
  }

  return (
    <>
      <Button onClick={() => openChange(true)}>
        <Upload className="mr-1 h-4 w-4" />
        Upload photos
      </Button>
      {notice && (
        <p role="status" className="w-full text-sm text-muted-foreground">
          {notice}
        </p>
      )}
      <Dialog open={open} onOpenChange={openChange}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Upload photos</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Tag the cats in each photo (optional). Photos from a shift belong on that shift report.
          </p>
          <div className="-mx-6 min-h-0 flex-1 overflow-y-auto px-6 pt-2 pb-1">
            <PhotoUploadSection
              queued={queued}
              onQueuedChange={setQueued}
              catOptions={cats}
              showTagPicker
            />
          </div>
          {failed && (
            <ErrorAlert message="Some photos didn't upload. They're still here; try again." />
          )}
          <div className="mt-4 flex shrink-0 justify-end gap-2">
            <Button variant="outline" disabled={!!uploading} onClick={() => openChange(false)}>
              Cancel
            </Button>
            <Button
              disabled={queued.length === 0 || !!uploading}
              onClick={() => void handleUpload()}
            >
              {uploading
                ? `Uploading ${uploading.done + 1} of ${uploading.total}…`
                : queued.length === 0
                  ? "Upload photos"
                  : `Upload ${queued.length} ${queued.length === 1 ? "photo" : "photos"}`}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
