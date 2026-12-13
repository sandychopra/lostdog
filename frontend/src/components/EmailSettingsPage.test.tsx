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

const delivery = { notificationEmails: ["team@example.org"], timeZone: "America/New_York" };
const get = mock(async () => ({ data: { groups, delivery } }));
const put = mock(async (_url: string, body: unknown) => ({ data: { delivery: body } }));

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

  test("saves who gets this location's emails and their time zone", async () => {
    const user = userEvent.setup();
    renderWithQuery(<EmailSettingsPage />);

    const recipients = await screen.findByRole("textbox", {
      name: "Who gets this location's emails",
    });
    expect(recipients).toHaveValue("team@example.org");
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();

    await user.type(recipients, "\nlead@example.org");
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Time zone" }),
      "America/Chicago",
    );
    await user.click(save);

    await waitFor(() =>
      expect(put).toHaveBeenCalledWith("/api/email-settings/delivery", {
        notificationEmails: ["team@example.org", "lead@example.org"],
        timeZone: "America/Chicago",
      }),
    );
  });
});
