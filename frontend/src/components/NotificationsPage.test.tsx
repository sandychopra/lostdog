import { beforeEach, describe, expect, mock, test } from "bun:test";
import { screen, waitFor, within } from "@testing-library/react";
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
const get = mock(async () => ({ data: { notifications: current } }));

mock.module("../lib/api", () => ({
  api: { get, patch: mock(async () => ({ data: {} })), post: mock(async () => ({ data: {} })) },
}));
mock.module("../lib/auth-client", () => ({
  authClient: {
    useSession: () => ({
      data: { user: { id: "u1", name: "Vera", role: "Volunteer" } },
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
  await screen.findByRole("button", { name: "Pepsi" });
}

describe("NotificationsPage filters", () => {
  beforeEach(() => {
    get.mockClear();
    current = notifications;
  });

  test("Open (default) hides done and no-action-needed cards, and a departed cat's other cards", async () => {
    await renderPage();
    expect(headlines().sort()).toEqual(["Biscuit", "Clementine", "Kennel 7", "Pepsi"]);
    // Clementine left: only her Picked Up card stays.
    expect(typeLabels()).toContain("Picked Up");
    expect(typeLabels()).not.toContain("Back Available");
  });

  test("Informational cards get no 'No action needed' button", async () => {
    await renderPage();
    const cardFor = (name: string) =>
      cards().find((item) => item.querySelector("h2")!.textContent === name)!;
    expect(within(cardFor("Pepsi")).queryByRole("button", { name: "No action needed" })).toBeNull();
    expect(
      within(cardFor("Biscuit")).getByRole("button", { name: "No action needed" }),
    ).toBeTruthy();
  });

  test("Status: No action needed shows only dismissed cards", async () => {
    const user = userEvent.setup();
    await renderPage();
    await user.selectOptions(screen.getByLabelText("Status"), "noActionNeeded");
    await waitFor(() => expect(headlines()).toEqual(["Vet visit Friday"]));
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
    expect(headlines().sort()).toEqual(["Clementine", "Pepsi"]);
  });

  test("tapping a cat's name filters to that cat, and × clears it", async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(screen.getByRole("button", { name: "Pepsi" }));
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
    expect(headlines()).toEqual(["Biscuit"]);
  });
});

describe("NotificationsPage adoption notices", () => {
  // Mocha went Pending Adoption → Adopted with a pickup scheduled; both sign
  // tasks are done, so only the pickup is left to do.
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
    notification(10, "PendingAdoption", { cat: mocha, signTasks: [doneSign(1, "PostPending")] }),
    notification(11, "Adopted", { cat: mocha, signTasks: [doneSign(2, "PostAdopted")] }),
  ];

  beforeEach(() => {
    get.mockClear();
    current = adoptionNotifications;
  });

  async function renderAdoptionPage() {
    renderWithQuery(<NotificationsPage />);
    await screen.findAllByRole("button", { name: "Mocha" });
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
