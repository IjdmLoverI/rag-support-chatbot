import { getContainer } from "@/lib/container";
import { errorJson, json, preflight, widgetCors } from "@/lib/http/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS(request: Request) {
  const container = await getContainer();
  return preflight(await widgetCors(request, container, null, true));
}

export async function GET(request: Request) {
  const container = await getContainer();
  const botId = new URL(request.url).searchParams.get("botId") ?? container.config.BOT_ID;
  const cors = await widgetCors(request, container, botId);
  if (!cors.allowed) return errorJson(403, "origin_not_allowed", "This site is not allowed to use the assistant.", cors.headers);
  const bot = await container.repo.getBot(botId);
  if (!bot) return errorJson(404, "unknown_bot", "Unknown bot.", cors.headers);
  return json(
    {
      botId: bot.id,
      name: bot.name,
      companyName: bot.companyName,
      greeting: bot.greeting,
      color: bot.color,
      mode: container.provider.id,
      modeLabel: container.provider.label,
      demo: container.provider.id === "demo",
      publicDemo: container.config.PUBLIC_DEMO,
      maxMessageChars: container.config.MAX_MESSAGE_CHARS,
    },
    { headers: cors.headers },
  );
}
