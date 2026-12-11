import { FoodAmount } from "shared/constants/foodAmount.ts";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";
import { pickerPillClassName as pillClassName } from "./pickerPill";

interface FoodAmountPickerProps {
  value: FoodAmount | undefined;
  onChange: (value: FoodAmount | undefined) => void;
  "aria-label"?: string;
}

const OPTIONS: { value: FoodAmount; label: string }[] = [
  { value: FoodAmount.None, label: "None" },
  { value: FoodAmount.Some, label: "Some" },
  { value: FoodAmount.Most, label: "Most" },
  { value: FoodAmount.All, label: "All" },
];

export default function FoodAmountPicker({
  value,
  onChange,
  "aria-label": ariaLabel = "Food amount",
}: FoodAmountPickerProps) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      aria-label={ariaLabel}
      className="flex-wrap"
      value={value ?? ""}
      // Re-clicking the selected pill yields "", which clears the selection.
      onValueChange={(next) => onChange(next === "" ? undefined : (next as FoodAmount))}
    >
      {OPTIONS.map((option) => (
        <ToggleGroupItem key={option.value} value={option.value} className={pillClassName}>
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
