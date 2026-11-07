import { z } from "zod";
import { adminApiGuard } from "@/lib/auth/guard";
import { getContainer } from "@/lib/container";
import { errorJson, json, readJson } from "@/lib/http/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const origin = z
  .string()
  .trim()
  .refine((v) => {
    try {
      const u = new URL(v);
      return (u.protocol === "http:" || u.protocol === "https:") && u.origin === v.replace(/\/$/, "");
    } catch {
      return false;
    }
  }, "Each allowed origin must look like https://www.example.com");

const Body = z.object({
  botId: z.string().min(1).max(64),
  name: z.string().trim().min(2).max(60),
  greeting: z.string().trim().min(2).max(300),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a hex colour like #0f766e"),
  allowedOrigins: z.array(origin).max(20),
});

export async function PATCH(request: Request) {
  const denied = await adminApiGuard(request);
  if (denied) return denied;
  const { repo } = await getContainer();
  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await readJson(request));
  } catch (error) {
    const message = error instanceof z.ZodError ? (error.issues[0]?.message ?? "Invalid settings.") : "Invalid settings.";
    return errorJson(400, "bad_request", message);
  }
  const bot = await repo.getBot(body.botId);
  if (!bot) return errorJson(404, "not_found", "Bot not found.");
  const updated = {
    ...bot,
    name: body.name,
    greeting: body.greeting,
    color: body.color.toLowerCase(),
    allowedOrigins: [...new Set(body.allowedOrigins.map((o) => new URL(o).origin))],
  };
  await repo.upsertBot(updated);
  return json({ ok: true, bot: updated });
}
