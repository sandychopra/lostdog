import sgMail from "@sendgrid/mail";

export interface EmailMessage {
  subject: string;
  text: string;
  /** Overrides the default recipient, e.g. a password-reset email to one user. */
  to?: string;
}

// Notifications go to the one configured address (the Google Group in
// production), so the default recipient lives in the Mailer; a message only
// names its own `to` when it's meant for one person.
export interface Mailer {
  send(message: EmailMessage): Promise<void>;
}

// Emails come from a no-reply address (EMAIL_FROM), so every one says so.
export const NO_REPLY_FOOTER =
  "This is an automated message from the 7 Corners Cats app — please don't reply to this email.";

export function withNoReplyFooter(text: string): string {
  return `${text}\n\n-- \n${NO_REPLY_FOOTER}`;
}

class ConsoleMailer implements Mailer {
  async send(message: EmailMessage): Promise<void> {
    console.log(
      `[mailer] (not sent — console mailer)\nTo: ${message.to ?? "(default recipient)"}\nSubject: ${message.subject}\n\n${withNoReplyFooter(message.text)}`,
    );
  }
}

class SendGridMailer implements Mailer {
  constructor(
    apiKey: string,
    private readonly from: string,
    private readonly to: string,
  ) {
    sgMail.setApiKey(apiKey);
  }

  async send(message: EmailMessage): Promise<void> {
    await sgMail.send({
      to: message.to ?? this.to,
      from: this.from,
      subject: message.subject,
      text: withNoReplyFooter(message.text),
    });
  }
}

/**
 * SendGrid only when fully configured and never under `bun test` (which sets
 * NODE_ENV=test), so a developer's real key can't make tests email the Google
 * Group. Anything else falls back to logging.
 */
export function createMailer(env: NodeJS.ProcessEnv = process.env): Mailer {
  const { SENDGRID_API_KEY, EMAIL_FROM, NOTIFICATION_TO, NODE_ENV } = env;
  if (NODE_ENV !== "test" && SENDGRID_API_KEY && EMAIL_FROM && NOTIFICATION_TO) {
    return new SendGridMailer(SENDGRID_API_KEY, EMAIL_FROM, NOTIFICATION_TO);
  }
  return new ConsoleMailer();
}

export const mailer: Mailer = createMailer();
