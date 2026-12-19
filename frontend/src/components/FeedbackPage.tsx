import { useEffect, useState } from "react";
import { PhoneFiltersButton, usePhoneFilters } from "./PhoneFilters";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "react-router";
import { MessageSquare, Paperclip, Plus } from "lucide-react";
import {
  FEEDBACK_STATUS_LABELS,
  FeedbackPriority,
  FeedbackStatus,
  FeedbackType,
} from "shared/constants/feedback.ts";
import { api } from "../lib/api";
import { usePageSize } from "../lib/usePagination";
import { cn } from "../lib/utils";
import AppLayout from "./AppLayout";
import ErrorAlert from "./ErrorAlert";
import Pagination from "./Pagination";
import { DesktopOnly, MobileCardList } from "./ResponsiveList";
import {
  FeedbackPriorityBadge,
  FeedbackStatusBadge,
  FeedbackTypeBadge,
  formatFeedbackDate,
  type FeedbackLinkState,
  type FeedbackListItem,
} from "./feedbackShared";
import { Button, buttonVariants } from "./ui/button";
import { Card } from "./ui/card";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";
import { Skeleton } from "./ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";
import { useIsLocationAdmin } from "../lib/location";

const TYPE_CHIPS: [string, string][] = [
  ["all", "All"],
  [FeedbackType.Bug, "Bugs"],
  [FeedbackType.Enhancement, "Enhancements"],
];

const CHIP_CLASS =
  "h-9 rounded-full bg-white px-3 text-foreground data-[state=on]:border-brand data-[state=on]:bg-brand data-[state=on]:text-white data-[state=on]:hover:bg-brand data-[state=on]:hover:text-white";

/** Local midnight of a YYYY-MM-DD date, as ISO — so "today" means the viewer's today. */
function localDayStart(date: string, addDays = 0): string {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + addDays);
  return d.toISOString();
}

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

function CountIcons({ item }: { item: FeedbackListItem }) {
  return (
    <span className="flex items-center gap-3 text-xs text-muted-foreground">
      {item._count.comments > 0 && (
        <span className="flex items-center gap-1" title="Replies">
          <MessageSquare className="size-3.5" aria-hidden="true" />
          {item._count.comments}
          <span className="sr-only">replies</span>
        </span>
      )}
      {item._count.attachments > 0 && (
        <span className="flex items-center gap-1" title="Screenshots">
          <Paperclip className="size-3.5" aria-hidden="true" />
          {item._count.attachments}
          <span className="sr-only">screenshots</span>
        </span>
      )}
    </span>
  );
}

export default function FeedbackPage() {
  const isAdmin = useIsLocationAdmin();
  const linkState = useLocation().state as FeedbackLinkState | null;

  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [submittedById, setSubmittedById] = useState("");
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const phoneFilters = usePhoneFilters();
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = usePageSize("feedback.pageSize");
  const q = useDebounced(search.trim(), 300);

  const { data: submitters } = useQuery({
    queryKey: ["feedback", "submitters"],
    queryFn: async () => {
      const { data } = await api.get<{ submitters: { id: string; name: string }[] }>(
        "/api/feedback/submitters",
      );
      return data.submitters;
    },
    enabled: isAdmin,
  });

  const filters: Record<string, string> = {
    ...(type && { type }),
    ...(status && { status }),
    ...(isAdmin && priority && { priority }),
    ...(isAdmin && submittedById && { submittedById }),
    ...(q && { q }),
    ...(from && { from: localDayStart(from) }),
    ...(to && { to: localDayStart(to, 1) }),
  };
  const filtersActive = Object.keys(filters).length > 0 || search !== "";

  const { data, isLoading, isPlaceholderData, error } = useQuery({
    queryKey: ["feedback", "list", filters, page, pageSize],
    queryFn: async () => {
      const { data } = await api.get<{ feedback: FeedbackListItem[]; total: number }>(
        "/api/feedback",
        { params: { ...filters, limit: pageSize, offset: (page - 1) * pageSize } },
      );
      return data;
    },
    placeholderData: keepPreviousData,
  });
  const items = data?.feedback;
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  function resetPaging<T>(setter: (v: T) => void) {
    return (v: T) => {
      setter(v);
      setPage(1);
    };
  }

  function clearFilters() {
    setType("");
    setStatus("");
    setPriority("");
    setSubmittedById("");
    setSearch("");
    setFrom("");
    setTo("");
    setPage(1);
  }

  return (
    <AppLayout width="5xl">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">Feedback</h1>
        <Link to="/feedback/new" state={linkState} className={buttonVariants()}>
          <Plus className="size-4" />
          New feedback
        </Link>
      </div>
      <p className="mb-6 text-sm text-muted-foreground">
        {isAdmin
          ? "Bug reports and ideas from everyone. Reply, set a status, and mark what's planned."
          : "Report a bug or suggest an improvement. Only you and the dev team can see what you send."}
      </p>

      <div className="mb-6 flex flex-wrap items-end gap-3">
        <ToggleGroup
          type="single"
          variant="outline"
          aria-label="Type"
          className="w-full flex-wrap"
          value={type || "all"}
          // Re-clicking the selected chip yields "": treat it as All.
          onValueChange={(next) => resetPaging(setType)(next === "all" ? "" : next)}
        >
          {TYPE_CHIPS.map(([value, label]) => (
            <ToggleGroupItem key={value} value={value} className={CHIP_CLASS}>
              {label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="w-full space-y-1 sm:w-64">
          <Label htmlFor="feedbackSearch">Search</Label>
          <Input
            id="feedbackSearch"
            type="search"
            placeholder="Title or description"
            value={search}
            onChange={(e) => resetPaging(setSearch)(e.target.value)}
          />
        </div>
        <PhoneFiltersButton
          open={phoneFilters.open}
          onToggle={phoneFilters.toggle}
          activeCount={[status, priority, submittedById, from, to].filter(Boolean).length}
        />
        <div className={cn("w-full space-y-1 sm:w-auto", phoneFilters.hiddenClass)}>
          <Label htmlFor="feedbackStatus">Status</Label>
          <NativeSelect
            id="feedbackStatus"
            className="w-full sm:w-fit"
            value={status}
            onChange={(e) => resetPaging(setStatus)(e.target.value)}
          >
            <NativeSelectOption value="">Any status</NativeSelectOption>
            <NativeSelectOption value="open">Open (not done)</NativeSelectOption>
            {Object.values(FeedbackStatus).map((s) => (
              <NativeSelectOption key={s} value={s}>
                {FEEDBACK_STATUS_LABELS[s]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        {isAdmin && (
          <>
            <div className={cn("w-full space-y-1 sm:w-auto", phoneFilters.hiddenClass)}>
              <Label htmlFor="feedbackPriority">Priority</Label>
              <NativeSelect
                id="feedbackPriority"
                className="w-full sm:w-fit"
                value={priority}
                onChange={(e) => resetPaging(setPriority)(e.target.value)}
              >
                <NativeSelectOption value="">Any priority</NativeSelectOption>
                {Object.values(FeedbackPriority).map((p) => (
                  <NativeSelectOption key={p} value={p}>
                    {p}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
            <div className={cn("w-full space-y-1 sm:w-auto", phoneFilters.hiddenClass)}>
              <Label htmlFor="feedbackSubmitter">Submitted by</Label>
              <NativeSelect
                id="feedbackSubmitter"
                className="w-full sm:w-fit"
                value={submittedById}
                onChange={(e) => resetPaging(setSubmittedById)(e.target.value)}
              >
                <NativeSelectOption value="">Anyone</NativeSelectOption>
                {(submitters ?? []).map((u) => (
                  <NativeSelectOption key={u.id} value={u.id}>
                    {u.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
          </>
        )}
        <div className={cn("w-full space-y-1 sm:w-auto", phoneFilters.hiddenClass)}>
          <Label htmlFor="feedbackFrom">From</Label>
          <Input
            id="feedbackFrom"
            type="date"
            className="w-full sm:w-auto"
            value={from}
            onChange={(e) => resetPaging(setFrom)(e.target.value)}
          />
        </div>
        <div className={cn("w-full space-y-1 sm:w-auto", phoneFilters.hiddenClass)}>
          <Label htmlFor="feedbackTo">To</Label>
          <Input
            id="feedbackTo"
            type="date"
            className="w-full sm:w-auto"
            value={to}
            onChange={(e) => resetPaging(setTo)(e.target.value)}
          />
        </div>
        {filtersActive && (
          <Button variant="ghost" onClick={clearFilters}>
            Clear filters
          </Button>
        )}
      </div>

      <p className="mb-4 text-sm text-muted-foreground" aria-live="polite">
        {data ? `${total} ${total === 1 ? "item" : "items"}` : " "}
      </p>

      {error ? (
        <ErrorAlert error={error} fallback="Failed to fetch feedback" />
      ) : isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : items && items.length > 0 ? (
        <div className={cn(isPlaceholderData && "opacity-60")}>
          <MobileCardList>
            {items.map((item) => (
              <Link key={item.id} to={`/feedback/${item.id}`} className="block">
                <Card className="gap-1.5 px-4">
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-base font-medium text-action">{item.title}</span>
                    <FeedbackStatusBadge status={item.status} />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <FeedbackTypeBadge type={item.type} />
                    {isAdmin && <FeedbackPriorityBadge priority={item.priority} />}
                    <CountIcons item={item} />
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {formatFeedbackDate(item.createdAt)}
                    {isAdmin && ` · ${item.submittedBy.name}`}
                  </p>
                </Card>
              </Link>
            ))}
          </MobileCardList>
          <DesktopOnly>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Title</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Status</TableHead>
                  {isAdmin && <TableHead>Priority</TableHead>}
                  {isAdmin && <TableHead>Submitted by</TableHead>}
                  <TableHead>Submitted</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <Link
                          to={`/feedback/${item.id}`}
                          className="font-medium text-action hover:underline"
                        >
                          {item.title}
                        </Link>
                        <CountIcons item={item} />
                      </div>
                    </TableCell>
                    <TableCell>
                      <FeedbackTypeBadge type={item.type} />
                    </TableCell>
                    <TableCell>
                      <FeedbackStatusBadge status={item.status} />
                    </TableCell>
                    {isAdmin && (
                      <TableCell>
                        {item.priority ?? <span className="text-muted-foreground">—</span>}
                      </TableCell>
                    )}
                    {isAdmin && <TableCell>{item.submittedBy.name}</TableCell>}
                    <TableCell className="whitespace-nowrap">
                      {formatFeedbackDate(item.createdAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </DesktopOnly>
          <Pagination
            page={page}
            totalPages={totalPages}
            onPageChange={(next) => {
              setPage(next);
              window.scrollTo({ top: 0 });
            }}
            pageSize={pageSize}
            onPageSizeChange={resetPaging(setPageSize)}
            pageSizeLabel="Items per page"
            pending={isPlaceholderData}
          />
        </div>
      ) : (
        <div className="space-y-2 text-sm text-muted-foreground">
          <p>{filtersActive ? "No feedback matches." : "No feedback yet."}</p>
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
