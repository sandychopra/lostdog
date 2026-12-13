import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { LocationRole } from "shared/constants/locationRole.ts";
import { partnerRescueLabel } from "shared/constants/partnerRescue.ts";
import { api } from "./api";
import { getActiveLocationId, setActiveLocationIdForApi } from "./activeLocationId";
import { authClient } from "./auth-client";

/**
 * Which location (PetSmart store) the app is working in. Every API call
 * carries it as X-Location-Id (set by the interceptor in api.ts), and the
 * backend checks the user may enter it. Roles are per location: use
 * useIsLocationAdmin(), never a role on the user.
 */

export interface AccessibleLocation {
  id: number;
  name: string;
  slug: string;
  role: LocationRole;
}

export interface AccessibleOrganization {
  id: number;
  name: string;
  slug: string;
  /** "RCC": where cats go back to when they leave without being adopted. */
  partnerRescueName: string | null;
  /** Set when it has a logo; changes when the logo does. */
  logoVersion: string | null;
  isAdmin: boolean;
  locations: AccessibleLocation[];
}

export interface Me {
  user: { id: string; name: string; email: string; isSuperAdmin: boolean };
  organizations: AccessibleOrganization[];
}

/** The active location, with the organization it belongs to. */
export interface ActiveLocation extends AccessibleLocation {
  organization: {
    id: number;
    name: string;
    isAdmin: boolean;
    partnerRescueName: string | null;
    logoVersion: string | null;
  };
}

export interface LocationContextValue {
  me: Me | null;
  /** null while loading, signed out, before a choice, or when the user has no locations. */
  active: ActiveLocation | null;
  /** Several locations and none picked yet on this device: ask which. */
  needsChoice: boolean;
  isLoading: boolean;
  setActiveLocationId: (id: number) => void;
}

export const LocationContext = createContext<LocationContextValue>({
  me: null,
  active: null,
  needsChoice: false,
  isLoading: false,
  setActiveLocationId: () => {},
});

/** Query-string parameter that switches location, used by links in emails. */
export const LOCATION_PARAM = "location";

const storageKey = (userId: string) => `biscuits.location.${userId}`;

function readStored(userId: string): number | null {
  try {
    const raw = localStorage.getItem(storageKey(userId));
    return raw ? Number(raw) : null;
  } catch {
    return null;
  }
}

function writeStored(userId: string, locationId: number) {
  try {
    localStorage.setItem(storageKey(userId), String(locationId));
  } catch {
    // Private mode or blocked storage: the choice just isn't remembered.
  }
}

export function allLocations(me: Me | null): ActiveLocation[] {
  return (me?.organizations ?? []).flatMap((org) =>
    org.locations.map((location) => ({
      ...location,
      organization: {
        id: org.id,
        name: org.name,
        isAdmin: org.isAdmin,
        partnerRescueName: org.partnerRescueName,
        logoVersion: org.logoVersion,
      },
    })),
  );
}

/**
 * Loads /api/me once signed in and picks the active location: a `?location=`
 * link first, then the last one this user picked on this device, then their
 * only one. Someone with several and no choice yet gets `needsChoice` (see
 * RequireAuth). Switching clears every cached query, so nothing from one
 * location is ever shown in another.
 */
export function LocationProvider({ children }: { children: ReactNode }) {
  const { data: session } = authClient.useSession();
  const userId = session?.user.id ?? null;
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [chosenId, setChosenId] = useState<number | null>(null);

  const { data: me = null, isLoading } = useQuery({
    queryKey: ["me", userId],
    queryFn: async () => (await api.get<Me>("/api/me")).data,
    enabled: userId !== null,
    staleTime: 5 * 60 * 1000,
  });

  const locations = useMemo(() => allLocations(me), [me]);
  const linkedId = Number(searchParams.get(LOCATION_PARAM)) || null;

  const active = useMemo(() => {
    if (!me || !userId) return null;
    const byId = (id: number | null) => locations.find((l) => l.id === id) ?? null;
    return (
      byId(chosenId) ??
      byId(linkedId) ??
      byId(readStored(userId)) ??
      (locations.length === 1 ? locations[0]! : null)
    );
  }, [me, userId, locations, chosenId, linkedId]);
  const needsChoice = me !== null && active === null && locations.length > 1;

  // Set during render, before any child query runs with it.
  setActiveLocationIdForApi(active?.id ?? null);

  // Remember the choice on this device, and drop a `?location=` once followed
  // (the stored choice then keeps it).
  useEffect(() => {
    if (!active || !userId) return;
    writeStored(userId, active.id);
    if (searchParams.has(LOCATION_PARAM)) {
      const next = new URLSearchParams(searchParams);
      next.delete(LOCATION_PARAM);
      setSearchParams(next, { replace: true });
    }
  }, [active, userId, searchParams, setSearchParams]);

  const setActiveLocationId = useCallback(
    (id: number) => {
      if (id === getActiveLocationId()) return;
      setActiveLocationIdForApi(id);
      setChosenId(id);
      // Keep only who the user is; everything else belongs to the old location.
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== "me" });
    },
    [queryClient],
  );

  const value = useMemo(
    () => ({
      me,
      active,
      needsChoice,
      isLoading: userId !== null && isLoading,
      setActiveLocationId,
    }),
    [me, active, needsChoice, userId, isLoading, setActiveLocationId],
  );
  return <LocationContext.Provider value={value}>{children}</LocationContext.Provider>;
}

export function useLocationContext(): LocationContextValue {
  return useContext(LocationContext);
}

/** The location the app is working in (null before one is chosen). */
export function useActiveLocation(): ActiveLocation | null {
  return useContext(LocationContext).active;
}

/** Admin at the active location: its own admins, the organization's, and super admins. */
export function useIsLocationAdmin(): boolean {
  return useActiveLocation()?.role === LocationRole.Admin;
}

/** Where the active organization's cats go back to ("RCC"), for "Return to …". */
export function usePartnerName(): string {
  return partnerRescueLabel(useActiveLocation()?.organization.partnerRescueName);
}

/** Runs the platform: organizations, locations, and all feedback. */
export function useIsSuperAdmin(): boolean {
  return useContext(LocationContext).me?.user.isSuperAdmin ?? false;
}

/** A localStorage key for something remembered per location (e.g. the last reminder seen). */
export function useLocationStorageKey(base: string): string {
  const id = useActiveLocation()?.id;
  return id === undefined ? base : `${base}.${id}`;
}

/** Forgets the active location, e.g. on sign-out. */
export function resetActiveLocation() {
  setActiveLocationIdForApi(null);
}
