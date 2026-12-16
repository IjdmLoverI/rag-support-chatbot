import { z } from "zod";
import { getContainer } from "@/lib/container";
import { clientIp, errorJson, json, preflight, readJson, widgetCors } from "@/lib/http/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({
  botId: z.string().min(1).max(64),
  conversationId: z.string().uuid(),
  messageId: z.string().uuid(),
  value: z.enum(["up", "down", "none"]),
});

export async function OPTIONS(request: Request) {
  const container = await getContainer();
  return preflight(await widgetCors(request, container, null, true));
}

export async function POST(request: Request) {
  const container = await getContainer();
  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await readJson(request));
  } catch {
    const cors = await widgetCors(request, container, null, true);
    return errorJson(400, "bad_request", "Expected { botId, conversationId, messageId, value }.", cors.headers);
  }
  const cors = await widgetCors(request, container, body.botId);
  if (!cors.allowed) return errorJson(403, "origin_not_allowed", "This site is not allowed to use the assistant.", cors.headers);

  const ipHash = container.hashIp(clientIp(request, container.config.TRUST_PROXY));
  if (!container.limits.feedback.check(`feedback:${ipHash}`).allowed) {
    return errorJson(429, "rate_limited", "Too many requests.", cors.headers);
  }

  // Only the conversation that received the answer can rate it.
  const message = await container.repo.getMessage(body.messageId);
  if (!message || message.role !== "assistant" || message.conversationId !== body.conversationId) {
    return errorJson(404, "not_found", "Message not found.", cors.headers);
  }
  const value = body.value === "up" ? 1 : body.value === "down" ? -1 : 0;
  await container.repo.setFeedback(message.id, value);
  return json({ ok: true, value: body.value }, { headers: cors.headers });
}
