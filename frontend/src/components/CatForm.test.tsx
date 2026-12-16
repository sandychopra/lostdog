import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQuery } from "../test/render";
import type { Cat } from "./CatsTable";

const get = mock(async () => ({
  data: {
    kennels: [{ id: 1, number: 4, state: "Ready", deletedAt: null, cats: [], kennelMates: [] }],
  },
}));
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
    kennelMatesId: null,
    litterId: null,
    status: "Available",
    active: true,
    dewormerStatus: "NotNeeded",
    dewormerDueDate: null,
    needsProbiotic: false,
    pickupAt: null,
    kennel: null,
    kennelMates: null,
    litter: null,
    ...overrides,
  };
}

type User = ReturnType<typeof userEvent.setup>;

// Opens a searchable picker by its label and picks the option named `option`.
async function choose(user: User, label: string, option: string | RegExp) {
  await user.click(screen.getByLabelText(label));
  await user.click(await screen.findByRole("option", { name: option }));
}

async function fillRequired(user: User) {
  await user.type(screen.getByLabelText("Name"), "Biscuit");
  await user.selectOptions(
    screen.getByLabelText("Kennel"),
    await screen.findByRole("option", { name: /^4 — / }),
  );
}

describe("CatForm required fields", () => {
  beforeEach(() => post.mockClear());
  afterEach(() => mock.restore());

  test("name comes first and kennel second", () => {
    renderWithQuery(<CatForm onSuccess={() => {}} />);
    const labels = Array.from(document.querySelectorAll("label")).map((l) => l.textContent);
    expect(labels.slice(0, 2)).toEqual(["Name", "Kennel"]);
  });

  test("a new cat needs only a name and a kennel", async () => {
    const user = userEvent.setup();
    renderWithQuery(<CatForm onSuccess={() => {}} />);
    await user.click(screen.getByRole("button", { name: "Create Cat" }));
    expect(await screen.findByText("Name is required")).toBeInTheDocument();
    expect(screen.getByText("Kennel is required")).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();

    await fillRequired(user);
    await user.click(screen.getByRole("button", { name: "Create Cat" }));

    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    const [, payload] = post.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(payload).toMatchObject({
      name: "Biscuit",
      kennelId: 1,
      sex: null,
      colorPattern: null,
      collarColor: null,
    });
  });
});

describe("CatForm sex and collar choices", () => {
  beforeEach(() => {
    post.mockClear();
    put.mockClear();
  });
  afterEach(() => mock.restore());

  test("a new cat starts with sex and collar unpicked", () => {
    renderWithQuery(<CatForm onSuccess={() => {}} />);
    expect(screen.getByLabelText("Sex")).toHaveValue("");
    expect(screen.getByLabelText("Collar Color")).toHaveTextContent("Optional");
  });

  test("an explicit No collar saves without a collar color", async () => {
    const user = userEvent.setup();
    renderWithQuery(<CatForm onSuccess={() => {}} />);
    await fillRequired(user);
    await user.selectOptions(screen.getByLabelText("Sex"), "Male");
    await choose(user, "Collar Color", "No collar");

    expect(screen.getByLabelText("Collar Color")).toHaveTextContent("No collar");
    await user.click(screen.getByRole("button", { name: "Create Cat" }));

    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    const [, payload] = post.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(payload.sex).toBe("Male");
    expect(payload.collarColor).toBeNull();
  });

  test("a listed collar color saves under its picklist name", async () => {
    const user = userEvent.setup();
    renderWithQuery(<CatForm onSuccess={() => {}} />);
    await fillRequired(user);
    await choose(user, "Color/Pattern", "Black");
    await user.selectOptions(screen.getByLabelText("Sex"), "Female");
    await user.click(screen.getByLabelText("Collar Color"));
    await user.type(screen.getByPlaceholderText("Search or type a collar color…"), "light");
    await user.click(await screen.findByRole("option", { name: "Light blue" }));
    await user.click(screen.getByRole("button", { name: "Create Cat" }));

    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    const [, payload] = post.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(payload).toMatchObject({ colorPattern: "Black", collarColor: "Light blue" });
  });

  test("a color that isn't listed can be typed and used", async () => {
    const user = userEvent.setup();
    renderWithQuery(<CatForm onSuccess={() => {}} />);
    await fillRequired(user);
    await user.click(screen.getByLabelText("Color/Pattern"));
    await user.type(screen.getByPlaceholderText("Search or type a color/pattern…"), "Cream point");
    await user.click(await screen.findByRole("option", { name: /Use “Cream point”/ }));
    expect(screen.getByLabelText("Color/Pattern")).toHaveTextContent("Cream point");

    await user.click(screen.getByRole("button", { name: "Create Cat" }));

    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    const [, payload] = post.mock.calls[0] as unknown as [string, Record<string, unknown>];
    expect(payload.colorPattern).toBe("Cream point");
  });

  test("typing a listed color doesn't offer to add it again", async () => {
    const user = userEvent.setup();
    renderWithQuery(<CatForm onSuccess={() => {}} />);
    await user.click(screen.getByLabelText("Color/Pattern"));
    await user.type(screen.getByPlaceholderText("Search or type a color/pattern…"), "calico");

    const list = screen.getByRole("listbox");
    expect(
      within(list)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Calico", "Dilute calico"]);
  });

  test("color choices are alphabetical and include Orange/buff tabby", async () => {
    const user = userEvent.setup();
    renderWithQuery(<CatForm onSuccess={() => {}} />);
    await user.click(screen.getByLabelText("Color/Pattern"));

    const names = within(screen.getByRole("listbox"))
      .getAllByRole("option")
      .map((o) => o.textContent ?? "");
    expect(names).toContain("Orange/buff tabby");
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });

  test("editing a cat shows a stored color that isn't on the list", () => {
    renderWithQuery(<CatForm cat={makeCat({ colorPattern: "Ginger" })} onSuccess={() => {}} />);
    expect(screen.getByLabelText("Color/Pattern")).toHaveTextContent("Ginger");
  });

  test("editing a cat with no collar preselects No collar", () => {
    renderWithQuery(<CatForm cat={makeCat()} onSuccess={() => {}} />);
    expect(screen.getByLabelText("Collar Color")).toHaveTextContent("No collar");
    expect(screen.getByLabelText("Sex")).toHaveValue("Female");
  });
});

describe("CatForm shared kennels", () => {
  const kennels = [
    { id: 1, number: 4, state: "Ready", deletedAt: null, cats: [], kennelMates: [] },
    {
      id: 2,
      number: 5,
      state: "Occupied",
      deletedAt: null,
      cats: [{ id: 20, name: "Pepsi", collarColor: "Red" }],
      kennelMates: [],
    },
    {
      id: 3,
      number: 6,
      state: "Occupied",
      deletedAt: null,
      cats: [],
      kennelMates: [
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
    { id: 4, number: 7, state: "NeedsReset", deletedAt: null, cats: [], kennelMates: [] },
  ];

  beforeEach(() => {
    post.mockClear();
    get.mockImplementation(async () => ({ data: { kennels } }) as never);
  });
  afterEach(() => mock.restore());

  async function fillAll(user: ReturnType<typeof userEvent.setup>) {
    await fillRequired(user);
    await user.selectOptions(screen.getByLabelText("Sex"), "Male");
    await choose(user, "Collar Color", "No collar");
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

describe("CatForm pickup time", () => {
  afterEach(() => mock.restore());

  test("is shown only when editing an Adopted cat", () => {
    const { unmount } = renderWithQuery(<CatForm onSuccess={() => {}} />);
    expect(screen.queryByLabelText("Pickup Date/Time")).toBeNull();
    unmount();

    const pending = renderWithQuery(
      <CatForm cat={makeCat({ status: "PendingAdoption" })} onSuccess={() => {}} />,
    );
    expect(screen.queryByLabelText("Pickup Date/Time")).toBeNull();
    pending.unmount();

    renderWithQuery(<CatForm cat={makeCat({ status: "Adopted" })} onSuccess={() => {}} />);
    expect(screen.getByLabelText("Pickup Date/Time")).toBeTruthy();
  });
});

describe("CatForm dewormer and probiotic", () => {
  afterEach(() => mock.restore());

  test("are set when adding a cat, but not when editing one", () => {
    const added = renderWithQuery(<CatForm onSuccess={() => {}} />);
    expect(screen.getByLabelText("Dewormer")).toBeTruthy();
    expect(screen.getByLabelText("Needs Probiotic")).toBeTruthy();
    added.unmount();

    renderWithQuery(<CatForm cat={makeCat()} onSuccess={() => {}} />, { role: "Admin" });
    expect(screen.queryByLabelText("Dewormer")).toBeNull();
    expect(screen.queryByLabelText("Needs Probiotic")).toBeNull();
    expect(screen.getByText(/set from the cat.s ⋮ menu/)).toBeTruthy();
  });
});

describe("CatForm kennel on edit", () => {
  afterEach(() => mock.restore());

  // The kennel list loads after the form opens; the cat's kennel must still
  // end up selected rather than "Select a kennel".
  test("shows the cat's current kennel once the kennels load", async () => {
    renderWithQuery(
      <CatForm cat={makeCat({ kennelId: 1, kennel: { id: 1, number: 4 } })} onSuccess={() => {}} />,
    );

    await screen.findByRole("option", { name: /^4 — / });
    await waitFor(() =>
      expect((screen.getByLabelText("Kennel") as HTMLSelectElement).value).toBe("1"),
    );
  });
});
