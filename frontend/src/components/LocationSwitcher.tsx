import { Fragment } from "react";
import { useNavigate } from "react-router";
import { Check, ChevronDown, MapPin } from "lucide-react";
import { useLocationContext, type AccessibleOrganization } from "../lib/location";
import { cn } from "../lib/utils";
import OrganizationLogo from "./OrganizationLogo";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

/** Organizations that have at least one location the user can enter. */
function withLocations(organizations: AccessibleOrganization[]) {
  return organizations.filter((org) => org.locations.length > 0);
}

/**
 * The active location under "Biscuits" in the banner. Someone who works at
 * one location just sees its name; anyone with more gets a menu of them,
 * grouped by organization. Switching goes Home, since the page open now
 * (a cat, a report) belongs to the old location.
 */
export default function LocationSwitcher({ className }: { className?: string }) {
  const { me, active, setActiveLocationId } = useLocationContext();
  const navigate = useNavigate();
  if (!me || !active) return null;

  const organizations = withLocations(me.organizations);
  const count = organizations.reduce((n, org) => n + org.locations.length, 0);
  const showOrganization = organizations.length > 1;
  const label = (
    <>
      {active.organization.logoVersion ? (
        <OrganizationLogo organization={active.organization} className="size-4" />
      ) : (
        <MapPin className="size-4 shrink-0 text-rose" aria-hidden />
      )}
      <span className="truncate">
        {showOrganization && `${active.organization.name} · `}
        {active.name}
      </span>
    </>
  );

  if (count <= 1) {
    return (
      <span
        className={cn(
          "flex min-w-0 items-center gap-1 text-sm font-medium text-white/90",
          className,
        )}
      >
        {label}
      </span>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Location: ${active.name}. Switch location`}
        className={cn(
          "flex min-w-0 cursor-pointer items-center gap-1 rounded-md text-sm font-medium text-white/90 hover:text-white focus-visible:ring-2 focus-visible:ring-rose focus-visible:outline-none",
          className,
        )}
      >
        {label}
        <ChevronDown className="size-4 shrink-0" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-[70vh] min-w-56 overflow-y-auto">
        {organizations.map((org, index) => (
          <Fragment key={org.id}>
            {index > 0 && <DropdownMenuSeparator />}
            <DropdownMenuLabel className="text-sm font-semibold text-muted-foreground">
              {org.name}
            </DropdownMenuLabel>
            {org.locations.map((location) => {
              const current = location.id === active.id;
              return (
                <DropdownMenuItem
                  key={location.id}
                  aria-current={current ? "true" : undefined}
                  onSelect={() => {
                    if (current) return;
                    setActiveLocationId(location.id);
                    navigate("/");
                  }}
                >
                  <Check className={cn("size-4", !current && "invisible")} aria-hidden />
                  {location.name}
                </DropdownMenuItem>
              );
            })}
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
