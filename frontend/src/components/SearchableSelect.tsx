import { useState, type ReactNode } from "react";
import { ChevronsUpDown, Plus } from "lucide-react";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from "./ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

export interface LeadingOption {
  value: string;
  label: string;
  icon?: ReactNode;
}

interface SearchableSelectProps {
  id?: string;
  options: readonly string[];
  /** The stored value; "" shows the placeholder. May be off the list. */
  value: string;
  onChange: (value: string) => void;
  /** Special choices above the list (e.g. "No collar"), matched by `selectedLeading`. */
  leadingOptions?: LeadingOption[];
  /** Which leading option is currently chosen, shown in the trigger. */
  selectedLeading?: string;
  onLeadingSelect?: (value: string) => void;
  /** Drawn before each option and the chosen value (e.g. a collar dot). */
  renderIcon?: (value: string) => ReactNode;
  placeholder: string;
  searchPlaceholder?: string;
  invalid?: boolean;
}

// Type-to-search picker over a fixed list that also takes free text: when
// the search matches no option exactly, a "Use …" item saves what was typed.
// Same Popover + Command build as CatCombobox.
export default function SearchableSelect({
  id,
  options,
  value,
  onChange,
  leadingOptions = [],
  selectedLeading,
  onLeadingSelect,
  renderIcon,
  placeholder,
  searchPlaceholder = "Search…",
  invalid = false,
}: SearchableSelectProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const typed = search.trim().replace(/\s+/g, " ");
  const exactMatch = options.some((option) => option.toLowerCase() === typed.toLowerCase());
  const leading = leadingOptions.find((option) => option.value === selectedLeading);

  function pick(next: string) {
    onChange(next);
    setOpen(false);
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setSearch("");
      }}
    >
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-invalid={invalid || undefined}
          className={cn(
            "h-10 w-full justify-between rounded-md bg-white px-3 font-normal aria-invalid:border-destructive",
            !value && !leading && "text-muted-foreground",
          )}
        >
          <span className="flex min-w-0 items-center gap-2">
            {/* Icons are decorative here; the text says the same thing. */}
            <span aria-hidden className="contents">
              {leading ? leading.icon : value && renderIcon?.(value)}
            </span>
            <span className="truncate">{leading ? leading.label : value || placeholder}</span>
          </span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-56 p-0">
        {/* Plain substring match (cmdk's fuzzy scorer is too loose). */}
        <Command
          filter={(_value, query, keywords) =>
            keywords?.some((k) => k.toLowerCase().includes(query.toLowerCase().trim())) ? 1 : 0
          }
        >
          <CommandInput placeholder={searchPlaceholder} value={search} onValueChange={setSearch} />
          <CommandList className="[scrollbar-width:thin]!">
            {leadingOptions.length > 0 && (
              <CommandGroup>
                {leadingOptions.map((option) => (
                  <CommandItem
                    key={option.value}
                    value={option.value}
                    keywords={[option.label]}
                    data-checked={option.value === selectedLeading}
                    onSelect={() => {
                      onLeadingSelect?.(option.value);
                      setOpen(false);
                    }}
                  >
                    <span aria-hidden className="contents">
                      {option.icon}
                    </span>
                    {option.label}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            <CommandGroup>
              {options.map((option) => (
                <CommandItem
                  key={option}
                  value={option}
                  keywords={[option]}
                  data-checked={!leading && option === value}
                  onSelect={() => pick(option)}
                >
                  <span aria-hidden className="contents">
                    {renderIcon?.(option)}
                  </span>
                  {option}
                </CommandItem>
              ))}
            </CommandGroup>
            {typed && !exactMatch && (
              <CommandGroup forceMount>
                {/* Always shown while typing, whatever the filter says. */}
                <CommandItem
                  value={`__use__${typed}`}
                  keywords={[typed]}
                  forceMount
                  onSelect={() => pick(typed)}
                >
                  <Plus className="h-4 w-4" />
                  Use &ldquo;{typed}&rdquo;
                </CommandItem>
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
