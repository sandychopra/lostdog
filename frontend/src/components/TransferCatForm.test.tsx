import { beforeEach, describe, expect, mock, test } from "bun:test";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQuery } from "../test/render";

const targets = [
  {
    id: 2,
    name: "Fairfax",
    kennels: [
      { id: 21, number: 1, state: "Ready", occupants: [] },
      { id: 22, number: 2, state: "Occupied", occupants: ["Mochi"] },
    ],
  },
];
const get = mock(async () => ({ data: { locations: targets } }));
const patch = mock(async (_url: string, _body: unknown) => ({ data: {} }));
mock.module("../lib/api", () => ({ api: { get, patch } }));

const { default: TransferCatForm } = await import("./TransferCatForm");

beforeEach(() => patch.mockClear());

describe("TransferCatForm", () => {
  test("moves the cat into an empty kennel at the chosen location", async () => {
    const user = userEvent.setup();
    const onSuccess = mock(() => {});
    renderWithQuery(<TransferCatForm cat={{ id: 5, name: "Pepsi" }} onSuccess={onSuccess} />, {
      role: "Admin",
    });

    await user.selectOptions(await screen.findByLabelText("Move to"), "Fairfax");
    await user.selectOptions(screen.getByLabelText("Kennel there"), "Kennel 1 · empty");
    await user.type(screen.getByLabelText("Note (optional)"), "Closer to adopter");
    await user.click(screen.getByRole("button", { name: "Move Pepsi" }));

    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith("/api/cats/5/transfer", {
        toLocationId: 2,
        kennelId: 21,
        note: "Closer to adopter",
      }),
    );
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
  });

  test("an occupied kennel needs the Admin to agree to kennel mates", async () => {
    const user = userEvent.setup();
    renderWithQuery(<TransferCatForm cat={{ id: 5, name: "Pepsi" }} onSuccess={() => {}} />, {
      role: "Admin",
    });

    await user.selectOptions(await screen.findByLabelText("Move to"), "Fairfax");
    await user.selectOptions(screen.getByLabelText("Kennel there"), "Kennel 2 · Mochi");
    const submit = screen.getByRole("button", { name: "Move Pepsi" });
    expect(submit).toBeDisabled();

    await user.click(screen.getByLabelText("Share it with Mochi as kennel mates"));
    await user.click(screen.getByLabelText("Bonded pair"));
    await user.click(submit);

    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith("/api/cats/5/transfer", {
        toLocationId: 2,
        kennelId: 22,
        shareKennel: true,
        bonded: true,
      }),
    );
  });
});
