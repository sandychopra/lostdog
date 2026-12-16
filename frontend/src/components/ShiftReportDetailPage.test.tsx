import { describe, expect, mock, test } from "bun:test";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router";

mock.module("../lib/auth-client", () => ({
  authClient: {
    useSession: () => ({ data: { user: { id: "u", name: "Vera", role: "Volunteer" } } }),
    signOut: mock(async () => {}),
  },
}));

const blankEntry = {
  catId: null,
  kennelMatesId: null,
  cat: null,
  kennelMates: null,
  fecalScores: [],
  fecalEmpty: false,
  pee: false,
  peePoopNotes: null,
  dryFoodAmount: null,
  wetFoodAmount: null,
  foodNotes: null,
  kennelMatesDetails: [],
  photos: [],
};
const report = {
  id: 3,
  date: "2026-12-04T00:00:00.000Z",
  shiftType: "Evening",
  isSplitShift: false,
  splitShiftPosition: null,
  status: "Submitted",
  authorId: "other",
  author: { id: "other", name: "Sam" },
  kennelsStatus: [
    { kennelId: 1, reportedState: "Ready", kennel: { id: 1, number: 1 } },
    { kennelId: 2, reportedState: "Occupied", kennel: { id: 2, number: 2 } },
    { kennelId: 3, reportedState: "NeedsReset", kennel: { id: 3, number: 3 } },
  ],
  medicalNotes: [],
  playGroups: [],
  meetAndGreets: [],
  cleaningNotes: "Swept",
  suppliesNotes: null,
  otherNotes: null,
  photos: [],
  catEntries: [
    {
      ...blankEntry,
      id: 1,
      entryType: "Individual",
      cat: { id: 1, name: "Oreo" },
      fecalScores: [7, 5],
      pee: true,
      dryFoodAmount: "All",
      wetFoodAmount: "Some",
      photos: [
        { id: 50, uploadedAt: "", catEntryId: 1, tags: [], uploadedBy: { id: "u", name: "V" } },
      ],
    },
    {
      ...blankEntry,
      id: 2,
      entryType: "KennelMates",
      kennelMates: {
        id: 9,
        bonded: true,
        cats: [
          { id: 2, name: "Obsidian" },
          { id: 3, name: "Dovey" },
        ],
      },
      fecalScores: [5],
      kennelMatesDetails: [
        {
          id: 1,
          catId: 2,
          cat: { id: 2, name: "Obsidian" },
          wetFoodAmount: "None",
          foodNotes: null,
        },
        { id: 2, catId: 3, cat: { id: 3, name: "Dovey" }, wetFoodAmount: null, foodNotes: null },
      ],
    },
    { ...blankEntry, id: 3, entryType: "Individual", cat: { id: 4, name: "Carrie" } },
  ],
};

const get = mock(async (url: string) => {
  if (url === "/api/shift-reports/3") return { data: { shiftReport: report } };
  if (url === "/api/shift-reports/my-draft") return { data: { shiftReport: null } };
  return { data: {} };
});
const post = mock(async () => ({ data: {} }));
mock.module("../lib/api", () => ({ api: { get, post, put: post, delete: post } }));

const { default: ShiftReportDetailPage } = await import("./ShiftReportDetailPage");

function section(name: string) {
  return screen.getByRole("heading", { name }).closest("section") as HTMLElement;
}

function renderReport() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/shift-reports/3"]}>
        <Routes>
          <Route path="/shift-reports/:id" element={<ShiftReportDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("ShiftReportDetailPage", () => {
  test("splits cat entries into Litter box and Food tables, and lists entry photos", async () => {
    renderReport();

    await screen.findByRole("heading", { name: "Litter box" });
    // Kennel status lists only Empty and Needs reset kennels.
    const kennels = section("Kennel status");
    expect(within(kennels).getByLabelText("Kennel 1: Empty")).toBeInTheDocument();
    expect(within(kennels).getByLabelText("Kennel 3: Needs reset")).toBeInTheDocument();
    expect(kennels).not.toHaveTextContent("Occupied");

    // One row per entry, one column per answer; "—" where nothing was recorded.
    const cells = (table: HTMLElement) =>
      within(table)
        .getAllByRole("row")
        .slice(1)
        .map((row) =>
          within(row)
            .getAllByRole("cell")
            .map((cell) => cell.textContent),
        );
    const litterBox = screen.getByRole("table", { name: "Litter box" });
    expect(
      within(litterBox)
        .getAllByRole("columnheader")
        .map((h) => h.textContent),
    ).toEqual(["Cat", "Fecal score", "Pee", "Notes"]);
    expect(cells(litterBox)).toEqual([
      ["Oreo", "5, 7", "Yes", "—"],
      ["Obsidian & DoveyBonded pair", "5", "No", "—"],
      ["Carrie", "—", "No", "—"],
    ]);

    // Carrie had no food data, so no food row; Dovey had no wet food, so only
    // Obsidian's is listed.
    const food = screen.getByRole("table", { name: "Food" });
    expect(cells(food)).toEqual([
      ["Oreo", "All", "Some", "—"],
      ["Obsidian & DoveyBonded pair", "—", "Obsidian: None", "—"],
    ]);

    // An untagged entry photo is captioned with its cat.
    expect(within(section("Photos")).getByText("Oreo")).toBeInTheDocument();
  });

  test("Litter box and Food share column widths, so their columns line up", async () => {
    renderReport();

    const widths = async (name: string) =>
      Array.from((await screen.findByRole("table", { name })).querySelectorAll("col")).map(
        (col) => col.className,
      );
    const litterBox = await widths("Litter box");
    expect(litterBox).toHaveLength(4);
    expect(await widths("Food")).toEqual(litterBox);
    expect(screen.getByRole("table", { name: "Food" }).className).toContain("table-fixed");
  });

  test("each cat's name in the tables links to its page", async () => {
    renderReport();

    const table = within(await screen.findByRole("table", { name: "Litter box" }));
    expect(table.getByRole("link", { name: "Oreo" })).toHaveAttribute("href", "/cats/1");
    expect(table.getByRole("link", { name: "Obsidian" })).toHaveAttribute("href", "/cats/2");
    expect(table.getByRole("link", { name: "Dovey" })).toHaveAttribute("href", "/cats/3");
  });

  test("clicking a photo opens it larger with its caption", async () => {
    renderReport();

    await screen.findByRole("heading", { name: "Photos" });
    within(section("Photos")).getAllByRole("button", { name: "View photo" })[0]!.click();
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Oreo" })).toBeInTheDocument();
  });

  test("an urgent medical note shows an Urgent badge", async () => {
    const saved = report.medicalNotes;
    (report as { medicalNotes: unknown[] }).medicalNotes = [
      {
        id: 1,
        catId: 9,
        note: "Not eating",
        urgent: true,
        concernNotificationId: 4,
        cat: { id: 9, name: "Oreo" },
      },
    ];
    try {
      renderReport();
      const notes = within(
        (await screen.findByRole("heading", { name: "Medical notes" })).closest(
          "section",
        ) as HTMLElement,
      );
      expect(notes.getByText("Urgent")).toBeInTheDocument();
      expect(notes.getByText("Not eating")).toBeInTheDocument();
    } finally {
      (report as { medicalNotes: unknown[] }).medicalNotes = saved;
    }
  });

  test("a blank draft entry reads Not recorded", async () => {
    const saved = report.catEntries;
    report.catEntries = [
      {
        ...blankEntry,
        id: 4,
        entryType: "Individual",
        cat: { id: 4, name: "Carrie" },
        pee: null,
      } as never,
    ];
    try {
      renderReport();
      const table = await screen.findByRole("table", { name: "Litter box" });
      expect(within(table).getByText("Not recorded")).toBeInTheDocument();
    } finally {
      report.catEntries = saved;
    }
  });

  test("says when every reported kennel was occupied", async () => {
    const saved = report.kennelsStatus;
    report.kennelsStatus = saved.filter((k) => k.reportedState === "Occupied");
    try {
      renderReport();
      await screen.findByRole("heading", { name: "Kennel status" });
      expect(section("Kennel status")).toHaveTextContent("All kennels occupied.");
    } finally {
      report.kennelsStatus = saved;
    }
  });
});
