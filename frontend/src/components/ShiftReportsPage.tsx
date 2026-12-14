import { useState } from "react";
import { useSearchParams } from "react-router";
import { cn } from "../lib/utils";
import { PhoneFiltersButton, usePhoneFilters } from "./PhoneFilters";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { authClient } from "../lib/auth-client";
import { catOptionLabel, useCatOptions } from "../lib/useCatOptions";
import { Button } from "./ui/button";
import { Label } from "./ui/label";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";
import { Input } from "./ui/input";
import ShiftReportsTable from "./ShiftReportsTable";
import FilterCombobox from "./FilterCombobox";
import { usePageSize } from "../lib/usePagination";
import AppLayout from "./AppLayout";

export default function ShiftReportsPage() {
  // Other pages can open this one already filtered, e.g. a kennel's page
  // links to ?kennelId=3. Read once; the filters are ordinary state after.
  const [searchParams] = useSearchParams();
  const [catId, setCatId] = useState(() => searchParams.get("catId") ?? "");
  const [kennelId, setKennelId] = useState(() => searchParams.get("kennelId") ?? "");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [authorId, setAuthorId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = usePageSize("shiftReports.pageSize");

  const { data: session } = authClient.useSession();
  const myId = session?.user.id;
  const { data: cats } = useCatOptions();
  const { data: authors } = useQuery({
    queryKey: ["shiftReports", "authors"],
    queryFn: async () => {
      const { data } = await api.get<{ authors: { id: string; name: string }[] }>(
        "/api/shift-reports/authors",
      );
      return data.authors;
    },
  });
  // "Me" first (even before writing a first report), then everyone else.
  const authorOptions = [
    ...(myId ? [{ id: myId, label: "Me", keywords: ["Me", session?.user.name ?? ""] }] : []),
    ...(authors ?? [])
      .filter((a) => a.id !== myId)
      .map((a) => ({ id: a.id, label: a.name, keywords: [a.name] })),
  ];
  const { data: kennels } = useQuery({
    // Archived kennels included: their old reports should stay searchable.
    queryKey: ["kennels", "includeArchived"],
    queryFn: async () => {
      const { data } = await api.get<{
        kennels: { id: number; number: number; deletedAt: string | null }[];
      }>("/api/kennels?includeArchived=true");
      return data.kennels;
    },
  });

  const filters = {
    ...(catId && { catId: Number(catId) }),
    ...(kennelId && { kennelId: Number(kennelId) }),
    ...(from && { from }),
    ...(to && { to }),
    ...(authorId && { authorId }),
  };
  const hasFilters = Object.keys(filters).length > 0;
  const phoneFilters = usePhoneFilters();

  function resetPaging<T>(setter: (v: T) => void) {
    return (v: T) => {
      setter(v);
      setPage(1);
    };
  }

  return (
    <AppLayout width="5xl">
      <h1 className="mb-6 text-3xl font-bold">Shift Reports</h1>

      <div className="mb-6 flex flex-wrap items-end gap-3">
        <PhoneFiltersButton
          open={phoneFilters.open}
          onToggle={phoneFilters.toggle}
          activeCount={Object.keys(filters).length}
        />
        <div className={cn("w-full space-y-1 sm:w-auto", phoneFilters.hiddenClass)}>
          <Label htmlFor="filterCat">Cat</Label>
          <NativeSelect
            id="filterCat"
            className="w-full sm:w-fit"
            value={catId}
            onChange={(e) => resetPaging(setCatId)(e.target.value)}
          >
            <NativeSelectOption value="">All cats</NativeSelectOption>
            {cats?.map((cat) => (
              <NativeSelectOption key={cat.id} value={cat.id}>
                {catOptionLabel(cat)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className={cn("w-full space-y-1 sm:w-auto", phoneFilters.hiddenClass)}>
          <Label htmlFor="filterKennel">Kennel</Label>
          <NativeSelect
            id="filterKennel"
            className="w-full sm:w-fit"
            value={kennelId}
            onChange={(e) => resetPaging(setKennelId)(e.target.value)}
          >
            <NativeSelectOption value="">All kennels</NativeSelectOption>
            {kennels?.map((kennel) => (
              <NativeSelectOption key={kennel.id} value={kennel.id}>
                Kennel {kennel.number}
                {kennel.deletedAt && " (archived)"}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className={cn("w-full space-y-1 sm:w-auto", phoneFilters.hiddenClass)}>
          <Label htmlFor="filterAuthor">Submitted by</Label>
          <FilterCombobox
            id="filterAuthor"
            options={authorOptions}
            value={authorId}
            onChange={resetPaging(setAuthorId)}
            placeholder="Everyone"
            searchPlaceholder="Search names…"
            emptyText="No reports yet."
            noMatchText="No matching names."
            clearLabel="Clear submitted by"
          />
        </div>
        <div className={cn("w-full space-y-1 sm:w-auto", phoneFilters.hiddenClass)}>
          <Label htmlFor="filterFrom">From</Label>
          <Input
            id="filterFrom"
            type="date"
            className="w-full sm:w-auto"
            value={from}
            onChange={(e) => resetPaging(setFrom)(e.target.value)}
          />
        </div>
        <div className={cn("w-full space-y-1 sm:w-auto", phoneFilters.hiddenClass)}>
          <Label htmlFor="filterTo">To</Label>
          <Input
            id="filterTo"
            type="date"
            className="w-full sm:w-auto"
            value={to}
            onChange={(e) => resetPaging(setTo)(e.target.value)}
          />
        </div>
        {hasFilters && (
          <Button
            variant="secondary"
            onClick={() => {
              setCatId("");
              setKennelId("");
              setFrom("");
              setTo("");
              setAuthorId(null);
              setPage(1);
            }}
          >
            Clear
          </Button>
        )}
      </div>
      {hasFilters && (
        <p className="-mt-3 mb-4 text-sm text-muted-foreground">
          {authorId ? "Includes their drafts." : "Filtered results show submitted reports only."}
        </p>
      )}

      <ShiftReportsTable
        filters={filters}
        page={page}
        pageSize={pageSize}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setPage(1);
        }}
        onPageChange={(next) => {
          setPage(next);
          window.scrollTo({ top: 0 });
        }}
      />
    </AppLayout>
  );
}
