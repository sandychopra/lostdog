// The active location's id, read by the api.ts interceptor outside React.
// LocationProvider (location.tsx) keeps it in step with the chosen location.
let activeLocationId: number | null = null;

export function getActiveLocationId(): number | null {
  return activeLocationId;
}

export function setActiveLocationIdForApi(id: number | null) {
  activeLocationId = id;
}
