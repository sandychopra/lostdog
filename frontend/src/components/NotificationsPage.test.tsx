import { beforeEach, describe, expect, mock, test } from "bun:test";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import userEvent from "@testing-library/user-event";
import { renderWithQuery } from "../test/render";
import type { LocationRole } from "shared/constants/locationRole.ts";

const now = new Date().toISOString();

function cat(id: number, name: string, active = true) {
  return {
    id,
    name,
    status: "Available",
    pickupAt: null,
    pickedUpAt: null,
    dewormerStatus: "NotNeeded",
    dewormerDueDate: null,
    needsProbiotic: false,
    collarColor: null,
    active,
    kennel: active ? { id: id, number: id } : null,
  };
}

function notification(id: number, type: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    type,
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
    createdAt: now,
    ...overrides,
  };
}

const pepsi = cat(1, "Pepsi");
const biscuit = cat(2, "Biscuit");
const gone = cat(3, "Clementine", false);

const notifications = [
  notification(1, "NewArrival", { cat: pepsi }),
  notification(2, "ProbioticNeeded", { cat: biscuit }),
  notification(3, "KennelNeedsReset", { kennel: { id: 7, number: 7 } }),
  notification(4, "BackAvailable", {
    cat: biscuit,
    resolved: true,
    resolvedAt: now,
  }),
  notification(5, "Manual", {
    title: "Vet visit Friday",
    resolved: true,
    resolvedAt: now,
    dismissed: true,
  }),
  notification(6, "NewArrival", { cat: gone }),
  notification(7, "PickedUp", { cat: gone }),
];

let current = notifications;
let role: LocationRole = "Volunteer";
const get = mock(async () => ({ data: { notifications: current } }));
const patch = mock(async (_url: string) => ({ data: {} }));

mock.module("../lib/api", () => ({
  api: { get, patch, post: mock(async () => ({ data: {} })) },
}));
mock.module("../lib/auth-client", () => ({
  authClient: {
    useSession: () => ({
      data: { user: { id: "u1", name: "Vera", role } },
      isPending: false,
    }),
    signOut: mock(async () => {}),
  },
}));

const { default: NotificationsPage } = await import("./NotificationsPage");

// Volunteers land on Needs action; most tests want every card, so they render
// and switch to the All chip first (see "default chip" below for the landing).
function renderShowingAll() {
  renderWithQuery(<NotificationsPage />, { role });
  fireEvent.click(screen.getByRole("radio", { name: "All" }));
}

// The notification cards (each has an h2 headline: cat name, kennel or post title).
function cards(): HTMLElement[] {
  return screen.queryAllByRole("listitem").filter((item) => item.querySelector("h2"));
}

function headlines(): string[] {
  return cards().map((item) => item.querySelector("h2")!.textContent ?? "");
}

function typeLabels(): string[] {
  return cards().map((item) => item.querySelector("p > span")!.textContent ?? "");
}

async function renderPage() {
  renderShowingAll();
  await screen.findByRole("link", { name: "Pepsi" });
}

function cardWithType(type: string): HTMLElement {
  return cards().find((item) => item.querySelector("p > span")!.textContent === type)!;
}

describe("NotificationsPage filters", () => {
  beforeEach(() => {
    get.mockClear();
    current = notifications;
  });

  test("All shows done and no-action-needed cards too, but not a departed cat's other cards", async () => {
    await renderPage();
    expect(screen.queryByLabelText("Status")).toBeNull();
    expect(screen.getByRole("radio", { name: "All" }).getAttribute("data-state")).toBe("on");
    expect(headlines().sort()).toEqual([
      "Biscuit",
      "Biscuit",
      "Clementine",
      "Kennel 7",
      "Pepsi",
      "Vet visit Friday",
    ]);
    // Clementine left: only her Picked Up card stays.
    expect(typeLabels().filter((t) => t === "New Arrival")).toHaveLength(1);
    expect(typeLabels()).toContain("Picked Up");
  });

  test("a closed card with nothing to do still reads Informational, not Done", async () => {
    await renderPage();
    expect(within(cardWithType("Back Available")).getByText("Informational")).toBeTruthy();
  });

  test("Informational cards get no Add comment button", async () => {
    await renderPage();
    expect(
      within(cardWithType("Back Available")).queryByRole("button", { name: "Add comment" }),
    ).toBeNull();
    expect(
      within(cardWithType("New Arrival")).queryByRole("button", { name: "Add comment" }),
    ).toBeNull();
    expect(
      within(cardWithType("Kennel Needs Reset")).getByRole("button", { name: "Add comment" }),
    ).toBeTruthy();
  });

  test("an existing comment on an Informational card stays visible", async () => {
    current = [
      notification(1, "NewArrival", {
        cat: pepsi,
        comment: "Shy at first",
        commentedBy: { id: "u1", name: "Vera" },
      }),
    ];
    await renderPage();
    expect(screen.getByText(/Shy at first/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /comment/ })).toBeNull();
  });

  test("Volunteers never get a 'Cancel task' button: they just tick steps off", async () => {
    await renderPage();
    expect(screen.queryByRole("button", { name: "Cancel task" })).toBeNull();
  });

  test("an Admin gets 'Cancel task' on open tasks, not on informational cards", async () => {
    role = "Admin";
    try {
      await renderPage();
      const cardFor = (name: string) =>
        cards().find((item) => item.querySelector("h2")!.textContent === name)!;
      expect(within(cardFor("Pepsi")).queryByRole("button", { name: "Cancel task" })).toBeNull();
      // The probiotic card closes with its own Stop probiotic instead.
      const probiotic = cardWithType("Probiotic");
      expect(within(probiotic).getByRole("button", { name: "Stop probiotic" })).toBeTruthy();
      expect(within(probiotic).queryByRole("button", { name: "Cancel task" })).toBeNull();
    } finally {
      role = "Volunteer";
    }
  });

  test("Done chip: finished task cards and ones closed with Cancel task", async () => {
    const user = userEvent.setup();
    current = [
      ...notifications,
      notification(8, "KennelNeedsReset", {
        kennel: { id: 8, number: 8 },
        resolved: true,
        resolvedAt: now,
      }),
    ];
    await renderPage();

    await user.click(screen.getByRole("radio", { name: "Done" }));
    expect(headlines().sort()).toEqual(["Kennel 8", "Vet visit Friday"]);
  });

  test("Kind chips: Medical, Needs action, Informational", async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByRole("radio", { name: "Medical" }));
    expect(headlines()).toEqual(["Biscuit"]);
    expect(typeLabels()).toEqual(["Probiotic"]);

    await user.click(screen.getByRole("radio", { name: "Needs action" }));
    expect(headlines()).toEqual(["Kennel 7"]);

    await user.click(screen.getByRole("radio", { name: "Informational" }));
    // The dismissed post is Done, not Informational.
    expect(headlines().sort()).toEqual(["Biscuit", "Clementine", "Pepsi"]);
  });

  test("?kind=action (Home's See all) opens on Needs action across all dates", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/notifications?kind=action"]}>
          <NotificationsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await screen.findByRole("heading", { name: "Kennel 7" });
    expect(screen.getByRole("radio", { name: "Needs action" })).toBeChecked();
    expect(headlines()).toEqual(["Kennel 7"]);
    expect(screen.getByLabelText("From")).toHaveValue("");
  });

  test("a cat's name links to its cat page", async () => {
    await renderPage();
    expect(screen.getByRole("link", { name: "Pepsi" }).getAttribute("href")).toBe("/cats/1");
  });

  test("the filter icon next to a cat's name filters to that cat, and × clears it", async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByRole("button", { name: "Show only Pepsi" }));
    await waitFor(() => expect(headlines()).toEqual(["Pepsi"]));
    expect((screen.getByLabelText("Cat") as HTMLSelectElement).value).toBe("1");

    await user.click(screen.getByRole("button", { name: "Clear cat filter Pepsi" }));
    await waitFor(() => expect(headlines().length).toBeGreaterThan(1));
  });

  test("the Cat dropdown lists cats in view", async () => {
    const user = userEvent.setup();
    await renderPage();
    const options = within(screen.getByLabelText("Cat"))
      .getAllByRole("option")
      .map((o) => o.textContent);
    expect(options).toEqual(["All cats", "Biscuit", "Clementine", "Pepsi"]);

    await user.selectOptions(screen.getByLabelText("Cat"), "2");
    expect(headlines()).toEqual(["Biscuit", "Biscuit"]);
  });
});

describe("NotificationsPage card header", () => {
  test("puts the posted date and author on the type line, without seconds", async () => {
    current = [
      notification(40, "Manual", {
        title: "Vet visit Friday",
        message: "Bring carriers",
        createdAt: now,
        createdBy: { id: "a", name: "Ana" },
      }),
    ];
    role = "Admin";
    try {
      renderWithQuery(<NotificationsPage />, { role });
      await screen.findByText("Vet visit Friday");
      const typeLine = cards()[0]!.querySelector("p")!;
      expect(typeLine.textContent).toContain("Announcement");
      expect(typeLine.textContent).toContain("by Ana");
      expect(typeLine.textContent).not.toMatch(/:\d\d:\d\d/);
      expect(screen.queryByText(/^Posted/)).toBeNull();
    } finally {
      role = "Volunteer";
    }
  });
});

describe("NotificationsPage header buttons", () => {
  test("Report concern is short on screen but keeps its full name", async () => {
    current = notifications;
    role = "Admin";
    try {
      await renderPage();
      const report = screen.getByRole("button", {
        name: "Report urgent medical or behavior concern",
      });
      expect(report.textContent).toBe("Report concern");
      expect(report.className).toContain("text-primary");
      expect(report.getAttribute("title")).toBe("Report urgent medical or behavior concern");
    } finally {
      role = "Volunteer";
    }
  });

  test("an Admin starts an announcement or a kennel move from the New menu", async () => {
    current = notifications;
    role = "Admin";
    try {
      const user = userEvent.setup();
      await renderPage();
      await user.click(screen.getByRole("button", { name: "New" }));
      expect(screen.getByRole("menuitem", { name: "Announcement" })).toBeTruthy();
      expect(screen.getByRole("menuitem", { name: "Task" })).toBeTruthy();
      await user.click(screen.getByRole("menuitem", { name: "Kennel move" }));
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText("Request Kennel Move")).toBeTruthy();
      expect(within(dialog).getByLabelText("Move out of")).toBeTruthy();
    } finally {
      role = "Volunteer";
    }
  });

  test("a Volunteer has no New menu", async () => {
    current = notifications;
    await renderPage();
    expect(screen.queryByRole("button", { name: "New" })).toBeNull();
  });
});

describe("NotificationsPage default chip", () => {
  beforeEach(() => {
    current = notifications;
  });

  test("a Volunteer lands on Needs action", async () => {
    renderWithQuery(<NotificationsPage />, { role });
    await screen.findByText("Kennel 7");
    expect(screen.getByRole("radio", { name: "Needs action" }).getAttribute("data-state")).toBe(
      "on",
    );
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
  });

  test("an Admin lands on All", async () => {
    role = "Admin";
    try {
      renderWithQuery(<NotificationsPage />, { role });
      await screen.findByRole("link", { name: "Pepsi" });
      expect(screen.getByRole("radio", { name: "All" }).getAttribute("data-state")).toBe("on");
    } finally {
      role = "Volunteer";
    }
  });

  test("with nothing to do, a Volunteer is offered all notifications", async () => {
    const user = userEvent.setup();
    current = [notification(1, "NewArrival", { cat: pepsi })];
    renderWithQuery(<NotificationsPage />, { role });
    expect(await screen.findByText("No open tasks right now.")).toBeTruthy();
    expect(screen.getByText("All caught up!")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Show all notifications" }));
    expect(await screen.findByRole("link", { name: "Pepsi" })).toBeTruthy();
  });
});

describe("NotificationsPage finished cards", () => {
  test("say Done, and offer a comment button only to edit an existing comment", async () => {
    current = [
      notification(30, "KennelNeedsReset", {
        kennel: { id: 7, number: 7 },
        resolved: true,
        resolvedAt: now,
        resolvedBy: { id: "u1", name: "Vera" },
      }),
      notification(31, "KennelNeedsReset", {
        kennel: { id: 8, number: 8 },
        resolved: true,
        resolvedAt: now,
        comment: "Used the new spray",
      }),
    ];
    renderShowingAll();
    await screen.findByText("Kennel 7");
    const plain = cards().find((c) => c.textContent?.includes("Kennel 7"))!;
    const commented = cards().find((c) => c.textContent?.includes("Kennel 8"))!;
    expect(within(plain).getByText("Done")).toBeTruthy();
    // Who did it shows once, on the task row, not again in a footer.
    expect(within(plain).getByText(/— Vera,/)).toBeTruthy();
    expect(within(plain).queryByText(/^Done .* by Vera/)).toBeNull();
    expect(within(plain).queryByRole("button", { name: /comment/ })).toBeNull();
    expect(within(commented).getByRole("button", { name: "Edit comment" })).toBeTruthy();
  });

  test("an announcement marked done still says who closed it", async () => {
    current = [
      notification(32, "Manual", {
        title: "Vet visit Friday",
        resolved: true,
        resolvedAt: now,
        resolvedBy: { id: "u1", name: "Vera" },
      }),
    ];
    renderShowingAll();
    await screen.findByText("Vet visit Friday");
    expect(within(cards()[0]!).getByText(/^Done .* by Vera/)).toBeTruthy();
  });
});

describe("NotificationsPage who posted a card", () => {
  test("says by whom, or Automatic for the app's own reminders", async () => {
    current = [
      notification(40, "Adopted", { cat: pepsi, createdBy: { id: "u2", name: "Sandy" } }),
      notification(41, "KennelNeedsReset", { kennel: { id: 9, number: 9 } }),
    ];
    renderShowingAll();
    await screen.findByText("Kennel 9");
    const adopted = cards().find((c) => c.textContent?.includes("Pepsi"))!;
    const reset = cards().find((c) => c.textContent?.includes("Kennel 9"))!;
    expect(within(adopted).getByText(/by Sandy$/)).toBeTruthy();
    expect(within(reset).getByText(/, Automatic$/)).toBeTruthy();
  });
});

describe("NotificationsPage phone filters", () => {
  beforeEach(() => {
    current = notifications;
  });

  test("the Filters button opens the panel and counts filters hidden behind it", async () => {
    const user = userEvent.setup();
    await renderPage();
    const button = screen.getByRole("button", { name: "Filters" });
    expect(button.getAttribute("aria-expanded")).toBe("false");

    await user.click(button);
    expect(screen.getByRole("button", { name: "Hide filters" }).getAttribute("aria-expanded")).toBe(
      "true",
    );

    await user.selectOptions(screen.getByLabelText("Cat"), "2");
    await user.click(screen.getByRole("button", { name: "Hide filters" }));
    expect(screen.getByRole("button", { name: "Filters (1)" })).toBeTruthy();
  });
});

describe("NotificationsPage date range", () => {
  const longAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

  beforeEach(() => {
    get.mockClear();
    current = [
      notification(1, "NewArrival", { cat: pepsi }),
      notification(20, "KennelNeedsReset", { kennel: { id: 9, number: 9 }, createdAt: longAgo }),
      notification(21, "NewArrival", {
        cat: biscuit,
        createdAt: longAgo,
        resolved: true,
        resolvedAt: longAgo,
      }),
    ];
  });

  test("asks the server for open cards from outside the dates too", async () => {
    await renderPage();
    const calls = get.mock.calls as unknown as [string, { params?: object }?][];
    const call = calls.find(([url]) => url === "/api/notifications");
    expect(call?.[1]?.params).toMatchObject({ includeOpen: true });
  });

  test("an open task posted before the dates still shows; an old finished card doesn't", async () => {
    await renderPage();
    expect(headlines().sort()).toEqual(["Kennel 9", "Pepsi"]);
  });
});

describe("NotificationsPage adoption notices", () => {
  // Mocha went Pending Adoption → Adopted with a pickup scheduled; both sign
  // tasks are done, so only the pickup is left to do. Posting the pending sign
  // closed the Pending Adoption card.
  const mocha = {
    ...cat(4, "Mocha"),
    status: "Adopted",
    // Far enough ahead that the pickup is never overdue in these tests.
    pickupAt: "2099-11-29T20:00:00.000Z",
  };
  const doneSign = (id: number, action: string) => ({
    id,
    action,
    state: "Done",
    kennel: { id: 4, number: 4 },
    completedBy: { name: "Vera" },
    completedAt: now,
  });
  const adoptionNotifications = [
    notification(10, "PendingAdoption", {
      cat: mocha,
      signTasks: [doneSign(1, "PostPending")],
      resolved: true,
      resolvedAt: now,
    }),
    notification(11, "Adopted", { cat: mocha, signTasks: [doneSign(2, "PostAdopted")] }),
  ];

  beforeEach(() => {
    get.mockClear();
    current = adoptionNotifications;
  });

  async function renderAdoptionPage() {
    renderShowingAll();
    await screen.findAllByRole("link", { name: "Mocha" });
  }

  function cardOf(type: string): HTMLElement {
    return cards().find((item) => item.querySelector("p > span")!.textContent === type)!;
  }

  test("'Cancel task' shows only while a task is still open", async () => {
    role = "Admin";
    try {
      await renderAdoptionPage();
      expect(within(cardOf("Adopted")).getByRole("button", { name: "Cancel task" })).toBeTruthy();
      expect(
        within(cardOf("Pending Adoption")).queryByRole("button", { name: "Cancel task" }),
      ).toBeNull();
    } finally {
      role = "Volunteer";
    }
  });

  test("Confirm pickup appears only on the Adopted notice", async () => {
    await renderAdoptionPage();
    expect(within(cardOf("Adopted")).getByText(/Confirm pickup/)).toBeTruthy();
    expect(within(cardOf("Pending Adoption")).queryByText(/Confirm pickup/)).toBeNull();
  });

  test("an Admin cancels a task with just an optional note", async () => {
    role = "Admin";
    try {
      const user = userEvent.setup();
      patch.mockClear();
      await renderAdoptionPage();

      await user.click(within(cardOf("Adopted")).getByRole("button", { name: "Cancel task" }));
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText("Cancel this task for Mocha?")).toBeTruthy();
      expect(within(dialog).getByText("If it was done, tick its box instead.")).toBeTruthy();
      expect(within(dialog).queryAllByRole("radio")).toHaveLength(0);

      await user.type(within(dialog).getByLabelText("Note (optional)"), "Adoption fell through");
      await user.click(within(dialog).getByRole("button", { name: "Cancel task" }));

      expect(patch).toHaveBeenCalledWith("/api/notifications/11/dismiss", {
        note: "Adoption fell through",
      });
    } finally {
      role = "Volunteer";
    }
  });

  test("a closed card shows its reason in the badge and the closed-by line", async () => {
    current = [
      notification(11, "Adopted", {
        cat: mocha,
        resolved: true,
        resolvedAt: now,
        resolvedBy: { id: "u1", name: "Vera" },
        dismissed: true,
        dismissReason: "Missed",
        dismissNote: "Cat left before the sign went up",
      }),
    ];
    await renderAdoptionPage();
    const card = cardOf("Adopted");
    expect(within(card).getByText("Missed")).toBeTruthy();
    expect(within(card).getByText(/Cancelled — missed, by Vera/)).toBeTruthy();
    expect(within(card).getByText(/Cat left before the sign went up/)).toBeTruthy();
  });

  test("a card closed before reasons existed just says Cancelled", async () => {
    current = [
      notification(11, "Adopted", {
        cat: mocha,
        resolved: true,
        resolvedAt: now,
        resolvedBy: { id: "u1", name: "Vera" },
        dismissed: true,
      }),
    ];
    await renderAdoptionPage();
    const card = cardOf("Adopted");
    expect(within(card).getByText("Cancelled")).toBeTruthy();
    expect(within(card).getByText(/^Cancelled by Vera/)).toBeTruthy();
  });

  test("ticking Confirm pickup asks first and only confirms on 'Yes, picked up'", async () => {
    const user = userEvent.setup();
    patch.mockClear();
    await renderAdoptionPage();
    const adopted = cardOf("Adopted");
    const box = within(adopted).getAllByRole("checkbox").at(-1)!;

    await user.click(box);
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Confirm pickup for Mocha?")).toBeTruthy();
    expect(patch).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(patch).not.toHaveBeenCalled();

    await user.click(box);
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Yes, picked up",
      }),
    );
    expect(patch).toHaveBeenCalledWith("/api/cats/4/confirm-pickup");
  });

  describe("Undo pickup", () => {
    const pickedUp = (pickedUpById: string, kennel: unknown = { id: 4, number: 4 }) => [
      notification(12, "PickedUp", {
        cat: {
          ...mocha,
          status: "PickedUp",
          active: false,
          kennel: null,
          pickedUpById,
          pickedUpAt: now,
        },
        kennel,
        resolved: true,
        resolvedAt: now,
      }),
    ];

    async function renderPickedUp() {
      renderShowingAll();
      await screen.findAllByRole("link", { name: "Mocha" });
    }

    test("whoever confirmed the pickup can undo it, after confirming", async () => {
      const user = userEvent.setup();
      patch.mockClear();
      current = pickedUp("u1");
      await renderPickedUp();

      await user.click(within(cardOf("Picked Up")).getByRole("button", { name: "Undo pickup" }));
      const dialog = await screen.findByRole("alertdialog");
      expect(within(dialog).getByText(/back to Adopted in kennel 4/)).toBeTruthy();
      await user.click(within(dialog).getByRole("button", { name: "Undo pickup" }));
      expect(patch).toHaveBeenCalledWith("/api/cats/4/undo-pickup");
    });

    test("another Volunteer doesn't see it", async () => {
      current = pickedUp("someone-else");
      await renderPickedUp();
      expect(screen.queryByRole("button", { name: "Undo pickup" })).toBeNull();
    });

    test("an Admin sees it for anyone's pickup", async () => {
      role = "Admin";
      try {
        current = pickedUp("someone-else");
        await renderPickedUp();
        expect(screen.getByRole("button", { name: "Undo pickup" })).toBeTruthy();
      } finally {
        role = "Volunteer";
      }
    });

    test("a pickup recorded without its kennel can't be undone here", async () => {
      current = pickedUp("u1", null);
      await renderPickedUp();
      expect(screen.queryByRole("button", { name: "Undo pickup" })).toBeNull();
    });
  });

  test("a pickup whose time has passed reads Overdue", async () => {
    current = [
      notification(11, "Adopted", {
        cat: { ...mocha, pickupAt: "2026-01-01T17:00:00.000Z" },
        signTasks: [doneSign(2, "PostAdopted")],
      }),
    ];
    await renderAdoptionPage();
    const adopted = cardOf("Adopted");
    expect(within(adopted).getByText("Overdue")).toBeTruthy();
    expect(within(adopted).getByText(/Confirm pickup .*\(time has passed\)/)).toBeTruthy();
  });

  test("an upcoming pickup isn't overdue", async () => {
    await renderAdoptionPage();
    const adopted = cardOf("Adopted");
    expect(within(adopted).queryByText("Overdue")).toBeNull();
    expect(within(adopted).queryByText(/time has passed/)).toBeNull();
  });

  test("an Adopted cat with no pickup date shows 'Pickup not scheduled yet' and still needs action", async () => {
    current = [
      notification(11, "Adopted", {
        cat: { ...mocha, pickupAt: null },
        signTasks: [doneSign(2, "PostAdopted")],
      }),
    ];
    await renderAdoptionPage();
    const adopted = cardOf("Adopted");
    expect(within(adopted).getByText("Pickup not scheduled yet")).toBeTruthy();
    expect(within(adopted).queryByText(/Confirm pickup/)).toBeNull();
    expect(within(adopted).getByText("Needs action")).toBeTruthy();
  });

  test("only the card with an open task is highlighted and listed under Needs action", async () => {
    const user = userEvent.setup();
    await renderAdoptionPage();
    const adopted = cardOf("Adopted");
    expect(within(adopted).getByText("Needs action")).toBeTruthy();
    expect(adopted.querySelector('[data-slot="card"]')!.className).toContain("bg-gold-wash");
    const pending = cardOf("Pending Adoption");
    expect(within(pending).queryByText("Needs action")).toBeNull();
    expect(pending.querySelector('[data-slot="card"]')!.className).not.toContain("bg-gold-wash");

    await user.click(screen.getByRole("radio", { name: "Needs action" }));
    expect(typeLabels()).toEqual(["Adopted"]);
  });
});

describe("NotificationsPage checklist undo", () => {
  const step = (id: number, order: number, completed: boolean, actionType = "FreeText") => ({
    id,
    order,
    actionType,
    description: `Step ${order + 1}`,
    kennel: actionType === "FreeText" ? null : { id: 5, number: 5 },
    cat: actionType === "MoveCat" ? { id: 1, name: "Pepsi" } : null,
    kennelMates: null,
    completed,
    completedBy: completed ? { name: "Vera" } : null,
    completedAt: completed ? now : null,
  });

  beforeEach(() => {
    patch.mockClear();
  });

  function checkboxes(): HTMLElement[] {
    return screen.getAllByRole("checkbox");
  }

  test("an Admin closes an announcement with open steps only with Cancel task", async () => {
    role = "Admin";
    try {
      current = [
        notification(20, "Manual", {
          title: "Prep",
          checklist: { id: 1, actions: [step(1, 0, true), step(2, 1, false)] },
        }),
      ];
      renderShowingAll();
      await screen.findByText("Prep");
      expect(screen.getByRole("button", { name: "Cancel task" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Mark done" })).toBeNull();
      // A post with steps is labelled a Task, not an Announcement.
      expect(cardWithType("Task")).toBeTruthy();
    } finally {
      role = "Volunteer";
    }
  });

  test("a message-only announcement is closed with Mark done", async () => {
    role = "Admin";
    try {
      current = [notification(21, "Manual", { title: "Vet visit Friday", message: "Carriers" })];
      renderShowingAll();
      await screen.findByText("Vet visit Friday");
      expect(screen.getByRole("button", { name: "Mark done" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Cancel task" })).toBeNull();
    } finally {
      role = "Volunteer";
    }
  });

  test("only the most recently done step can be unticked, which undoes it", async () => {
    const user = userEvent.setup();
    current = [
      notification(20, "Manual", {
        title: "Prep",
        checklist: { id: 1, actions: [step(1, 0, true), step(2, 1, true), step(3, 2, false)] },
      }),
    ];
    renderShowingAll();
    await screen.findByText("Prep");

    const [first, second, third] = checkboxes();
    expect(first!.hasAttribute("disabled")).toBe(true);
    expect(second!.hasAttribute("disabled")).toBe(false);
    expect(third!.hasAttribute("disabled")).toBe(false);

    await user.click(second!);
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith("/api/kennel-prep-checklists/actions/2/uncomplete"),
    );
  });

  test("a done move step can be unticked, which moves the cat back", async () => {
    const user = userEvent.setup();
    current = [
      notification(21, "Manual", {
        title: "Prep",
        checklist: { id: 2, actions: [step(4, 0, true, "MoveCat"), step(5, 1, false)] },
      }),
    ];
    renderShowingAll();
    await screen.findByText("Prep");

    expect(checkboxes()[0]!.hasAttribute("disabled")).toBe(false);
    await user.click(checkboxes()[0]!);
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith("/api/kennel-prep-checklists/actions/4/uncomplete"),
    );
  });

  test("a done move request can be unticked too", async () => {
    const user = userEvent.setup();
    current = [
      notification(22, "KennelMoveRequested", {
        cat: pepsi,
        resolved: true,
        resolvedAt: now,
        kennelMoveRequests: [
          {
            id: 9,
            cat: { id: 1, name: "Pepsi" },
            kennelMates: null,
            fromKennel: { id: 2, number: 2 },
            toKennel: { id: 6, number: 6 },
            state: "Done",
            completedBy: { name: "Vera" },
            completedAt: now,
          },
        ],
      }),
    ];
    renderShowingAll();
    await screen.findByText(/Move Pepsi — kennel 2 → kennel 6/);

    const box = checkboxes()[0]!;
    expect(box.hasAttribute("disabled")).toBe(false);
    await user.click(box);
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith("/api/kennel-move-requests/9/uncomplete"),
    );
  });
});

describe("NotificationsPage kennel mates", () => {
  beforeEach(() => get.mockClear());

  test("a card about a cat with kennel mates names them and shows the shared kennel", async () => {
    current = [
      notification(1, "PendingAdoption", {
        cat: {
          ...cat(1, "Pepsi"),
          kennel: null,
          kennelMates: {
            id: 9,
            bonded: true,
            kennel: { id: 6, number: 6 },
            cats: [
              { id: 1, name: "Pepsi" },
              { id: 2, name: "Sprite" },
            ],
          },
        },
      }),
    ];
    await renderPage();
    const card = cards()[0]!;
    expect(within(card).getByText("Kennel mates: Sprite")).toBeInTheDocument();
    expect(within(card).getByText("Bonded pair")).toBeInTheDocument();
    expect(within(card).getByText("6")).toBeInTheDocument();
  });
});

describe("NotificationsPage pagination", () => {
  const many = Array.from({ length: 12 }, (_, i) =>
    notification(100 + i, "NewArrival", { cat: cat(100 + i, `Cat ${i + 1}`) }),
  );

  beforeEach(() => {
    localStorage.clear();
    current = many;
  });

  test("shows 10 per page, pages with Next, and goes back to page 1 on a filter change", async () => {
    const user = userEvent.setup();
    renderShowingAll();
    expect(await screen.findByText("Page 1 of 2")).toBeTruthy();
    expect(cards()).toHaveLength(10);

    await user.click(screen.getByRole("button", { name: /Next/ }));
    expect(screen.getByText("Page 2 of 2")).toBeTruthy();
    expect(cards()).toHaveLength(2);

    await user.click(screen.getByRole("radio", { name: "Informational" }));
    expect(screen.getByText("Page 1 of 2")).toBeTruthy();
  });

  test("a bigger page size shows everything on one page and is remembered", async () => {
    const user = userEvent.setup();
    renderShowingAll();
    await screen.findByText("Page 1 of 2");
    await user.selectOptions(screen.getByLabelText("Notifications per page"), "25");
    expect(cards()).toHaveLength(12);
    expect(screen.queryByText(/Page \d of/)).toBeNull();
    expect(localStorage.getItem("notifications.pageSize")).toBe("25");
  });
});

describe("medical concerns", () => {
  const concern = notification(20, "MedicalConcern", {
    cat: pepsi,
    message: "Limping on front left paw",
    createdBy: { id: "u2", name: "Sam" },
  });

  beforeEach(() => {
    patch.mockClear();
    current = [concern];
  });

  test("a volunteer sees it under Medical but can't close it", async () => {
    role = "Volunteer";
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByRole("radio", { name: "Medical" }));
    expect(headlines()).toEqual(["Pepsi"]);
    expect(typeLabels()).toEqual(["Urgent medical or behavior concern"]);
    expect(screen.getByText("Limping on front left paw")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel task" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Mark handled" })).toBeNull();
  });

  test("an Admin marks it handled with a note", async () => {
    role = "Admin";
    const user = userEvent.setup();
    await renderPage();
    // Marking it handled is the one way to close it: no Cancel task as well.
    expect(screen.queryByRole("button", { name: "Cancel task" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Mark handled" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByLabelText("What was done (optional)"), "Vet checked, sprain");
    await user.click(dialog.getByRole("button", { name: "Mark handled" }));

    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith("/api/notifications/20/resolve", {
        note: "Vet checked, sprain",
      }),
    );
    role = "Volunteer";
  });

  test("once handled, only an Admin can edit its note", async () => {
    current = [
      notification(20, "MedicalConcern", {
        cat: pepsi,
        resolved: true,
        comment: "Vet checked, sprain",
        commentedBy: { id: "a", name: "Ana" },
      }),
    ];
    role = "Volunteer";
    await renderPage();
    expect(await screen.findByText("Vet checked, sprain")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit comment" })).toBeNull();
    cleanup();

    role = "Admin";
    await renderPage();
    expect(await screen.findByRole("button", { name: "Edit comment" })).toBeInTheDocument();
    role = "Volunteer";
  });
});

describe("NotificationsPage Upcoming dewormer reminders", () => {
  const nextWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const reminder = () =>
    notification(60, "DewormerDue", {
      cat: {
        ...cat(6, "Nehi"),
        dewormerStatus: "Due",
        dewormerDueDate: `${nextWeek}T00:00:00.000Z`,
      },
    });

  test("an Admin finds a reminder not due yet under Upcoming, and nowhere else", async () => {
    role = "Admin";
    current = [reminder(), notification(61, "NewArrival", { cat: pepsi })];
    try {
      renderWithQuery(<NotificationsPage />, { role });
      await screen.findByRole("link", { name: "Pepsi" });
      expect(screen.queryByRole("link", { name: "Nehi" })).toBeNull();

      fireEvent.click(screen.getByRole("radio", { name: /Upcoming/ }));
      expect(await screen.findByRole("link", { name: "Nehi" })).toBeTruthy();
      expect(screen.queryByRole("link", { name: "Pepsi" })).toBeNull();
    } finally {
      role = "Volunteer";
    }
  });

  test("an upcoming reminder isn't gold, says Upcoming, and an Admin can still cancel it", async () => {
    role = "Admin";
    current = [reminder()];
    try {
      renderWithQuery(<NotificationsPage />, { role });
      fireEvent.click(await screen.findByRole("radio", { name: /Upcoming/ }));
      await screen.findByRole("link", { name: "Nehi" });
      const card = cards()[0]!;
      expect(within(card).getByText("Upcoming")).toBeTruthy();
      expect(within(card).queryByText("Needs action")).toBeNull();
      // Gold means "needs attention now"; nothing is due yet.
      expect(card.querySelector(".border-l-gold")).toBeNull();
      expect(within(card).getByRole("button", { name: "Cancel task" })).toBeTruthy();
    } finally {
      role = "Volunteer";
    }
  });

  test("Volunteers don't get the Upcoming chip", async () => {
    current = [reminder()];
    renderShowingAll();
    await screen.findByRole("radio", { name: "Done" });
    expect(screen.queryByRole("radio", { name: /Upcoming/ })).toBeNull();
  });
});

describe("NotificationsPage stopping a probiotic", () => {
  const probiotic = () => notification(70, "ProbioticNeeded", { cat: biscuit });

  test("an Admin can stop it from the card, after confirming", async () => {
    role = "Admin";
    current = [probiotic()];
    patch.mockClear();
    try {
      renderShowingAll();
      fireEvent.click(await screen.findByRole("button", { name: "Stop probiotic" }));
      const dialog = await screen.findByRole("alertdialog");
      fireEvent.click(within(dialog).getByRole("button", { name: "Stop probiotic" }));
      await waitFor(() =>
        expect(patch).toHaveBeenCalledWith("/api/cats/2/probiotic", { needsProbiotic: false }),
      );
    } finally {
      role = "Volunteer";
    }
  });

  test("a stopped probiotic keeps only its dose history", async () => {
    current = [
      notification(71, "ProbioticNeeded", {
        cat: biscuit,
        resolved: true,
        resolvedAt: now,
        resolvedBy: { id: "u1", name: "Vera" },
        doses: [{ loggedAt: now, loggedBy: "Vera" }],
        lastProbioticGivenAt: now,
      }),
    ];
    renderShowingAll();
    await screen.findByText("1 dose logged");
    expect(screen.queryByRole("button", { name: "Log dose" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Stop probiotic" })).toBeNull();
  });

  test("'more than 24 hours ago' only follows a logged dose", async () => {
    const twoDaysAgo = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    current = [
      probiotic(),
      notification(72, "ProbioticNeeded", { cat: pepsi, lastProbioticGivenAt: twoDaysAgo }),
    ];
    renderShowingAll();
    expect(await screen.findByText("No dose logged yet")).toBeTruthy();
    expect(screen.getByText(/^Last dose .* \(more than 24 hours ago\)$/)).toBeTruthy();
  });

  test("a Volunteer only logs doses", async () => {
    current = [probiotic()];
    renderShowingAll();
    await screen.findByRole("button", { name: "Log dose" });
    expect(screen.queryByRole("button", { name: "Stop probiotic" })).toBeNull();
  });
});

describe("NotificationsPage History links", () => {
  test("a card about a cat links to its history; an announcement doesn't", async () => {
    current = [
      notification(80, "NewArrival", { cat: pepsi }),
      notification(81, "Manual", { title: "Vet visit Friday" }),
    ];
    renderShowingAll();

    expect(await screen.findByRole("link", { name: "History for Pepsi" })).toHaveAttribute(
      "href",
      `/cats/${pepsi.id}`,
    );
    expect(screen.getAllByRole("link", { name: /^History for / })).toHaveLength(1);
  });
});
