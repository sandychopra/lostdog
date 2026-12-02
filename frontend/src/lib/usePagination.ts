import { useState } from "react";

export const PAGE_SIZE_OPTIONS = [5, 10, 25] as const;
export const DEFAULT_PAGE_SIZE = 10;

function readSavedPageSize(
  storageKey: string,
  options: readonly number[],
  fallback: number,
): number {
  try {
    const saved = Number(localStorage.getItem(storageKey));
    return options.includes(saved) ? saved : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Each person's last "per page" choice for a list, kept on their device. Lists
 * with their own sizes (e.g. the photo grid) pass `options` and `fallback`.
 */
export function usePageSize(
  storageKey: string,
  options: readonly number[] = PAGE_SIZE_OPTIONS,
  fallback: number = DEFAULT_PAGE_SIZE,
): [number, (size: number) => void] {
  const [pageSize, setPageSize] = useState(() => readSavedPageSize(storageKey, options, fallback));
  function update(size: number) {
    setPageSize(size);
    try {
      localStorage.setItem(storageKey, String(size));
    } catch {
      // Storage can be unavailable (private mode); the choice just isn't kept.
    }
  }
  return [pageSize, update];
}

/**
 * Pages a list that's already loaded in full (filtered and sorted in the
 * browser). Whenever `resetKey` changes (filters, sort) it goes back to page 1,
 * and if the list shrinks under the current page (an item resolved or removed)
 * it shows the last page instead.
 */
export function useClientPagination<T>(items: T[], storageKey: string, resetKey: string) {
  const [pageSize, savePageSize] = usePageSize(storageKey);
  const [paging, setPaging] = useState({ key: resetKey, page: 1 });
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const page = Math.min(paging.key === resetKey ? paging.page : 1, totalPages);

  return {
    page,
    pageSize,
    totalPages,
    total: items.length,
    pageItems: items.slice((page - 1) * pageSize, page * pageSize),
    setPage: (next: number) => {
      setPaging({ key: resetKey, page: next });
      window.scrollTo({ top: 0 });
    },
    setPageSize: (size: number) => {
      savePageSize(size);
      setPaging({ key: resetKey, page: 1 });
    },
  };
}
