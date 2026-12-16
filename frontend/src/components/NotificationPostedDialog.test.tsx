import { describe, expect, mock, test } from "bun:test";
import { screen } from "@testing-library/react";
import type { PostedNotification } from "shared/constants/postedNotification.ts";
import { renderWithQuery } from "../test/render";
import NotificationPostedDialog, { postedSentences } from "./NotificationPostedDialog";

const card = (overrides: Partial<PostedNotification> = {}): PostedNotification => ({
  id: 1,
  type: "Adopted",
  locationId: 1,
  locationName: "7 Corners",
  email: "will_send",
  ...overrides,
});

describe("postedSentences", () => {
  test.each([
    [
      "will_send",
      "A notification was posted to Notifications and will be emailed to this location's recipients.",
    ],
    [
      "off",
      "A notification was posted to Notifications. It won't be emailed: this kind of email is turned off in this location's Email settings.",
    ],
    [
      "no_recipients",
      "A notification was posted to Notifications. It won't be emailed: no email recipients are set for this location.",
    ],
    ["not_emailed", "A notification was posted to Notifications. It isn't emailed."],
  ] as const)("%s", (email, sentence) => {
    expect(postedSentences([card({ email })])).toEqual([sentence]);
  });

  test("a move says one line per location", () => {
    expect(
      postedSentences([
        card({ type: "TransferredOut" }),
        card({ id: 2, type: "TransferredIn", locationName: "Fairfax", email: "no_recipients" }),
      ]),
    ).toEqual([
      "7 Corners: a notification was posted and will be emailed to its recipients.",
      "Fairfax: a notification was posted. It won't be emailed: no email recipients are set for it.",
    ]);
  });
});

describe("NotificationPostedDialog", () => {
  const notice = { headline: "Pepsi is now Adopted", catId: 7, catName: "Pepsi" };

  test("shows the headline, what was posted, and a link to the cat's notifications", () => {
    renderWithQuery(
      <NotificationPostedDialog notice={{ ...notice, posted: [card()] }} onClose={() => {}} />,
    );

    expect(screen.getByText("Pepsi is now Adopted")).toBeTruthy();
    expect(screen.getByText(/will be emailed to this location's recipients/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "View notification" }).getAttribute("href")).toBe(
      "/notifications?cat=7&catName=Pepsi",
    );
  });

  test("OK is a plain button, not styled as a destructive action", () => {
    renderWithQuery(
      <NotificationPostedDialog notice={{ ...notice, posted: [card()] }} onClose={() => {}} />,
    );

    const ok = screen.getByRole("button", { name: "OK" });
    expect(ok.className).toContain("bg-primary");
    expect(ok.className).not.toContain("bg-destructive");
  });

  test("goes where the notice says, and shows its own lines", () => {
    renderWithQuery(
      <NotificationPostedDialog
        notice={{
          ...notice,
          posted: [],
          lines: ["It will appear on Notifications on Sun, Dec 20. It isn't emailed."],
          viewUrl: "/notifications?kind=upcoming&cat=7&catName=Pepsi",
        }}
        onClose={() => {}}
      />,
    );

    expect(screen.getByText(/It will appear on Notifications on Sun, Dec 20/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "View notification" }).getAttribute("href")).toBe(
      "/notifications?kind=upcoming&cat=7&catName=Pepsi",
    );
  });

  test("shows nothing when nothing was posted", () => {
    renderWithQuery(
      <NotificationPostedDialog notice={{ ...notice, posted: [] }} onClose={mock(() => {})} />,
    );

    expect(screen.queryByText("Pepsi is now Adopted")).toBeNull();
  });
});
