import { beforeEach, describe, expect, mock, test } from "bun:test";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQuery } from "../test/render";
import type { UserSort } from "./UsersTable";

const user = (fields: Record<string, unknown>) => ({
  createdAt: "2026-01-01T00:00:00.000Z",
  deletedAt: null,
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
const deletedUser = user({
  id: "4",
  name: "Gina Gone",
  email: "gina@example.com",
  role: "Volunteer",
  deletedAt: "2026-10-01T00:00:00.000Z",
});

const get = mock(async (_url: string, config?: { params?: Record<string, string> }) => ({
  data: {
    users: config?.params?.includeDeleted ? [...activeUsers, deletedUser] : activeUsers,
  },
}));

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
  try {
    localStorage.clear();
  } catch {
    // ignore
  }
});

describe("UsersTable", () => {
  test("lists users, allows deleting other Admins, and hides delete on your own row", async () => {
    renderWithQuery(<UsersTable onEdit={noop} onDelete={noop} />);

    // Phone cards and the desktop table both render (CSS picks one); check the table.
    const table = within(await screen.findByRole("table"));
    expect(await table.findByText("Vera Volunteer")).toBeInTheDocument();
    expect(table.getByText("Ann Admin")).toBeInTheDocument();

    await waitFor(() => {
      expect(table.getByLabelText("Delete Vera Volunteer")).toBeInTheDocument();
    });
    expect(table.getByLabelText("Delete Otto Otheradmin")).toBeInTheDocument();
    expect(table.queryByLabelText("Delete Ann Admin")).not.toBeInTheDocument();
    expect(table.getByLabelText("Edit Ann Admin")).toBeInTheDocument();
  });

  test("offers a reset link for others but not yourself, and flags pending invites", async () => {
    get.mockImplementationOnce(async () => ({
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
    renderWithQuery(<UsersTable onEdit={noop} onDelete={noop} onSendPasswordLink={noop} />);

    const table = within(await screen.findByRole("table"));
    expect(await table.findByLabelText("Resend invite to Nina New")).toBeInTheDocument();
    expect(table.getAllByText("Invite pending")).toHaveLength(1);
    expect(table.getByLabelText("Send password reset link to Vera Volunteer")).toBeInTheDocument();
    expect(table.queryByLabelText(/to Ann Admin$/)).not.toBeInTheDocument();
  });

  test("renders the same per-user actions on the phone cards", async () => {
    renderWithQuery(<UsersTable onEdit={noop} onDelete={noop} />);

    await screen.findAllByText("Vera Volunteer");
    expect(screen.getAllByLabelText("Delete Vera Volunteer")).toHaveLength(2);
    expect(screen.queryAllByLabelText("Delete Ann Admin")).toHaveLength(0);
  });

  test("shows Never for users who haven't signed in or been active", async () => {
    renderWithQuery(<UsersTable onEdit={noop} onDelete={noop} />);

    const table = within(await screen.findByRole("table"));
    const otto = (await table.findByText("Otto Otheradmin")).closest("tr")!;
    expect(within(otto).getAllByText("Never")).toHaveLength(2);
  });

  test("sorts by name by default", async () => {
    renderWithQuery(<UsersTable onEdit={noop} onDelete={noop} />);
    expect(await tableNames()).toEqual(["Ann Admin", "Otto Otheradmin", "Vera Volunteer"]);
  });

  test("sorts by email descending", async () => {
    const sort: UserSort = { column: "email", direction: "desc" };
    renderWithQuery(<UsersTable onEdit={noop} onDelete={noop} sort={sort} />);
    expect(await tableNames()).toEqual(["Otto Otheradmin", "Vera Volunteer", "Ann Admin"]);
  });

  test("sorts by created date", async () => {
    const sort: UserSort = { column: "created", direction: "asc" };
    renderWithQuery(<UsersTable onEdit={noop} onDelete={noop} sort={sort} />);
    expect(await tableNames()).toEqual(["Ann Admin", "Otto Otheradmin", "Vera Volunteer"]);
  });

  test("keeps never-signed-in users last in either direction", async () => {
    const { unmount } = renderWithQuery(
      <UsersTable onEdit={noop} onDelete={noop} sort={{ column: "lastLogin", direction: "asc" }} />,
    );
    expect(await tableNames()).toEqual(["Vera Volunteer", "Ann Admin", "Otto Otheradmin"]);
    unmount();

    renderWithQuery(
      <UsersTable
        onEdit={noop}
        onDelete={noop}
        sort={{ column: "lastActive", direction: "desc" }}
      />,
    );
    expect(await tableNames()).toEqual(["Vera Volunteer", "Ann Admin", "Otto Otheradmin"]);
  });

  test("filters by name or email search and by role", async () => {
    const { unmount } = renderWithQuery(
      <UsersTable onEdit={noop} onDelete={noop} search="ZZ-OTTO" />,
    );
    expect(await tableNames()).toEqual(["Otto Otheradmin"]);
    unmount();

    renderWithQuery(<UsersTable onEdit={noop} onDelete={noop} role="Volunteer" />);
    expect(await tableNames()).toEqual(["Vera Volunteer"]);
  });

  test("leaves deleted users out by default", async () => {
    renderWithQuery(<UsersTable onEdit={noop} onDelete={noop} />);
    await tableNames();
    expect(screen.queryByText("Gina Gone")).not.toBeInTheDocument();
    expect(get).toHaveBeenCalledWith("/api/users", { params: {} });
  });

  test("the Deleted filter shows deleted users with only a Restore action", async () => {
    const onRestore = mock(() => {});
    const actor = userEvent.setup();
    renderWithQuery(
      <UsersTable onEdit={noop} onDelete={noop} onRestore={onRestore} status="deleted" />,
    );

    expect(await tableNames()).toEqual(["Gina Gone"]);
    const table = within(screen.getByRole("table"));
    expect(table.getByText("Deleted")).toBeInTheDocument();
    expect(table.queryByLabelText("Edit Gina Gone")).not.toBeInTheDocument();
    expect(table.queryByLabelText("Delete Gina Gone")).not.toBeInTheDocument();

    await actor.click(table.getByLabelText("Restore Gina Gone"));
    expect(onRestore).toHaveBeenCalledWith(expect.objectContaining({ id: "4" }));
    expect(get).toHaveBeenCalledWith("/api/users", { params: { includeDeleted: "true" } });
  });

  test("offers to clear filters when nothing matches", async () => {
    const onClearFilters = mock(() => {});
    const actor = userEvent.setup();
    renderWithQuery(
      <UsersTable onEdit={noop} onDelete={noop} search="nobody" onClearFilters={onClearFilters} />,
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
    renderWithQuery(<UsersTable onEdit={noop} onDelete={noop} />);

    expect(await tableNames()).toHaveLength(5);
    expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();
    await actor.click(screen.getByRole("button", { name: /Next/ }));
    expect(await tableNames()).toEqual(["Member 5", "Member 6"]);
  });
});
