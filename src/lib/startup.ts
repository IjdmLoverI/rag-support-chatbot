import { getContainer } from "@/lib/container";
import { ensureDemoData, resetDemoData } from "@/lib/demo/demo-data";
import { errorMessage } from "@/lib/guard/logger";

/** Runs once when the server starts, before it answers requests (see src/instrumentation.ts). */
export async function startUp(): Promise<void> {
  const container = await getContainer();
  const { config, embedder, ingestion, logger } = container;
  const failed = (event: string) => (error: unknown) => logger.error(event, { error: errorMessage(error) });

  await ingestion.resume();
  // Load the embedding model now, so the first visitor does not wait for it.
  void embedder.get().catch(failed("embeddings.load_failed"));

  if (config.PUBLIC_DEMO) {
    await resetDemoData(container).catch(failed("demo.data_failed"));
    setInterval(() => void resetDemoData(container).catch(failed("demo.reset_failed")), config.DEMO_RESET_HOURS * 3_600_000).unref();
  } else if (config.DEMO_DATA) {
    await ensureDemoData(container).catch(failed("demo.data_failed"));
  }
  logger.info("server.ready", { url: config.APP_URL, admin: `${config.APP_URL}/admin`, demoData: config.DEMO_DATA, publicDemo: config.PUBLIC_DEMO });
}
