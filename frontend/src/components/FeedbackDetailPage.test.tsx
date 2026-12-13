import { describe, expect, mock, test } from "bun:test";
import { screen } from "@testing-library/react";
import { renderWithQuery } from "../test/render";
import type { LocationRole } from "shared/constants/locationRole.ts";

let status = "New";
let role: LocationRole = "Volunteer";
/** An "Admin" here is the dev team (the super admin), who triages feedback. */
const asViewer = () => ({ role, isSuperAdmin: role === "Admin" });

const feedback = () => ({
  id: 5,
  type: "Bug",
  title: "Save spins forever",
  description: "On mid-day reports",
  status,
  priority: null,
  ...(role === "Admin" && { internalNotes: "Check the queue" }),
  pageUrl: "/shift-reports/new",
  userAgent: "TestBrowser/1.0",
  submittedById: "u-me",
  submittedBy: { id: "u-me", name: "Me", isSuperAdmin: false },
  statusChangedAt: null,
  createdAt: "2026-11-30T12:00:00.000Z",
  updatedAt: "2026-11-30T12:00:00.000Z",
  comments: [
    {
      id: 1,
      authorId: "u-admin",
      author: { id: "u-admin", name: "Dev Person", isSuperAdmin: true },
      body: "Which browser?",
      createdAt: "2026-11-30T13:00:00.000Z",
    },
  ],
  attachments: [],
});

const get = mock(async (url: string) => {
  if (url.startsWith("/api/feedback/")) return { data: { feedback: feedback() } };
  return { data: {} };
});

mock.module("../lib/api", () => ({ api: { get } }));
mock.module("../lib/auth-client", () => ({
  authClient: {
    useSession: () => ({
      data: { user: { id: role === "Admin" ? "u-admin" : "u-me", name: "Me", role } },
      isPending: false,
    }),
    signOut: mock(async () => {}),
  },
}));

const { default: FeedbackDetailPage } = await import("./FeedbackDetailPage");

describe("FeedbackDetailPage", () => {
  test("the submitter can edit while New, sees the thread, but no admin panel", async () => {
    role = "Volunteer";
    status = "New";
    renderWithQuery(<FeedbackDetailPage />, asViewer());

    expect(await screen.findByText("Save spins forever")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Edit/ })).toBeInTheDocument();
    expect(screen.getByText("Which browser?")).toBeInTheDocument();
    expect(screen.getByText("Dev team")).toBeInTheDocument();
    expect(screen.queryByLabelText("Internal notes")).not.toBeInTheDocument();
    expect(screen.queryByText("TestBrowser/1.0")).not.toBeInTheDocument();
  });

  test("the submitter can't edit once it's under review, but can still reply", async () => {
    role = "Volunteer";
    status = "UnderReview";
    renderWithQuery(<FeedbackDetailPage />, asViewer());

    expect(await screen.findByText("Save spins forever")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Edit/ })).not.toBeInTheDocument();
    expect(screen.getByText(/can't be edited/)).toBeInTheDocument();
    expect(screen.getByLabelText("Reply")).toBeInTheDocument();
  });

  test("an Admin gets the triage panel with internal notes and device info", async () => {
    role = "Admin";
    status = "UnderReview";
    renderWithQuery(<FeedbackDetailPage />, asViewer());

    expect(await screen.findByLabelText("Internal notes")).toHaveValue("Check the queue");
    expect(screen.getByLabelText("Status")).toHaveValue("UnderReview");
    expect(screen.getByText("TestBrowser/1.0")).toBeInTheDocument();
  });
});
