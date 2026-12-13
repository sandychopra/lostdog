import { beforeEach, describe, expect, mock, test } from "bun:test";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQuery } from "../test/render";

const organizations = [
  {
    id: 1,
    name: "Lost Dog",
    slug: "lost-dog",
    partnerRescueName: "RCC",
    logoKey: null,
    archivedAt: null,
    locations: [
      {
        id: 1,
        name: "7 Corners",
        slug: "7-corners",
        timeZone: "America/New_York",
        notificationEmails: [],
        archivedAt: null,
        memberCount: 3,
        catCount: 1,
      },
    ],
    admins: [{ id: "boss", name: "Boss", email: "boss@example.org", invitePending: false }],
  },
];

const get = mock(async () => ({ data: { organizations } }));
const post = mock(async (_url: string, _body: unknown) => ({ data: {} }));
const put = mock(async (_url: string, _body: unknown) => ({ data: {} }));
const del = mock(async (_url: string) => ({ data: {} }));
mock.module("../lib/api", () => ({ api: { get, post, put, delete: del } }));

const { default: PlatformSetupPage } = await import("./PlatformSetupPage");

beforeEach(() => {
  post.mockClear();
  put.mockClear();
  del.mockClear();
});

describe("PlatformSetupPage", () => {
  test("shows each organization's locations and admins, flagging a location nobody is emailed from", async () => {
    renderWithQuery(<PlatformSetupPage />, { role: "Admin", isSuperAdmin: true });

    const org = within(await screen.findByRole("region", { name: "Lost Dog" }));
    expect(org.getByText("7 Corners")).toBeInTheDocument();
    expect(org.getByText("No email recipients")).toBeInTheDocument();
    expect(org.getByText(/3 members · 1 cat · Eastern/)).toBeInTheDocument();
    expect(org.getByText("boss@example.org")).toBeInTheDocument();
  });

  test("adds a location with its settings and kennels", async () => {
    const user = userEvent.setup();
    renderWithQuery(<PlatformSetupPage />, { role: "Admin", isSuperAdmin: true });

    const org = within(await screen.findByRole("region", { name: "Lost Dog" }));
    await user.click(org.getByRole("button", { name: "Add location" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByLabelText("Name"), "Fairfax");
    await user.selectOptions(dialog.getByLabelText("Time zone"), "America/Chicago");
    await user.type(dialog.getByLabelText("Who gets this location's emails"), "team@example.org");
    await user.clear(dialog.getByLabelText("Kennels to create"));
    await user.type(dialog.getByLabelText("Kennels to create"), "4");
    await user.click(dialog.getByRole("button", { name: "Add location" }));

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("/api/admin/organizations/1/locations", {
        name: "Fairfax",
        timeZone: "America/Chicago",
        notificationEmails: ["team@example.org"],
        kennelCount: 4,
      }),
    );
  });

  test("adds an organization admin by email", async () => {
    const user = userEvent.setup();
    renderWithQuery(<PlatformSetupPage />, { role: "Admin", isSuperAdmin: true });

    const org = within(await screen.findByRole("region", { name: "Lost Dog" }));
    await user.click(org.getByRole("button", { name: "Add admin" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByLabelText("Email"), "new@example.org");
    await user.click(dialog.getByRole("button", { name: "Add admin" }));

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("/api/admin/organizations/1/admins", {
        email: "new@example.org",
      }),
    );
  });

  test("removing an admin asks first", async () => {
    const user = userEvent.setup();
    renderWithQuery(<PlatformSetupPage />, { role: "Admin", isSuperAdmin: true });

    await user.click(await screen.findByRole("button", { name: "Remove Boss as admin" }));
    expect(del).not.toHaveBeenCalled();
    await user.click(await screen.findByRole("button", { name: "Remove" }));

    await waitFor(() => expect(del).toHaveBeenCalledWith("/api/admin/organizations/1/admins/boss"));
  });

  test("an organization's partner rescue is set with its name", async () => {
    const user = userEvent.setup();
    renderWithQuery(<PlatformSetupPage />, { role: "Admin", isSuperAdmin: true });

    const org = within(await screen.findByRole("region", { name: "Lost Dog" }));
    expect(org.getByText("Partner: RCC")).toBeInTheDocument();
    await user.click(org.getByRole("button", { name: "Edit" }));
    const dialog = within(await screen.findByRole("dialog"));
    const partner = dialog.getByLabelText("Partner rescue");
    expect(partner).toHaveValue("RCC");
    expect(dialog.getByLabelText("Logo")).toBeInTheDocument();
    await user.clear(partner);
    await user.type(partner, "City Shelter");
    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(put).toHaveBeenCalledWith("/api/admin/organizations/1", {
        name: "Lost Dog",
        partnerRescueName: "City Shelter",
        archived: false,
      }),
    );
  });
});
