import { describe, expect, mock, test } from "bun:test";
import { useState } from "react";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQuery } from "../test/render";

mock.module("../lib/api", () => ({
  api: {
    get: mock(async (url: string) =>
      url.endsWith("/url") ? { data: { url: `https://img.test${url}` } } : { data: new Blob() },
    ),
  },
}));

const { default: PhotoViewer } = await import("./PhotoViewer");

const items = [
  { key: "1", photoId: 1, caption: "Pepsi" },
  { key: "2", photoId: 2, caption: "Sprite", detail: "Oct 7" },
  { key: "3", photoId: 3, caption: "Unassigned" },
];

function Harness({ list = items, start = 0 }: { list?: typeof items; start?: number }) {
  const [index, setIndex] = useState<number | null>(start);
  return (
    <PhotoViewer
      items={list}
      index={index}
      onIndexChange={setIndex}
      onClose={() => setIndex(null)}
    />
  );
}

describe("PhotoViewer", () => {
  test("opens at the given photo and moves with the arrow buttons", async () => {
    const user = userEvent.setup();
    renderWithQuery(<Harness start={1} />);

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Sprite" })).toBeInTheDocument();
    expect(within(dialog).getByText("Oct 7")).toBeInTheDocument();
    expect(within(dialog).getByText("2 of 3")).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Next photo" }));
    expect(within(dialog).getByRole("heading", { name: "Unassigned" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Next photo" })).toBeDisabled();

    await user.click(within(dialog).getByRole("button", { name: "Previous photo" }));
    await user.click(within(dialog).getByRole("button", { name: "Previous photo" }));
    expect(within(dialog).getByRole("heading", { name: "Pepsi" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Previous photo" })).toBeDisabled();
  });

  test("arrow keys move between photos and Escape closes", async () => {
    const user = userEvent.setup();
    renderWithQuery(<Harness />);

    await screen.findByRole("dialog");
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("heading", { name: "Sprite" })).toBeInTheDocument();
    await user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("heading", { name: "Pepsi" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("hides the arrows for a single photo", async () => {
    renderWithQuery(<Harness list={[items[0]!]} />);

    await screen.findByRole("dialog");
    expect(screen.queryByRole("button", { name: "Next photo" })).toBeNull();
    expect(screen.queryByText("1 of 1")).toBeNull();
  });
});
