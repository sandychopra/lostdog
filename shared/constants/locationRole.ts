/**
 * A user's role at one location (LocationMembership.role). Org admins and
 * super admins act as Admin at every location they can enter, so check the
 * *effective* role (the request's `req.location.role` on the backend, the
 * active location's `role` on the frontend), not the membership row.
 */
export const LocationRole = {
  Volunteer: "Volunteer",
  Admin: "Admin",
} as const;

export type LocationRole = (typeof LocationRole)[keyof typeof LocationRole];
