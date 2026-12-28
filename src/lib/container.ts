import { createHash } from "node:crypto";
import { ChatService } from "@/lib/chat/service";
import { loadConfig, type AppConfig } from "@/lib/config";
import type { Repository } from "@/lib/db/repository";
import { SqliteRepository } from "@/lib/db/sqlite";
import { createEmbedderProvider } from "@/lib/embeddings";
import { createLogger, type Logger } from "@/lib/guard/logger";
import { RateLimiter } from "@/lib/guard/rate-limit";
import { clientIp } from "@/lib/http/request";
import { createNotifiers, HandoffService } from "@/lib/handoff/service";
import type { Notifier } from "@/lib/handoff/notifiers";
import { fetchUrlDocument } from "@/lib/ingest/fetch-url";
import { IngestionService, type EmbedderProvider } from "@/lib/ingest/service";
import { createAnswerProvider } from "@/lib/llm";
import type { AnswerProvider } from "@/lib/llm/types";
import { HybridRetriever } from "@/lib/search/retriever";

export interface Container {
  config: AppConfig;
  repo: Repository;
  logger: Logger;
  embedder: EmbedderProvider;
  retriever: HybridRetriever;
  provider: AnswerProvider;
  ingestion: IngestionService;
  chat: ChatService;
  handoff: HandoffService;
  limits: {
    chat: RateLimiter;
    handoff: RateLimiter;
    feedback: RateLimiter;
    login: RateLimiter;
    /** All visitors together, keyed "all". */
    chatDaily: RateLimiter;
    handoffDaily: RateLimiter;
    loginFailures: RateLimiter;
  };
  /** The rate-limit key for a request's sender (hashed, never stored raw). */
  clientKey: (request: Request) => string;
  now: () => Date;
  hashIp: (ip: string) => string;
  ready: Promise<void>;
}

export interface ContainerOverrides {
  config?: AppConfig;
  repo?: Repository;
  logger?: Logger;
  embedder?: EmbedderProvider;
  provider?: AnswerProvider;
  notifiers?: Notifier[];
  now?: () => Date;
  fetchImpl?: typeof fetch;
}

export function createContainer(overrides: ContainerOverrides = {}): Container {
  const config = overrides.config ?? loadConfig();
  const logger = overrides.logger ?? createLogger(config.LOG_LEVEL);
  const repo = overrides.repo ?? new SqliteRepository(config.DATABASE_PATH);
  const now = overrides.now ?? (() => new Date());
  const embedder = overrides.embedder ?? createEmbedderProvider(config, logger);
  const retriever = new HybridRetriever(repo, () => embedder.get());
  const provider = overrides.provider ?? createAnswerProvider(config, async (texts) => (await embedder.get()).embed(texts));

  const ingestion = new IngestionService({
    repo,
    embedder,
    logger,
    now,
    maxBytes: Math.round(config.UPLOAD_MAX_MB * 1_000_000),
    fetchUrl: (url) =>
      fetchUrlDocument(url, {
        fetchImpl: overrides.fetchImpl,
        allowPrivate: config.URL_FETCH_ALLOW_PRIVATE,
        maxBytes: Math.round(config.UPLOAD_MAX_MB * 1_000_000),
      }),
  });
  const chat = new ChatService({ repo, retriever, provider, logger, now, appUrl: config.APP_URL });
  const handoff = new HandoffService({
    repo,
    notifiers: overrides.notifiers ?? createNotifiers(config, overrides.fetchImpl),
    logger,
    now,
    appUrl: config.APP_URL,
  });

  const minute = 60_000;
  const day = 24 * 60 * minute;
  const clock = () => now().getTime();
  const limits = {
    chat: new RateLimiter({ limit: config.RATE_LIMIT_PER_MINUTE, windowMs: minute, now: clock }),
    handoff: new RateLimiter({ limit: config.HANDOFF_LIMIT_PER_HOUR, windowMs: 60 * minute, now: clock }),
    feedback: new RateLimiter({ limit: 60, windowMs: minute, now: clock }),
    login: new RateLimiter({ limit: 10, windowMs: 15 * minute, now: clock }),
    chatDaily: new RateLimiter({ limit: config.CHAT_DAILY_LIMIT, windowMs: day, now: clock }),
    handoffDaily: new RateLimiter({ limit: config.HANDOFF_DAILY_LIMIT, windowMs: day, now: clock }),
    // Failed sign-ins from anywhere: caps password guessing even across many addresses. High enough
    // that a few strangers cannot lock the admin out, and far too low to guess 12 characters.
    loginFailures: new RateLimiter({ limit: 300, windowMs: 15 * minute, now: clock }),
  };
  const ipOptions = { trustProxyHops: config.TRUST_PROXY_HOPS, clientIpHeader: config.CLIENT_IP_HEADER };
  const hashIp = (ip: string) => createHash("sha256").update(`${config.sessionSecret}:${ip}`).digest("hex").slice(0, 16);
  if (config.isProduction && !config.TRUST_PROXY_HOPS && !config.CLIENT_IP_HEADER) {
    logger.warn("rate_limit.shared_bucket", {
      reason: "Neither TRUST_PROXY_HOPS nor CLIENT_IP_HEADER is set, so per-visitor limits apply to all visitors together.",
    });
  }

  // The default bot is created from env on first boot; later edits in the admin are kept.
  const ready = (async () => {
    if (!(await repo.getBot(config.BOT_ID))) {
      await repo.upsertBot({
        id: config.BOT_ID,
        name: config.BOT_NAME,
        companyName: config.COMPANY_NAME,
        greeting: config.BOT_GREETING,
        color: config.BOT_COLOR,
        allowedOrigins: config.WIDGET_ALLOWED_ORIGINS,
        createdAt: now().toISOString(),
      });
    }
  })();

  return {
    config,
    repo,
    logger,
    embedder,
    retriever,
    provider,
    ingestion,
    chat,
    handoff,
    limits,
    now,
    hashIp,
    clientKey: (request) => hashIp(clientIp(request, ipOptions)),
    ready,
  };
}

const KEY = Symbol.for("rag-support-chatbot.container");
type GlobalWithContainer = typeof globalThis & { [KEY]?: Container };

/** One container per server process, shared across route bundles and dev reloads. */
export async function getContainer(): Promise<Container> {
  const g = globalThis as GlobalWithContainer;
  g[KEY] ??= createContainer();
  await g[KEY].ready;
  return g[KEY];
}

export function setContainerForTests(container: Container | undefined): void {
  (globalThis as GlobalWithContainer)[KEY] = container;
}
