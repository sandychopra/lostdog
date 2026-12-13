import { describe, expect, mock, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { LocationContext, type LocationContextValue } from "../lib/location";
import { testLocationContext } from "../test/render";

let session: { user: Record<string, unknown> } | null = null;
mock.module("../lib/auth-client", () => ({
  authClient: { useSession: () => ({ data: session, isPending: false }) },
}));

const { default: RequireAuth } = await import("./RequireAuth");

let locationContext: LocationContextValue = testLocationContext();

function renderAt(url: string) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LocationContext.Provider value={locationContext}>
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
        </MemoryRouter>
      </LocationContext.Provider>
    </QueryClientProvider>,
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
    locationContext = testLocationContext();
    renderAt("/cats");
    expect(screen.getByText("cats page")).toBeInTheDocument();
  });

  test("waits while the user's locations load", () => {
    session = { user: { id: "1", mustChangePassword: false } };
    locationContext = { ...testLocationContext(), me: null, active: null, isLoading: true };
    renderAt("/cats");
    expect(screen.getByText("Loading...")).toBeInTheDocument();
    expect(screen.queryByText("cats page")).toBeNull();
  });

  test("asks someone with several locations which one first", () => {
    session = { user: { id: "1", mustChangePassword: false } };
    locationContext = { ...testLocationContext(), active: null, needsChoice: true };
    renderAt("/cats");
    expect(screen.getByRole("heading", { name: "Choose a location" })).toBeInTheDocument();
    expect(screen.queryByText("cats page")).toBeNull();
  });

  test("tells someone in no location to ask an admin", () => {
    session = { user: { id: "1", mustChangePassword: false } };
    const signedIn = testLocationContext();
    locationContext = { ...signedIn, me: { ...signedIn.me!, organizations: [] }, active: null };
    renderAt("/cats");
    expect(screen.getByRole("heading", { name: "No locations yet" })).toBeInTheDocument();
    expect(screen.queryByText("cats page")).toBeNull();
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
