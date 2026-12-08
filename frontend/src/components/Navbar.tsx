import { Link, NavLink, useLocation, useNavigate } from "react-router";
import { KeyRound, Lightbulb, LogOut, Mail, MessageSquareText, UserCog } from "lucide-react";
import { Role } from "shared/constants/role.ts";
import { authClient } from "../lib/auth-client";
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

export const NAV_ITEMS = [
  { to: "/", label: "Home" },
  { to: "/notifications", label: "Notifications" },
  { to: "/shift-reports", label: "Shift Reports" },
  { to: "/cats", label: "Cats" },
  { to: "/kennels", label: "Kennels" },
  { to: "/photos", label: "Photos" },
];

// Admin-only, now-and-then pages: in the account menu (and the phone More
// sheet) under an "Admin" heading, to keep the top bar short.
export const ADMIN_PAGES = [
  { to: "/users", label: "Users", icon: UserCog },
  { to: "/reminders", label: "Reminders", icon: Lightbulb },
  { to: "/email-settings", label: "Email settings", icon: Mail },
];

export function initialsOf(name: string | undefined): string {
  if (!name) return "";
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}

export function useSignOut() {
  const navigate = useNavigate();
  return async () => {
    await authClient.signOut();
    navigate("/login", { replace: true });
  };
}

const todayLabel = () =>
  new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });

/**
 * The navy banner with a gold rule, framed like the foundation's logo. On
 * phones it only identifies the app and the day (navigation is the bottom
 * bar); from md up it also carries the nav links and "New Report" (or "Edit Draft" when the user has
 * an open draft).
 */
export default function Navbar() {
  const { data: session } = authClient.useSession();
  const signOut = useSignOut();
  const reportShortcut = useReportShortcut();
  const ReportIcon = reportShortcut.icon;
  const { pathname } = useLocation();

  const items = session ? NAV_ITEMS : [];
  const isAdmin = session?.user.role === Role.Admin;

  return (
    <header className="border-b-4 border-gold bg-navy pt-[env(safe-area-inset-top)] text-white">
      <EnvironmentBanner />
      <nav className="mx-auto flex h-16 max-w-6xl items-center gap-4 pr-[max(1rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))] sm:px-6">
        <Link
          to="/"
          className="flex shrink-0 items-center gap-3 rounded-md focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none"
        >
          <img src="/logo.png" alt="" className="h-11 w-11" />
          <span className="flex flex-col leading-tight md:hidden lg:flex">
            <span className="font-display text-[1.05rem] font-semibold tracking-tight">
              Lost Dog &amp; Cat Rescue
            </span>
            <span className="text-xs text-white/70">{todayLabel()}</span>
          </span>
        </Link>

        <div className="hidden min-w-0 flex-1 items-center gap-1 md:flex">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/" || item.to === "/shift-reports"}
              className={({ isActive }) =>
                cn(
                  "rounded-full px-3 py-1.5 text-sm whitespace-nowrap text-white/80 hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-gold focus-visible:outline-none",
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
                "hidden bg-gold font-bold text-navy hover:opacity-90 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none md:inline-flex",
              )}
            >
              <ReportIcon className="size-4" />
              {reportShortcut.label}
            </Link>
          )}
          {session && (
            <>
              {/* Same menu on every screen size; on phones the 44px trigger is a comfortable tap target around the 36px circle. */}
              <DropdownMenu>
                <DropdownMenuTrigger
                  aria-label={`Account menu for ${session.user.name}`}
                  className="group grid size-11 cursor-pointer place-content-center rounded-full focus-visible:outline-none md:size-9"
                >
                  <span className="grid size-9 place-content-center rounded-full bg-white/15 text-sm font-bold group-hover:bg-white/25 group-focus-visible:ring-2 group-focus-visible:ring-gold">
                    {initialsOf(session.user.name)}
                  </span>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <div className="px-2 py-1.5 text-sm font-bold text-navy">{session.user.name}</div>
                  {isAdmin && (
                    <>
                      <div className="px-2 pt-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                        Admin
                      </div>
                      {ADMIN_PAGES.map(({ to, label, icon: Icon }) => (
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
