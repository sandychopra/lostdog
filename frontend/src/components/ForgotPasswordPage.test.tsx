import { beforeEach, describe, expect, mock, test } from "bun:test";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQuery } from "../test/render";

const requestPasswordReset = mock(
  async (_args: {
    email: string;
    redirectTo: string;
  }): Promise<{ error: { message?: string; status?: number } | null }> => ({ error: null }),
);

mock.module("../lib/auth-client", () => ({ authClient: { requestPasswordReset } }));

const { default: ForgotPasswordPage } = await import("./ForgotPasswordPage");

async function submit(email = "vera@example.com") {
  const user = userEvent.setup();
  renderWithQuery(<ForgotPasswordPage />);
  await user.type(screen.getByLabelText("Email"), email);
  await user.click(screen.getByRole("button", { name: "Send reset link" }));
}

describe("ForgotPasswordPage", () => {
  beforeEach(() => {
    requestPasswordReset.mockReset();
    requestPasswordReset.mockImplementation(async () => ({ error: null }));
  });

  test("asks for a link back to this app's reset page and shows a neutral confirmation", async () => {
    await submit();

    expect(await screen.findByRole("status")).toHaveTextContent("If that email has an account");
    expect(requestPasswordReset).toHaveBeenCalledWith({
      email: "vera@example.com",
      redirectTo: `${window.location.origin}/reset-password`,
    });
  });

  test("validates the email before sending", async () => {
    await submit("not-an-email");

    expect(await screen.findByText("Enter a valid email")).toBeInTheDocument();
    expect(requestPasswordReset).not.toHaveBeenCalled();
  });

  test("explains the rate limit", async () => {
    requestPasswordReset.mockImplementation(async () => ({
      error: { status: 429, message: "Too many requests" },
    }));
    await submit();

    expect(await screen.findByText(/Too many reset requests/)).toBeInTheDocument();
  });

  test("shows a connection error when the server can't be reached", async () => {
    requestPasswordReset.mockImplementation(async () => {
      throw new TypeError("Failed to fetch");
    });
    await submit();

    expect(
      await screen.findByText("Can't reach the server — please try again."),
    ).toBeInTheDocument();
  });
});
