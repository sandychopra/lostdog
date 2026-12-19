import { useState } from "react";
import { Plus, Search } from "lucide-react";
import { CatStatus } from "shared/constants/catStatus.ts";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";
import CatsTable, {
  CAT_SORT_COLUMNS,
  CAT_STATUS_LABELS,
  DEFAULT_CAT_SORT,
  type CatSort,
  type CatSortColumn,
  type CatStatusFilter,
} from "./CatsTable";
import AppLayout from "./AppLayout";
import { useCatActionDialogs } from "./CatActionDialogs";

const STATUS_FILTERS: [CatStatusFilter, string][] = [
  ["current", "At PetSmart"],
  [CatStatus.Available, CAT_STATUS_LABELS[CatStatus.Available]],
  [CatStatus.PendingAdoption, CAT_STATUS_LABELS[CatStatus.PendingAdoption]],
  [CatStatus.Adopted, CAT_STATUS_LABELS[CatStatus.Adopted]],
  ["left", "Left PetSmart"],
  ["all", "All"],
];

export default function CatsPage() {
  const catDialogs = useCatActionDialogs();
  const [status, setStatus] = useState<CatStatusFilter>("current");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<CatSort>(DEFAULT_CAT_SORT);

  const filtersActive = status !== "current" || search.trim() !== "";
  function clearFilters() {
    setStatus("current");
    setSearch("");
  }

  return (
    <AppLayout width="5xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">Cats</h1>
        <div className="flex gap-2">
          <Button onClick={catDialogs.openCreate}>
            <Plus className="mr-1 h-4 w-4" />
            New Cat
          </Button>
        </div>
      </div>
      <div className="mb-6 flex flex-wrap items-end gap-3">
        <div className="relative w-full sm:w-64">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label="Search cats"
            placeholder="Search by name"
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex w-full items-end gap-2 sm:ml-auto sm:w-auto">
          <div className="flex-1 space-y-1">
            <Label htmlFor="catSortBy">Sort by</Label>
            <NativeSelect
              id="catSortBy"
              value={sort.column}
              onChange={(e) =>
                setSort((prev) => ({ ...prev, column: e.target.value as CatSortColumn }))
              }
            >
              {CAT_SORT_COLUMNS.map(([column, label]) => (
                <NativeSelectOption key={column} value={column}>
                  {label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <Button
            variant="outline"
            onClick={() =>
              setSort((prev) => ({
                ...prev,
                direction: prev.direction === "asc" ? "desc" : "asc",
              }))
            }
          >
            {sort.direction === "asc" ? "Ascending" : "Descending"}
          </Button>
        </div>
        <ToggleGroup
          type="single"
          variant="outline"
          aria-label="Status"
          className="w-full flex-wrap"
          value={status}
          // Re-clicking the selected chip yields "": go back to All.
          onValueChange={(next) => setStatus(next === "" ? "current" : (next as CatStatusFilter))}
        >
          {STATUS_FILTERS.map(([value, label]) => (
            <ToggleGroupItem
              key={value}
              value={value}
              className="h-9 rounded-full bg-white px-3 text-foreground data-[state=on]:border-brand data-[state=on]:bg-brand data-[state=on]:text-white data-[state=on]:hover:bg-brand data-[state=on]:hover:text-white"
            >
              {label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {filtersActive && (
          <Button variant="ghost" size="sm" onClick={clearFilters}>
            Clear filters
          </Button>
        )}
      </div>
      <CatsTable
        status={status}
        search={search}
        sort={sort}
        onClearFilters={clearFilters}
        {...catDialogs.handlers}
      />
      {catDialogs.dialogs}
    </AppLayout>
  );
}
