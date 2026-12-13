/**
 * Time zones a location can pick for the dates and times in its emails
 * (Location.timeZone). US zones, since every location is a PetSmart store.
 */
export const TIME_ZONES = [
  { value: "America/New_York", label: "Eastern" },
  { value: "America/Chicago", label: "Central" },
  { value: "America/Denver", label: "Mountain" },
  { value: "America/Phoenix", label: "Mountain (Arizona, no daylight saving)" },
  { value: "America/Los_Angeles", label: "Pacific" },
  { value: "America/Anchorage", label: "Alaska" },
  { value: "Pacific/Honolulu", label: "Hawaii" },
] as const;

export type TimeZone = (typeof TIME_ZONES)[number]["value"];

export const DEFAULT_TIME_ZONE: TimeZone = "America/New_York";
