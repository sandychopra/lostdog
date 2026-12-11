import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";
import { pickerPillClassName } from "./pickerPill";

interface PeePickerProps {
  /** true = Pee, false = No pee, null = not recorded yet. */
  value: boolean | null | undefined;
  onChange: (value: boolean | null) => void;
  "aria-label"?: string;
}

const PEE = "pee";
const NO_PEE = "no-pee";

// An explicit Pee / No pee answer, so "no pee" can't be confused with "not
// checked". Re-clicking the selected pill clears it back to not recorded.
export default function PeePicker({
  value,
  onChange,
  "aria-label": ariaLabel = "Pee",
}: PeePickerProps) {
  const selected = value === true ? PEE : value === false ? NO_PEE : "";
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      aria-label={ariaLabel}
      className="flex-wrap"
      value={selected}
      onValueChange={(next) => onChange(next === PEE ? true : next === NO_PEE ? false : null)}
    >
      <ToggleGroupItem value={PEE} className={pickerPillClassName}>
        Pee
      </ToggleGroupItem>
      <ToggleGroupItem value={NO_PEE} className={pickerPillClassName}>
        No pee
      </ToggleGroupItem>
    </ToggleGroup>
  );
}
