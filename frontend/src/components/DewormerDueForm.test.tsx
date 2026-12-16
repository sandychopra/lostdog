import { describe, expect, mock, test } from "bun:test";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQuery } from "../test/render";

const patch = mock(async () => ({ data: { cat: {} } }));
mock.module("../lib/api", () => ({ api: { patch } }));

const { default: DewormerDueForm, dewormerReminderLines } = await import("./DewormerDueForm");

describe("DewormerDueForm", () => {
  test("sends the date and says when the reminder will appear", async () => {
    const onSuccess = mock(() => {});
    const user = userEvent.setup();
    renderWithQuery(
      <DewormerDueForm
        cat={{ id: 4, name: "Pepsi", dewormerStatus: "NotNeeded", dewormerDueDate: null }}
        onSuccess={onSuccess}
      />,
    );

    await user.type(screen.getByLabelText("Due date"), "2099-12-20");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith("/api/cats/4/dewormer-due", { dueDate: "2099-12-20" }),
    );
    expect(onSuccess).toHaveBeenCalledWith(
      expect.objectContaining({
        headline: "Dewormer reminder set for Pepsi",
        lines: ["It will appear on Notifications on Sun, Dec 20. It isn't emailed."],
        // Not due yet, so it's only listed under Upcoming.
        viewUrl: "/notifications?kind=upcoming&cat=4&catName=Pepsi",
      }),
    );
  });

  test("asks for a date", async () => {
    const user = userEvent.setup();
    renderWithQuery(
      <DewormerDueForm
        cat={{ id: 4, name: "Pepsi", dewormerStatus: "NotNeeded", dewormerDueDate: null }}
        onSuccess={() => {}}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("Choose a due date")).toBeTruthy();
  });

  test("a date today or past is on Notifications now", () => {
    expect(dewormerReminderLines("2000-01-01")).toEqual([
      "It's on Notifications now. It isn't emailed.",
    ]);
  });
});

describe("DewormerDueForm for a date already reached", () => {
  test("links to the cat's notifications, not Upcoming", async () => {
    const onSuccess = mock(() => {});
    const user = userEvent.setup();
    renderWithQuery(
      <DewormerDueForm
        cat={{ id: 4, name: "Pepsi", dewormerStatus: "NotNeeded", dewormerDueDate: null }}
        onSuccess={onSuccess}
      />,
    );

    await user.type(screen.getByLabelText("Due date"), "2000-01-01");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(onSuccess).toHaveBeenCalledWith(
        expect.objectContaining({ viewUrl: "/notifications?cat=4&catName=Pepsi" }),
      ),
    );
  });
});
