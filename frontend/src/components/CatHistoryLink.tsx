import { Link } from "react-router";
import { History } from "lucide-react";
import { cn } from "../lib/utils";

/**
 * A visible way to a cat's page (its history, recent shifts, notifications
 * and photos), next to the cat's name, which is also a link but doesn't look
 * like one to a new user.
 */
export default function CatHistoryLink({
  cat,
  className,
}: {
  cat: { id: number; name: string };
  className?: string;
}) {
  return (
    <Link
      to={`/cats/${cat.id}`}
      aria-label={`History for ${cat.name}`}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 text-sm font-normal text-action hover:underline",
        className,
      )}
    >
      <History className="size-4" aria-hidden="true" />
      History
    </Link>
  );
}
