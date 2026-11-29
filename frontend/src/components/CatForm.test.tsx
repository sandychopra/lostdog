import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQuery } from "../test/render";
import type { Cat } from "./CatsTable";

const get = mock(async () => ({ data: { kennels: [] } }));
const post = mock(async () => ({ data: { cat: {} } }));
const put = mock(async () => ({ data: { cat: {} } }));

mock.module("../lib/api", () => ({ api: { get, post, put } }));

const { default: CatForm } = await import("./CatForm");

function makeCat(overrides: Partial<Cat> = {}): Cat {
  return {
    id: 7,
    name: "Pepsi",
    ageYears: 1,
    ageMonths: null,
    sex: "Female",
    colorPattern: "Tabby",
    collarColor: null,
    microchipNumber: null,
    kennelId: null,
    groupId: null,
    litterId: null,
    status: "Available",
    active: true,
    dewormerStatus: "NotNeeded",
    dewormerDueDate: null,
    needsProbiotic: false,
    pickupAt: null,
    kennel: null,
    group: null,
    litter: null,
    ...overrides,
  };
}

async function fillRequiredExceptChoices(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Name"), "Biscuit");
  await user.selectOptions(screen.getByLabelText("Color/Pattern"), "Black");
}

describe("CatForm sex and collar choices", () => {
  beforeEach(() => {
    post.mockClear();
    put.mockClear();
  });
  afterEach(() => mock.restore());

  test("a new cat starts unpicked and won't save until sex and collar are chosen", async () => {
    const user = userEvent.setup();
    renderWithQuery(<CatForm onSuccess={() => {}} />);
    await fillRequiredExceptChoices(user);

    expect(screen.getByLabelText("Sex")).toHaveValue("");
    expect(screen.getByLabelText("Collar Color")).toHaveValue("");

    await user.click(screen.getByRole("button", { name: "Create Cat" }));

    expect(await screen.findByText("Select a sex")).toBeInTheDocument();
    expect(screen.getByText("Select a collar color")).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  test("an explicit No collar saves without a collar color", async () => {
    const user = userEvent.setup();
    renderWithQuery(<CatForm onSuccess={() => {}} />);
    await fillRequiredExceptChoices(user);
    await user.selectOptions(screen.getByLabelText("Sex"), "Male");
    await user.selectOptions(screen.getByLabelText("Collar Color"), "No collar");

    expect(screen.getByRole("img", { name: "No collar" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Create Cat" }));

    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    const [, payload] = post.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(payload.sex).toBe("Male");
    expect(payload.collarColor).toBeUndefined();
  });

  test("Other with no description asks for one", async () => {
    const user = userEvent.setup();
    renderWithQuery(<CatForm onSuccess={() => {}} />);
    await fillRequiredExceptChoices(user);
    await user.selectOptions(screen.getByLabelText("Sex"), "Female");
    await user.selectOptions(screen.getByLabelText("Collar Color"), "Other");
    await user.click(screen.getByRole("button", { name: "Create Cat" }));

    expect(await screen.findByText("Describe the collar")).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  test("editing a cat with no collar preselects No collar", () => {
    renderWithQuery(<CatForm cat={makeCat()} onSuccess={() => {}} />);
    expect(screen.getByLabelText("Collar Color")).toHaveDisplayValue("No collar");
    expect(screen.getByLabelText("Sex")).toHaveValue("Female");
  });
});

describe("CatForm shared kennels", () => {
  const kennels = [
    { id: 1, number: 4, state: "Ready", deletedAt: null, cats: [], groups: [] },
    {
      id: 2,
      number: 5,
      state: "Occupied",
      deletedAt: null,
      cats: [{ id: 20, name: "Pepsi", collarColor: "Red" }],
      groups: [],
    },
    {
      id: 3,
      number: 6,
      state: "Occupied",
      deletedAt: null,
      cats: [],
      groups: [
        {
          id: 9,
          bonded: true,
          cats: [
            { id: 30, name: "Sprite", collarColor: null },
            { id: 31, name: "Nehi", collarColor: null },
          ],
        },
      ],
    },
    { id: 4, number: 7, state: "NeedsReset", deletedAt: null, cats: [], groups: [] },
  ];

  beforeEach(() => {
    post.mockClear();
    get.mockImplementation(async () => ({ data: { kennels } }) as never);
  });
  afterEach(() => mock.restore());

  async function fillAll(user: ReturnType<typeof userEvent.setup>) {
    await fillRequiredExceptChoices(user);
    await user.selectOptions(screen.getByLabelText("Sex"), "Male");
    await user.selectOptions(screen.getByLabelText("Collar Color"), "No collar");
  }

  test("lists every kennel with who's in it", async () => {
    renderWithQuery(<CatForm onSuccess={() => {}} />);
    expect(await screen.findByRole("option", { name: "4 — empty" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "5 — Pepsi" })).toBeInTheDocument();
    expect(
      screen.getByRole("option", { name: "6 — Sprite and Nehi (kennel mates)" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "7 — empty · needs reset" })).toBeInTheDocument();
  });

  test("an empty kennel saves without asking", async () => {
    const user = userEvent.setup();
    renderWithQuery(<CatForm onSuccess={() => {}} />);
    await fillAll(user);
    await user.selectOptions(await screen.findByLabelText(/^Kennel/), "4 — empty");
    await user.click(screen.getByRole("button", { name: "Create Cat" }));

    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  test("an occupied kennel shows a hint, then asks before saving; Cancel doesn't save", async () => {
    const user = userEvent.setup();
    renderWithQuery(<CatForm onSuccess={() => {}} />);
    await fillAll(user);
    await user.selectOptions(await screen.findByLabelText(/^Kennel/), "5 — Pepsi");

    expect(screen.getByText(/Pepsi is already in kennel 5/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Create Cat" }));

    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("Share kennel 5?");
    expect(dialog).toHaveTextContent("Biscuit will become Pepsi’s kennel mate");
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(post).not.toHaveBeenCalled();
  });

  test("confirming sends shareKennel, with bonded when ticked", async () => {
    const user = userEvent.setup();
    renderWithQuery(<CatForm onSuccess={() => {}} />);
    await fillAll(user);
    await user.selectOptions(await screen.findByLabelText(/^Kennel/), "5 — Pepsi");
    await user.click(screen.getByRole("button", { name: "Create Cat" }));
    await user.click(await screen.findByLabelText(/Bonded pair/));
    await user.click(screen.getByRole("button", { name: "Share kennel" }));

    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    const [, payload] = post.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(payload).toMatchObject({ kennelId: 2, shareKennel: true, bonded: true });
  });

  test("joining a bonded pair warns and offers no bonded choice", async () => {
    const user = userEvent.setup();
    renderWithQuery(<CatForm onSuccess={() => {}} />);
    await fillAll(user);
    await user.selectOptions(
      await screen.findByLabelText(/^Kennel/),
      "6 — Sprite and Nehi (kennel mates)",
    );
    await user.click(screen.getByRole("button", { name: "Create Cat" }));

    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("removes the bonded label");
    expect(screen.queryByLabelText(/Bonded pair/)).not.toBeInTheDocument();
  });
});
