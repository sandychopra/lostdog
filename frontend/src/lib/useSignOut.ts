import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { authClient } from "./auth-client";
import { resetActiveLocation } from "./location";

/**
 * Signs out and forgets everything loaded for this user, so the next person on
 * a shared device never sees it (cached queries and the active location).
 */
export function useSignOut() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return async () => {
    await authClient.signOut();
    resetActiveLocation();
    queryClient.clear();
    navigate("/login", { replace: true });
  };
}
