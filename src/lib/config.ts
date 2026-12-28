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
  LLM_TIMEOUT_SECONDS: z.coerce.number().int().min(5).max(600).default(90),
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
  // Caps for all visitors together, whatever addresses they come from: they bound model spend and
  // notification volume even if per-visitor limits are dodged.
  CHAT_DAILY_LIMIT: z.coerce.number().int().min(1).max(1_000_000).default(2000),
  HANDOFF_DAILY_LIMIT: z.coerce.number().int().min(1).max(100_000).default(200),
  MAX_MESSAGE_CHARS: z.coerce.number().int().min(50).max(20000).default(1000),
  UPLOAD_MAX_MB: z.coerce.number().positive().max(100).default(10),
  URL_FETCH_ALLOW_PRIVATE: flag(false),
  INJECTION_FILTER: z.enum(["redact", "off"]).default("redact"),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(0),
  CLIENT_IP_HEADER: z
    .string()
    .regex(/^[A-Za-z0-9-]{1,64}$/, "a header name such as cf-connecting-ip")
    .transform((v) => v.toLowerCase())
    .optional(),

  // Fills an empty database with the sample help centre and two weeks of demo conversations.
  DEMO_DATA: flag(false),
  // Safe for strangers: read-only admin, paid keys ignored, personal data masked, periodic reset.
  PUBLIC_DEMO: flag(false),
  DEMO_RESET_HOURS: z.coerce.number().min(1).max(168).default(6),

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

/** The values shipped in .env.example. They are public, so a public deployment must not run with them. */
export const EXAMPLE_ADMIN_PASSWORD = "demo-admin-2026";
export const EXAMPLE_SESSION_SECRET = "local-dev-session-secret-change-me-0123456789abcdef";
const MIN_SECRET_LENGTH = 32;
const MIN_PASSWORD_LENGTH = 12;

export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "");
  return host === "localhost" || host.endsWith(".localhost") || host === "::1" || /^127\./.test(host);
}

/**
 * A production build served on a public URL refuses the published example secrets, a missing or
 * short session secret and a weak admin password. Local `next start` (APP_URL on localhost, as
 * the e2e suite runs it) keeps working with the demo values, on localhost only (see
 * auth/demo-secrets.ts). A public demo has a read-only admin, so its published password and a
 * session secret generated at boot are fine there.
 */
function assertDeployable(raw: RawConfig): void {
  if (raw.NODE_ENV !== "production" || isLoopbackHost(new URL(raw.APP_URL).hostname)) return;
  const problems: string[] = [];
  if (!raw.SESSION_SECRET) {
    if (!raw.PUBLIC_DEMO) problems.push("SESSION_SECRET is not set");
  }
  else if (raw.SESSION_SECRET === EXAMPLE_SESSION_SECRET) problems.push("SESSION_SECRET is the example value from .env.example");
  else if (raw.SESSION_SECRET.length < MIN_SECRET_LENGTH) problems.push(`SESSION_SECRET is shorter than ${MIN_SECRET_LENGTH} characters`);
  if (raw.ADMIN_PASSWORD === EXAMPLE_ADMIN_PASSWORD) {
    if (!raw.PUBLIC_DEMO) problems.push("ADMIN_PASSWORD is the demo password from .env.example");
  } else if (raw.ADMIN_PASSWORD && raw.ADMIN_PASSWORD.length < MIN_PASSWORD_LENGTH) {
    problems.push(`ADMIN_PASSWORD is shorter than ${MIN_PASSWORD_LENGTH} characters`);
  }
  if (problems.length) {
    throw new Error(`Refusing to start in production on ${raw.APP_URL}: ${problems.join("; ")}.`);
  }
}

/** Whatever keys the host has set, strangers on a public demo cannot spend them or message the team. */
const WITHOUT_PAID_KEYS = {
  ANTHROPIC_API_KEY: undefined,
  OPENAI_API_KEY: undefined,
  SLACK_WEBHOOK_URL: undefined,
  TELEGRAM_BOT_TOKEN: undefined,
  RESEND_API_KEY: undefined,
} satisfies Partial<RawConfig>;

export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  // An empty value in .env ("LLM_MODEL=") means "use the default", not an empty string.
  const present = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined && v.trim() !== ""));
  const parsed = schema.safeParse(present);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  const raw = parsed.data.PUBLIC_DEMO ? { ...parsed.data, ...WITHOUT_PAID_KEYS, DEMO_DATA: true } : parsed.data;
  assertDeployable(raw);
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
