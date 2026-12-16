import { describe, expect, mock, test } from "bun:test";
import { screen } from "@testing-library/react";
import { renderWithQuery } from "../test/render";

const kennels = [
  {
    id: 1,
    number: 1,
    state: "Occupied",
    deletedAt: null,
    cats: [{ id: 9, name: "Mochi", collarColor: "Green" }],
    kennelMates: [],
  },
  {
    id: 2,
    number: 2,
    state: "Occupied",
    deletedAt: null,
    cats: [],
    kennelMates: [
      {
        id: 5,
        bonded: true,
        cats: [
          { id: 2, name: "Obsidian", collarColor: null },
          { id: 3, name: "Dovey", collarColor: null },
        ],
      },
    ],
  },
];

const get = mock(async (url: string) => {
  if (url === "/api/kennels") return { data: { kennels } };
  if (url === "/api/kennel-move-requests") return { data: { kennelMoveRequests: [] } };
  return { data: {} };
});
mock.module("../lib/api", () => ({ api: { get } }));

const { default: KennelsTable } = await import("./KennelsTable");

describe("KennelsTable", () => {
  test("each cat in a kennel has a History link to its page", async () => {
    renderWithQuery(<KennelsTable onEdit={() => {}} onDelete={() => {}} />);

    expect(await screen.findByRole("link", { name: "History for Mochi" })).toHaveAttribute(
      "href",
      "/cats/9",
    );
    // Kennel mates each get their own.
    expect(screen.getByRole("link", { name: "History for Obsidian" })).toHaveAttribute(
      "href",
      "/cats/2",
    );
    expect(screen.getByRole("link", { name: "History for Dovey" })).toHaveAttribute(
      "href",
      "/cats/3",
    );
  });
});
