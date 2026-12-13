import type { ReactNode } from "react";
import { Navigate } from "react-router";
import { useIsLocationAdmin } from "../lib/location";

/** Admin pages of the active location (Users, Reminders, Email settings). Inside RequireAuth. */
export default function RequireLocationAdmin({ children }: { children: ReactNode }) {
  if (!useIsLocationAdmin()) return <Navigate to="/" replace />;
  return <>{children}</>;
}
