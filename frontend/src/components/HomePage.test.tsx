import { beforeEach, describe, expect, mock, test } from "bun:test";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQuery } from "../test/render";
import type { LocationRole } from "shared/constants/locationRole.ts";

const blankNotification = {
  title: null,
  message: null,
  cat: null,
  kennel: null,
  checklist: null,
  signTasks: [],
  kennelMoveRequests: [],
  doses: [],
  lastProbioticGivenAt: null,
  resolved: false,
  resolvedAt: null,
  resolvedBy: null,
  dismissed: false,
  dismissReason: null,
  dismissNote: null,
  createdBy: null,
  comment: null,
  commentedAt: null,
  commentedBy: null,
  createdAt: "2026-12-04T10:00:00.000Z",
};
const resetKennel = (id: number, number: number) => ({
  ...blankNotification,
  id,
  type: "KennelNeedsReset",
  kennel: { id: number, number },
});
// A plain announcement: nothing to do, so it never counts as needing action.
const announcement = {
  ...blankNotification,
  id: 90,
  type: "Manual",
  title: "Vet visit Tuesday",
  message: "Please leave Oreo's kennel unlocked.",
  resolved: true,
};

let myDraft: unknown = null;
let latestReport: unknown = null;
let openNotifications: unknown[] = [];
let kennels: unknown[] = [];
let reminders: { id: number; text: string }[] = [];
let role: LocationRole = "Volunteer";

const get = mock(async (url: string, config?: { params?: Record<string, string> }) => {
  if (url === "/api/shift-reports/my-draft") return { data: { shiftReport: myDraft } };
  if (url === "/api/shift-reports/latest") return { data: { shiftReport: latestReport } };
  if (url === "/api/kennels") return { data: { kennels } };
  if (url === "/api/reminders") return { data: { reminders } };
  if (url === "/api/notifications") {
    return {
      data: {
        notifications: config?.params?.activeOnly ? openNotifications : [announcement],
      },
    };
  }
  return { data: {} };
});
mock.module("../lib/api", () => ({ api: { get, post: mock(async () => ({ data: {} })) } }));
mock.module("../lib/auth-client", () => ({
  authClient: {
    useSession: () => ({
      data: { user: { id: "u-me", name: "Vera Lynn", role } },
      isPending: false,
    }),
    signOut: mock(async () => {}),
  },
}));

const { default: HomePage } = await import("./HomePage");

function card(title: string) {
  return within(screen.getByRole("heading", { name: title }).closest("[data-slot=card]")!);
}

describe("HomePage", () => {
  beforeEach(() => {
    myDraft = null;
    latestReport = null;
    openNotifications = [];
    kennels = [];
    reminders = [];
    role = "Volunteer";
    localStorage.clear();
  });

  test("greets by first name and offers a new report when there's no draft", async () => {
    renderWithQuery(<HomePage />, { role });
    expect(screen.getByRole("heading", { name: "Hi Vera" })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Start a shift report" })).toHaveAttribute(
      "href",
      "/shift-reports/new",
    );
  });

  test("offers to continue an open draft", async () => {
    myDraft = { id: 12, date: "2026-12-05T00:00:00.000Z", shiftType: "Morning" };
    renderWithQuery(<HomePage />, { role });
    expect(await screen.findByRole("link", { name: "Continue your draft" })).toHaveAttribute(
      "href",
      "/shift-reports/12/edit",
    );
  });

  test("shows the needs-action count and the first three", async () => {
    openNotifications = [1, 2, 3, 4].map((n) => resetKennel(n, n));
    renderWithQuery(<HomePage />, { role });
    await screen.findByRole("heading", { name: /Needs action/ });
    const needsAction = card("Needs action 4");
    expect(needsAction.getAllByRole("listitem")).toHaveLength(3);
    expect(needsAction.getByRole("link", { name: "See all →" })).toHaveAttribute(
      "href",
      "/notifications?kind=action",
    );
  });

  test("the Medical card lists open medical concerns, apart from Needs action", async () => {
    openNotifications = [
      resetKennel(1, 1),
      {
        ...blankNotification,
        id: 30,
        type: "MedicalConcern",
        message: "Limping on front left paw",
        cat: {
          id: 5,
          name: "Oreo",
          active: true,
          kennel: { id: 4, number: 4 },
          kennelMates: null,
          dewormerStatus: "NotNeeded",
          dewormerDueDate: null,
        },
      },
    ];
    renderWithQuery(<HomePage />, { role });
    await screen.findByRole("heading", { name: "Medical 1" });
    const medical = card("Medical 1");
    expect(medical.getByText("Oreo")).toBeInTheDocument();
    expect(medical.getByText("Limping on front left paw")).toBeInTheDocument();
    expect(medical.getByRole("link", { name: "See all →" })).toHaveAttribute(
      "href",
      "/notifications?kind=medical",
    );
    expect(
      medical.getByRole("button", { name: "Report urgent medical or behavior concern" }),
    ).toBeInTheDocument();
    expect(card("Needs action 1").queryByText("Oreo")).toBeNull();
  });

  test("the Medical card says when nothing is open", async () => {
    renderWithQuery(<HomePage />, { role });
    expect(await card("Medical").findByText("All clear")).toBeInTheDocument();
    expect(card("Medical").getByText("No medical concerns right now.")).toBeInTheDocument();
  });

  test("shows kennels to check apart from occupied ones", async () => {
    kennels = [
      { id: 1, number: 1, state: "Ready" },
      { id: 2, number: 2, state: "Occupied" },
      { id: 3, number: 3, state: "NeedsReset" },
    ];
    renderWithQuery(<HomePage />, { role });
    await screen.findByRole("heading", { name: "Kennels" });
    const toCheck = within(screen.getByRole("region", { name: "Unoccupied" }));
    expect(toCheck.getByRole("link", { name: "Kennel 1: Empty" })).toHaveAttribute(
      "href",
      "/kennels/1",
    );
    expect(toCheck.getByRole("link", { name: "Kennel 3: Needs reset" })).toBeInTheDocument();
    expect(toCheck.queryByRole("link", { name: /Kennel 2/ })).toBeNull();

    const occupied = within(screen.getByRole("region", { name: "Occupied" }));
    expect(occupied.getByRole("link", { name: "Kennel 2: Occupied" })).toBeInTheDocument();
    expect(occupied.queryByRole("link", { name: /Kennel 1/ })).toBeNull();
  });

  test("hands off the last shift's notes and shows recent announcements", async () => {
    latestReport = {
      id: 7,
      date: "2026-12-04T00:00:00.000Z",
      shiftType: "Evening",
      author: { id: "u-sam", name: "Sam" },
      medicalNotes: [{ id: 1, note: "Sneezing", cat: { id: 1, name: "Oreo" } }],
      suppliesNotes: "Low on litter",
      otherNotes: null,
    };
    renderWithQuery(<HomePage />, { role });
    await screen.findByRole("heading", { name: "Last shift" });
    const lastShift = card("Last shift");
    expect(lastShift.getByText(/by Sam/)).toBeInTheDocument();
    expect(lastShift.getByText("Sneezing")).toBeInTheDocument();
    expect(lastShift.getByText("Low on litter")).toBeInTheDocument();
    expect(lastShift.getByRole("link", { name: "Full report →" })).toHaveAttribute(
      "href",
      "/shift-reports/7",
    );

    await screen.findByRole("heading", { name: "Announcements" });
    expect(card("Announcements").getByText("Vet visit Tuesday")).toBeInTheDocument();
  });

  test("leaves out sections with nothing to show", async () => {
    renderWithQuery(<HomePage />, { role });
    await screen.findByRole("link", { name: "Start a shift report" });
    await waitFor(() => expect(get).toHaveBeenCalledWith("/api/shift-reports/latest"));
    expect(screen.queryByRole("heading", { name: "Kennels" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Last shift" })).toBeNull();
  });

  test("the Needs action card says when everyone is caught up", async () => {
    renderWithQuery(<HomePage />, { role });
    await screen.findByRole("heading", { name: "Needs action" });
    expect(card("Needs action").getByText("All caught up!")).toBeInTheDocument();
    expect(card("Needs action").queryByRole("link", { name: /See all/ })).toBeNull();
  });

  test("the overview starts open and stays closed after Got it", async () => {
    const user = userEvent.setup();
    const { unmount } = renderWithQuery(<HomePage />, { role });
    expect(screen.getByRole("link", { name: "Shift reports" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Got it" }));
    expect(screen.queryByRole("link", { name: "Shift reports" })).toBeNull();
    unmount();

    renderWithQuery(<HomePage />, { role });
    expect(screen.getByRole("heading", { name: "How this app works" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Shift reports" })).toBeNull();
  });

  describe("shift reminder", () => {
    const three = [
      { id: 1, text: "Take toys down from the kennel tops." },
      { id: 2, text: "Clean the sink and the pooper scoopers." },
      { id: 3, text: "Never let litter go down the sink drain." },
    ];

    const reminderCard = async () =>
      within(
        (await screen.findByRole("heading", { name: "Friendly Shift Reminder" })).closest(
          "[data-slot=card]",
        )! as HTMLElement,
      );

    test("starts with the first reminder and flips through them, wrapping both ways", async () => {
      reminders = three;
      const user = userEvent.setup();
      renderWithQuery(<HomePage />, { role });
      const card = await reminderCard();
      expect(card.getByText(three[0]!.text)).toBeInTheDocument();
      expect(card.getByText("1 of 3")).toBeInTheDocument();

      await user.click(card.getByRole("button", { name: "Next reminder" }));
      expect(card.getByText(three[1]!.text)).toBeInTheDocument();
      await user.click(card.getByRole("button", { name: "Next reminder" }));
      await user.click(card.getByRole("button", { name: "Next reminder" }));
      expect(card.getByText(three[0]!.text)).toBeInTheDocument();
      await user.click(card.getByRole("button", { name: "Previous reminder" }));
      expect(card.getByText(three[2]!.text)).toBeInTheDocument();
      expect(card.queryByRole("link", { name: "Manage →" })).toBeNull();
    });

    test("each visit shows the next reminder, wrapping after the last", async () => {
      reminders = three;
      for (const expected of [0, 1, 2, 0]) {
        const { unmount } = renderWithQuery(<HomePage />, { role });
        expect((await reminderCard()).getByText(three[expected]!.text)).toBeInTheDocument();
        unmount();
      }
    });

    test("the next visit continues after one reached with the arrows", async () => {
      reminders = three;
      const user = userEvent.setup();
      const { unmount } = renderWithQuery(<HomePage />, { role });
      await user.click((await reminderCard()).getByRole("button", { name: "Next reminder" }));
      unmount();

      renderWithQuery(<HomePage />, { role });
      expect((await reminderCard()).getByText(three[2]!.text)).toBeInTheDocument();
    });

    test("sits below the Medical card", async () => {
      reminders = three;
      renderWithQuery(<HomePage />, { role });
      const reminder = await screen.findByRole("heading", { name: "Friendly Shift Reminder" });
      const medical = screen.getByRole("heading", { name: "Medical" });
      expect(
        medical.compareDocumentPosition(reminder) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });

    test("Admins get a Manage link", async () => {
      reminders = three;
      role = "Admin";
      renderWithQuery(<HomePage />, { role });
      expect(await screen.findByRole("link", { name: "Manage →" })).toHaveAttribute(
        "href",
        "/reminders",
      );
    });

    test("a single reminder has no arrows", async () => {
      reminders = [three[0]!];
      renderWithQuery(<HomePage />, { role });
      await screen.findByText(three[0]!.text);
      expect(screen.queryByRole("button", { name: "Next reminder" })).toBeNull();
    });

    test("is left out when there are no reminders", async () => {
      renderWithQuery(<HomePage />, { role });
      await waitFor(() => expect(get).toHaveBeenCalledWith("/api/reminders"));
      expect(screen.queryByRole("heading", { name: "Friendly Shift Reminder" })).toBeNull();
    });
  });
});
