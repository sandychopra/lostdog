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
  test("splits cat entries into Litter Box and Food sections, and lists entry photos", async () => {
    renderReport();

    await screen.findByRole("heading", { name: "Litter Box" });
    // Kennel status lists only Empty and Needs reset kennels.
    const kennels = section("Kennel Status");
    expect(within(kennels).getByLabelText("Kennel 1: Empty")).toBeInTheDocument();
    expect(within(kennels).getByLabelText("Kennel 3: Needs reset")).toBeInTheDocument();
    expect(kennels).not.toHaveTextContent("Occupied");

    const litterBox = within(section("Litter Box"));
    expect(litterBox.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Oreo: Fecal 5, 7 · Pee: Yes",
      "Obsidian & Dovey: Fecal 5 · Pee: NoBonded pair",
      "Carrie: Pee: No",
    ]);

    // Carrie had no food data and Dovey no wet food, so neither gets a food line.
    const food = within(section("Food"));
    expect(food.getByText("Oreo").parentElement).toHaveTextContent("Oreo: Dry All · Wet Some");
    expect(food.getByText("Obsidian")).toBeInTheDocument();
    expect(food.queryByText("Carrie")).toBeNull();
    expect(food.queryByText("Dovey")).toBeNull();

    // An untagged entry photo is captioned with its cat.
    expect(within(section("Photos")).getByText("Oreo")).toBeInTheDocument();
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
        (await screen.findByRole("heading", { name: "Medical Notes" })).closest(
          "section",
        ) as HTMLElement,
      );
      expect(notes.getByText("Urgent")).toBeInTheDocument();
      expect(notes.getByText("Not eating")).toBeInTheDocument();
    } finally {
      (report as { medicalNotes: unknown[] }).medicalNotes = saved;
    }
  });

  test("says when every reported kennel was occupied", async () => {
    const saved = report.kennelsStatus;
    report.kennelsStatus = saved.filter((k) => k.reportedState === "Occupied");
    try {
      renderReport();
      await screen.findByRole("heading", { name: "Kennel Status" });
      expect(section("Kennel Status")).toHaveTextContent("All kennels occupied.");
    } finally {
      report.kennelsStatus = saved;
    }
  });
});
