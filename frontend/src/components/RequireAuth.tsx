import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { authClient } from "../lib/auth-client";
import { useLocationContext } from "../lib/location";
import { useSignOut } from "../lib/useSignOut";
import AuthPageShell from "./AuthPageShell";
import ChooseLocationPage from "./ChooseLocationPage";
import { Button } from "./ui/button";

export const CHANGE_PASSWORD_PATH = "/account/password";

function Loading() {
  return (
    <main className="mx-auto max-w-sm px-6 py-16 text-center">
      <p>Loading...</p>
    </main>
  );
}

/** Signed in, but not a member of any location (yet, or any more). */
function NoLocations() {
  const signOut = useSignOut();
  return (
    <AuthPageShell title="No locations yet">
      <p className="text-sm text-muted-foreground">
        Your account is not part of any location right now. Ask an admin at your rescue to add you,
        then sign in again.
      </p>
      <Button variant="outline" className="mt-6 w-full" onClick={signOut}>
        Sign out
      </Button>
    </AuthPageShell>
  );
}

export default function RequireAuth({ children }: { children: ReactNode }) {
  const { data: session, isPending } = authClient.useSession();
  const { pathname } = useLocation();
  const { me, active, needsChoice, isLoading } = useLocationContext();

  if (isPending) return <Loading />;

  if (!session) {
    return <Navigate to="/login" replace />;
  }

  // An admin set a temporary password; nothing else is usable until the user
  // picks their own (the API refuses too — see the backend's requireAuth).
  if (session.user.mustChangePassword) {
    return pathname === CHANGE_PASSWORD_PATH ? (
      <>{children}</>
    ) : (
      <Navigate to={CHANGE_PASSWORD_PATH} replace />
    );
  }

  // Every page below works in a location; wait until one is chosen.
  if (isLoading || !me) return <Loading />;
  if (!active && pathname !== CHANGE_PASSWORD_PATH) {
    return needsChoice ? <ChooseLocationPage /> : <NoLocations />;
  }

  return <>{children}</>;
}
