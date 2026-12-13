/**
 * The rescue an organization's cats go back to when they leave without being
 * adopted (Organization.partnerRescueName, e.g. "RCC"), for "Return to …".
 */
export function partnerRescueLabel(name: string | null | undefined): string {
  return name?.trim() || "the partner rescue";
}
