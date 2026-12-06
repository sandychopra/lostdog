import { beforeEach, describe, expect, mock, test } from "bun:test";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import userEvent from "@testing-library/user-event";
import { renderWithQuery } from "../test/render";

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
let role = "Volunteer";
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

// The notification cards (each has an h2 headline: cat name, kennel or post title).
function cards(): HTMLElement[] {
  return screen.queryAllByRole("listitem").filter((item) => item.querySelector("h2"));
}

function headlines(): string[] {
  return cards().map((item) => item.querySelector("h2")!.textContent ?? "");
}

function typeLabels(): string[] {
  return cards().map((item) => item.querySelector("p")!.textContent ?? "");
}

async function renderPage() {
  renderWithQuery(<NotificationsPage />);
  await screen.findByRole("link", { name: "Pepsi" });
}

function cardWithType(type: string): HTMLElement {
  return cards().find((item) => item.querySelector("p")!.textContent === type)!;
}

describe("NotificationsPage filters", () => {
  beforeEach(() => {
    get.mockClear();
    current = notifications;
  });

  test("All (default) shows done and no-action-needed cards too, but not a departed cat's other cards", async () => {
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

  test("a closed card with nothing to do still reads Informational, not Resolved", async () => {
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

  test("Informational cards get no 'No action needed' button", async () => {
    await renderPage();
    const cardFor = (name: string) =>
      cards().find((item) => item.querySelector("h2")!.textContent === name)!;
    expect(within(cardFor("Pepsi")).queryByRole("button", { name: "No action needed" })).toBeNull();
    expect(
      within(cardWithType("Probiotic")).getByRole("button", { name: "No action needed" }),
    ).toBeTruthy();
  });

  test("Done chip: finished task cards and ones marked No action needed", async () => {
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

describe("NotificationsPage adoption notices", () => {
  // Mocha went Pending Adoption → Adopted with a pickup scheduled; both sign
  // tasks are done, so only the pickup is left to do. Posting the pending sign
  // closed the Pending Adoption card.
  const mocha = {
    ...cat(4, "Mocha"),
    status: "Adopted",
    pickupAt: "2026-11-29T20:00:00.000Z",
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
    renderWithQuery(<NotificationsPage />);
    await screen.findAllByRole("link", { name: "Mocha" });
  }

  function cardOf(type: string): HTMLElement {
    return cards().find((item) => item.querySelector("p")!.textContent === type)!;
  }

  test("'No action needed' shows only while a task is still open", async () => {
    await renderAdoptionPage();
    expect(
      within(cardOf("Adopted")).getByRole("button", { name: "No action needed" }),
    ).toBeTruthy();
    expect(
      within(cardOf("Pending Adoption")).queryByRole("button", { name: "No action needed" }),
    ).toBeNull();
  });

  test("Confirm pickup appears only on the Adopted notice", async () => {
    await renderAdoptionPage();
    expect(within(cardOf("Adopted")).getByText(/Confirm pickup/)).toBeTruthy();
    expect(within(cardOf("Pending Adoption")).queryByText(/Confirm pickup/)).toBeNull();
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
    group: null,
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

  test("only the most recently done step can be unticked, which undoes it", async () => {
    const user = userEvent.setup();
    current = [
      notification(20, "Manual", {
        title: "Prep",
        checklist: { id: 1, actions: [step(1, 0, true), step(2, 1, true), step(3, 2, false)] },
      }),
    ];
    renderWithQuery(<NotificationsPage />);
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

  test("a done move step can't be unticked", async () => {
    current = [
      notification(21, "Manual", {
        title: "Prep",
        checklist: { id: 2, actions: [step(4, 0, true, "MoveCat"), step(5, 1, false)] },
      }),
    ];
    renderWithQuery(<NotificationsPage />);
    await screen.findByText("Prep");

    expect(checkboxes()[0]!.hasAttribute("disabled")).toBe(true);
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
          group: {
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
    renderWithQuery(<NotificationsPage />);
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
    renderWithQuery(<NotificationsPage />);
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
    expect(screen.queryByRole("button", { name: "No action needed" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Mark handled" })).toBeNull();
  });

  test("an Admin marks it handled with a note", async () => {
    role = "Admin";
    const user = userEvent.setup();
    await renderPage();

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
