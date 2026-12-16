import { describe, expect, test } from "bun:test";
import { foodRow, litterBoxRow } from "./catEntrySummary.ts";

const oreo = {
  entryType: "Individual",
  cat: { name: "Oreo" },
  fecalScores: [7, 5],
  pee: true,
  peePoopNotes: "Soft",
  dryFoodAmount: "All",
  wetFoodAmount: "Some",
  foodNotes: null,
};

const mates = {
  entryType: "KennelMates",
  kennelMates: { cats: [{ name: "Obsidian" }, { name: "Dovey" }], bonded: true },
  fecalEmpty: true,
  pee: false,
  dryFoodAmount: "Most",
  kennelMatesDetails: [
    { cat: { name: "Obsidian" }, wetFoodAmount: "Some", foodNotes: null },
    { cat: { name: "Dovey" }, wetFoodAmount: null, foodNotes: null },
  ],
};

describe("litterBoxRow", () => {
  test("an individual cat", () => {
    expect(litterBoxRow(oreo)).toEqual({
      label: "Oreo",
      bonded: false,
      fecal: "5, 7",
      pee: "Yes",
      notes: "Soft",
    });
  });

  test("kennel mates with no bowel movement", () => {
    expect(litterBoxRow(mates)).toEqual({
      label: "Obsidian & Dovey",
      bonded: true,
      fecal: "None",
      pee: "No",
      notes: null,
    });
  });

  test("a blank draft entry has nothing recorded", () => {
    expect(litterBoxRow({ entryType: "Individual", cat: { name: "Carrie" } })).toMatchObject({
      fecal: null,
      pee: null,
      notes: null,
    });
  });
});

describe("foodRow", () => {
  test("an individual cat", () => {
    expect(foodRow(oreo)).toEqual({
      label: "Oreo",
      bonded: false,
      dry: "All",
      wet: "Some",
      notes: null,
      perCat: [],
    });
  });

  test("kennel mates list only the cats with their own wet food or notes", () => {
    expect(foodRow(mates)).toMatchObject({
      dry: "Most",
      wet: null,
      perCat: [{ name: "Obsidian", wet: "Some", notes: null }],
    });
  });

  test("a Mid-day entry has dry food and no wet", () => {
    expect(foodRow({ ...oreo, wetFoodAmount: null })).toMatchObject({ dry: "All", wet: null });
  });

  test("nothing about food recorded is no row", () => {
    expect(foodRow({ entryType: "Individual", cat: { name: "Carrie" } })).toBeNull();
  });
});
