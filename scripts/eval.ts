/**
 * Prints hit@k and MRR for the golden question set (eval/golden.json) against the bundled sample
 * help centre, for BM25 alone, vectors alone and the hybrid (RRF) retriever.
 *
 *   npm run eval                     # embedder from EMBEDDINGS_PROVIDER (default: local model, hash fallback)
 *   npm run eval -- --embedder hash  # deterministic hashing embedder, no download
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { loadConfig } from "@/lib/config";
import { createContainer } from "@/lib/container";
import { SqliteRepository } from "@/lib/db/sqlite";
import { evaluateRetrieval, formatReport, type GoldenItem } from "@/lib/eval/retrieval-eval";
import { createLogger } from "@/lib/guard/logger";

const args = process.argv.slice(2);
const embedderArg = args[args.indexOf("--embedder") + 1];
const env: Record<string, string | undefined> = { ...process.env, LLM_PROVIDER: "demo" };
if (args.includes("--embedder") && embedderArg) env.EMBEDDINGS_PROVIDER = embedderArg;

const config = loadConfig(env);
const container = createContainer({
  config,
  repo: new SqliteRepository(":memory:"),
  logger: createLogger("warn"),
});
await container.ready;

const root = path.resolve(import.meta.dirname, "..");
await container.ingestion.importFolder(path.join(root, "samples", "help-centre"));
await container.ingestion.whenIdle();

const golden = JSON.parse(await readFile(path.join(root, "eval", "golden.json"), "utf8")) as GoldenItem[];
const report = await evaluateRetrieval(container.retriever, container.repo, golden);
const embedder = await container.embedder.get();

if (args.includes("--json")) console.log(JSON.stringify({ embedder: embedder.id, ...report }, null, 2));
else console.log(formatReport(report, embedder.id));
container.repo.close();
