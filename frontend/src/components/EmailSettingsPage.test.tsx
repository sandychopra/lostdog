import { describe, expect, mock, test } from "bun:test";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQuery } from "../test/render";

const groups = [
  {
    title: "Kennels",
    settings: [
      { key: "KennelMoveRequested", label: "Kennel Move Requested", enabled: true },
      { key: "KennelNeedsReset", label: "Kennel Needs Reset", enabled: false },
    ],
  },
  {
    title: "Shift reports",
    settings: [{ key: "ShiftReport", label: "Submitted shift report", enabled: true }],
  },
];

const get = mock(async () => ({ data: { groups } }));
const put = mock(async (_url: string, _body: unknown) => ({ data: {} }));

mock.module("../lib/api", () => ({ api: { get, put } }));
mock.module("../lib/auth-client", () => ({
  authClient: {
    useSession: () => ({
      data: { user: { id: "a", name: "Ada", role: "Admin" } },
      isPending: false,
    }),
    signOut: mock(async () => {}),
  },
}));

const { default: EmailSettingsPage } = await import("./EmailSettingsPage");

describe("EmailSettingsPage", () => {
  test("shows each email under its heading with its current setting", async () => {
    renderWithQuery(<EmailSettingsPage />);

    expect(await screen.findByRole("heading", { name: "Kennels" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Shift reports" })).toBeTruthy();
    expect(
      screen.getByRole("checkbox", { name: "Kennel Move Requested" }).getAttribute("data-state"),
    ).toBe("checked");
    expect(
      screen.getByRole("checkbox", { name: "Kennel Needs Reset" }).getAttribute("data-state"),
    ).toBe("unchecked");
  });

  test("unticking an email saves it as off", async () => {
    const user = userEvent.setup();
    renderWithQuery(<EmailSettingsPage />);

    await user.click(await screen.findByRole("checkbox", { name: "Submitted shift report" }));

    await waitFor(() =>
      expect(put).toHaveBeenCalledWith("/api/email-settings/ShiftReport", { enabled: false }),
    );
  });
});
