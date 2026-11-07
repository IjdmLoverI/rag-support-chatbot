import { randomBytes } from "node:crypto";
import { z } from "zod";

const flag = (fallback: boolean) =>
  z
    .enum(["true", "false", "1", "0", "yes", "no", ""])
    .optional()
    .transform((v) => (v === undefined || v === "" ? fallback : ["true", "1", "yes"].includes(v)));

const optionalText = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() ? v.trim() : undefined));

const list = (fallback: string) =>
  z
    .string()
    .optional()
    .transform((v) =>
      (v ?? fallback)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    );

const schema = z.object({
  NODE_ENV: z.string().optional(),
  APP_URL: z.string().url().default("http://localhost:3201"),
  CUSTOMER_SITE_URL: z.string().url().default("http://localhost:3211"),
  DATABASE_PATH: z.string().default(".data/app.sqlite"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),

  BOT_ID: z.string().regex(/^[a-z0-9-]{2,40}$/).default("kitebird"),
  BOT_NAME: z.string().default("Kitebird Help"),
  COMPANY_NAME: z.string().default("Kitebird"),
  BOT_GREETING: z.string().default("Hi! I can answer questions about Kitebird bikes, orders and policies."),
  BOT_COLOR: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#0f766e"),
  WIDGET_ALLOWED_ORIGINS: list("http://localhost:3211"),

  LLM_PROVIDER: z.enum(["auto", "demo", "anthropic", "openai"]).default("auto"),
  LLM_MODEL: optionalText,
  LLM_EFFORT: z.enum(["low", "medium", "high", "xhigh", "max"]).default("low"),
  LLM_MAX_TOKENS: z.coerce.number().int().min(256).max(64000).default(4096),
  LLM_FALLBACKS: z.enum(["default", "off"]).default("default"),
  ANTHROPIC_API_KEY: optionalText,
  ANTHROPIC_BASE_URL: optionalText,
  OPENAI_API_KEY: optionalText,
  OPENAI_BASE_URL: optionalText,
  OPENAI_MODEL: z.string().default("gpt-5-mini"),
  DEMO_STREAM_DELAY_MS: z.coerce.number().int().min(0).max(500).default(18),

  EMBEDDINGS_PROVIDER: z.enum(["auto", "local", "hash", "openai"]).default("auto"),
  EMBEDDINGS_MODEL: z.string().default("Xenova/all-MiniLM-L6-v2"),
  OPENAI_EMBEDDINGS_MODEL: z.string().default("text-embedding-3-small"),
  MODEL_CACHE_DIR: z.string().default(".cache/models"),
  ALLOW_MODEL_DOWNLOAD: flag(true),

  ADMIN_EMAIL: optionalText,
  ADMIN_PASSWORD: optionalText,
  SESSION_SECRET: optionalText,

  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(10000).default(20),
  HANDOFF_LIMIT_PER_HOUR: z.coerce.number().int().min(1).max(10000).default(10),
  MAX_MESSAGE_CHARS: z.coerce.number().int().min(50).max(20000).default(1000),
  UPLOAD_MAX_MB: z.coerce.number().positive().max(100).default(10),
  URL_FETCH_ALLOW_PRIVATE: flag(false),
  INJECTION_FILTER: z.enum(["redact", "off"]).default("redact"),
  TRUST_PROXY: flag(false),

  NOTIFY_CHANNELS: list("slack,telegram,email"),
  SLACK_WEBHOOK_URL: optionalText,
  TELEGRAM_BOT_TOKEN: optionalText,
  TELEGRAM_CHAT_ID: optionalText,
  RESEND_API_KEY: optionalText,
  EMAIL_FROM: optionalText,
  EMAIL_TO: optionalText,
});

export type RawConfig = z.infer<typeof schema>;

export interface AppConfig extends RawConfig {
  appOrigin: string;
  isProduction: boolean;
  sessionSecret: string;
  /** True when the session secret was generated at boot (sessions end on restart). */
  sessionSecretEphemeral: boolean;
}

export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  // An empty value in .env ("LLM_MODEL=") means "use the default", not an empty string.
  const present = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined && v.trim() !== ""));
  const parsed = schema.safeParse(present);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  const raw = parsed.data;
  const isProduction = raw.NODE_ENV === "production";
  const ephemeral = !raw.SESSION_SECRET;
  return {
    ...raw,
    appOrigin: new URL(raw.APP_URL).origin,
    isProduction,
    sessionSecret: raw.SESSION_SECRET ?? randomBytes(32).toString("hex"),
    sessionSecretEphemeral: ephemeral,
  };
}
