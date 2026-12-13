import { beforeEach, describe, expect, mock, test } from "bun:test";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithQuery } from "../test/render";
import type { LocationRole } from "shared/constants/locationRole.ts";

const reportPhotos = [
  {
    id: 7,
    uploadedAt: "2026-10-07T12:00:00.000Z",
    catEntryId: null,
    tags: [],
    uploadedBy: { id: "u-other", name: "Other Volunteer" },
    shiftReport: { id: 3, date: "2026-10-07T00:00:00.000Z", shiftType: "Morning" },
  },
];

let photos: Record<string, unknown>[] = reportPhotos;
let total = 1;

const get = mock(async (url: string, _config?: unknown) => {
  if (url === "/api/photos") return { data: { photos, total } };
  if (url === "/api/photos/uploaders") {
    return {
      data: {
        uploaders: [
          { id: "u-me", name: "Me Myself" },
          { id: "u-other", name: "Other Volunteer" },
        ],
      },
    };
  }
  if (url === "/api/cats") {
    return {
      data: {
        cats: [
          { id: 1, name: "Whiskers", active: true },
          { id: 2, name: "Ghost", active: false },
        ],
      },
    };
  }
  if (url.endsWith("/url")) return { data: { url: null } };
  return { data: new Blob(["x"]), headers: {} };
});

let role: LocationRole = "Admin";

const post = mock(async (_url: string, _body?: unknown) => ({ data: { photo: { id: 99 } } }));
const catNames: Record<number, string> = { 1: "Whiskers", 2: "Ghost" };
const put = mock(async (url: string, body: { catIds: number[] }) => ({
  data: {
    photo: {
      id: Number(url.split("/")[3]),
      tags: body.catIds.map((catId) => ({ catId, cat: { id: catId, name: catNames[catId] } })),
      uploadedBy: { id: "u-other", name: "Other Volunteer" },
    },
  },
}));
mock.module("../lib/api", () => ({ api: { get, post, put } }));
mock.module("../lib/auth-client", () => ({
  authClient: {
    useSession: () => ({ data: { user: { id: "u-me", name: "Me", role } }, isPending: false }),
    signOut: mock(async () => {}),
  },
}));

const { default: PhotosPage } = await import("./PhotosPage");

describe("PhotosPage", () => {
  beforeEach(() => {
    get.mockClear();
    post.mockClear();
    put.mockClear();
    photos = reportPhotos;
    total = 1;
  });

  function lastPhotosParams() {
    const calls = get.mock.calls.filter(([url]) => url === "/api/photos");
    return (calls.at(-1)?.[1] as { params: Record<string, unknown> }).params;
  }

  test("lets an Admin download, edit tags, and delete", async () => {
    role = "Admin";
    renderWithQuery(<PhotosPage />, { role });

    expect(await screen.findByLabelText("Download original")).toBeInTheDocument();
    expect(screen.getByLabelText("Edit tags")).toBeInTheDocument();
    expect(screen.getByLabelText("Delete photo")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Download all/ })).toBeInTheDocument();
  });

  test("hides downloads and editing/deleting others' photos from a Volunteer", async () => {
    role = "Volunteer";
    renderWithQuery(<PhotosPage />, { role });

    expect(await screen.findByText("by Other Volunteer")).toBeInTheDocument();
    expect(screen.queryByLabelText("Download original")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Edit tags")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Delete photo")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Download all/ })).not.toBeInTheDocument();
  });

  test("defaults to photos of cats at PetSmart, first page", async () => {
    role = "Admin";
    renderWithQuery(<PhotosPage />, { role });

    await waitFor(() =>
      expect(get).toHaveBeenCalledWith("/api/photos", {
        params: { scope: "current", limit: 48, offset: 0 },
      }),
    );
    expect(await screen.findByText("1 photo")).toBeInTheDocument();
  });

  test("a chip changes the scope and the cat picker only offers matching cats", async () => {
    role = "Admin";
    const user = userEvent.setup();
    renderWithQuery(<PhotosPage />, { role });

    await user.click(await screen.findByRole("radio", { name: "Left PetSmart" }));
    await waitFor(() => expect(lastPhotosParams()).toMatchObject({ scope: "left", offset: 0 }));

    await user.click(screen.getByLabelText("Cat"));
    expect(await screen.findByRole("option", { name: "Ghost (inactive)" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Whiskers" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("option", { name: "Ghost (inactive)" }));
    await waitFor(() => expect(lastPhotosParams()).toMatchObject({ scope: "left", catId: "2" }));

    // Back to At PetSmart: Ghost doesn't belong there, so the cat is dropped.
    await user.click(screen.getByRole("radio", { name: "At PetSmart" }));
    await waitFor(() =>
      expect(lastPhotosParams()).toEqual({ scope: "current", limit: 48, offset: 0 }),
    );
  });

  test("the unassigned chip disables the cat picker", async () => {
    role = "Admin";
    const user = userEvent.setup();
    renderWithQuery(<PhotosPage />, { role });

    await user.click(await screen.findByRole("radio", { name: "Unassigned" }));

    await waitFor(() => expect(lastPhotosParams()).toMatchObject({ scope: "unassigned" }));
    expect(screen.getByLabelText("Cat")).toBeDisabled();
  });

  test("pages through results with an offset", async () => {
    role = "Volunteer";
    total = 100;
    const user = userEvent.setup();
    renderWithQuery(<PhotosPage />, { role });

    expect(await screen.findByText("Page 1 of 3")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Next/ }));

    await waitFor(() => expect(lastPhotosParams()).toMatchObject({ limit: 48, offset: 48 }));
  });

  test("'Me' filters by the signed-in user's uploads", async () => {
    role = "Volunteer";
    const user = userEvent.setup();
    renderWithQuery(<PhotosPage />, { role });

    await screen.findByRole("option", { name: "Other Volunteer" });
    // The signed-in user is listed once, as "Me", not again by name.
    expect(screen.queryByRole("option", { name: "Me Myself" })).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Uploaded by"), "Me");

    await waitFor(() => expect(lastPhotosParams()).toMatchObject({ uploadedById: "u-me" }));
  });

  test("a standalone photo shows its upload date instead of a report link", async () => {
    role = "Volunteer";
    photos = [{ ...reportPhotos[0], id: 8, shiftReport: null }];
    renderWithQuery(<PhotosPage />, { role });

    expect(await screen.findByText(/^Uploaded /)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Morning/ })).not.toBeInTheDocument();
  });

  test("any volunteer can upload photos with no shift report", async () => {
    role = "Volunteer";
    const user = userEvent.setup();
    renderWithQuery(<PhotosPage />, { role });

    await user.click(await screen.findByRole("button", { name: "Upload photos" }));
    const dialog = await screen.findByRole("dialog");
    const input = dialog.querySelector<HTMLInputElement>('input[type="file"][multiple]')!;
    await user.upload(input, [
      new File(["a"], "one.jpg", { type: "image/jpeg" }),
      new File(["b"], "two.jpg", { type: "image/jpeg" }),
    ]);
    await user.click(screen.getByRole("button", { name: "Upload 2 photos" }));

    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    const form = post.mock.calls[0]![1] as FormData;
    expect(post.mock.calls[0]![0]).toBe("/api/photos");
    expect(form.has("shiftReportId")).toBe(false);
    expect(form.get("clientUploadId")).toBeTruthy();
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Uploaded 2 photos. Photos without a cat tag are under Unassigned.",
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("the tag picker lists only current cats until the left-PetSmart box is checked", async () => {
    role = "Admin";
    const user = userEvent.setup();
    renderWithQuery(<PhotosPage />, { role });

    await user.click(await screen.findByLabelText("Edit tags"));
    await user.click(screen.getByRole("button", { name: "Add cat" }));
    let list = screen.getByRole("listbox");
    expect(within(list).getByRole("option", { name: "Whiskers" })).toBeInTheDocument();
    expect(within(list).queryByRole("option", { name: /Ghost/ })).toBeNull();
    await user.keyboard("{Escape}");

    await user.click(screen.getByLabelText("Include cats that have left PetSmart"));
    await user.click(screen.getByRole("button", { name: "Add cat" }));
    list = screen.getByRole("listbox");
    expect(within(list).getByRole("option", { name: "Ghost (left)" })).toBeInTheDocument();
  });

  test("a photo tagged under Unassigned stays on the page with its new tag", async () => {
    role = "Admin";
    const user = userEvent.setup();
    renderWithQuery(<PhotosPage />, { role });

    await user.click(await screen.findByRole("radio", { name: "Unassigned" }));
    await waitFor(() => expect(lastPhotosParams()).toMatchObject({ scope: "unassigned" }));
    const fetches = get.mock.calls.filter(([url]) => url === "/api/photos").length;

    await user.click(await screen.findByLabelText("Edit tags"));
    await user.click(screen.getByRole("button", { name: "Add cat" }));
    await user.click(within(screen.getByRole("listbox")).getByRole("option", { name: "Whiskers" }));
    await waitFor(() => expect(put).toHaveBeenCalledWith("/api/photos/7/tags", { catIds: [1] }));

    await user.keyboard("{Escape}"); // close the cat list
    await user.click(screen.getByRole("button", { name: "Done" }));

    // The tile stays, its label updates in place, and the list isn't reloaded.
    expect(await screen.findByText("Whiskers", { selector: "span" })).toBeInTheDocument();
    expect(screen.queryByText("Unassigned", { selector: "span" })).toBeNull();
    expect(get.mock.calls.filter(([url]) => url === "/api/photos").length).toBe(fetches);
  });

  test("clicking a photo opens it larger with its tags", async () => {
    role = "Admin";
    const user = userEvent.setup();
    renderWithQuery(<PhotosPage />, { role });

    await user.click(await screen.findByRole("button", { name: "View photo" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Unassigned" })).toBeInTheDocument();
    expect(within(dialog).getByText(/by Other Volunteer/)).toBeInTheDocument();
  });
});
