import { useState } from "react";
import { ChevronsUpDown, X } from "lucide-react";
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

export interface FilterOption<Id extends string | number> {
  id: Id;
  label: string;
  /** What typing matches against (plain substring, case-insensitive). */
  keywords: string[];
}

interface FilterComboboxProps<Id extends string | number> {
  id?: string;
  options: FilterOption<Id>[];
  /** null = nothing picked (shows the placeholder, e.g. "All cats"). */
  value: Id | null;
  onChange: (id: Id | null) => void;
  disabled?: boolean;
  placeholder: string;
  searchPlaceholder: string;
  emptyText: string;
  noMatchText: string;
  clearLabel: string;
}

// Single-choice, type-to-search picker for filters, so a long list (cats,
// volunteers) doesn't become one giant dropdown. Picks an exact option, never
// free text.
export default function FilterCombobox<Id extends string | number>({
  id,
  options,
  value,
  onChange,
  disabled = false,
  placeholder,
  searchPlaceholder,
  emptyText,
  noMatchText,
  clearLabel,
}: FilterComboboxProps<Id>) {
  const [open, setOpen] = useState(false);
  const selected = value === null ? undefined : options.find((option) => option.id === value);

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
            <span className="truncate">{selected ? selected.label : placeholder}</span>
            {!selected && <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-56 p-0">
          {/* Plain substring match (cmdk's fuzzy scorer is too loose). */}
          <Command
            filter={(_value, search, keywords) =>
              keywords?.some((k) => k.toLowerCase().includes(search.toLowerCase())) ? 1 : 0
            }
          >
            <CommandInput placeholder={searchPlaceholder} />
            <CommandList className="[scrollbar-width:thin]!">
              <CommandEmpty>{options.length === 0 ? emptyText : noMatchText}</CommandEmpty>
              <CommandGroup>
                {options.map((option) => (
                  <CommandItem
                    key={option.id}
                    value={`${option.label} ${option.id}`}
                    keywords={option.keywords}
                    data-checked={option.id === value}
                    onSelect={() => {
                      onChange(option.id);
                      setOpen(false);
                    }}
                  >
                    {option.label}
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
          aria-label={clearLabel}
          className="absolute top-1/2 right-2 -translate-y-1/2 rounded-sm p-1 text-muted-foreground hover:bg-foreground/10"
          onClick={() => onChange(null)}
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
