import type { NotifyChannel, TicketRecord } from "@/lib/db/types";
import { plainText, truncate } from "@/lib/format";

export interface TicketMessage {
  subject: string;
  text: string;
}

export interface Notifier {
  readonly channel: NotifyChannel;
  /** False when the channel's keys are missing; its messages then go to the demo outbox. */
  readonly live: boolean;
  send(ticket: TicketRecord, message: TicketMessage): Promise<void>;
}

export class NotifyError extends Error {}

/** The visitor waits for the notifications, and the ticket is already saved: a slow channel is marked as failed. */
const TIMEOUT_MS = 10_000;
/** Telegram refuses messages over 4,096 characters. */
const TELEGRAM_MAX_CHARS = 4000;

/** One transcript turn as plain text: Markdown removed, list items on their own indented lines. */
function transcriptLine(role: "user" | "assistant", content: string): string {
  const lines = truncate(plainText(content), 600)
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const [first = "", ...rest] = lines;
  return [`${role === "user" ? "Customer" : "Bot"}: ${first}`, ...rest.map((l) => `  ${l}`)].join("\n");
}

export function formatTicketMessage(ticket: TicketRecord, appUrl: string): TicketMessage {
  const recent = ticket.transcript
    .slice(-6)
    .map((l) => transcriptLine(l.role, l.content))
    .join("\n");
  const lines = [
    `New handoff ${ticket.ref} from ${ticket.name ? `${ticket.name} <${ticket.email}>` : ticket.email}`,
    "",
    `Question: ${ticket.question}`,
  ];
  if (recent) lines.push("", "Recent conversation:", recent);
  lines.push("", `Open in the inbox: ${appUrl}/admin/inbox?ticket=${ticket.id}`);
  return { subject: `[${ticket.ref}] ${ticket.question.replace(/\s+/g, " ").slice(0, 80)}`, text: lines.join("\n") };
}

async function expectOk(response: Response, channel: string): Promise<void> {
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new NotifyError(`${channel} answered HTTP ${response.status}${body ? `: ${body.slice(0, 200)}` : ""}`);
  }
}

/**
 * Slack reads <!channel>, <@user> and <url|label> in message text as mentions and links. Visitors
 * write the ticket text, so the three control characters are escaped as Slack documents.
 */
export function escapeSlack(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export class SlackNotifier implements Notifier {
  readonly channel = "slack" as const;
  readonly live = true;
  constructor(
    private readonly webhookUrl: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async send(_ticket: TicketRecord, message: TicketMessage): Promise<void> {
    const response = await this.fetchImpl(this.webhookUrl, {
      method: "POST",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        text: `*${escapeSlack(message.subject)}*\n${escapeSlack(message.text)}`,
        unfurl_links: false,
        unfurl_media: false,
      }),
    });
    await expectOk(response, "Slack");
  }
}

/** Cuts a long message in the middle of the conversation and keeps its last line, the inbox link. */
function fitTelegram(message: TicketMessage): string {
  const text = `${message.subject}\n\n${message.text}`;
  if (text.length <= TELEGRAM_MAX_CHARS) return text;
  const link = text.slice(text.lastIndexOf("\n") + 1);
  return `${truncate(text, TELEGRAM_MAX_CHARS - link.length - 2)}\n\n${link}`;
}

export class TelegramNotifier implements Notifier {
  readonly channel = "telegram" as const;
  readonly live = true;
  constructor(
    private readonly botToken: string,
    private readonly chatId: string,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly apiBase = "https://api.telegram.org",
  ) {}

  async send(_ticket: TicketRecord, message: TicketMessage): Promise<void> {
    const response = await this.fetchImpl(`${this.apiBase}/bot${this.botToken}/sendMessage`, {
      method: "POST",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "content-type": "application/json" },
      // Plain text on purpose: customer text is never interpreted as Markdown or HTML.
      body: JSON.stringify({ chat_id: this.chatId, text: fitTelegram(message), disable_web_page_preview: true }),
    });
    await expectOk(response, "Telegram");
  }
}

/** Email through the Resend HTTP API; any provider with a send endpoint fits the same shape. */
export class EmailNotifier implements Notifier {
  readonly channel = "email" as const;
  readonly live = true;
  constructor(
    private readonly options: { apiKey: string; from: string; to: string },
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly endpoint = "https://api.resend.com/emails",
  ) {}

  async send(ticket: TicketRecord, message: TicketMessage): Promise<void> {
    const response = await this.fetchImpl(this.endpoint, {
      method: "POST",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "content-type": "application/json", authorization: `Bearer ${this.options.apiKey}` },
      body: JSON.stringify({
        from: this.options.from,
        to: this.options.to.split(",").map((s) => s.trim()),
        reply_to: ticket.email,
        subject: message.subject,
        text: message.text,
      }),
    });
    await expectOk(response, "Email");
  }
}

/** Stand-in used in demo mode: nothing leaves the machine, the outbox page shows the message. */
export class OutboxOnlyNotifier implements Notifier {
  readonly live = false;
  constructor(readonly channel: NotifyChannel) {}
  async send(): Promise<void> {}
}
