import type { AppConfig } from "@/lib/config";
import type { Repository } from "@/lib/db/repository";
import type { NotifyChannel, TicketRecord } from "@/lib/db/types";
import { errorMessage, type Logger } from "@/lib/guard/logger";
import {
  EmailNotifier,
  formatTicketMessage,
  OutboxOnlyNotifier,
  SlackNotifier,
  TelegramNotifier,
  type Notifier,
} from "@/lib/handoff/notifiers";

export interface HandoffInput {
  botId: string;
  conversationId: string | null;
  email: string;
  name: string | null;
  question: string;
}

export function createNotifiers(config: AppConfig, fetchImpl: typeof fetch = fetch): Notifier[] {
  const channels = config.NOTIFY_CHANNELS.filter((c): c is NotifyChannel => ["slack", "telegram", "email"].includes(c));
  return channels.map((channel) => {
    if (channel === "slack" && config.SLACK_WEBHOOK_URL) return new SlackNotifier(config.SLACK_WEBHOOK_URL, fetchImpl);
    if (channel === "telegram" && config.TELEGRAM_BOT_TOKEN && config.TELEGRAM_CHAT_ID) {
      return new TelegramNotifier(config.TELEGRAM_BOT_TOKEN, config.TELEGRAM_CHAT_ID, fetchImpl);
    }
    if (channel === "email" && config.RESEND_API_KEY && config.EMAIL_FROM && config.EMAIL_TO) {
      return new EmailNotifier({ apiKey: config.RESEND_API_KEY, from: config.EMAIL_FROM, to: config.EMAIL_TO }, fetchImpl);
    }
    return new OutboxOnlyNotifier(channel);
  });
}

export class HandoffService {
  constructor(
    private readonly deps: {
      repo: Repository;
      notifiers: Notifier[];
      logger: Logger;
      now: () => Date;
      appUrl: string;
    },
  ) {}

  get channels(): { channel: NotifyChannel; live: boolean }[] {
    return this.deps.notifiers.map((n) => ({ channel: n.channel, live: n.live }));
  }

  async createTicket(input: HandoffInput): Promise<TicketRecord> {
    const { repo, now, logger } = this.deps;
    let conversationId: string | null = null;
    let transcript: TicketRecord["transcript"] = [];
    if (input.conversationId) {
      const conversation = await repo.getConversation(input.conversationId);
      if (conversation && conversation.botId === input.botId) {
        conversationId = conversation.id;
        transcript = (await repo.listMessages(conversation.id))
          .slice(-20)
          .map((m) => ({ role: m.role, content: m.content, createdAt: m.createdAt }));
      }
    }
    const ticket = await repo.createTicket({
      conversationId,
      botId: input.botId,
      email: input.email,
      name: input.name,
      question: input.question,
      transcript,
      createdAt: now().toISOString(),
    });
    logger.info("handoff.created", { ticket: ticket.ref, conversationId, email: input.email });
    await this.notify(ticket);
    return ticket;
  }

  /** Every channel gets an outbox row: "sent", "failed" with the reason, or "demo". */
  private async notify(ticket: TicketRecord): Promise<void> {
    const message = formatTicketMessage(ticket, this.deps.appUrl);
    await Promise.all(
      this.deps.notifiers.map(async (notifier) => {
        let status: "demo" | "sent" | "failed" = notifier.live ? "sent" : "demo";
        let error: string | null = null;
        try {
          await notifier.send(ticket, message);
        } catch (e) {
          status = "failed";
          error = errorMessage(e);
          this.deps.logger.warn("handoff.notify_failed", { channel: notifier.channel, ticket: ticket.ref, error });
        }
        await this.deps.repo.addOutbox({
          channel: notifier.channel,
          ticketId: ticket.id,
          subject: message.subject,
          body: message.text,
          status,
          error,
          createdAt: this.deps.now().toISOString(),
        });
      }),
    );
  }
}
