import { randomUUID } from "node:crypto";
import type { Repository } from "@/lib/db/repository";
import type { AnswerMode, BotRecord, Citation, ConversationRecord } from "@/lib/db/types";
import { sourceHref } from "@/lib/format";
import { errorMessage, type Logger } from "@/lib/guard/logger";
import { parseCitations } from "@/lib/llm/citations";
import { notFoundAnswer } from "@/lib/llm/extractive";
import { readReply, readReplyStart } from "@/lib/llm/no-answer";
import type { ChatTurn } from "@/lib/llm/prompt";
import { ProviderRefusalError, type AnswerProvider, type AnswerUsage } from "@/lib/llm/types";
import type { HybridRetriever, RetrievalConfidence, RetrievedPassage } from "@/lib/search/retriever";
import { tokenize } from "@/lib/search/tokenize";

export interface SourceRef {
  n: number;
  chunkId: string;
  documentId: string;
  title: string;
  section: string;
  url: string;
}

export type ChatEvent =
  | {
      type: "meta";
      conversationId: string;
      messageId: string;
      mode: AnswerMode;
      modeLabel: string;
      sources: SourceRef[];
    }
  | { type: "delta"; text: string }
  /** `answered` is null for small talk: neither answered from the docs nor missing from them. */
  | { type: "done"; answered: boolean | null; text: string; citations: Citation[]; handoffSuggested: boolean }
  | { type: "error"; message: string; handoffSuggested: boolean };

export interface ChatInput {
  botId: string;
  conversationId?: string | null;
  message: string;
  origin: string | null;
  ipHash: string | null;
  signal?: AbortSignal;
}

export class ChatInputError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export interface ChatServiceDeps {
  repo: Repository;
  retriever: HybridRetriever;
  provider: AnswerProvider;
  logger: Logger;
  now: () => Date;
  appUrl: string;
  passageCount?: number;
}

const REFUSAL_TEXT =
  "I can't help with that one here. If it's about your order or your bike, a person from our support team can take it from here.";
const FAILURE_TEXT =
  "Sorry, I'm having trouble answering right now. Leave your email and a person from our support team will follow up.";

const GREETING = /^\W*(hi|hello|hey|good (morning|afternoon|evening))( there| again)?\W*$/i;
const THANKS = /^\W*(ok(ay)?|great|perfect)?\W*(thanks|thank you|thx|cheers)( a lot| very much| so much)?\W*$/i;

/** A reply to a bare greeting or thank-you, which is not a question the docs could cover. */
export function smallTalk(message: string, companyName: string): string | null {
  if (GREETING.test(message)) return `Hi! Ask me anything about ${companyName}. I answer from the help centre and show you where each answer comes from.`;
  if (THANKS.test(message)) return "You're welcome! Is there anything else I can help with?";
  return null;
}

const CONTINUATION = /^\s*(and|but|also|or|so|then|what about|how about|same (for|with))\b/i;
// "there" and "that" are left out: "is there a warranty?" and "is it true that..." stand alone.
const ANAPHOR = /\b(it|its|this|these|those|they|them|one|ones)\b/i;

/**
 * True when a message leans on the previous question: it opens like a continuation ("and on the
 * Fold?", "what about the Trail?"), has no topic words at all ("why?"), or points back with a
 * pronoun and has little of its own ("how long does it take?"). Ordinary short questions such as
 * "How do I return my bike?" stand alone; borrowing for them pulls in passages for the old topic.
 */
export function isFollowUp(message: string): boolean {
  if (CONTINUATION.test(message)) return true;
  const terms = tokenize(message).length;
  return terms === 0 || (terms <= 2 && ANAPHOR.test(message));
}

/** Follow-ups borrow the previous question so retrieval has context; anything else is searched as asked. */
export function retrievalQuery(message: string, history: ChatTurn[]): string {
  if (!isFollowUp(message)) return message;
  const previous = [...history].reverse().find((t) => t.role === "user");
  return previous ? `${previous.content} ${message}` : message;
}

/** The extractive demo needs a confident match; an LLM gets the looser gate and may still decline. */
export function passesGate(provider: AnswerProvider, confidence: RetrievalConfidence): boolean {
  return provider.id === "demo" ? confidence.answerable : confidence.relevant;
}

function citationFor(n: number, sources: SourceRef[]): Citation {
  const s = sources[n - 1] as SourceRef;
  return { n, chunkId: s.chunkId, documentId: s.documentId, title: s.title, section: s.section };
}

function* words(text: string): Generator<string> {
  for (const piece of text.match(/\S+\s*/g) ?? []) yield piece;
}

export class ChatService {
  constructor(private readonly deps: ChatServiceDeps) {}

  get provider(): AnswerProvider {
    return this.deps.provider;
  }

  private async conversationFor(input: ChatInput, bot: BotRecord): Promise<ConversationRecord> {
    const { repo, now } = this.deps;
    if (input.conversationId) {
      const existing = await repo.getConversation(input.conversationId);
      if (existing && existing.botId === bot.id) return existing;
    }
    const at = now().toISOString();
    const conversation: ConversationRecord = {
      id: randomUUID(),
      botId: bot.id,
      origin: input.origin,
      ipHash: input.ipHash,
      createdAt: at,
      updatedAt: at,
    };
    await repo.createConversation(conversation);
    return conversation;
  }

  async *handle(input: ChatInput): AsyncGenerator<ChatEvent> {
    const { repo, retriever, provider, logger, now } = this.deps;
    const started = Date.now();
    const bot = await repo.getBot(input.botId);
    if (!bot) throw new ChatInputError("Unknown bot.", 404);

    const conversation = await this.conversationFor(input, bot);
    const history: ChatTurn[] = (await repo.listMessages(conversation.id)).map((m) => ({
      role: m.role,
      content: m.content,
      answered: m.answered,
    }));

    const userMessageId = randomUUID();
    await repo.addMessage({
      id: userMessageId,
      conversationId: conversation.id,
      role: "user",
      content: input.message,
      createdAt: now().toISOString(),
      replyTo: null,
      answered: null,
      mode: null,
      citations: [],
      retrieved: [],
      latencyMs: null,
    });

    const chat = smallTalk(input.message, bot.companyName);
    if (chat) {
      const messageId = randomUUID();
      yield { type: "meta", conversationId: conversation.id, messageId, mode: "none", modeLabel: provider.label, sources: [] };
      yield { type: "delta", text: chat };
      await this.saveAssistant(messageId, conversation.id, userMessageId, chat, null, null, [], [], started);
      yield { type: "done", answered: null, text: chat, citations: [], handoffSuggested: false };
      return;
    }

    const retrieval = await retriever.search(retrievalQuery(input.message, history), {
      limit: this.deps.passageCount ?? 5,
    });
    const sources: SourceRef[] = retrieval.passages.map((p, i) => ({
      n: i + 1,
      chunkId: p.chunkId,
      documentId: p.documentId,
      title: p.documentTitle,
      section: p.section,
      url: `${this.deps.appUrl}${sourceHref(p.chunkId, p.documentId)}`,
    }));

    const assistantId = randomUUID();
    const gate = passesGate(provider, retrieval.confidence);
    const mode: AnswerMode = gate ? provider.id : "none";
    yield {
      type: "meta",
      conversationId: conversation.id,
      messageId: assistantId,
      mode,
      modeLabel: provider.label,
      sources,
    };

    let answered = gate;
    let text = "";
    let pending = "";
    let decided = false;
    let failure: string | null = null;
    let usage: AnswerUsage | null = null;
    let firstTokenMs: number | null = null;
    const asked = Date.now();
    /** For the log: null in demo mode, without a model call, and when the visitor left before the end. */
    const llm = () => (usage ? { ...usage, firstTokenMs, ms: Date.now() - asked } : null);

    if (answered) {
      try {
        for await (const event of provider.stream({
          question: input.message,
          history,
          passages: retrieval.passages,
          context: { botName: bot.name, companyName: bot.companyName },
          signal: input.signal,
        })) {
          if (event.type === "usage") {
            usage = event.usage;
            continue;
          }
          firstTokenMs ??= Date.now() - asked;
          if (decided) {
            text += event.text;
            yield { type: "delta", text: event.text };
            continue;
          }
          // Hold back the first characters until we know whether the model said NO_ANSWER.
          pending += event.text;
          const start = readReplyStart(pending, false);
          if (start) {
            decided = true;
            answered = !start.declined;
            text = start.text;
            yield { type: "delta", text };
          }
        }
        if (!decided) {
          const start = readReplyStart(pending, true);
          answered = !start?.declined;
          text = start?.text ?? "";
          if (text) yield { type: "delta", text };
        }
        const reply = readReply(text);
        // An empty reply answers nothing either.
        if (reply.declined || !reply.text.trim()) answered = false;
        text = reply.text;
      } catch (error) {
        // A client that went away aborts the provider call; that is not a provider failure.
        if (!input.signal?.aborted) {
          answered = false;
          failure = error instanceof ProviderRefusalError ? REFUSAL_TEXT : FAILURE_TEXT;
          logger.error("chat.provider_error", {
            conversationId: conversation.id,
            provider: provider.id,
            error: errorMessage(error),
            llm: llm(),
          });
        }
      }
    }

    if (input.signal?.aborted) {
      // Nobody is listening any more. Keep what was written, marked as neither answered nor
      // unanswered, so analytics count it in neither and the transcript shows it was cut off.
      const partial = parseCitations(text.trim(), sources.length);
      const citations = partial.used.map((n) => citationFor(n, sources));
      await this.saveAssistant(assistantId, conversation.id, userMessageId, partial.text, null, mode, citations, retrieval.passages, started);
      logger.info("chat.abandoned", { conversationId: conversation.id, mode, chars: partial.text.length, ms: Date.now() - started });
      return;
    }

    if (failure) {
      await this.saveAssistant(assistantId, conversation.id, userMessageId, failure, false, mode, [], retrieval.passages, started);
      yield { type: "error", message: failure, handoffSuggested: true };
      return;
    }

    if (!answered && !text.trim()) {
      text = notFoundAnswer(bot.companyName);
      for (const w of words(text)) yield { type: "delta", text: w };
    }

    const parsed = parseCitations(text, sources.length);
    const citations: Citation[] = answered ? parsed.used.map((n) => citationFor(n, sources)) : [];
    const finalText = answered ? parsed.text : text.trim();

    await this.saveAssistant(assistantId, conversation.id, userMessageId, finalText, answered, mode, citations, retrieval.passages, started);
    logger.info("chat.answer", {
      conversationId: conversation.id,
      question: input.message,
      answered,
      mode,
      coverage: Number(retrieval.confidence.coverage.toFixed(3)),
      topCosine: retrieval.confidence.topCosine === null ? null : Number(retrieval.confidence.topCosine.toFixed(3)),
      cited: citations.map((c) => c.n),
      // An answer that names no passage cannot be checked by the visitor.
      uncited: answered && !citations.length,
      llm: llm(),
      ms: Date.now() - started,
    });
    yield { type: "done", answered, text: finalText, citations, handoffSuggested: !answered };
  }

  private async saveAssistant(
    id: string,
    conversationId: string,
    replyTo: string,
    content: string,
    /** null: small talk, or the visitor left before the answer finished. */
    answered: boolean | null,
    /** null: small talk. */
    mode: AnswerMode | null,
    citations: Citation[],
    passages: RetrievedPassage[],
    started: number,
  ): Promise<void> {
    const at = this.deps.now().toISOString();
    await this.deps.repo.addMessage({
      id,
      conversationId,
      role: "assistant",
      content,
      createdAt: at,
      replyTo,
      answered,
      mode,
      citations,
      retrieved: passages.map((p) => ({ chunkId: p.chunkId, score: Number(p.score.toFixed(5)) })),
      latencyMs: Date.now() - started,
    });
    await this.deps.repo.touchConversation(conversationId, at);
  }
}
