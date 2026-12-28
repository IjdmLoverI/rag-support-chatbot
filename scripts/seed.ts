/**
 * Prepares a demo database: imports the sample help centre and, with --traffic, replays a set of
 * visitor conversations over the last two weeks (with feedback and handoffs) so the analytics,
 * conversations and inbox pages have something to show.
 *
 *   npm run seed                    # import the sample docs into DATABASE_PATH
 *   npm run seed -- --reset         # start from an empty database first
 *   npm run seed -- --traffic       # also add demo conversations
 */
import { rmSync } from "node:fs";
import path from "node:path";
import { loadConfig } from "@/lib/config";
import { createContainer } from "@/lib/container";
import { replayTraffic } from "@/lib/demo/traffic";

const args = new Set(process.argv.slice(2));
const config = loadConfig();

if (args.has("--reset")) {
  for (const suffix of ["", "-wal", "-shm"]) rmSync(`${config.DATABASE_PATH}${suffix}`, { force: true });
  console.log(`reset ${config.DATABASE_PATH}`);
}

const container = createContainer({ config });
await container.ready;

const results = await container.ingestion.importFolder(path.resolve(import.meta.dirname, "..", "samples", "help-centre"));
await container.ingestion.whenIdle();
const docs = await container.repo.listDocuments();
console.log(
  `documents: ${results.filter((r) => !r.duplicate).length} added, ${results.filter((r) => r.duplicate).length} already present; ` +
    `${docs.filter((d) => d.status === "ready").length} ready, ${docs.filter((d) => d.status === "failed").length} failed; ` +
    `embedder ${(await container.embedder.get()).id}`,
);

if (args.has("--traffic")) {
  console.log(`traffic: ${await replayTraffic(container)} demo conversations added`);
}

container.repo.close();
