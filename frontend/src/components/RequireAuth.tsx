import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { authClient } from "../lib/auth-client";

export const CHANGE_PASSWORD_PATH = "/account/password";

export default function RequireAuth({ children }: { children: ReactNode }) {
  const { data: session, isPending } = authClient.useSession();
  const { pathname } = useLocation();

  if (isPending) {
    return (
      <main className="mx-auto max-w-sm px-6 py-16 text-center">
        <p>Loading...</p>
      </main>
    );
  }

  if (!session) {
    return <Navigate to="/login" replace />;
  }

  // An admin set a temporary password; nothing else is usable until the user
  // picks their own (the API refuses too — see the backend's requireAuth).
  if (session.user.mustChangePassword && pathname !== CHANGE_PASSWORD_PATH) {
    return <Navigate to={CHANGE_PASSWORD_PATH} replace />;
  }

  return <>{children}</>;
}
