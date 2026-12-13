import type { Prisma } from "../generated/prisma/client.ts";
import { parseDateParam, parseIdParam, submittedOnly } from "./reportQueries.ts";

/**
 * Which cats' photos the browse view shows: `current` (default) → tagged with at
 * least one active cat; `left` → tagged with at least one inactive cat (a photo
 * of both shows under each); `unassigned` → no tags; `all` → everything.
 */
export const PHOTO_SCOPES = ["current", "left", "unassigned", "all"] as const;
export type PhotoScope = (typeof PHOTO_SCOPES)[number];

function scopeFilter(scope: PhotoScope): Prisma.PhotoWhereInput {
  switch (scope) {
    case "current":
      return { tags: { some: { cat: { active: true } } } };
    case "left":
      return { tags: { some: { cat: { active: false } } } };
    case "unassigned":
      return { tags: { none: {} } };
    case "all":
      return {};
  }
}

/**
 * Photos anyone may browse: those on a submitted report, plus standalone
 * photos uploaded from the Photos page (no report at all). Draft reports'
 * photos stay hidden until the report is submitted.
 */
export const visiblePhoto: Prisma.PhotoWhereInput = {
  OR: [{ shiftReport: submittedOnly }, { shiftReportId: null }],
};

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The browse/zip filter from query params: `scope`, `catId`, `from`/`to`
 * (YYYY-MM-DD, inclusive: the report date, or the UTC upload day for a
 * standalone photo) and `uploadedById`. Visible photos only (`visiblePhoto`),
 * in the given location. Returns null if any param is present but invalid.
 */
export function photoBrowseWhere(
  query: Record<string, unknown>,
  locationId: number,
): Prisma.PhotoWhereInput | null {
  const rawScope = query.scope === undefined || query.scope === "" ? "current" : query.scope;
  if (!PHOTO_SCOPES.includes(rawScope as PhotoScope)) return null;
  const scope = rawScope as PhotoScope;

  const catId = parseIdParam(query.catId);
  const from = parseDateParam(query.from);
  const to = parseDateParam(query.to);
  if (catId === null || from === null || to === null) return null;

  const uploadedById = query.uploadedById;
  if (uploadedById !== undefined && typeof uploadedById !== "string") return null;

  const and: Prisma.PhotoWhereInput[] = [{ locationId }, visiblePhoto, scopeFilter(scope)];
  if (catId !== undefined) and.push({ tags: { some: { catId } } });
  if (from !== undefined || to !== undefined) {
    and.push({
      OR: [
        { shiftReport: { date: { ...(from && { gte: from }), ...(to && { lte: to }) } } },
        {
          shiftReportId: null,
          uploadedAt: {
            ...(from && { gte: from }),
            ...(to && { lt: new Date(to.getTime() + DAY_MS) }),
          },
        },
      ],
    });
  }
  if (uploadedById) and.push({ uploadedById });
  return { AND: and };
}
