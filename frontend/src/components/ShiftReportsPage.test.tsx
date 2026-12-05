import { beforeEach, describe, expect, mock, test } from "bun:test";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQuery } from "../test/render";

const get = mock(async (url: string, _config?: unknown) => {
  if (url === "/api/shift-reports") return { data: { shiftReports: [], total: 0 } };
  if (url === "/api/shift-reports/authors") {
    return {
      data: {
        authors: [
          { id: "u-me", name: "Sandy Chopra" },
          { id: "u-sam", name: "Sam Lee" },
          { id: "u-sanjay", name: "Sanjay Patel" },
        ],
      },
    };
  }
  if (url === "/api/shift-reports/my-draft") return { data: { shiftReport: null } };
  if (url.startsWith("/api/kennels")) return { data: { kennels: [] } };
  if (url === "/api/cats") return { data: { cats: [] } };
  return { data: {} };
});

mock.module("../lib/api", () => ({ api: { get, post: mock(async () => ({ data: {} })) } }));
mock.module("../lib/auth-client", () => ({
  authClient: {
    useSession: () => ({
      data: { user: { id: "u-me", name: "Sandy Chopra", role: "Volunteer" } },
      isPending: false,
    }),
    signOut: mock(async () => {}),
  },
}));

const { default: ShiftReportsPage } = await import("./ShiftReportsPage");

function lastListParams() {
  const calls = get.mock.calls.filter(([url]) => url === "/api/shift-reports");
  return (calls.at(-1)?.[1] as { params: Record<string, unknown> }).params;
}

describe("ShiftReportsPage — Submitted by filter", () => {
  beforeEach(() => get.mockClear());

  test("type part of a name, pick the person, and the list filters by them", async () => {
    const user = userEvent.setup();
    renderWithQuery(<ShiftReportsPage />);

    await user.click(await screen.findByRole("combobox", { name: "Submitted by" }));
    await user.type(screen.getByPlaceholderText("Search names…"), "san");
    // Substring match: Sanjay matches, Sam doesn't; you appear as "Me".
    expect(screen.getByRole("option", { name: "Sanjay Patel" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Sam Lee" })).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Me" })).toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: "Sanjay Patel" }));

    await waitFor(() => expect(lastListParams()).toMatchObject({ authorId: "u-sanjay" }));
    expect(screen.getByText("Includes their drafts.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear" }));
    await waitFor(() => expect(lastListParams()).not.toHaveProperty("authorId"));
  });

  test("'Me' filters by the signed-in user", async () => {
    const user = userEvent.setup();
    renderWithQuery(<ShiftReportsPage />);

    await user.click(await screen.findByRole("combobox", { name: "Submitted by" }));
    await user.click(screen.getByRole("option", { name: "Me" }));

    await waitFor(() => expect(lastListParams()).toMatchObject({ authorId: "u-me" }));
  });
});
