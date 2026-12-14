import { beforeEach, describe, expect, mock, test } from "bun:test";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQuery } from "../test/render";
import type { UserSort } from "./UsersTable";

const user = (fields: Record<string, unknown>) => ({
  createdAt: "2026-01-01T00:00:00.000Z",
  deactivatedAt: null,
  categories: [],
  lastLoginAt: null,
  lastActiveAt: null,
  invitePending: false,
  ...fields,
});

const activeUsers = [
  user({
    id: "1",
    name: "Vera Volunteer",
    email: "vera@example.com",
    role: "Volunteer",
    createdAt: "2026-03-01T00:00:00.000Z",
    lastLoginAt: "2026-11-20T15:00:00.000Z",
    lastActiveAt: "2026-11-28T15:00:00.000Z",
  }),
  user({
    id: "2",
    name: "Ann Admin",
    email: "ann@example.com",
    role: "Admin",
    createdAt: "2026-01-01T00:00:00.000Z",
    lastLoginAt: "2026-11-25T15:00:00.000Z",
    lastActiveAt: "2026-11-25T16:00:00.000Z",
  }),
  user({
    id: "3",
    name: "Otto Otheradmin",
    email: "zz-otto@example.com",
    role: "Admin",
    createdAt: "2026-02-01T00:00:00.000Z",
  }),
];
const inactiveUser = user({
  id: "4",
  name: "Gina Gone",
  email: "gina@example.com",
  role: "Volunteer",
  deactivatedAt: "2026-10-01T00:00:00.000Z",
});

const defaultGet = async (_url: string, config?: { params?: Record<string, string> }) => ({
  data: {
    users: config?.params?.includeInactive ? [...activeUsers, inactiveUser] : activeUsers,
  },
});
const get = mock(defaultGet);

mock.module("../lib/api", () => ({
  api: { get },
}));

mock.module("../lib/auth-client", () => ({
  authClient: {
    useSession: () => ({ data: { user: { id: "2", name: "Ann Admin", role: "Admin" } } }),
  },
}));

const { default: UsersTable } = await import("./UsersTable");

const noop = () => {};

async function tableNames() {
  const table = within(await screen.findByRole("table"));
  await table.findAllByRole("cell");
  return table
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getAllByRole("cell")[0]?.textContent);
}

beforeEach(() => {
  get.mockClear();
  get.mockImplementation(defaultGet);
  try {
    localStorage.clear();
  } catch {
    // ignore
  }
});

describe("UsersTable", () => {
  test("lists users, allows deactivating other Admins, and hides it on your own row", async () => {
    renderWithQuery(<UsersTable onEdit={noop} onDeactivate={noop} />);

    // Phone cards and the desktop table both render (CSS picks one); check the table.
    const table = within(await screen.findByRole("table"));
    expect(await table.findByText("Vera Volunteer")).toBeInTheDocument();
    expect(table.getByText("Ann Admin")).toBeInTheDocument();

    const user = userEvent.setup();
    const menuFor = async (name: string) => {
      await user.click(await table.findByRole("button", { name: `Actions for ${name}` }));
      const menu = within(screen.getByRole("menu"));
      return menu;
    };
    expect(
      (await menuFor("Vera Volunteer")).getByRole("menuitem", { name: "Deactivate" }),
    ).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(
      (await menuFor("Otto Otheradmin")).getByRole("menuitem", { name: "Deactivate" }),
    ).toBeInTheDocument();
    await user.keyboard("{Escape}");
    const own = await menuFor("Ann Admin");
    expect(own.queryByRole("menuitem", { name: "Deactivate" })).toBeNull();
    expect(own.getByRole("menuitem", { name: "Edit" })).toBeInTheDocument();
  });

  test("offers a reset link for others but not yourself, and flags pending invites", async () => {
    // Every fetch in this test (refetches included) returns the pending invite.
    get.mockImplementation(async () => ({
      data: {
        users: [
          ...activeUsers,
          user({
            id: "5",
            name: "Nina New",
            email: "n@x.org",
            role: "Volunteer",
            invitePending: true,
          }),
        ],
      },
    }));
    renderWithQuery(<UsersTable onEdit={noop} onDeactivate={noop} onSendPasswordLink={noop} />);

    const ue = userEvent.setup();
    const table = within(await screen.findByRole("table"));
    expect(await table.findByText("Invite pending")).toBeInTheDocument();
    expect(table.getAllByText("Invite pending")).toHaveLength(1);
    const items = async (name: string) => {
      await ue.click(table.getByRole("button", { name: `Actions for ${name}` }));
      const names = within(screen.getByRole("menu"))
        .getAllByRole("menuitem")
        .map((item) => item.textContent);
      await ue.keyboard("{Escape}");
      return names;
    };
    expect(await items("Nina New")).toContain("Resend invite");
    expect(await items("Vera Volunteer")).toContain("Send password reset link");
    expect((await items("Ann Admin")).some((n) => /link|invite/i.test(n ?? ""))).toBe(false);
  });

  test("renders the same per-user actions on the phone cards", async () => {
    renderWithQuery(<UsersTable onEdit={noop} onDeactivate={noop} />);

    await screen.findAllByText("Vera Volunteer");
    expect(screen.getAllByRole("button", { name: "Actions for Vera Volunteer" })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Actions for Ann Admin" })).toHaveLength(2);
  });

  test("shows Never for users who haven't signed in or been active", async () => {
    renderWithQuery(<UsersTable onEdit={noop} onDeactivate={noop} />);

    const table = within(await screen.findByRole("table"));
    const otto = (await table.findByText("Otto Otheradmin")).closest("tr")!;
    expect(within(otto).getAllByText("Never")).toHaveLength(2);
  });

  test("sorts by name by default", async () => {
    renderWithQuery(<UsersTable onEdit={noop} onDeactivate={noop} />);
    expect(await tableNames()).toEqual(["Ann Admin", "Otto Otheradmin", "Vera Volunteer"]);
  });

  test("sorts by email descending", async () => {
    const sort: UserSort = { column: "email", direction: "desc" };
    renderWithQuery(<UsersTable onEdit={noop} onDeactivate={noop} sort={sort} />);
    expect(await tableNames()).toEqual(["Otto Otheradmin", "Vera Volunteer", "Ann Admin"]);
  });

  test("sorts by created date", async () => {
    const sort: UserSort = { column: "created", direction: "asc" };
    renderWithQuery(<UsersTable onEdit={noop} onDeactivate={noop} sort={sort} />);
    expect(await tableNames()).toEqual(["Ann Admin", "Otto Otheradmin", "Vera Volunteer"]);
  });

  test("keeps never-signed-in users last in either direction", async () => {
    const { unmount } = renderWithQuery(
      <UsersTable
        onEdit={noop}
        onDeactivate={noop}
        sort={{ column: "lastLogin", direction: "asc" }}
      />,
    );
    expect(await tableNames()).toEqual(["Vera Volunteer", "Ann Admin", "Otto Otheradmin"]);
    unmount();

    renderWithQuery(
      <UsersTable
        onEdit={noop}
        onDeactivate={noop}
        sort={{ column: "lastActive", direction: "desc" }}
      />,
    );
    expect(await tableNames()).toEqual(["Vera Volunteer", "Ann Admin", "Otto Otheradmin"]);
  });

  test("filters by name or email search and by role", async () => {
    const { unmount } = renderWithQuery(
      <UsersTable onEdit={noop} onDeactivate={noop} search="ZZ-OTTO" />,
    );
    expect(await tableNames()).toEqual(["Otto Otheradmin"]);
    unmount();

    renderWithQuery(<UsersTable onEdit={noop} onDeactivate={noop} role="Volunteer" />);
    expect(await tableNames()).toEqual(["Vera Volunteer"]);
  });

  test("leaves deactivated users out by default", async () => {
    renderWithQuery(<UsersTable onEdit={noop} onDeactivate={noop} />);
    await tableNames();
    expect(screen.queryByText("Gina Gone")).not.toBeInTheDocument();
    expect(get).toHaveBeenCalledWith("/api/users", { params: {} });
  });

  test("the Inactive filter shows deactivated users with only a Reactivate action", async () => {
    const onReactivate = mock(() => {});
    const actor = userEvent.setup();
    renderWithQuery(
      <UsersTable
        onEdit={noop}
        onDeactivate={noop}
        onReactivate={onReactivate}
        status="inactive"
      />,
    );

    expect(await tableNames()).toEqual(["Gina Gone"]);
    const table = within(screen.getByRole("table"));
    expect(table.getByText("Inactive")).toBeInTheDocument();
    expect(table.queryByLabelText("Edit Gina Gone")).not.toBeInTheDocument();
    expect(table.queryByLabelText("Deactivate Gina Gone")).not.toBeInTheDocument();

    await actor.click(table.getByLabelText("Reactivate Gina Gone"));
    expect(onReactivate).toHaveBeenCalledWith(expect.objectContaining({ id: "4" }));
    expect(get).toHaveBeenCalledWith("/api/users", { params: { includeInactive: "true" } });
  });

  test("offers to clear filters when nothing matches", async () => {
    const onClearFilters = mock(() => {});
    const actor = userEvent.setup();
    renderWithQuery(
      <UsersTable
        onEdit={noop}
        onDeactivate={noop}
        search="nobody"
        onClearFilters={onClearFilters}
      />,
    );

    expect(await screen.findByText("No users match")).toBeInTheDocument();
    await actor.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(onClearFilters).toHaveBeenCalled();
  });

  test("pages the list", async () => {
    try {
      localStorage.setItem("users.pageSize", "5");
    } catch {
      // ignore
    }
    const many = Array.from({ length: 7 }, (_, i) =>
      user({ id: `m${i}`, name: `Member ${i}`, email: `m${i}@example.com`, role: "Volunteer" }),
    );
    get.mockImplementationOnce(async () => ({ data: { users: many } }));
    const actor = userEvent.setup();
    renderWithQuery(<UsersTable onEdit={noop} onDeactivate={noop} />);

    expect(await tableNames()).toHaveLength(5);
    expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();
    await actor.click(screen.getByRole("button", { name: /Next/ }));
    expect(await tableNames()).toEqual(["Member 5", "Member 6"]);
  });
});
