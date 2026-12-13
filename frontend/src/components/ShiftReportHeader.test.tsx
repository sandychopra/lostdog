import { afterEach, describe, expect, mock, test } from "bun:test";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLocation } from "react-router";
import { renderWithQuery } from "../test/render";
import type { LocationRole } from "shared/constants/locationRole.ts";
import type { ShiftReport } from "./ShiftReportsTable";

let user = { id: "author", name: "Vera", role: "Volunteer" };
mock.module("../lib/auth-client", () => ({
  authClient: { useSession: () => ({ data: { user } }) },
}));
const post = mock(async (_url: string): Promise<unknown> => ({ data: {} }));
mock.module("../lib/api", () => ({ api: { delete: mock(async () => ({})), post } }));

const { default: ShiftReportHeader } = await import("./ShiftReportHeader");

const report = {
  id: 3,
  date: "2026-11-25T00:00:00.000Z",
  shiftType: "Morning",
  status: "Draft",
  isSplitShift: false,
  splitShiftPosition: null,
  authorId: "author",
  author: { id: "author", name: "Vera" },
} as unknown as ShiftReport;
const submitted = { ...report, status: "Submitted" } as ShiftReport;

function CurrentPath() {
  return <output aria-label="Current path">{useLocation().pathname}</output>;
}

async function openMenu() {
  await userEvent.setup().click(screen.getByRole("button", { name: "More report actions" }));
}

describe("ShiftReportHeader", () => {
  afterEach(() => {
    user = { id: "author", name: "Vera", role: "Volunteer" };
  });

  test("both pages link back to the Shift Reports list", () => {
    renderWithQuery(<ShiftReportHeader report={report} mode="edit" />, {
      role: user.role as LocationRole,
    });
    expect(screen.getByRole("link", { name: "Shift Reports" })).toHaveAttribute(
      "href",
      "/shift-reports",
    );
  });

  test("view page: the author sees a visible Edit button, and can discard their own draft", async () => {
    renderWithQuery(<ShiftReportHeader report={report} mode="view" />, {
      role: user.role as LocationRole,
    });
    expect(screen.getByRole("heading")).toHaveTextContent("Morning");
    expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();
    await openMenu();
    expect(await screen.findByRole("menuitem", { name: "Discard draft" })).toBeInTheDocument();
  });

  test("the author's submitted report: Unsubmit instead of Edit, and no Delete", () => {
    renderWithQuery(<ShiftReportHeader report={submitted} mode="view" />, {
      role: user.role as LocationRole,
    });
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.getByRole("button", { name: "Unsubmit" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "More report actions" })).toBeNull();
  });

  test("Unsubmit asks first, then reopens the report as a draft for editing", async () => {
    post.mockClear();
    const ue = userEvent.setup();
    renderWithQuery(
      <>
        <ShiftReportHeader report={submitted} mode="view" />
        <CurrentPath />
      </>,
    );

    await ue.click(screen.getByRole("button", { name: "Unsubmit" }));
    expect(post).not.toHaveBeenCalled();
    await ue.click(await screen.findByRole("button", { name: "Unsubmit" }));

    expect(post).toHaveBeenCalledWith("/api/shift-reports/3/unsubmit");
    await waitFor(() =>
      expect(screen.getByLabelText("Current path")).toHaveTextContent("/shift-reports/3/edit"),
    );
  });

  test("Unsubmit is blocked with a link to the author's open draft", async () => {
    post.mockImplementationOnce(async () => {
      throw Object.assign(new Error("409"), {
        isAxiosError: true,
        response: {
          status: 409,
          data: { error: "You already have a draft in progress", draftId: 8 },
        },
      });
    });
    const ue = userEvent.setup();
    renderWithQuery(<ShiftReportHeader report={submitted} mode="view" />, {
      role: user.role as LocationRole,
    });

    await ue.click(screen.getByRole("button", { name: "Unsubmit" }));
    await ue.click(await screen.findByRole("button", { name: "Unsubmit" }));

    expect(await screen.findByText("You already have a draft in progress")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to your draft" })).toHaveAttribute(
      "href",
      "/shift-reports/8/edit",
    );
  });

  test("an Admin viewing someone's submitted report can only delete it", async () => {
    user = { id: "admin", name: "Ada", role: "Admin" };
    renderWithQuery(<ShiftReportHeader report={submitted} mode="view" />, {
      role: user.role as LocationRole,
    });
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Unsubmit" })).toBeNull();
    await openMenu();
    expect(await screen.findByRole("menuitem", { name: "Delete" })).toBeInTheDocument();
  });

  test("edit page: a visible View report button, and Discard in the ⋮ menu for an Admin", async () => {
    user = { id: "admin", name: "Ada", role: "Admin" };
    renderWithQuery(<ShiftReportHeader report={report} mode="edit" />, {
      role: user.role as LocationRole,
    });
    expect(screen.getByText(/Editing · By Vera/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "View report" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    await openMenu();
    expect(await screen.findByRole("menuitem", { name: "Discard draft" })).toBeInTheDocument();
  });

  test("someone else's draft: no buttons for a non-admin on the view page", () => {
    user = { id: "other", name: "Otto", role: "Volunteer" };
    renderWithQuery(<ShiftReportHeader report={report} mode="view" />, {
      role: user.role as LocationRole,
    });
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "More report actions" })).toBeNull();
  });
});
