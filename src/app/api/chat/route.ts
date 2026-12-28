import { z } from "zod";
import { ChatInputError } from "@/lib/chat/service";
import { getContainer } from "@/lib/container";
import { errorMessage } from "@/lib/guard/logger";
import { redactPii } from "@/lib/guard/pii";
import { badBody, errorJson, preflight, readJson, widgetCors } from "@/lib/http/request";
import { sseEvent } from "@/lib/http/sse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({
  botId: z.string().min(1).max(64),
  conversationId: z.string().uuid().nullish(),
  message: z.string(),
});

export async function OPTIONS(request: Request) {
  const container = await getContainer();
  return preflight(await widgetCors(request, container, null, true));
}

export async function POST(request: Request) {
  const container = await getContainer();
  const { config, limits, chat, repo, logger } = container;

  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await readJson(request));
  } catch (error) {
    const cors = await widgetCors(request, container, null, true);
    return badBody(error, "Expected { botId, conversationId?, message }.", cors.headers);
  }

  const cors = await widgetCors(request, container, body.botId);
  if (!cors.allowed) return errorJson(403, "origin_not_allowed", "This site is not allowed to use the assistant.", cors.headers);

  const ipHash = container.clientKey(request);
  const limit = limits.chat.check(`chat:${ipHash}`);
  if (!limit.allowed) {
    return errorJson(429, "rate_limited", "Too many messages. Please wait a moment and try again.", {
      ...cors.headers,
      "Retry-After": String(limit.retryAfterSeconds),
    });
  }

  const typed = body.message.trim();
  if (!typed) return errorJson(400, "empty_message", "Type a question first.", cors.headers);
  if (typed.length > config.MAX_MESSAGE_CHARS) {
    return errorJson(
      413,
      "message_too_long",
      `Messages are limited to ${config.MAX_MESSAGE_CHARS} characters.`,
      cors.headers,
    );
  }
  if (!(await repo.getBot(body.botId))) return errorJson(404, "unknown_bot", "Unknown bot.", cors.headers);

  // Counted last, so requests that never reach the model cannot use the day's budget up.
  const budget = limits.chatDaily.check("all");
  if (!budget.allowed) {
    logger.warn("chat.daily_limit_reached", { limit: config.CHAT_DAILY_LIMIT });
    return errorJson(429, "busy", "The assistant is very busy right now. Please try again later or leave your email for a person.", {
      ...cors.headers,
      "Retry-After": String(budget.retryAfterSeconds),
    });
  }

  // On a public demo, emails, phone and card numbers are cut out before anything is stored. After
  // the length check, because the patterns are slow on very long text.
  const message = config.PUBLIC_DEMO ? redactPii(typed) : typed;

  const encoder = new TextEncoder();
  // One signal for "the visitor is gone", whether the request was aborted or the response
  // stream was cancelled; the chat service then saves the answer as abandoned.
  const gone = new AbortController();
  const onAbort = () => gone.abort();
  request.signal.addEventListener("abort", onAbort, { once: true });
  let closed = false;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (type: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(sseEvent(type, data)));
        } catch {
          closed = true;
          gone.abort();
        }
      };
      try {
        // Keep draining after a disconnect so the service reaches the point where it saves.
        for await (const event of chat.handle({
          botId: body.botId,
          conversationId: body.conversationId ?? null,
          message,
          origin: cors.origin,
          ipHash,
          signal: gone.signal,
        })) {
          const { type, ...data } = event;
          send(type, data);
        }
      } catch (error) {
        if (!gone.signal.aborted) {
          logger.error("chat.stream_failed", { error: errorMessage(error) });
          const message = error instanceof ChatInputError ? error.message : "Something went wrong. Please try again.";
          send("error", { message, handoffSuggested: true });
        }
      } finally {
        request.signal.removeEventListener("abort", onAbort);
        if (!closed) {
          closed = true;
          controller.close();
        }
      }
    },
    cancel() {
      closed = true;
      gone.abort();
    },
  });

  return new Response(stream, {
    headers: {
      ...cors.headers,
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
    },
  });
}
