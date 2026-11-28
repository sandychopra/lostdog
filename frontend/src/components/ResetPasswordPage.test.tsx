import { beforeEach, describe, expect, mock, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";

const resetPassword = mock(
  async (_args: {
    newPassword: string;
    token: string;
  }): Promise<{ error: { message?: string; code?: string } | null }> => ({ error: null }),
);

mock.module("../lib/auth-client", () => ({ authClient: { resetPassword } }));

const { default: ResetPasswordPage } = await import("./ResetPasswordPage");

function LoginStub() {
  const notice = (useLocation().state as { notice?: string } | null)?.notice;
  return <p>login page: {notice}</p>;
}

function renderAt(url: string) {
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/login" element={<LoginStub />} />
      </Routes>
    </MemoryRouter>,
  );
}

async function fill(password: string, confirm = password) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("New password"), password);
  await user.type(screen.getByLabelText("Confirm new password"), confirm);
  await user.click(screen.getByRole("button", { name: "Set new password" }));
}

describe("ResetPasswordPage", () => {
  beforeEach(() => {
    resetPassword.mockReset();
    resetPassword.mockImplementation(async () => ({ error: null }));
  });

  test("resets with the token from the link, then sends the user to sign in", async () => {
    renderAt("/reset-password?token=abc123");
    await fill("a-strong-new-pass");

    expect(
      await screen.findByText(/login page: Your password has been changed/),
    ).toBeInTheDocument();
    expect(resetPassword).toHaveBeenCalledWith({
      newPassword: "a-strong-new-pass",
      token: "abc123",
    });
  });

  test("shows an expired-link message for INVALID_TOKEN", () => {
    renderAt("/reset-password?error=INVALID_TOKEN");

    expect(screen.getByText(/invalid or has expired/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Send a new link" })).toHaveAttribute(
      "href",
      "/forgot-password",
    );
  });

  test("requires matching passwords of at least 8 characters", async () => {
    renderAt("/reset-password?token=abc123");
    await fill("short", "short");
    expect(await screen.findByText("Password must be at least 8 characters")).toBeInTheDocument();

    expect(resetPassword).not.toHaveBeenCalled();
  });

  test("flags a mismatched confirmation", async () => {
    renderAt("/reset-password?token=abc123");
    await fill("a-strong-new-pass", "something-else");

    expect(await screen.findByText("Passwords don't match")).toBeInTheDocument();
    expect(resetPassword).not.toHaveBeenCalled();
  });

  test("shows the server's error, e.g. a breached password", async () => {
    resetPassword.mockImplementation(async () => ({
      error: { message: "This password has appeared in a data breach." },
    }));
    renderAt("/reset-password?token=abc123");
    await fill("password123");

    expect(
      await screen.findByText("This password has appeared in a data breach."),
    ).toBeInTheDocument();
  });
});
