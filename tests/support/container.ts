import path from "node:path";
import { loadConfig } from "@/lib/config";
import { createContainer, setContainerForTests, type Container, type ContainerOverrides } from "@/lib/container";
import { SqliteRepository } from "@/lib/db/sqlite";
import { HashEmbedder } from "@/lib/embeddings/hash";
import { staticEmbedderProvider } from "@/lib/embeddings";
import { createLogger, type LogLevel } from "@/lib/guard/logger";
import { OutboxOnlyNotifier } from "@/lib/handoff/notifiers";
import { ExtractiveProvider } from "@/lib/llm/extractive";

export const SAMPLES = path.resolve(import.meta.dirname, "..", "..", "samples", "help-centre");

export const TEST_ENV = {
  NODE_ENV: "test",
  APP_URL: "http://localhost:3201",
  ADMIN_EMAIL: "admin@kitebird.example",
  ADMIN_PASSWORD: "test-password",
  SESSION_SECRET: "test-session-secret",
  WIDGET_ALLOWED_ORIGINS: "http://localhost:3211",
  LLM_PROVIDER: "demo",
  EMBEDDINGS_PROVIDER: "hash",
  DEMO_STREAM_DELAY_MS: "0",
};

export interface TestContainerOptions extends ContainerOverrides {
  env?: Record<string, string>;
  logLevel?: LogLevel;
}

/** In-memory database, hashing embedder, extractive answers: fast and deterministic. */
export function testContainer(options: TestContainerOptions = {}): Container {
  const { env, logLevel, ...overrides } = options;
  const config = loadConfig({ ...TEST_ENV, ...env });
  const hash = new HashEmbedder();
  const container = createContainer({
    config,
    repo: new SqliteRepository(":memory:"),
    logger: createLogger(logLevel ?? "error"),
    embedder: staticEmbedderProvider(hash),
    provider: new ExtractiveProvider({ delayMs: 0, embed: (texts) => hash.embed(texts) }),
    notifiers: [new OutboxOnlyNotifier("slack"), new OutboxOnlyNotifier("telegram"), new OutboxOnlyNotifier("email")],
    ...overrides,
  });
  setContainerForTests(container);
  return container;
}

export async function withSamples(container: Container, files?: string[]): Promise<void> {
  await container.ready;
  if (files) {
    const { readFile } = await import("node:fs/promises");
    for (const name of files) {
      const bytes = new Uint8Array(await readFile(path.join(SAMPLES, name)));
      await container.ingestion.addFile({ filename: name, mime: null, bytes, source: "sample" });
    }
  } else {
    await container.ingestion.importFolder(SAMPLES);
  }
  await container.ingestion.whenIdle();
}
