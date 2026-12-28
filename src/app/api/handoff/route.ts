import { z } from "zod";
import { getContainer } from "@/lib/container";
import { maskEmail, redactPii } from "@/lib/guard/pii";
import { badBody, errorJson, json, preflight, readJson, widgetCors } from "@/lib/http/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({
  botId: z.string().min(1).max(64),
  conversationId: z.string().uuid().nullish(),
  email: z.string().trim().max(200).pipe(z.email()),
  name: z.string().trim().max(120).optional(),
  question: z.string().trim().min(3).max(2000),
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
  } catch (error) {
    const cors = await widgetCors(request, container, null, true);
    const issue = error instanceof z.ZodError ? error.issues[0] : undefined;
    const field = issue?.path[0];
    const message =
      field === "email"
        ? "Please enter a valid email address."
        : field === "question"
          ? "Please describe your question (3 to 2000 characters)."
          : "Expected { botId, email, question }.";
    return badBody(error, message, cors.headers);
  }

  const cors = await widgetCors(request, container, body.botId);
  if (!cors.allowed) return errorJson(403, "origin_not_allowed", "This site is not allowed to use the assistant.", cors.headers);
  if (!(await container.repo.getBot(body.botId))) return errorJson(404, "unknown_bot", "Unknown bot.", cors.headers);

  const ipHash = container.clientKey(request);
  const limit = container.limits.handoff.check(`handoff:${ipHash}`);
  const daily = limit.allowed ? container.limits.handoffDaily.check("all") : null;
  if (daily && !daily.allowed) container.logger.warn("handoff.daily_limit_reached", { limit: container.config.HANDOFF_DAILY_LIMIT });
  if (!limit.allowed || !daily?.allowed) {
    return errorJson(429, "rate_limited", "Too many requests. Please try again later.", {
      ...cors.headers,
      "Retry-After": String(Math.max(limit.retryAfterSeconds, daily?.retryAfterSeconds ?? 0)),
    });
  }

  // A public demo keeps no contact details: strangers can sign in and read the inbox.
  const demo = container.config.PUBLIC_DEMO;
  const ticket = await container.handoff.createTicket({
    botId: body.botId,
    conversationId: body.conversationId ?? null,
    email: demo ? maskEmail(body.email) : body.email,
    name: body.name ? (demo ? `${body.name.slice(0, 1)}***` : body.name) : null,
    question: demo ? redactPii(body.question) : body.question,
  });
  return json({ ok: true, ticket: { id: ticket.id, ref: ticket.ref } }, { status: 201, headers: cors.headers });
}
