import type { ReactElement } from "react";
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { LocationRole } from "shared/constants/locationRole.ts";
import { LocationContext, type ActiveLocation, type LocationContextValue } from "../lib/location";

export interface TestLocationOptions {
  /** The user's role at the test location (default Volunteer). */
  role?: LocationRole;
  isSuperAdmin?: boolean;
  /** An admin of the whole organization (Admin at every location). */
  isOrganizationAdmin?: boolean;
  /** Where the router starts, for pages that read route params (default "/"). */
  path?: string;
}

/** A fixed location context: "Test Location" in "Test Rescue", with the given role. */
export function testLocationContext({
  role = LocationRole.Volunteer,
  isSuperAdmin = false,
  isOrganizationAdmin = false,
}: TestLocationOptions = {}): LocationContextValue {
  const active: ActiveLocation = {
    id: 1,
    name: "Test Location",
    slug: "test-location",
    role,
    organization: {
      id: 1,
      name: "Test Rescue",
      isAdmin: isOrganizationAdmin,
      partnerRescueName: "RCC",
      logoVersion: null,
    },
  };
  return {
    me: {
      user: { id: "me", name: "Me", email: "me@example.org", isSuperAdmin },
      organizations: [
        {
          id: 1,
          name: "Test Rescue",
          slug: "test-rescue",
          partnerRescueName: "RCC",
          logoVersion: null,
          isAdmin: isOrganizationAdmin,
          locations: [active],
        },
      ],
    },
    active,
    needsChoice: false,
    isLoading: false,
    setActiveLocationId: () => {},
  };
}

export function renderWithQuery(ui: ReactElement, location: TestLocationOptions = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <LocationContext.Provider value={testLocationContext(location)}>
        <MemoryRouter initialEntries={[location.path ?? "/"]}>{ui}</MemoryRouter>
      </LocationContext.Provider>
    </QueryClientProvider>,
  );
}
