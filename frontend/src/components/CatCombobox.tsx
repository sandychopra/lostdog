import { catOptionLabel, type CatOption } from "../lib/useCatOptions";
import FilterCombobox from "./FilterCombobox";

interface CatComboboxProps {
  id?: string;
  cats: CatOption[];
  /** null = no cat picked ("All cats"). */
  value: number | null;
  onChange: (id: number | null) => void;
  disabled?: boolean;
  placeholder?: string;
}

// Single-cat, type-to-search picker for filters, so a long roster doesn't
// become one giant dropdown. Same list behaviour as CatMultiSelect.
export default function CatCombobox({
  cats,
  placeholder = "All cats",
  ...props
}: CatComboboxProps) {
  return (
    <FilterCombobox
      {...props}
      options={cats.map((cat) => ({
        id: cat.id,
        label: catOptionLabel(cat),
        keywords: [cat.name],
      }))}
      placeholder={placeholder}
      searchPlaceholder="Search cats…"
      emptyText="No cats."
      noMatchText="No matching cats."
      clearLabel="Clear cat"
    />
  );
}
