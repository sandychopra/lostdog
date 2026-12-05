import { api } from "./api";
import { prepareImageForUpload } from "./prepareImage";

/**
 * Uploads one photo. With a shiftReportId it's added to that report (author or
 * Admin only); without one it's a standalone photo from the Photos page.
 */
export async function uploadPhoto(args: {
  file: File;
  shiftReportId?: number;
  catIds: number[];
  clientUploadId: string;
}) {
  const formData = new FormData();
  formData.append("clientUploadId", args.clientUploadId);
  formData.append("photo", await prepareImageForUpload(args.file));
  if (args.shiftReportId !== undefined) {
    formData.append("shiftReportId", String(args.shiftReportId));
  }
  if (args.catIds.length > 0) formData.append("catIds", JSON.stringify(args.catIds));
  return api.post("/api/photos", formData);
}
