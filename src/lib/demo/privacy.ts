import type { Repository } from "@/lib/db/repository";
import type { MessageRecord, TicketRecord } from "@/lib/db/types";
import { FICTIONAL_EMAILS, FICTIONAL_QUESTIONS } from "@/lib/demo/traffic";

export const HIDDEN_TEXT = "Hidden on the public demo";

const shown = (text: string) => (FICTIONAL_QUESTIONS.has(text) ? text : HIDDEN_TEXT);

/** The bot's replies stay: in demo mode they only quote the documents. */
const hideMessage = (m: MessageRecord): MessageRecord => (m.role === "user" ? { ...m, content: shown(m.content) } : m);

/** A visitor cannot forge a fictional address: on a public demo addresses are masked before they are stored. */
const isFictional = (t: TicketRecord) => FICTIONAL_EMAILS.has(t.email);

function hideTicket(t: TicketRecord): TicketRecord {
  if (isFictional(t)) return t;
  return {
    ...t,
    email: "hidden@example.com",
    name: null,
    question: HIDDEN_TEXT,
    transcript: t.transcript.map((l) => (l.role === "user" ? { ...l, content: shown(l.content) } : l)),
  };
}

/**
 * What the admin of a public demo reads from: everybody can sign in there, so whatever other
 * visitors typed is replaced. Only the fictional conversations keep their text.
 */
export function hideVisitorText(repo: Repository): Repository {
  const view: Partial<Repository> = {
    listMessages: async (id) => (await repo.listMessages(id)).map(hideMessage),
    getMessage: async (id) => {
      const message = await repo.getMessage(id);
      return message && hideMessage(message);
    },
    listConversations: async (limit, offset) =>
      (await repo.listConversations(limit, offset)).map((c) => ({ ...c, firstQuestion: c.firstQuestion && shown(c.firstQuestion) })),
    listTickets: async (status) => (await repo.listTickets(status)).map(hideTicket),
    getTicket: async (id) => {
      const ticket = await repo.getTicket(id);
      return ticket && hideTicket(ticket);
    },
    listOutbox: async (limit) => {
      const fictional = new Set((await repo.listTickets()).filter(isFictional).map((t) => t.id));
      return (await repo.listOutbox(limit)).map((o) =>
        o.ticketId && fictional.has(o.ticketId) ? o : { ...o, subject: HIDDEN_TEXT, body: HIDDEN_TEXT },
      );
    },
    getAnalytics: async (since, days) => {
      const a = await repo.getAnalytics(since, days);
      const hidden = a.unansweredQuestions.filter((q) => !FICTIONAL_QUESTIONS.has(q.question));
      const [latest] = hidden.map((q) => q.lastAskedAt).sort().reverse();
      return {
        ...a,
        unansweredQuestions: [
          ...a.unansweredQuestions.filter((q) => FICTIONAL_QUESTIONS.has(q.question)),
          ...(latest ? [{ question: HIDDEN_TEXT, count: hidden.reduce((n, q) => n + q.count, 0), lastAskedAt: latest }] : []),
        ],
        recentDownvotes: a.recentDownvotes.map((d) => ({ ...d, question: d.question && shown(d.question) })),
      };
    },
  };
  return Object.assign(Object.create(repo) as Repository, view);
}
