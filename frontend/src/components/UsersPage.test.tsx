import { describe, expect, mock, test } from "bun:test";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQuery } from "../test/render";

const base = {
  categories: [] as string[],
  createdAt: new Date().toISOString(),
  deactivatedAt: null,
  lastLoginAt: null,
  lastActiveAt: null,
  invitePending: false,
};
const users = [
  {
    ...base,
    id: "1",
    name: "Vera Volunteer",
    email: "vera@example.com",
    role: "Volunteer",
    categories: ["Student", "Trainer"],
  },
  { ...base, id: "2", name: "Ann Admin", email: "ann@example.com", role: "Admin" },
  {
    ...base,
    id: "4",
    name: "Nina New",
    email: "nina@example.com",
    role: "Volunteer",
    invitePending: true,
  },
];
const inactive = {
  ...base,
  id: "3",
  name: "Gina Gone",
  email: "gina@example.com",
  role: "Volunteer",
  deactivatedAt: new Date().toISOString(),
};

const get = mock(async (_url: string, config?: { params?: Record<string, string> }) => ({
  data: { users: config?.params?.includeInactive ? [...users, inactive] : users },
}));
const post = mock(async () => ({ data: { user: { ...inactive, deactivatedAt: null } } }));

mock.module("../lib/api", () => ({
  api: { get, post },
}));

mock.module("../lib/auth-client", () => ({
  authClient: {
    useSession: () => ({ data: { user: { name: "Admin", role: "Admin" } }, isPending: false }),
    signOut: mock(async () => {}),
  },
}));

const { default: UsersPage } = await import("./UsersPage");

describe("UsersPage", () => {
  test("opens the create dialog from the Add User button", async () => {
    const user = userEvent.setup();
    renderWithQuery(<UsersPage />);

    await user.click(await screen.findByRole("button", { name: /Add User/i }));

    expect(screen.getByRole("heading", { name: "Add User" })).toBeInTheDocument();
  });

  test("confirms and deactivates the selected user", async () => {
    post.mockClear();
    const user = userEvent.setup();
    renderWithQuery(<UsersPage />);

    await user.click(
      within(await screen.findByRole("table")).getByRole("button", {
        name: "Actions for Vera Volunteer",
      }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Deactivate" }));
    expect(screen.getByText(/Vera Volunteer won.t be able to sign in/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Deactivate" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/users/1/deactivate"));
  });

  test("the Category filter shows users with that category", async () => {
    const user = userEvent.setup();
    renderWithQuery(<UsersPage />);

    const table = within(await screen.findByRole("table"));
    expect(table.getByText("Trainer")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Category"), "Trainer");
    await waitFor(() => expect(table.queryByText("Ann Admin")).not.toBeInTheDocument());
    expect(table.getByText("Vera Volunteer")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Category"), "Military");
    expect(await screen.findByText("No users match")).toBeInTheDocument();
  });

  test("the Role filter and search narrow the list", async () => {
    const user = userEvent.setup();
    renderWithQuery(<UsersPage />);

    const table = within(await screen.findByRole("table"));
    await table.findByText("Ann Admin");

    await user.selectOptions(screen.getByLabelText("Role"), "Volunteer");
    await waitFor(() => expect(table.queryByText("Ann Admin")).not.toBeInTheDocument());
    expect(table.getByText("Vera Volunteer")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    await user.type(screen.getByLabelText("Search users"), "ann@");
    await waitFor(() => expect(table.queryByText("Vera Volunteer")).not.toBeInTheDocument());
    expect(table.getByText("Ann Admin")).toBeInTheDocument();
  });

  test("reactivates a user from the Inactive filter", async () => {
    const user = userEvent.setup();
    renderWithQuery(<UsersPage />);

    await screen.findByRole("table");
    await user.selectOptions(screen.getByLabelText("Status"), "Inactive");
    await user.click(
      await within(screen.getByRole("table")).findByLabelText("Reactivate Gina Gone"),
    );
    expect(screen.getByText(/Reactivate Gina Gone\?/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Reactivate" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/users/3/reactivate"));
  });

  test("resends an invite to a user who hasn't set a password yet", async () => {
    post.mockClear();
    const user = userEvent.setup();
    renderWithQuery(<UsersPage />);

    const table = within(await screen.findByRole("table"));
    expect(await table.findByText("Invite pending")).toBeInTheDocument();
    await user.click(table.getByRole("button", { name: "Actions for Nina New" }));
    await user.click(screen.getByRole("menuitem", { name: "Resend invite" }));
    expect(screen.getByText(/valid for 7 days/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/users/4/password-link"));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Invite resent to nina@example.com.",
    );
  });

  test("sends a password reset link to a user who has a password", async () => {
    post.mockClear();
    const user = userEvent.setup();
    renderWithQuery(<UsersPage />);

    const table = within(await screen.findByRole("table"));
    await user.click(await table.findByRole("button", { name: "Actions for Vera Volunteer" }));
    await user.click(screen.getByRole("menuitem", { name: "Send password reset link" }));
    expect(screen.getByText(/valid for 24 hours/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => expect(post).toHaveBeenCalledWith("/api/users/1/password-link"));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Password reset link sent to vera@example.com.",
    );
  });
});
