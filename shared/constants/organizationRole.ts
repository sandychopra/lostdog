/** A user's role in an organization (OrganizationMembership.role). Admin = admin at all its locations. */
export const OrganizationRole = {
  Admin: "Admin",
} as const;

export type OrganizationRole = (typeof OrganizationRole)[keyof typeof OrganizationRole];
