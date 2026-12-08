import { afterEach, describe, expect, mock, test } from "bun:test";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQuery } from "../test/render";

const get = mock(async (url: string) =>
  url === "/api/cats" ? { data: { cats: [] } } : { data: { kennels: [] } },
);
const post = mock(async (_url: string, _body: unknown) => ({ data: { notification: {} } }));

mock.module("../lib/api", () => ({ api: { get, post } }));

const { default: NotificationForm } = await import("./NotificationForm");

describe("NotificationForm", () => {
  afterEach(() => post.mockClear());

  test("an announcement is a message with no steps", async () => {
    const user = userEvent.setup();
    const onSuccess = mock(() => {});
    renderWithQuery(<NotificationForm kind="announcement" onSuccess={onSuccess} />);

    expect(screen.queryByText("Steps")).toBeNull();
    await user.type(screen.getByLabelText("Title"), "Vet visit");
    await user.click(screen.getByRole("button", { name: "Post Announcement" }));
    expect(await screen.findByText("Message is required")).toBeTruthy();
    expect(post).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText("Message"), "Friday at 10");
    await user.click(screen.getByRole("button", { name: "Post Announcement" }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(post.mock.calls[0]).toEqual([
      "/api/notifications",
      { title: "Vet visit", message: "Friday at 10", tasks: [] },
    ]);
  });

  test("a task starts with one step and needs no note", async () => {
    const user = userEvent.setup();
    const onSuccess = mock(() => {});
    renderWithQuery(<NotificationForm kind="task" onSuccess={onSuccess} />);

    expect(screen.getByText("Steps")).toBeTruthy();
    expect(screen.getByLabelText("Note (optional)")).toBeTruthy();
    await user.type(screen.getByLabelText("Title"), "Deep clean");
    await user.type(screen.getByLabelText("Description"), "Sweep the floor");
    await user.click(screen.getByRole("button", { name: "Post Task" }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(post.mock.calls[0]).toEqual([
      "/api/notifications",
      {
        title: "Deep clean",
        message: undefined,
        tasks: [{ actionType: "FreeText", description: "Sweep the floor" }],
      },
    ]);
  });

  test("a task with every step removed asks for one", async () => {
    const user = userEvent.setup();
    renderWithQuery(<NotificationForm kind="task" onSuccess={() => {}} />);

    await user.type(screen.getByLabelText("Title"), "Deep clean");
    await user.click(screen.getByRole("button", { name: "Remove step" }));
    await user.click(screen.getByRole("button", { name: "Post Task" }));
    expect(await screen.findByText("Add at least one step")).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });
});
