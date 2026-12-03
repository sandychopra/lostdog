import { describe, expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import EnvironmentBanner from "./EnvironmentBanner";

describe("EnvironmentBanner", () => {
  test("shows the label on a non-production copy", () => {
    render(<EnvironmentBanner label="TEST" />);
    expect(screen.getByRole("status")).toHaveTextContent("TEST site: not the real app");
  });

  test("renders nothing without a label (production)", () => {
    const { container } = render(<EnvironmentBanner label="" />);
    expect(container).toBeEmptyDOMElement();
  });
});
