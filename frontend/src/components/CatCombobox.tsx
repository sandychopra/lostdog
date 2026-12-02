import { useState } from "react";
import { ChevronsUpDown, X } from "lucide-react";
import { catOptionLabel, type CatOption } from "../lib/useCatOptions";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "./ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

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
  id,
  cats,
  value,
  onChange,
  disabled = false,
  placeholder = "All cats",
}: CatComboboxProps) {
  const [open, setOpen] = useState(false);
  const selected = value === null ? undefined : cats.find((cat) => cat.id === value);

  return (
    <div className="relative w-full sm:w-64">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            disabled={disabled}
            className={cn(
              "h-10 w-full justify-between rounded-md bg-white px-3 font-normal",
              selected && "pr-9",
              !selected && "text-muted-foreground",
            )}
          >
            <span className="truncate">{selected ? catOptionLabel(selected) : placeholder}</span>
            {!selected && <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-56 p-0">
          {/* Plain substring match on the name (cmdk's fuzzy scorer is too loose). */}
          <Command
            filter={(_value, search, keywords) =>
              keywords?.some((k) => k.toLowerCase().includes(search.toLowerCase())) ? 1 : 0
            }
          >
            <CommandInput placeholder="Search cats…" />
            <CommandList className="[scrollbar-width:thin]!">
              <CommandEmpty>{cats.length === 0 ? "No cats." : "No matching cats."}</CommandEmpty>
              <CommandGroup>
                {cats.map((cat) => (
                  <CommandItem
                    key={cat.id}
                    value={`${cat.name} ${cat.id}`}
                    keywords={[cat.name]}
                    data-checked={cat.id === value}
                    onSelect={() => {
                      onChange(cat.id);
                      setOpen(false);
                    }}
                  >
                    {catOptionLabel(cat)}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {selected && !disabled && (
        <button
          type="button"
          aria-label="Clear cat"
          className="absolute top-1/2 right-2 -translate-y-1/2 rounded-sm p-1 text-muted-foreground hover:bg-foreground/10"
          onClick={() => onChange(null)}
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
