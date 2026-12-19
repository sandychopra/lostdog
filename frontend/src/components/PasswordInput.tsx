import { useState, type ComponentProps } from "react";
import { Eye, EyeOff } from "lucide-react";
import { cn } from "../lib/utils";
import { Input } from "./ui/input";

/**
 * A password box with an eye button to show what was typed, since passwords
 * are easy to mistype on a phone keyboard. Takes the same props as Input
 * (including react-hook-form's register()).
 */
export function PasswordInput({ className, ...props }: ComponentProps<"input">) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <Input {...props} type={shown ? "text" : "password"} className={cn("pr-11", className)} />
      <button
        type="button"
        aria-label={shown ? "Hide password" : "Show password"}
        aria-pressed={shown}
        onClick={() => setShown((wasShown) => !wasShown)}
        className="absolute inset-y-0 right-0 grid w-11 cursor-pointer place-content-center rounded-r-md text-muted-foreground hover:text-brand focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        {shown ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}
