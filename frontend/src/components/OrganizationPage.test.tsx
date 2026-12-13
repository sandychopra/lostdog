import { describe, expect, mock, test } from "bun:test";
import { screen, within } from "@testing-library/react";
import { renderWithQuery } from "../test/render";

const get = mock(async (_url: string) => ({
  data: {
    organization: {
      id: 1,
      name: "Test Rescue",
      admins: [{ id: "boss", name: "Boss", email: "boss@example.org" }],
      locations: [
        {
          id: 1,
          name: "Test Location",
          timeZone: "America/New_York",
          notificationEmails: ["team@example.org"],
          memberCount: 4,
          catCount: 2,
          openTaskCount: 1,
          lastReportDate: "2026-12-05T00:00:00.000Z",
        },
        {
          id: 2,
          name: "Fairfax",
          timeZone: "America/Chicago",
          notificationEmails: [],
          memberCount: 1,
          catCount: 0,
          openTaskCount: 0,
          lastReportDate: null,
        },
      ],
    },
  },
}));
mock.module("../lib/api", () => ({ api: { get } }));

const { default: OrganizationPage } = await import("./OrganizationPage");

describe("OrganizationPage", () => {
  test("shows each location at a glance, with a way into the others", async () => {
    renderWithQuery(<OrganizationPage />, { role: "Admin" });

    const here = within(
      (await screen.findByRole("heading", { name: /Test Location/ })).closest("li")!,
    );
    expect(here.getByText("You're here")).toBeInTheDocument();
    expect(
      here.getByText(/2 cats · 1 open task · 4 people · last report Dec 5/),
    ).toBeInTheDocument();
    expect(here.queryByRole("button", { name: "Open" })).toBeNull();

    const fairfax = within(screen.getByRole("heading", { name: "Fairfax" }).closest("li")!);
    expect(fairfax.getByText(/last report none yet · Central time/)).toBeInTheDocument();
    expect(fairfax.getByText(/Nobody gets this location's emails yet/)).toBeInTheDocument();
    expect(fairfax.getByRole("button", { name: "Open" })).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith("/api/organizations/1");
  });
});
