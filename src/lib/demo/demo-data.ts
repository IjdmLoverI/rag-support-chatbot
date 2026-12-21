import path from "node:path";
import type { Container } from "@/lib/container";
import { replayTraffic } from "@/lib/demo/traffic";

const SAMPLES = path.join(process.cwd(), "samples", "help-centre");

/** Fills in whatever is missing: the sample help centre, then two weeks of conversations about it. */
export async function ensureDemoData(container: Container, samples = SAMPLES): Promise<void> {
  const { repo, ingestion, logger } = container;
  if (!(await repo.listDocuments()).length) {
    await ingestion.importFolder(samples);
    await ingestion.whenIdle();
  }
  if (!(await repo.countConversations())) {
    logger.info("demo.data_ready", { conversations: await replayTraffic(container) });
  }
}

/** Forgets everything visitors typed and starts again from the fictional conversations. */
export async function resetDemoData(container: Container, samples = SAMPLES): Promise<void> {
  await container.repo.clearVisitorData();
  await ensureDemoData(container, samples);
}
