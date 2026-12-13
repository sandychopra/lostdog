import { afterEach, describe, expect, mock, test } from "bun:test";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQuery } from "../test/render";
import type { Kennel } from "./KennelsTable";

function kennel(id: number, overrides: Partial<Kennel> = {}): Kennel {
  return {
    id,
    number: id,
    state: "Ready",
    deletedAt: null,
    cats: [],
    kennelMates: [],
    ...overrides,
  };
}

const source = kennel(1, {
  state: "Occupied",
  kennelMates: [
    {
      id: 9,
      bonded: false,
      cats: [{ id: 1, name: "Kit" } as never, { id: 2, name: "Kat" } as never],
    },
  ],
});
const kennels = [
  source,
  kennel(2, { state: "Occupied", cats: [{ id: 3, name: "Pepsi" } as never] }),
  kennel(3, { state: "NeedsReset" }),
  kennel(4),
];

// Kennel 2 already has an open move, so it can't be picked as a source.
const openMoves = [{ id: 5, fromKennel: { id: 2, number: 2 }, toKennel: { id: 4, number: 4 } }];
const get = mock(async (url: string) =>
  url === "/api/kennel-move-requests"
    ? { data: { kennelMoveRequests: openMoves } }
    : { data: { kennels } },
);
const post = mock(async (_url: string, _body: unknown) => ({ data: {} }));

mock.module("../lib/api", () => ({
  api: { get, post },
}));

mock.module("../lib/auth-client", () => ({
  authClient: { useSession: () => ({ data: { user: { id: "2", role: "Admin" } } }) },
}));

const { default: KennelMoveRequestForm } = await import("./KennelMoveRequestForm");

describe("KennelMoveRequestForm", () => {
  afterEach(() => mock.restore());

  test("only offers empty kennels as destinations", async () => {
    renderWithQuery(<KennelMoveRequestForm kennel={source} onSuccess={() => {}} />);

    const select = screen.getByLabelText("Destination Kennel");
    await screen.findByRole("option", { name: /Kennel 3/ });
    const options = within(select)
      .getAllByRole("option")
      .map((option) => option.textContent);

    expect(options).toEqual(["Select a kennel", "Kennel 3 — Needs reset", "Kennel 4 — Empty"]);
  });

  test("without a kennel, the Admin picks the kennel to move out of", async () => {
    const user = userEvent.setup();
    const onSuccess = mock(() => {});
    renderWithQuery(<KennelMoveRequestForm onSuccess={onSuccess} />);

    const from = screen.getByLabelText("Move out of");
    await screen.findByRole("option", { name: "Kennel 1 — Kit, Kat" });
    expect(
      within(from)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Select a kennel", "Kennel 1 — Kit, Kat"]);

    await user.selectOptions(from, "1");
    await user.selectOptions(screen.getByLabelText("Destination Kennel"), "4");
    await user.click(screen.getByRole("button", { name: "Request Move" }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(post.mock.calls[0]).toEqual([
      "/api/kennel-move-requests",
      { kennelMatesId: 9, fromKennelId: 1, toKennelId: 4 },
    ]);
  });
});
