import { describe, expect, mock, test } from "bun:test";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQuery } from "../test/render";

const base = {
  createdAt: new Date().toISOString(),
  deletedAt: null,
  lastLoginAt: null,
  lastActiveAt: null,
};
const users = [
  { ...base, id: "1", name: "Vera Volunteer", email: "vera@example.com", role: "Volunteer" },
  { ...base, id: "2", name: "Ann Admin", email: "ann@example.com", role: "Admin" },
];
const deleted = {
  ...base,
  id: "3",
  name: "Gina Gone",
  email: "gina@example.com",
  role: "Volunteer",
  deletedAt: new Date().toISOString(),
};

const get = mock(async (_url: string, config?: { params?: Record<string, string> }) => ({
  data: { users: config?.params?.includeDeleted ? [...users, deleted] : users },
}));
const del = mock(async () => ({ data: { message: "User deleted" } }));
const post = mock(async () => ({ data: { user: { ...deleted, deletedAt: null } } }));

mock.module("../lib/api", () => ({
  api: { get, delete: del, post },
}));

mock.module("../lib/auth-client", () => ({
  authClient: {
    useSession: () => ({ data: { user: { name: "Admin", role: "Admin" } }, isPending: false }),
    signOut: mock(async () => {}),
  },
}));

const { default: UsersPage } = await import("./UsersPage");

describe("UsersPage", () => {
  test("opens the create dialog from the New User button", async () => {
    const user = userEvent.setup();
    renderWithQuery(<UsersPage />);

    await user.click(await screen.findByRole("button", { name: /New User/i }));

    expect(screen.getByRole("heading", { name: "Create User" })).toBeInTheDocument();
  });

  test("confirms and sends a delete request for the selected user", async () => {
    const user = userEvent.setup();
    renderWithQuery(<UsersPage />);

    await user.click(
      within(await screen.findByRole("table")).getByLabelText("Delete Vera Volunteer"),
    );
    expect(screen.getByText(/Are you sure you want to delete Vera Volunteer/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Confirm" }));

    await waitFor(() => expect(del).toHaveBeenCalledWith("/api/users/1"));
  });

  test("the Role chips and search narrow the list", async () => {
    const user = userEvent.setup();
    renderWithQuery(<UsersPage />);

    const table = within(await screen.findByRole("table"));
    await table.findByText("Ann Admin");

    await user.click(screen.getByRole("radio", { name: "Volunteer" }));
    await waitFor(() => expect(table.queryByText("Ann Admin")).not.toBeInTheDocument());
    expect(table.getByText("Vera Volunteer")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    await user.type(screen.getByLabelText("Search users"), "ann@");
    await waitFor(() => expect(table.queryByText("Vera Volunteer")).not.toBeInTheDocument());
    expect(table.getByText("Ann Admin")).toBeInTheDocument();
  });

  test("restores a deleted user from the Deleted filter", async () => {
    const user = userEvent.setup();
    renderWithQuery(<UsersPage />);

    await screen.findByRole("table");
    await user.click(screen.getByRole("radio", { name: "Deleted" }));
    await user.click(await within(screen.getByRole("table")).findByLabelText("Restore Gina Gone"));
    expect(screen.getByText(/Restore Gina Gone\?/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Restore" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/users/3/restore"));
  });
});
