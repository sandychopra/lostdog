import { beforeEach, describe, expect, mock, test } from "bun:test";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQuery } from "../test/render";

let mustChangePassword = false;
const refetch = mock(async () => {});
const changePassword = mock(
  async (_args: {
    currentPassword: string;
    newPassword: string;
    revokeOtherSessions: boolean;
  }): Promise<{ error: { message?: string; code?: string } | null }> => ({ error: null }),
);

mock.module("../lib/auth-client", () => ({
  authClient: {
    useSession: () => ({
      data: { user: { id: "1", name: "Vera Volunteer", role: "Volunteer", mustChangePassword } },
      refetch,
    }),
    changePassword,
    signOut: mock(async () => {}),
  },
}));
mock.module("../lib/api", () => ({
  api: { get: mock(async () => ({ data: { shiftReport: null } })) },
}));

const { default: ChangePasswordPage } = await import("./ChangePasswordPage");

async function fill(current: string, next: string, confirm = next) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Current password"), current);
  await user.type(screen.getByLabelText("New password"), next);
  await user.type(screen.getByLabelText("Confirm new password"), confirm);
  await user.click(screen.getByRole("button", { name: "Change password" }));
}

describe("ChangePasswordPage", () => {
  beforeEach(() => {
    mustChangePassword = false;
    refetch.mockReset();
    changePassword.mockReset();
    changePassword.mockImplementation(async () => ({ error: null }));
  });

  test("changes the password, signs out other sessions, and confirms", async () => {
    renderWithQuery(<ChangePasswordPage />);
    await fill("old-password", "a-strong-new-pass");

    expect(await screen.findByRole("status")).toHaveTextContent("Your password has been changed");
    expect(changePassword).toHaveBeenCalledWith({
      currentPassword: "old-password",
      newPassword: "a-strong-new-pass",
      revokeOtherSessions: true,
    });
    expect(refetch).toHaveBeenCalled();
  });

  test("marks a wrong current password on that field", async () => {
    changePassword.mockImplementation(async () => ({
      error: { code: "INVALID_PASSWORD", message: "Invalid password" },
    }));
    renderWithQuery(<ChangePasswordPage />);
    await fill("wrong-password", "a-strong-new-pass");

    expect(await screen.findByText("Current password is incorrect")).toBeInTheDocument();
  });

  test("won't reuse the current password", async () => {
    renderWithQuery(<ChangePasswordPage />);
    await fill("same-password", "same-password");

    expect(
      await screen.findByText("Choose a password different from your current one"),
    ).toBeInTheDocument();
    expect(changePassword).not.toHaveBeenCalled();
  });

  test("when forced, explains why and hides the app navigation", async () => {
    mustChangePassword = true;
    renderWithQuery(<ChangePasswordPage />);

    expect(screen.getByText(/An admin set a temporary password/)).toBeInTheDocument();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();

    await fill("temp-password", "a-strong-new-pass");
    await waitFor(() => expect(refetch).toHaveBeenCalled());
  });
});
