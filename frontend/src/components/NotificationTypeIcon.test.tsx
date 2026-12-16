import { describe, expect, test } from "bun:test";
import { render } from "@testing-library/react";
import NotificationTypeIcon from "./NotificationTypeIcon";

function iconFor(notification: { type: string; checklist?: unknown }): string {
  const { container } = render(<NotificationTypeIcon notification={notification} />);
  const svg = container.querySelector("svg")!;
  expect(svg.getAttribute("aria-hidden")).toBe("true");
  return [...svg.classList].find((c) => c.startsWith("lucide-")) ?? "";
}

describe("NotificationTypeIcon", () => {
  test.each([
    ["NewArrival", "lucide-house-plus"],
    ["PendingAdoption", "lucide-heart-handshake"],
    ["Adopted", "lucide-heart"],
    ["PickedUp", "lucide-car"],
    ["ReturnedToPartner", "lucide-log-out"],
    ["Readmitted", "lucide-undo2"],
    ["TransferredIn", "lucide-map-pin"],
    ["KennelMoveRequested", "lucide-arrow-right-left"],
    ["KennelNeedsReset", "lucide-sparkles"],
    ["Manual", "lucide-megaphone"],
    ["MedicalConcern", "lucide-pill"],
    ["DewormerDue", "lucide-pill"],
  ])("%s shows %s", (type, icon) => {
    expect(iconFor({ type, checklist: null })).toBe(icon);
  });

  test("an Admin's post with steps (a Task) shows a checklist", () => {
    expect(iconFor({ type: "Manual", checklist: { id: 1 } })).toBe("lucide-list-checks");
  });
});
