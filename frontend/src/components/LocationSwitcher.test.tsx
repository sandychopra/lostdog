import { describe, expect, mock, test } from "bun:test";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";
import { LocationContext, type LocationContextValue, type Me } from "../lib/location";
import { testLocationContext } from "../test/render";
import LocationSwitcher from "./LocationSwitcher";
import ChooseLocationPage from "./ChooseLocationPage";

const twoOrgs: Me = {
  user: { id: "me", name: "Me", email: "me@example.org", isSuperAdmin: false },
  organizations: [
    {
      id: 1,
      name: "Lost Dog",
      slug: "lost-dog",
      partnerRescueName: "RCC",
      logoVersion: null,
      isAdmin: false,
      locations: [
        { id: 1, name: "7 Corners", slug: "7-corners", role: "Volunteer" },
        { id: 2, name: "Fairfax", slug: "fairfax", role: "Admin" },
      ],
    },
    {
      id: 2,
      name: "Demo Paws",
      slug: "demo-paws",
      partnerRescueName: null,
      logoVersion: null,
      isAdmin: false,
      locations: [{ id: 3, name: "Springfield", slug: "springfield", role: "Volunteer" }],
    },
  ],
};

function contextFor(me: Me, activeId: number | null): LocationContextValue {
  const base = testLocationContext();
  const org = me.organizations.find((o) => o.locations.some((l) => l.id === activeId));
  const location = org?.locations.find((l) => l.id === activeId);
  return {
    ...base,
    me,
    active:
      org && location
        ? {
            ...location,
            organization: {
              id: org.id,
              name: org.name,
              isAdmin: org.isAdmin,
              partnerRescueName: org.partnerRescueName,
              logoVersion: org.logoVersion,
            },
          }
        : null,
    setActiveLocationId: mock(() => {}),
  };
}

function renderWith(ui: React.ReactElement, value: LocationContextValue, path = "/cats/5") {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LocationContext.Provider value={value}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/" element={<p>home page</p>} />
            <Route path="*" element={ui} />
          </Routes>
        </MemoryRouter>
      </LocationContext.Provider>
    </QueryClientProvider>,
  );
}

describe("LocationSwitcher", () => {
  test("someone at one location just sees its name, with no menu", () => {
    renderWith(<LocationSwitcher />, testLocationContext());
    expect(screen.getByText("Test Location")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  test("lists every location grouped by organization, and switching goes Home", async () => {
    const value = contextFor(twoOrgs, 1);
    renderWith(<LocationSwitcher />, value);
    const user = userEvent.setup();

    const trigger = screen.getByRole("button", { name: /Location: 7 Corners/ });
    expect(trigger).toHaveTextContent("Lost Dog · 7 Corners");
    await user.click(trigger);
    const menu = within(await screen.findByRole("menu"));
    expect(menu.getByText("Lost Dog")).toBeInTheDocument();
    expect(menu.getByText("Demo Paws")).toBeInTheDocument();
    expect(menu.getByRole("menuitem", { name: "7 Corners" })).toHaveAttribute(
      "aria-current",
      "true",
    );

    await user.click(menu.getByRole("menuitem", { name: "Springfield" }));

    expect(value.setActiveLocationId).toHaveBeenCalledWith(3);
    expect(await screen.findByText("home page")).toBeInTheDocument();
  });

  test("picking the current location changes nothing", async () => {
    const value = contextFor(twoOrgs, 2);
    renderWith(<LocationSwitcher />, value);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: /Location: Fairfax/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Fairfax" }));

    expect(value.setActiveLocationId).not.toHaveBeenCalled();
  });
});

describe("ChooseLocationPage", () => {
  test("offers each location under its organization", async () => {
    const value = { ...contextFor(twoOrgs, null), needsChoice: true };
    renderWith(<ChooseLocationPage />, value);

    const demoPaws = within(screen.getByRole("region", { name: "Demo Paws" }));
    await userEvent.setup().click(demoPaws.getByRole("button", { name: "Springfield" }));

    expect(value.setActiveLocationId).toHaveBeenCalledWith(3);
  });
});
