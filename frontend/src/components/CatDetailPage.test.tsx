import { describe, expect, mock, test } from "bun:test";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router";
import { LocationRole } from "shared/constants/locationRole.ts";
import { renderWithQuery } from "../test/render";

mock.module("../lib/auth-client", () => ({
  authClient: {
    useSession: () => ({ data: { user: { id: "u", name: "Ann" } } }),
    signOut: mock(async () => {}),
  },
}));

const cat = {
  id: 2,
  name: "Pepsi",
  status: "Available",
  active: true,
  ageYears: 2,
  ageMonths: 6,
  sex: "Male",
  colorPattern: "Orange tabby",
  collarColor: "Blue",
  microchipNumber: null,
  dewormerStatus: "Due",
  dewormerDueDate: "2026-12-20T00:00:00.000Z",
  needsProbiotic: false,
  pickupAt: null,
  inactiveReason: null,
  kennelId: 3,
  kennel: { id: 7, number: 3 },
  kennelMatesId: null,
  kennelMates: null,
  litter: {
    id: 1,
    cats: [
      { id: 2, name: "Pepsi" },
      { id: 4, name: "Nehi" },
    ],
  },
};

const entry = (over: Record<string, unknown>) => ({
  id: 1,
  entryType: "Individual",
  fecalScores: [4],
  fecalEmpty: false,
  pee: true,
  peePoopNotes: null,
  dryFoodAmount: "Most",
  wetFoodAmount: "All",
  foodNotes: null,
  kennelMates: null,
  kennelMatesDetails: [],
  ...over,
});

const report = (id: number, date: string, over: Record<string, unknown> = {}) => ({
  id,
  date,
  shiftType: "Morning",
  location: { id: 1, name: "Test Location" },
  author: { id: "v", name: "Vera" },
  catEntries: [entry({ id })],
  meetAndGreets: [],
  playGroups: [],
  medicalNotes: [],
  photos: [],
  ...over,
});

const history = [
  report(11, "2026-12-11", { medicalNotes: [{ id: 5, note: "Sneezing a lot" }] }),
  report(10, "2026-12-10", { catEntries: [entry({ id: 10, fecalScores: [6], pee: false })] }),
];

const card = (id: number, type: string, overrides: Record<string, unknown> = {}) => ({
  id,
  type,
  title: null,
  message: null,
  cat: { id: 2, name: "Mocha", active: true, kennel: { id: 3, number: 3 }, kennelMates: null },
  kennel: null,
  checklist: null,
  signTasks: [],
  kennelMoveRequests: [],
  doses: [],
  lastProbioticGivenAt: null,
  resolved: true,
  resolvedAt: "2026-12-12T15:00:00.000Z",
  resolvedBy: null,
  dismissed: false,
  dismissReason: null,
  dismissNote: null,
  createdBy: null,
  comment: null,
  commentedAt: null,
  commentedBy: null,
  createdAt: "2026-12-12T14:00:00.000Z",
  ...overrides,
});
const catNotifications = [
  card(30, "PendingAdoption", {
    createdBy: { id: "a", name: "Sandy" },
    signTasks: [
      {
        id: 7,
        action: "PostPending",
        state: "Done",
        completedAt: "2026-12-12T15:00:00.000Z",
        completedBy: { id: "v", name: "Vera" },
        cat: { id: 2, name: "Mocha" },
        kennel: { id: 3, number: 3 },
      },
    ],
  }),
  card(31, "KennelNeedsReset", {
    cat: null,
    kennel: { id: 4, number: 4 },
    resolvedBy: { id: "v", name: "Vera" },
  }),
  card(32, "MedicalConcern", {
    message: "Not eating",
    createdBy: { id: "v", name: "Vera" },
    resolvedBy: { id: "a", name: "Sandy" },
  }),
];

const get = mock(async (url: string) => {
  if (url === "/api/cats/2") return { data: { cat } };
  if (url === "/api/notifications") return { data: { notifications: catNotifications } };
  if (url === "/api/cats/2/history") return { data: { history } };
  if (url === "/api/cats/transfer-targets") return { data: { locations: [] } };
  if (url === "/api/activity-log") return { data: { activity: [] } };
  return { data: {} };
});
mock.module("../lib/api", () => ({ api: { get, post: get, put: get, delete: get } }));

const { default: CatDetailPage } = await import("./CatDetailPage");

function renderPage(role: LocationRole = LocationRole.Admin) {
  renderWithQuery(
    <Routes>
      <Route path="/cats/:id" element={<CatDetailPage />} />
    </Routes>,
    { role, path: "/cats/2" },
  );
}

describe("CatDetailPage", () => {
  test("an Admin gets the cat's actions menu here, not only on the Cats list", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Actions for Pepsi" }));
    const menu = within(screen.getByRole("menu"));
    expect(menu.getByRole("menuitem", { name: "Edit" })).toBeInTheDocument();
    expect(menu.getByRole("menuitem", { name: "Change Status" })).toBeInTheDocument();
  });

  test("a Volunteer doesn't get the actions menu", async () => {
    renderPage(LocationRole.Volunteer);
    await screen.findByRole("heading", { name: /Pepsi/ });
    expect(screen.queryByRole("button", { name: "Actions for Pepsi" })).toBeNull();
  });

  test("shows the kennel as a tile linking to it, and links siblings, reports and photos", async () => {
    renderPage();
    expect(await screen.findByRole("link", { name: "Kennel 3" })).toHaveAttribute(
      "href",
      "/kennels/7",
    );
    expect(screen.getByRole("link", { name: "Nehi" })).toHaveAttribute("href", "/cats/4");
    expect(screen.getByRole("link", { name: /All shift reports for Pepsi/ })).toHaveAttribute(
      "href",
      "/shift-reports?catId=2",
    );
    expect(screen.getByRole("link", { name: /All photos of Pepsi/ })).toHaveAttribute(
      "href",
      "/photos?catId=2",
    );
  });

  test("sums up recent shifts in a table, newest first, linking a medical note to its report", async () => {
    renderPage();
    const table = within(await screen.findByRole("table"));
    const rows = table.getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent(/Dec 11.*Morning.*4.*Yes.*Most.*All.*Note/);
    expect(rows[1]).toHaveTextContent(/Dec 10.*6.*No/);
    expect(table.getByRole("link", { name: /Medical note on Morning/ })).toHaveAttribute(
      "href",
      "#report-11",
    );
  });

  test("report cards are titled by shift and day, and medical notes stand out", async () => {
    renderPage();
    expect(await screen.findByRole("link", { name: /^Morning, .*Dec 11/ })).toHaveAttribute(
      "href",
      "/shift-reports/11",
    );
    expect(screen.getByText("Sneezing a lot").closest("p")).toHaveTextContent(
      "Medical: Sneezing a lot",
    );
  });
});

describe("CatDetailPage notifications", () => {
  test("lists the cat's notifications with who did each step, for Volunteers too", async () => {
    renderPage(LocationRole.Volunteer);

    const section = (await screen.findByRole("heading", { name: "Notifications" })).closest(
      "section",
    ) as HTMLElement;
    const rows = within(section)
      .getAllByRole("listitem")
      .filter((li) => li.parentElement?.parentElement === section);
    expect(rows).toHaveLength(3);

    const pending = rows[0]!;
    expect(within(pending).getByText("Pending Adoption")).toBeInTheDocument();
    expect(pending).toHaveTextContent("by Sandy");
    expect(pending).toHaveTextContent(/Post Adoption Pending sign — kennel 3 — Vera, Dec 12/);

    // The reset this cat's leaving caused names its kennel and who did it.
    expect(rows[1]).toHaveTextContent("Kennel 4");
    expect(rows[1]).toHaveTextContent(/— Vera, Dec 12/);

    expect(rows[2]).toHaveTextContent("Not eating");
    expect(rows[2]).toHaveTextContent(/Handled by Sandy, Dec 12/);

    expect(
      within(section).getByRole("link", { name: "See them on Notifications" }),
    ).toHaveAttribute("href", "/notifications?cat=2&catName=Pepsi");
    expect(get).toHaveBeenCalledWith("/api/notifications", { params: { catId: 2 } });
  });
});

describe("CatDetailPage menu", () => {
  test("its own ⋮ menu has no View history", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Actions for Pepsi" }));
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: "Edit" })).toBeInTheDocument();
    expect(within(menu).queryByRole("menuitem", { name: "View history" })).toBeNull();
  });
});
