import { describe, expect, mock, test } from "bun:test";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQuery } from "../test/render";
import type { LocationRole } from "shared/constants/locationRole.ts";

let role: LocationRole = "Volunteer";

mock.module("../lib/auth-client", () => ({
  authClient: {
    useSession: () => ({ data: { user: { id: "1", name: "Vera Volunteer", role } } }),
    signOut: mock(async () => {}),
  },
}));
mock.module("../lib/api", () => ({
  api: { get: mock(async () => ({ data: { shiftReport: null } })) },
}));

const { default: BottomNav } = await import("./BottomNav");

describe("BottomNav", () => {
  test("has the main tabs and a New Report button", () => {
    role = "Volunteer";
    renderWithQuery(<BottomNav />, { role });
    const nav = within(screen.getByRole("navigation", { name: "Main" }));
    expect(nav.getByRole("link", { name: "Home" })).toHaveAttribute("href", "/");
    expect(nav.getByRole("link", { name: "Cats" })).toBeInTheDocument();
    expect(nav.getByRole("link", { name: "New Report" })).toHaveAttribute(
      "href",
      "/shift-reports/new",
    );
    expect(nav.getByRole("link", { name: "Reports" })).toHaveAttribute("href", "/shift-reports");
  });

  test("More opens a sheet with the other pages and closes when one is tapped", async () => {
    role = "Volunteer";
    const user = userEvent.setup();
    renderWithQuery(<BottomNav />, { role });

    await user.click(screen.getByRole("button", { name: "More" }));
    const sheet = within(await screen.findByRole("dialog"));
    expect(sheet.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
    expect(sheet.getByRole("link", { name: "Change password" })).toHaveAttribute(
      "href",
      "/account/password",
    );
    expect(sheet.queryByRole("link", { name: "Users" })).not.toBeInTheDocument();
    expect(sheet.queryByText("Admin")).not.toBeInTheDocument();
    expect(sheet.getByRole("link", { name: "Notifications" })).toHaveAttribute(
      "href",
      "/notifications",
    );

    await user.click(sheet.getByRole("link", { name: "Kennels" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  test("More lists the Admin pages under an Admin heading for Admins", async () => {
    role = "Admin";
    const user = userEvent.setup();
    renderWithQuery(<BottomNav />, { role });
    await user.click(screen.getByRole("button", { name: "More" }));
    const sheet = within(await screen.findByRole("dialog"));
    expect(sheet.getByText("Admin")).toBeInTheDocument();
    expect(sheet.getByRole("link", { name: "Users" })).toHaveAttribute("href", "/users");
    expect(sheet.getByRole("link", { name: "Reminders" })).toHaveAttribute("href", "/reminders");
    expect(sheet.getByRole("link", { name: "Email settings" })).toHaveAttribute(
      "href",
      "/email-settings",
    );
  });
});
