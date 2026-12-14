import { beforeEach, describe, expect, mock, test } from "bun:test";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQuery } from "../test/render";

const reminders = [
  { id: 1, text: "Take toys down from the kennel tops.", active: true, sortOrder: 1 },
  { id: 2, text: "Wipe up messes into the trash.", active: false, sortOrder: 2 },
];

const get = mock(async () => ({ data: { reminders } }));
const post = mock(async () => ({ data: {} }));
const put = mock(async () => ({ data: {} }));
const del = mock(async () => ({ data: {} }));
mock.module("../lib/api", () => ({ api: { get, post, put, delete: del } }));
mock.module("../lib/auth-client", () => ({
  authClient: {
    useSession: () => ({ data: { user: { name: "Admin", role: "Admin" } }, isPending: false }),
    signOut: mock(async () => {}),
  },
}));

const { default: RemindersPage } = await import("./RemindersPage");

function row(text: string) {
  return within(screen.getByText(text).closest("li")!);
}

describe("RemindersPage", () => {
  beforeEach(() => {
    for (const m of [get, post, put, del]) m.mockClear();
  });

  test("lists every reminder, hidden ones included", async () => {
    renderWithQuery(<RemindersPage />);
    await screen.findByText(reminders[0]!.text);
    expect(get).toHaveBeenCalledWith("/api/reminders", { params: { includeInactive: "true" } });
    expect(row(reminders[1]!.text).getByText("Hidden")).toBeInTheDocument();
    expect(row(reminders[0]!.text).getByRole("button", { name: "Move up" })).toBeDisabled();
    expect(row(reminders[1]!.text).getByRole("button", { name: "Move down" })).toBeDisabled();
  });

  test("adds a reminder", async () => {
    const user = userEvent.setup();
    renderWithQuery(<RemindersPage />);
    await user.type(screen.getByLabelText("Add a reminder"), "Refill the water bowls.");
    await user.click(screen.getByRole("button", { name: "Add reminder" }));
    expect(post).toHaveBeenCalledWith("/api/reminders", { text: "Refill the water bowls." });
  });

  test("won't add an empty reminder", async () => {
    const user = userEvent.setup();
    renderWithQuery(<RemindersPage />);
    await user.click(screen.getByRole("button", { name: "Add reminder" }));
    expect(await screen.findByText("Reminder text is required")).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  test("hides, edits and moves a reminder", async () => {
    const user = userEvent.setup();
    renderWithQuery(<RemindersPage />);
    await screen.findByText(reminders[0]!.text);

    await user.click(row(reminders[0]!.text).getByRole("button", { name: "Reminder actions" }));
    await user.click(screen.getByRole("menuitem", { name: "Hide from Home" }));
    expect(put).toHaveBeenCalledWith("/api/reminders/1", { active: false });

    await user.click(row(reminders[0]!.text).getByRole("button", { name: "Move down" }));
    expect(post).toHaveBeenCalledWith("/api/reminders/1/move", { direction: "down" });

    await user.click(row(reminders[0]!.text).getByRole("button", { name: "Reminder actions" }));
    await user.click(screen.getByRole("menuitem", { name: "Edit" }));
    const box = screen.getByLabelText("Reminder text");
    await user.clear(box);
    await user.type(box, "  Take toys off the kennel tops.  ");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(put).toHaveBeenCalledWith("/api/reminders/1", {
      text: "Take toys off the kennel tops.",
    });
  });

  test("deletes after confirming", async () => {
    const user = userEvent.setup();
    renderWithQuery(<RemindersPage />);
    await screen.findByText(reminders[1]!.text);
    await user.click(row(reminders[1]!.text).getByRole("button", { name: "Reminder actions" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    await user.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete" }),
    );
    expect(del).toHaveBeenCalledWith("/api/reminders/2");
  });
});
