import type { ReactNode } from "react";
import { Navigate } from "react-router";
import { useActiveLocation, useIsSuperAdmin } from "../lib/location";

/** Platform setup: the super admin only. Inside RequireAuth. */
export function RequireSuperAdmin({ children }: { children: ReactNode }) {
  if (!useIsSuperAdmin()) return <Navigate to="/" replace />;
  return <>{children}</>;
}

/** The organization overview: admins of the active location's organization. Inside RequireAuth. */
export function RequireOrganizationAdmin({ children }: { children: ReactNode }) {
  if (!useActiveLocation()?.organization.isAdmin) return <Navigate to="/" replace />;
  return <>{children}</>;
}
