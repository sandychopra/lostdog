import { beforeEach, describe, expect, mock, test } from "bun:test";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQuery } from "../test/render";

const post = mock(async (_url: string, _body?: unknown) => ({ data: {} }));
const get = mock(async (url: string) => {
  if (url === "/api/cats") {
    return {
      data: {
        cats: [
          { id: 1, name: "Oreo", active: true },
          { id: 2, name: "Pepsi", active: false },
        ],
      },
    };
  }
  return { data: {} };
});
mock.module("../lib/api", () => ({ api: { get, post } }));

const { default: MedicalConcernDialog, ReportMedicalConcernButton } =
  await import("./MedicalConcernDialog");

describe("MedicalConcernDialog", () => {
  beforeEach(() => post.mockClear());

  test("asks for a cat and a description before sending", async () => {
    const user = userEvent.setup();
    renderWithQuery(<ReportMedicalConcernButton />);

    await user.click(
      screen.getByRole("button", { name: "Report urgent medical or behavior concern" }),
    );
    const dialog = within(await screen.findByRole("dialog"));
    await user.click(dialog.getByRole("button", { name: "Report urgent concern" }));

    expect(dialog.getByText("Pick a cat")).toBeInTheDocument();
    expect(dialog.getByText("Describe what's wrong")).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  test("a cat that's already been reported says so instead of sending another", async () => {
    post.mockImplementationOnce(async () => ({
      data: {
        alreadyReported: true,
        notification: {
          id: 7,
          message: "Limping",
          createdAt: "2026-12-06T22:15:00.000Z",
          createdBy: { id: "v", name: "Vera" },
        },
      },
    }));
    const user = userEvent.setup();
    renderWithQuery(<ReportMedicalConcernButton />);

    await user.click(
      screen.getByRole("button", { name: "Report urgent medical or behavior concern" }),
    );
    await user.click(await screen.findByRole("combobox", { name: "Cat" }));
    await user.click(await screen.findByRole("option", { name: "Oreo" }));
    await user.type(screen.getByLabelText("What's wrong?"), "Not eating");
    await user.click(screen.getByRole("button", { name: "Report urgent concern" }));

    const dialog = within(await screen.findByRole("dialog"));
    expect(await dialog.findByText(/Already reported by Vera/)).toBeInTheDocument();
    expect(dialog.getByText("Limping")).toBeInTheDocument();
    expect(dialog.getByRole("link", { name: "View concern" })).toHaveAttribute(
      "href",
      "/notifications?kind=medical",
    );
    await user.click(dialog.getByRole("button", { name: "OK" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  test("picks a cat in care, describes it and sends it", async () => {
    const user = userEvent.setup();
    renderWithQuery(<ReportMedicalConcernButton />);

    await user.click(
      screen.getByRole("button", { name: "Report urgent medical or behavior concern" }),
    );
    await user.click(await screen.findByRole("combobox", { name: "Cat" }));
    // Cats no longer in care aren't offered.
    expect(screen.queryByRole("option", { name: /Pepsi/ })).toBeNull();
    await user.click(await screen.findByRole("option", { name: "Oreo" }));
    await user.type(screen.getByLabelText("What's wrong?"), "Not eating");
    await user.click(screen.getByRole("button", { name: "Report urgent concern" }));

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("/api/notifications/medical-concerns", {
        catId: 1,
        message: "Not eating",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  test("starts from a shift report note when given one", async () => {
    const user = userEvent.setup();
    const onRaised = mock(() => {});
    renderWithQuery(
      <MedicalConcernDialog
        open
        onOpenChange={() => {}}
        initialCatId={1}
        initialMessage="Sneezing a lot"
        onRaised={onRaised}
      />,
    );

    expect(screen.getByLabelText("What's wrong?")).toHaveValue("Sneezing a lot");
    await user.click(screen.getByRole("button", { name: "Report urgent concern" }));

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith("/api/notifications/medical-concerns", {
        catId: 1,
        message: "Sneezing a lot",
      }),
    );
    expect(onRaised).toHaveBeenCalled();
  });
});
