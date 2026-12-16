import type { AppConfig } from "@/lib/config";
import { HashEmbedder } from "@/lib/embeddings/hash";
import type { Embedder, EmbedderStatus } from "@/lib/embeddings/types";
import { errorMessage, type Logger } from "@/lib/guard/logger";
import type { EmbedderProvider } from "@/lib/ingest/service";

/**
 * Resolves the configured embedder once. In "auto" mode a failed local-model load (offline, no
 * cached model) falls back to the hashing embedder and the reason is surfaced in the admin.
 */
export function createEmbedderProvider(config: AppConfig, logger: Logger): EmbedderProvider {
  let resolved: Promise<Embedder> | null = null;
  let status: EmbedderStatus | null = null;

  const fallback = (reason: string): Embedder => {
    const hash = new HashEmbedder();
    status = { id: hash.id, provider: "hash", requested: config.EMBEDDINGS_PROVIDER, fallbackReason: reason };
    logger.warn("embeddings.fallback", { requested: config.EMBEDDINGS_PROVIDER, reason });
    return hash;
  };

  const load = async (): Promise<Embedder> => {
    const requested = config.EMBEDDINGS_PROVIDER;
    if (requested === "hash") {
      const hash = new HashEmbedder();
      status = { id: hash.id, provider: "hash", requested, fallbackReason: null };
      return hash;
    }
    if (requested === "openai") {
      if (!config.OPENAI_API_KEY) return fallback("EMBEDDINGS_PROVIDER=openai but OPENAI_API_KEY is not set.");
      const { OpenAIEmbedder } = await import("@/lib/embeddings/openai");
      const e = new OpenAIEmbedder({
        apiKey: config.OPENAI_API_KEY,
        model: config.OPENAI_EMBEDDINGS_MODEL,
        baseURL: config.OPENAI_BASE_URL,
      });
      status = { id: e.id, provider: "openai", requested, fallbackReason: null };
      return e;
    }
    try {
      const { LocalEmbedder } = await import("@/lib/embeddings/local");
      const e = await LocalEmbedder.load({
        model: config.EMBEDDINGS_MODEL,
        cacheDir: config.MODEL_CACHE_DIR,
        allowDownload: config.ALLOW_MODEL_DOWNLOAD,
      });
      status = { id: e.id, provider: "local", requested, fallbackReason: null };
      logger.info("embeddings.ready", { id: e.id });
      return e;
    } catch (error) {
      if (requested === "local") throw error;
      return fallback(`Local model unavailable: ${errorMessage(error)}`);
    }
  };

  return {
    get: () => (resolved ??= load().catch((error) => {
      resolved = null;
      throw error;
    })),
    status: () => status,
  };
}

export function staticEmbedderProvider(embedder: Embedder): EmbedderProvider {
  return {
    get: async () => embedder,
    status: () => ({ id: embedder.id, provider: embedder.provider, requested: embedder.provider, fallbackReason: null }),
  };
}
