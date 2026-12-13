import { beforeEach, describe, expect, mock, test } from "bun:test";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQuery } from "../test/render";
import type { LocationRole } from "shared/constants/locationRole.ts";

const item = {
  id: 5,
  type: "Bug",
  title: "Save spins forever",
  description: "On mid-day reports",
  status: "UnderReview",
  priority: "High",
  pageUrl: "/shift-reports/new",
  userAgent: null,
  submittedById: "u-other",
  submittedBy: { id: "u-other", name: "Other Volunteer", role: "Volunteer" },
  statusChangedAt: null,
  createdAt: "2026-11-30T12:00:00.000Z",
  updatedAt: "2026-11-30T12:00:00.000Z",
  _count: { comments: 2, attachments: 1 },
};

const get = mock(async (url: string, _config?: unknown) => {
  if (url === "/api/feedback") return { data: { feedback: [item], total: 1 } };
  if (url === "/api/feedback/submitters") {
    return { data: { submitters: [{ id: "u-other", name: "Other Volunteer" }] } };
  }
  return { data: {} };
});

let role: LocationRole = "Admin";

mock.module("../lib/api", () => ({ api: { get } }));
mock.module("../lib/auth-client", () => ({
  authClient: {
    useSession: () => ({ data: { user: { id: "u-me", name: "Me", role } }, isPending: false }),
    signOut: mock(async () => {}),
  },
}));

const { default: FeedbackPage } = await import("./FeedbackPage");

function lastListParams() {
  const calls = get.mock.calls.filter(([url]) => url === "/api/feedback");
  return (calls.at(-1)?.[1] as { params: Record<string, unknown> }).params;
}

describe("FeedbackPage", () => {
  beforeEach(() => get.mockClear());

  test("an Admin sees submitter and priority columns and filters", async () => {
    role = "Admin";
    renderWithQuery(<FeedbackPage />, { role });

    const table = within(await screen.findByRole("table"));
    expect(table.getByText("Save spins forever")).toBeInTheDocument();
    expect(table.getByText("Other Volunteer")).toBeInTheDocument();
    expect(table.getByText("High")).toBeInTheDocument();
    expect(screen.getByLabelText("Submitted by")).toBeInTheDocument();
    expect(screen.getByLabelText("Priority")).toBeInTheDocument();
  });

  test("a Volunteer gets no submitter or priority filter", async () => {
    role = "Volunteer";
    renderWithQuery(<FeedbackPage />, { role });

    const table = within(await screen.findByRole("table"));
    expect(table.getByText("Save spins forever")).toBeInTheDocument();
    expect(table.queryByText("Other Volunteer")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Submitted by")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Priority")).not.toBeInTheDocument();
    expect(get.mock.calls.some(([url]) => url === "/api/feedback/submitters")).toBe(false);
  });

  test("starts on the first page with no filters", async () => {
    role = "Admin";
    renderWithQuery(<FeedbackPage />, { role });

    await screen.findByRole("table");
    expect(lastListParams()).toEqual({ limit: 10, offset: 0 });
  });

  test("sends type and status filters", async () => {
    role = "Admin";
    renderWithQuery(<FeedbackPage />, { role });
    await screen.findByRole("table");

    await userEvent.click(screen.getByRole("radio", { name: "Enhancements" }));
    await userEvent.selectOptions(screen.getByLabelText("Status"), "open");

    await waitFor(() =>
      expect(lastListParams()).toMatchObject({ type: "Enhancement", status: "open", offset: 0 }),
    );
  });

  test("sends the date range as local-day timestamps, with To exclusive of the next day", async () => {
    role = "Volunteer";
    renderWithQuery(<FeedbackPage />, { role });
    await screen.findByRole("table");

    await userEvent.type(screen.getByLabelText("From"), "2026-11-01");
    await userEvent.type(screen.getByLabelText("To"), "2026-11-30");

    await waitFor(() =>
      expect(lastListParams()).toMatchObject({
        from: new Date("2026-11-01T00:00:00").toISOString(),
        to: new Date("2026-12-01T00:00:00").toISOString(),
      }),
    );
  });
});
