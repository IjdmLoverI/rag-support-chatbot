/**
 * Measures the assistant on the golden question set (eval/golden.json) against the bundled sample
 * help centre and exits with 1 when a score is below its floor (src/lib/eval/floors.ts).
 *
 *   npm run eval                                      # search: hit@k and MRR per retriever, and the gates
 *   npm run eval -- --embedder hash                   # deterministic hashing embedder, no download
 *   npm run eval -- --answers                         # answers of demo mode: free, no key
 *   npm run eval -- --answers --provider anthropic    # answers of a real model: paid, needs its key
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { loadConfig } from "@/lib/config";
import { createContainer } from "@/lib/container";
import { SqliteRepository } from "@/lib/db/sqlite";
import { evaluateAnswers, formatAnswerReport, type LoggedUsage } from "@/lib/eval/answer-eval";
import { answerDrops, FLOORS, retrievalDrops } from "@/lib/eval/floors";
import { evaluateRetrieval, formatReport, type GoldenItem } from "@/lib/eval/retrieval-eval";
import { createLogger } from "@/lib/guard/logger";

const args = process.argv.slice(2);
const option = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const provider = option("--provider") ?? "demo";
const embedderArg = option("--embedder");

const config = loadConfig({
  ...process.env,
  LLM_PROVIDER: provider,
  DEMO_STREAM_DELAY_MS: "0",
  ...(embedderArg ? { EMBEDDINGS_PROVIDER: embedderArg } : {}),
});
const usage: LoggedUsage[] = [];
const container = createContainer({
  config,
  repo: new SqliteRepository(":memory:"),
  // The token counts and times come from the same log lines a server writes.
  logger: createLogger("info", (line, level) => {
    const { llm } = JSON.parse(line) as { llm?: LoggedUsage | null };
    if (llm) usage.push(llm);
    if (level !== "info") console.error(line);
  }),
});
if (container.provider.id !== provider) throw new Error(`--provider ${provider} needs its API key in the environment.`);
await container.ready;

const root = path.resolve(import.meta.dirname, "..");
await container.ingestion.importFolder(path.join(root, "samples", "help-centre"));
await container.ingestion.whenIdle();

const golden = JSON.parse(await readFile(path.join(root, "eval", "golden.json"), "utf8")) as GoldenItem[];
const embedder = await container.embedder.get();
const floor = embedder.provider === "openai" ? null : FLOORS[embedder.provider];
let drops: string[];

if (args.includes("--answers")) {
  if (provider !== "demo") console.error(`Sending up to ${golden.length} paid requests to ${container.provider.label}.`);
  const report = await evaluateAnswers(container.chat, container.repo, config.BOT_ID, golden);
  const setup = `${container.provider.label}, embedder ${embedder.id}, ${new Date().toISOString().slice(0, 10)}`;
  if (args.includes("--json")) console.log(JSON.stringify({ setup, ...report, usage }, null, 2));
  else console.log(formatAnswerReport(report, setup, usage));
  // The floors are demo mode's. A model run only has to get through.
  drops = provider === "demo" ? (floor ? answerDrops(report, floor) : []) : report.errors ? [`${report.errors} questions got no answer from the model`] : [];
} else {
  const report = await evaluateRetrieval(container.retriever, container.repo, golden);
  if (args.includes("--json")) console.log(JSON.stringify({ embedder: embedder.id, ...report }, null, 2));
  else console.log(formatReport(report, embedder.id));
  drops = floor ? retrievalDrops(report, floor) : [];
}
container.repo.close();

if (drops.length) {
  console.error(`\nBelow the floor:\n${drops.map((d) => `  ${d}`).join("\n")}`);
  process.exitCode = 1;
}
