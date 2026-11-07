import { z } from "zod";
import { ChatInputError } from "@/lib/chat/service";
import { getContainer } from "@/lib/container";
import { errorMessage } from "@/lib/guard/logger";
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
  const budget = limits.chatDaily.check("all");
  if (!budget.allowed) {
    logger.warn("chat.daily_limit_reached", { limit: config.CHAT_DAILY_LIMIT });
    return errorJson(429, "busy", "The assistant is very busy right now. Please try again later or leave your email for a person.", {
      ...cors.headers,
      "Retry-After": String(budget.retryAfterSeconds),
    });
  }

  const message = body.message.trim();
  if (!message) return errorJson(400, "empty_message", "Type a question first.", cors.headers);
  if (message.length > config.MAX_MESSAGE_CHARS) {
    return errorJson(
      413,
      "message_too_long",
      `Messages are limited to ${config.MAX_MESSAGE_CHARS} characters.`,
      cors.headers,
    );
  }
  if (!(await repo.getBot(body.botId))) return errorJson(404, "unknown_bot", "Unknown bot.", cors.headers);

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const event of chat.handle({
          botId: body.botId,
          conversationId: body.conversationId ?? null,
          message,
          origin: cors.origin,
          ipHash,
          signal: request.signal,
        })) {
          const { type, ...data } = event;
          controller.enqueue(encoder.encode(sseEvent(type, data)));
        }
      } catch (error) {
        logger.error("chat.stream_failed", { error: errorMessage(error) });
        const message = error instanceof ChatInputError ? error.message : "Something went wrong. Please try again.";
        controller.enqueue(encoder.encode(sseEvent("error", { message, handoffSuggested: true })));
      } finally {
        controller.close();
      }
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
