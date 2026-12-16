import { beforeEach, describe, expect, mock, test } from "bun:test";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQuery } from "../test/render";
import type { LocationRole } from "shared/constants/locationRole.ts";

function cat(id: number, name: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    name,
    ageYears: 1,
    ageMonths: null,
    sex: "Female",
    colorPattern: "Tabby",
    collarColor: null,
    microchipNumber: null,
    kennelId: id,
    kennelMatesId: null,
    litterId: null,
    status: "Available",
    active: true,
    dewormerStatus: "NotNeeded",
    dewormerDueDate: null,
    needsProbiotic: false,
    pickupAt: null,
    kennel: { id, number: id },
    kennelMates: null,
    litter: null,
    ...overrides,
  };
}

let roster: ReturnType<typeof cat>[] = [];
let transferTargets: { id: number; name: string; kennels: unknown[] }[] = [];
const get = mock(async (url: string, config?: { params?: Record<string, string> }) => {
  if (url === "/api/cats/transfer-targets") return { data: { locations: transferTargets } };
  if (url !== "/api/cats") return { data: {} };
  const includeInactive = config?.params?.includeInactive === "true";
  return { data: { cats: roster.filter((c) => includeInactive || c.active) } };
});

mock.module("../lib/api", () => ({ api: { get } }));
let role: LocationRole = "Volunteer";
mock.module("../lib/auth-client", () => ({
  authClient: {
    useSession: () => ({
      data: { user: { id: "u1", name: "Vera", role } },
      isPending: false,
    }),
    signOut: mock(async () => {}),
  },
}));

const { default: CatsPage } = await import("./CatsPage");

// Cat names in the order the cards show them.
function catNames(): string[] {
  return (
    screen
      .getAllByRole("link")
      .filter((link) => link.getAttribute("href")?.startsWith("/cats/"))
      // Each card also has a "History for …" link to the same page.
      .filter((link) => !link.getAttribute("aria-label")?.startsWith("History for"))
      .map((link) => link.textContent ?? "")
  );
}

async function renderPage() {
  renderWithQuery(<CatsPage />, { role });
  await screen.findByRole("heading", { name: "Cats" });
  await waitFor(() => expect(catNames().length).toBeGreaterThan(0));
}

describe("CatsPage sorting and filtering", () => {
  beforeEach(() => {
    localStorage.clear();
    get.mockClear();
    role = "Volunteer";
    roster = [
      cat(3, "Apple"),
      cat(1, "Pepsi", { status: "PendingAdoption" }),
      cat(2, "Biscuit", { status: "Adopted", pickupAt: "2026-12-01T15:00:00.000Z" }),
      cat(9, "Noodle", { kennel: null, kennelId: null }),
      cat(4, "Clementine", { active: false, status: "PickedUp", kennel: null, kennelId: null }),
    ];
  });

  test("a Volunteer can add and manage cats, but not delete them", async () => {
    const user = userEvent.setup();
    await renderPage();

    expect(screen.getByRole("button", { name: /New Cat/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Actions for Apple" }));
    const menu = await screen.findByRole("menu");
    // View history comes first, so a new volunteer finds the cat's page.
    expect(within(menu).getAllByRole("menuitem")[0]).toHaveTextContent("View history");
    for (const item of ["Edit", "Manage Siblings", "Change Status", "Return to RCC"]) {
      expect(within(menu).getByRole("menuitem", { name: item })).toBeInTheDocument();
    }
    expect(within(menu).queryByRole("menuitem", { name: /Delete/ })).toBeNull();
    expect(within(menu).queryByRole("menuitem", { name: /dewormer|probiotic/i })).toBeNull();
  });

  test("an Admin sets the dewormer and probiotic from the menu, matching the cat", async () => {
    role = "Admin";
    roster = [
      cat(3, "Apple"),
      cat(5, "Mocha", {
        dewormerStatus: "Due",
        dewormerDueDate: "2026-12-20T00:00:00.000Z",
        needsProbiotic: true,
      }),
    ];
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByRole("button", { name: "Actions for Apple" }));
    let menu = await screen.findByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: "Dewormer due" })).toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "Start probiotic" })).toBeInTheDocument();
    expect(within(menu).queryByRole("menuitem", { name: "Mark dewormer given" })).toBeNull();
    await user.keyboard("{Escape}");

    await user.click(screen.getByRole("button", { name: "Actions for Mocha" }));
    menu = await screen.findByRole("menu");
    for (const item of ["Change dewormer due date", "Mark dewormer given", "Stop probiotic"]) {
      expect(within(menu).getByRole("menuitem", { name: item })).toBeInTheDocument();
    }
  });

  test("every card has a History link to the cat's page", async () => {
    await renderPage();

    expect(screen.getByRole("link", { name: "History for Apple" })).toHaveAttribute(
      "href",
      "/cats/3",
    );
    expect(screen.getAllByRole("link", { name: /^History for / })).toHaveLength(catNames().length);
  });

  test("a cat that left has no actions for a Volunteer", async () => {
    const user = userEvent.setup();
    await renderPage();
    await user.click(screen.getByRole("radio", { name: "Left PetSmart" }));

    await screen.findByText("Clementine");
    expect(screen.queryByRole("button", { name: "Actions for Clementine" })).toBeNull();
  });

  test("an Admin can bring a cat that left back to PetSmart", async () => {
    role = "Admin";
    const user = userEvent.setup();
    await renderPage();
    await user.click(screen.getByRole("radio", { name: "Left PetSmart" }));

    await user.click(await screen.findByRole("button", { name: "Actions for Clementine" }));
    const menu = await screen.findByRole("menu");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual(["View history", "Bring back to PetSmart"]);
    await user.click(within(menu).getByRole("menuitem", { name: "Bring back to PetSmart" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Bring Clementine back to PetSmart")).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Kennel")).toBeInTheDocument();
  });

  test("Move to another location shows only for an Admin with somewhere to move cats", async () => {
    role = "Admin";
    roster = [cat(1, "Pepsi")];
    const user = userEvent.setup();
    transferTargets = [];
    const first = renderWithQuery(<CatsPage />, { role });
    await user.click(await screen.findByRole("button", { name: "Actions for Pepsi" }));
    expect(screen.queryByRole("menuitem", { name: "Move to another location" })).toBeNull();
    first.unmount();

    transferTargets = [{ id: 2, name: "Fairfax", kennels: [] }];
    renderWithQuery(<CatsPage />, { role });
    await waitFor(() => expect(get).toHaveBeenCalledWith("/api/cats/transfer-targets"));
    await user.click(await screen.findByRole("button", { name: "Actions for Pepsi" }));
    await user.click(await screen.findByRole("menuitem", { name: "Move to another location" }));
    expect(await screen.findByText("Move Pepsi to another location")).toBeInTheDocument();
  });

  test("a cat with no collar says so on its card", async () => {
    roster = [cat(3, "Apple"), cat(1, "Pepsi", { collarColor: "Red" })];
    await renderPage();
    expect(screen.getByText("1 yr, Female, Tabby, no collar")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "No collar" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Red collar" })).toBeInTheDocument();
  });

  test("sorts by kennel by default, with cats that have no kennel last", async () => {
    await renderPage();
    expect(catNames()).toEqual(["Pepsi", "Biscuit", "Apple", "Noodle"]);
  });

  test("Name descending", async () => {
    const user = userEvent.setup();
    await renderPage();
    await user.selectOptions(screen.getByLabelText("Sort by"), "name");
    expect(catNames()).toEqual(["Apple", "Biscuit", "Noodle", "Pepsi"]);
    await user.click(screen.getByRole("button", { name: "Ascending" }));
    expect(catNames()).toEqual(["Pepsi", "Noodle", "Biscuit", "Apple"]);
  });

  test("search narrows by name, case-insensitively", async () => {
    const user = userEvent.setup();
    await renderPage();
    await user.type(screen.getByLabelText("Search cats"), "BIS");
    expect(catNames()).toEqual(["Biscuit"]);
  });

  test("a status chip shows only that status", async () => {
    const user = userEvent.setup();
    await renderPage();
    await user.click(screen.getByRole("radio", { name: "Adopted" }));
    expect(catNames()).toEqual(["Biscuit"]);
  });

  test("Left PetSmart fetches the cats that left and shows only them", async () => {
    const user = userEvent.setup();
    await renderPage();
    expect(catNames()).not.toContain("Clementine");
    await user.click(screen.getByRole("radio", { name: "Left PetSmart" }));
    await waitFor(() => expect(catNames()).toEqual(["Clementine"]));
    expect(get).toHaveBeenCalledWith("/api/cats", { params: { includeInactive: "true" } });
  });

  test("At PetSmart is the default; All shows every cat, with the ones that left last", async () => {
    const user = userEvent.setup();
    await renderPage();
    expect(screen.getByRole("radio", { name: "At PetSmart" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await user.selectOptions(screen.getByLabelText("Sort by"), "name");
    await user.click(screen.getByRole("radio", { name: "All" }));
    await waitFor(() =>
      expect(catNames()).toEqual(["Apple", "Biscuit", "Noodle", "Pepsi", "Clementine"]),
    );
  });

  test("kennel mates sit next to each other and name each other", async () => {
    const kennelMates = (bonded: boolean) => ({
      id: 5,
      bonded,
      kennel: { id: 8, number: 8 },
      cats: [
        { id: 20, name: "Zed" },
        { id: 21, name: "Bean" },
      ],
    });
    roster = [
      cat(3, "Apple"),
      cat(1, "Pepsi"),
      cat(20, "Zed", {
        kennel: null,
        kennelId: null,
        kennelMatesId: 5,
        kennelMates: kennelMates(true),
      }),
      cat(21, "Bean", {
        kennel: null,
        kennelId: null,
        kennelMatesId: 5,
        kennelMates: kennelMates(true),
      }),
    ];
    const user = userEvent.setup();
    await renderPage();
    await user.selectOptions(screen.getByLabelText("Sort by"), "name");
    // Zed would sort last on its own; it follows its kennel mate Bean instead.
    expect(catNames()).toEqual(["Apple", "Bean", "Zed", "Pepsi"]);
    expect(screen.getByText("Kennel mates: Zed")).toBeInTheDocument();
    expect(screen.getByText("Kennel mates: Bean")).toBeInTheDocument();
    expect(screen.getAllByText("Bonded pair")).toHaveLength(2);
  });

  test("filters that hide every cat offer Clear filters", async () => {
    const user = userEvent.setup();
    await renderPage();
    await user.type(screen.getByLabelText("Search cats"), "zzz");
    expect(screen.getByText("No cats match")).toBeTruthy();
    await user.click(screen.getAllByRole("button", { name: "Clear filters" })[0]!);
    expect(catNames()).toHaveLength(4);
  });
});

describe("CatsPage pagination", () => {
  beforeEach(() => {
    localStorage.clear();
    roster = Array.from({ length: 12 }, (_, i) => cat(i + 1, `Cat ${i + 1}`));
  });

  test("shows 10 cats per page and pages with Next/Prev", async () => {
    const user = userEvent.setup();
    await renderPage();
    expect(screen.getByText("Page 1 of 2")).toBeTruthy();
    expect(catNames()).toHaveLength(10);

    await user.click(screen.getByRole("button", { name: /Next/ }));
    expect(catNames()).toEqual(["Cat 11", "Cat 12"]);

    await user.click(screen.getByRole("button", { name: /Prev/ }));
    expect(screen.getByText("Page 1 of 2")).toBeTruthy();
  });

  test("a filter change goes back to page 1", async () => {
    const user = userEvent.setup();
    await renderPage();
    await user.click(screen.getByRole("button", { name: /Next/ }));
    expect(screen.getByText("Page 2 of 2")).toBeTruthy();
    await user.type(screen.getByLabelText("Search cats"), "Cat");
    expect(screen.getByText("Page 1 of 2")).toBeTruthy();
  });

  test("remembers the per-page choice", async () => {
    const user = userEvent.setup();
    await renderPage();
    await user.selectOptions(screen.getByLabelText("Cats per page"), "5");
    expect(screen.getByText("Page 1 of 3")).toBeTruthy();
    expect(localStorage.getItem("cats.pageSize")).toBe("5");
  });
});
