import { Resend } from "resend";

export interface EmailMessage {
  subject: string;
  text: string;
  /** Optional HTML copy; mail apps that can't show HTML fall back to `text`. */
  html?: string;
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

export function withNoReplyFooterHtml(html: string): string {
  return `${html}<hr style="margin-top:24px;border:none;border-top:1px solid #e5e7eb"><p style="font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#6b7280">${NO_REPLY_FOOTER}</p>`;
}

class ConsoleMailer implements Mailer {
  async send(message: EmailMessage): Promise<void> {
    console.log(
      `[mailer] (not sent — console mailer)\nTo: ${message.to ?? "(default recipient)"}\nSubject: ${message.subject}\n\n${withNoReplyFooter(message.text)}`,
    );
  }
}

/** The slice of the Resend client this mailer uses, so tests can stub it. */
export interface ResendClient {
  emails: Pick<Resend["emails"], "send">;
}

export class ResendMailer implements Mailer {
  constructor(
    private readonly client: ResendClient,
    private readonly from: string,
    private readonly to: string,
  ) {}

  async send(message: EmailMessage): Promise<void> {
    // Resend reports failures (bad key, quota exceeded, ...) as `{ error }`
    // instead of throwing; the outbox relies on a throw to record the failure
    // and retry, so turn it into one.
    const { error } = await this.client.emails.send({
      to: message.to ?? this.to,
      from: this.from,
      subject: message.subject,
      text: withNoReplyFooter(message.text),
      ...(message.html ? { html: withNoReplyFooterHtml(message.html) } : {}),
    });
    if (error) {
      throw new Error(`Resend: ${error.name}: ${error.message}`);
    }
  }
}

/**
 * Resend only when fully configured and never under `bun test` (which sets
 * NODE_ENV=test), so a developer's real key can't make tests email the Google
 * Group. Anything else falls back to logging.
 */
export function createMailer(env: NodeJS.ProcessEnv = process.env): Mailer {
  const { RESEND_API_KEY, EMAIL_FROM, NOTIFICATION_TO, NODE_ENV } = env;
  if (NODE_ENV !== "test" && RESEND_API_KEY && EMAIL_FROM && NOTIFICATION_TO) {
    return new ResendMailer(new Resend(RESEND_API_KEY), EMAIL_FROM, NOTIFICATION_TO);
  }
  return new ConsoleMailer();
}

export const mailer: Mailer = createMailer();
