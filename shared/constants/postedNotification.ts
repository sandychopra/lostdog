/**
 * What a cat action (status change, return, readmit, move, pickup) posted to
 * Notifications, returned as `posted` so the app can say so afterwards.
 */
export const PostedEmail = {
  /** Will be emailed to the location's recipients. */
  WillSend: "will_send",
  /** This kind of email is switched off in the location's Email settings. */
  Off: "off",
  /** The location has no email recipients set. */
  NoRecipients: "no_recipients",
  /** This kind of notification is never emailed. */
  NotEmailed: "not_emailed",
} as const;
export type PostedEmail = (typeof PostedEmail)[keyof typeof PostedEmail];

export type PostedNotification = {
  id: number;
  type: string;
  locationId: number;
  locationName: string;
  email: PostedEmail;
};
