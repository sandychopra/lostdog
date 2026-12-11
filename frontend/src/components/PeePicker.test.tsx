import { describe, expect, mock, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PeePicker from "./PeePicker";

describe("PeePicker", () => {
  test("nothing is picked until the volunteer answers", () => {
    render(<PeePicker value={null} onChange={() => {}} />);
    expect(screen.getByRole("radio", { name: "Pee" })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("radio", { name: "No pee" })).toHaveAttribute("aria-checked", "false");
  });

  test("picks Pee or No pee", async () => {
    const user = userEvent.setup();
    const onChange = mock();
    render(<PeePicker value={null} onChange={onChange} />);

    await user.click(screen.getByRole("radio", { name: "No pee" }));
    expect(onChange).toHaveBeenLastCalledWith(false);
    await user.click(screen.getByRole("radio", { name: "Pee" }));
    expect(onChange).toHaveBeenLastCalledWith(true);
  });

  test("re-clicking the picked answer clears it", async () => {
    const user = userEvent.setup();
    const onChange = mock();
    render(<PeePicker value={false} onChange={onChange} />);

    expect(screen.getByRole("radio", { name: "No pee" })).toHaveAttribute("aria-checked", "true");
    await user.click(screen.getByRole("radio", { name: "No pee" }));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});
