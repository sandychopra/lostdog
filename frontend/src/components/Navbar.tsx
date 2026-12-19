import { Link, NavLink, useLocation } from "react-router";
import {
  Building2,
  ChevronDown,
  KeyRound,
  Lightbulb,
  LogOut,
  Mail,
  MessageSquareText,
  Settings2,
  UserCog,
} from "lucide-react";
import { authClient } from "../lib/auth-client";
import { useSignOut } from "../lib/useSignOut";
import LocationSwitcher from "./LocationSwitcher";
import { useReportShortcut } from "../lib/useMyDraft";
import { cn } from "../lib/utils";
import EnvironmentBanner from "./EnvironmentBanner";
import { buttonVariants } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { useActiveLocation, useIsLocationAdmin, useIsSuperAdmin } from "../lib/location";

export const NAV_ITEMS = [
  { to: "/", label: "Home" },
  { to: "/notifications", label: "Notifications" },
  { to: "/shift-reports", label: "Shift Reports" },
  { to: "/cats", label: "Cats" },
  { to: "/kennels", label: "Kennels" },
  { to: "/photos", label: "Photos" },
];

// Admin-only, now-and-then pages: in the account menu (and the phone More
// sheet) under an "Admin" heading, to keep the top bar short. The location's
// own pages for its Admins, then the organization overview for org admins and
// platform setup for the super admin.
export const ADMIN_PAGES = [
  { to: "/users", label: "Users", icon: UserCog },
  { to: "/reminders", label: "Reminders", icon: Lightbulb },
  { to: "/email-settings", label: "Email settings", icon: Mail },
];
const ORGANIZATION_PAGE = { to: "/organization", label: "Organization", icon: Building2 };
const PLATFORM_PAGE = { to: "/admin/organizations", label: "Platform setup", icon: Settings2 };

/** The admin pages this user may open, for the account menu and More sheet. */
export function useAdminPages() {
  const isLocationAdmin = useIsLocationAdmin();
  const isSuperAdmin = useIsSuperAdmin();
  const isOrganizationAdmin = useActiveLocation()?.organization.isAdmin ?? false;
  return [
    ...(isLocationAdmin ? ADMIN_PAGES : []),
    ...(isOrganizationAdmin ? [ORGANIZATION_PAGE] : []),
    ...(isSuperAdmin ? [PLATFORM_PAGE] : []),
  ];
}

export function initialsOf(name: string | undefined): string {
  if (!name) return "";
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}

/**
 * The pine banner with a rose rule, framed like the Biscuits logo. On phones
 * and iPads in portrait it only identifies the app and the location, with the
 * location menu (navigation is the bottom bar); from lg (1024px) up it also
 * carries the nav links and "New Report" (or "Edit Draft" when the user has an
 * open draft). The six links need about 480px, so below lg they'd run under
 * the button.
 */
export default function Navbar() {
  const { data: session } = authClient.useSession();
  const signOut = useSignOut();
  const reportShortcut = useReportShortcut();
  const ReportIcon = reportShortcut.icon;
  const { pathname } = useLocation();

  const items = session ? NAV_ITEMS : [];
  const adminPages = useAdminPages();

  return (
    <header className="border-b-4 border-rose bg-brand pt-[env(safe-area-inset-top)] text-white">
      <EnvironmentBanner />
      <nav className="mx-auto flex h-20 max-w-6xl items-center gap-4 pr-[max(1rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))] sm:px-6">
        <div className="flex min-w-0 shrink items-center gap-3">
          <Link
            to="/"
            aria-label="Biscuits home"
            className="shrink-0 rounded-md focus-visible:ring-2 focus-visible:ring-rose focus-visible:outline-none"
          >
            <img src="/logo-mark.png" alt="" className="size-16" />
          </Link>
          <div className="flex min-w-0 flex-col gap-1 leading-tight">
            <Link
              to="/"
              tabIndex={-1}
              className="font-display text-2xl leading-none font-bold tracking-tight"
            >
              Biscuits
            </Link>
            {/* Which location the whole app is showing, and the menu to change it. */}
            {session && <LocationSwitcher className="max-w-48 lg:max-w-40" />}
          </div>
        </div>

        <div className="hidden min-w-0 flex-1 items-center gap-1 lg:flex">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/" || item.to === "/shift-reports"}
              className={({ isActive }) =>
                cn(
                  "rounded-full px-3 py-1.5 text-sm whitespace-nowrap text-white/80 hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-rose focus-visible:outline-none",
                  isActive && "bg-white/15 font-bold text-white",
                )
              }
            >
              {item.label}
            </NavLink>
          ))}
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-3">
          {session && (
            <Link
              to={reportShortcut.to}
              className={cn(
                buttonVariants(),
                "hidden bg-white font-bold text-brand hover:bg-cream focus-visible:ring-2 focus-visible:ring-rose focus-visible:outline-none lg:inline-flex",
              )}
            >
              <ReportIcon className="size-4" />
              {reportShortcut.label}
            </Link>
          )}
          {session && (
            <>
              {/* Same menu on every screen size; below lg the 44px trigger is a comfortable tap target around the 36px circle. */}
              <DropdownMenu>
                <DropdownMenuTrigger
                  aria-label={`Account menu for ${session.user.name}`}
                  className="group flex h-11 cursor-pointer items-center gap-1 rounded-full pl-1 text-white/80 hover:text-white focus-visible:outline-none lg:h-9"
                >
                  <span className="grid size-9 place-content-center rounded-full bg-white/15 text-sm font-bold text-white group-hover:bg-white/25 group-focus-visible:ring-2 group-focus-visible:ring-rose">
                    {initialsOf(session.user.name)}
                  </span>
                  {/* Says this opens a menu, not a profile page. */}
                  <ChevronDown className="size-4" aria-hidden />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <div className="px-2 py-1.5 text-sm font-bold text-brand">
                    {session.user.name}
                  </div>
                  {adminPages.length > 0 && (
                    <>
                      <div className="px-2 pt-1 text-sm font-semibold text-muted-foreground">
                        Admin
                      </div>
                      {adminPages.map(({ to, label, icon: Icon }) => (
                        <DropdownMenuItem key={to} asChild>
                          <Link to={to}>
                            <Icon className="size-4" />
                            {label}
                          </Link>
                        </DropdownMenuItem>
                      ))}
                      <DropdownMenuSeparator />
                    </>
                  )}
                  <DropdownMenuItem asChild>
                    <Link to="/feedback" state={{ from: pathname }}>
                      <MessageSquareText className="size-4" />
                      Feedback
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link to="/account/password">
                      <KeyRound className="size-4" />
                      Change password
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={signOut}>
                    <LogOut className="size-4" />
                    Sign out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
        </div>
      </nav>
    </header>
  );
}
