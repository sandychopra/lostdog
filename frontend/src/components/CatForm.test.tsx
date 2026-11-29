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
