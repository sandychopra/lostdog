import { describe, expect, mock, test } from "bun:test";
import { screen, within } from "@testing-library/react";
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
let myDraft: { id: number } | null = null;
mock.module("../lib/api", () => ({
  api: { get: mock(async () => ({ data: { shiftReport: myDraft } })) },
}));

const { default: Navbar } = await import("./Navbar");

describe("Navbar", () => {
  test("the top bar has the same pages for everyone; Admin pages aren't in it", () => {
    for (const r of ["Volunteer", "Admin"] as const) {
      role = r;
      const { unmount } = renderWithQuery(<Navbar />, { role });
      expect(screen.getByRole("link", { name: "Home" })).toHaveAttribute("href", "/");
      expect(screen.getByRole("link", { name: "Notifications" })).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Users" })).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Reminders" })).not.toBeInTheDocument();
      unmount();
    }
  });

  test("an Admin's account menu holds the Admin pages", async () => {
    role = "Admin";
    const user = userEvent.setup();
    renderWithQuery(<Navbar />, { role });
    await user.click(screen.getByRole("button", { name: /^Account menu for/ }));
    const menu = within(await screen.findByRole("menu"));
    expect(menu.getByText("Admin")).toBeInTheDocument();
    expect(menu.getByRole("menuitem", { name: "Users" })).toHaveAttribute("href", "/users");
    expect(menu.getByRole("menuitem", { name: "Reminders" })).toHaveAttribute("href", "/reminders");
    expect(menu.getByRole("menuitem", { name: "Email settings" })).toHaveAttribute(
      "href",
      "/email-settings",
    );
  });

  test("organization admins get the Organization page, and only the super admin gets Platform setup", async () => {
    role = "Admin";
    const user = userEvent.setup();
    const { unmount } = renderWithQuery(<Navbar />, { role, isOrganizationAdmin: true });
    await user.click(screen.getByRole("button", { name: /^Account menu for/ }));
    let menu = within(await screen.findByRole("menu"));
    expect(menu.getByRole("menuitem", { name: "Organization" })).toHaveAttribute(
      "href",
      "/organization",
    );
    expect(menu.queryByRole("menuitem", { name: "Platform setup" })).toBeNull();
    unmount();

    renderWithQuery(<Navbar />, { role, isSuperAdmin: true });
    await user.click(screen.getByRole("button", { name: /^Account menu for/ }));
    menu = within(await screen.findByRole("menu"));
    expect(menu.getByRole("menuitem", { name: "Platform setup" })).toHaveAttribute(
      "href",
      "/admin/organizations",
    );
  });

  test("a Volunteer's account menu has no Admin pages", async () => {
    role = "Volunteer";
    const user = userEvent.setup();
    renderWithQuery(<Navbar />, { role });
    await user.click(screen.getByRole("button", { name: /^Account menu for/ }));
    const menu = within(await screen.findByRole("menu"));
    expect(menu.queryByText("Admin")).toBeNull();
    expect(menu.queryByRole("menuitem", { name: "Users" })).toBeNull();
    expect(menu.queryByRole("menuitem", { name: "Email settings" })).toBeNull();
  });

  test("New Report opens a new report when there's no open draft", async () => {
    role = "Volunteer";
    myDraft = null;
    renderWithQuery(<Navbar />, { role });
    expect(await screen.findByRole("link", { name: "New Report" })).toHaveAttribute(
      "href",
      "/shift-reports/new",
    );
  });

  test("with an open draft it reads Edit Draft and opens that draft", async () => {
    role = "Volunteer";
    myDraft = { id: 42 };
    renderWithQuery(<Navbar />, { role });
    expect(await screen.findByRole("link", { name: "Edit Draft" })).toHaveAttribute(
      "href",
      "/shift-reports/42/edit",
    );
    myDraft = null;
  });

  // A single trigger for every screen size: phones used to get a decorative
  // circle that didn't open anything.
  test("the account circle is one button that opens the account menu", async () => {
    role = "Volunteer";
    renderWithQuery(<Navbar />, { role });

    const triggers = screen.getAllByRole("button", { name: "Account menu for Vera Volunteer" });
    expect(triggers).toHaveLength(1);
    expect(triggers[0]).not.toHaveClass("hidden");

    await userEvent.click(triggers[0]!);
    expect(await screen.findByRole("menuitem", { name: "Feedback" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Change password" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Sign out" })).toBeInTheDocument();
  });
});
