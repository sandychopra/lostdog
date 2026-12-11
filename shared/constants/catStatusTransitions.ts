import { CatStatus } from "./catStatus.ts";

// Valid targets for a status change from the Cats page's Change Status
// (backend/src/lib/catStatus.ts is the enforcement authority; the frontend
// imports this same table to build its options). PickedUp goes through
// confirmPickup rather than changeCatStatus — the status route sends it there —
// and from here needs no scheduled pickup, so a cat adopted and taken home in
// one visit can go straight to Picked Up.
export const VALID_STATUS_TRANSITIONS: Record<CatStatus, CatStatus[]> = {
  [CatStatus.Available]: [CatStatus.PendingAdoption, CatStatus.Adopted, CatStatus.PickedUp],
  [CatStatus.PendingAdoption]: [CatStatus.Adopted, CatStatus.Available, CatStatus.PickedUp],
  [CatStatus.Adopted]: [CatStatus.Available, CatStatus.PickedUp],
  [CatStatus.PickedUp]: [],
};
