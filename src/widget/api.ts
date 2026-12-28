import { SseParser } from "../lib/http/sse";

export interface WidgetConfig {
  botId: string;
  name: string;
  companyName: string;
  greeting: string;
  color: string;
  mode: string;
  modeLabel: string;
  demo: boolean;
  /** A demo open to strangers: contact details are masked and nobody writes back. */
  publicDemo: boolean;
  maxMessageChars: number;
}

export interface Source {
  n: number;
  chunkId: string;
  documentId: string;
  title: string;
  section: string;
  url: string;
}

export interface Citation {
  n: number;
  chunkId: string;
  title: string;
  section: string;
}

export type StreamEvent =
  | { type: "meta"; conversationId: string; messageId: string; mode: string; modeLabel: string; sources: Source[] }
  | { type: "delta"; text: string }
  | { type: "done"; answered: boolean | null; text: string; citations: Citation[]; handoffSuggested: boolean }
  | { type: "error"; message: string; handoffSuggested: boolean };

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function failure(response: Response): Promise<ApiError> {
  let message = `Request failed (${response.status}).`;
  try {
    const body = (await response.json()) as { message?: string };
    if (body.message) message = body.message;
  } catch {
    // Non-JSON error body.
  }
  return new ApiError(message, response.status);
}

export class WidgetApi {
  constructor(
    private readonly base: string,
    private readonly botId: string,
  ) {}

  async config(): Promise<WidgetConfig> {
    const response = await fetch(`${this.base}/api/widget/config?botId=${encodeURIComponent(this.botId)}`, {
      credentials: "omit",
    });
    if (!response.ok) throw await failure(response);
    return (await response.json()) as WidgetConfig;
  }

  async *chat(message: string, conversationId: string | null, signal: AbortSignal): AsyncGenerator<StreamEvent> {
    const response = await fetch(`${this.base}/api/chat`, {
      method: "POST",
      credentials: "omit",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ botId: this.botId, conversationId, message }),
      signal,
    });
    if (!response.ok || !response.body) throw await failure(response);
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    const parser = new SseParser();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      for (const raw of parser.push(value)) {
        yield { type: raw.event, ...JSON.parse(raw.data) } as StreamEvent;
      }
    }
  }

  async feedback(conversationId: string, messageId: string, value: "up" | "down" | "none"): Promise<void> {
    const response = await fetch(`${this.base}/api/feedback`, {
      method: "POST",
      credentials: "omit",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ botId: this.botId, conversationId, messageId, value }),
    });
    if (!response.ok) throw await failure(response);
  }

  async handoff(input: {
    conversationId: string | null;
    email: string;
    name: string;
    question: string;
  }): Promise<{ id: string; ref: string }> {
    const response = await fetch(`${this.base}/api/handoff`, {
      method: "POST",
      credentials: "omit",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ botId: this.botId, ...input, name: input.name || undefined }),
    });
    if (!response.ok) throw await failure(response);
    const body = (await response.json()) as { ticket: { id: string; ref: string } };
    return body.ticket;
  }
}
