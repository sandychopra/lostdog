import { describe, expect, mock, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";

let session: { user: Record<string, unknown> } | null = null;
mock.module("../lib/auth-client", () => ({
  authClient: { useSession: () => ({ data: session, isPending: false }) },
}));

const { default: RequireAuth } = await import("./RequireAuth");

function renderAt(url: string) {
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/login" element={<p>login page</p>} />
        <Route
          path="/cats"
          element={
            <RequireAuth>
              <p>cats page</p>
            </RequireAuth>
          }
        />
        <Route
          path="/account/password"
          element={
            <RequireAuth>
              <p>change password page</p>
            </RequireAuth>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

describe("RequireAuth", () => {
  test("sends signed-out visitors to sign in", () => {
    session = null;
    renderAt("/cats");
    expect(screen.getByText("login page")).toBeInTheDocument();
  });

  test("shows the page to a signed-in user", () => {
    session = { user: { id: "1", mustChangePassword: false } };
    renderAt("/cats");
    expect(screen.getByText("cats page")).toBeInTheDocument();
  });

  test("sends a user with a temporary password to change it first", () => {
    session = { user: { id: "1", mustChangePassword: true } };
    renderAt("/cats");
    expect(screen.getByText("change password page")).toBeInTheDocument();
  });

  test("doesn't loop on the change-password page itself", () => {
    session = { user: { id: "1", mustChangePassword: true } };
    renderAt("/account/password");
    expect(screen.getByText("change password page")).toBeInTheDocument();
  });
});
