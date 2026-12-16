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

const args = new Set(process.argv.slice(2));
const config = loadConfig({ ...process.env, DEMO_STREAM_DELAY_MS: "0" });

if (args.has("--reset")) {
  for (const suffix of ["", "-wal", "-shm"]) rmSync(`${config.DATABASE_PATH}${suffix}`, { force: true });
  console.log(`reset ${config.DATABASE_PATH}`);
}

let clock = new Date();
const container = createContainer({ config, now: () => clock });
await container.ready;

const results = await container.ingestion.importFolder(path.resolve(import.meta.dirname, "..", "samples", "help-centre"));
await container.ingestion.whenIdle();
const docs = await container.repo.listDocuments();
console.log(
  `documents: ${results.filter((r) => !r.duplicate).length} added, ${results.filter((r) => r.duplicate).length} already present; ` +
    `${docs.filter((d) => d.status === "ready").length} ready, ${docs.filter((d) => d.status === "failed").length} failed; ` +
    `embedder ${(await container.embedder.get()).id}`,
);

interface Visit {
  daysAgo: number;
  hour: number;
  questions: string[];
  feedback?: ("up" | "down" | null)[];
  handoff?: { email: string; name?: string; question?: string };
}

const VISITS: Visit[] = [
  { daysAgo: 13, hour: 9, questions: ["How long does it take to fully charge the Glide?"], feedback: ["up"] },
  { daysAgo: 13, hour: 15, questions: ["Do you ship to Hawaii?"], feedback: ["up"] },
  { daysAgo: 12, hour: 11, questions: ["My display shows E04, what should I check?"], feedback: ["up"] },
  { daysAgo: 12, hour: 18, questions: ["Can I pay with cryptocurrency?"], handoff: { email: "sam.rider@example.com", name: "Sam" } },
  { daysAgo: 11, hour: 10, questions: ["What is the return window for a bike?", "Do I pay for return shipping?"], feedback: ["up", "up"] },
  { daysAgo: 10, hour: 14, questions: ["What tyre pressure should I use on the Trail?"], feedback: ["up"] },
  { daysAgo: 10, hour: 20, questions: ["Is there a student discount?"] },
  { daysAgo: 9, hour: 8, questions: ["How do I pair the Ride app with my bike?"], feedback: ["up"] },
  { daysAgo: 9, hour: 13, questions: ["How much is Care+ per year?"], feedback: ["down"] },
  { daysAgo: 8, hour: 16, questions: ["Can I put a child seat on the Fold?"], feedback: ["up"] },
  { daysAgo: 8, hour: 19, questions: ["What's your office address in Berlin?"] },
  { daysAgo: 7, hour: 9, questions: ["How many years is the frame covered by warranty?"], feedback: ["up"] },
  { daysAgo: 7, hour: 12, questions: ["Which Fold serial numbers are affected by the recall?"], feedback: ["up"] },
  {
    daysAgo: 6,
    hour: 10,
    questions: ["Can I trade in my old bike?"],
    handoff: { email: "j.okafor@example.org", name: "Jo", question: "I'd like to trade in my old e-bike when I buy a Trail. Is that possible?" },
  },
  { daysAgo: 6, hour: 17, questions: ["How long is a password reset link valid?"], feedback: ["up"] },
  { daysAgo: 5, hour: 11, questions: ["Can I cancel my order?", "What if it already shipped?"], feedback: ["up", null] },
  { daysAgo: 5, hour: 15, questions: ["Do you sell electric skateboards?"] },
  { daysAgo: 4, hour: 9, questions: ["How fast can the Glide go with assist?"], feedback: ["up"] },
  { daysAgo: 4, hour: 14, questions: ["Can I take the battery on a plane?"], feedback: ["up"] },
  { daysAgo: 3, hour: 10, questions: ["What discount do companies get for 25 bikes?"], feedback: ["up"] },
  { daysAgo: 3, hour: 21, questions: ["Is there a student discount?"] },
  { daysAgo: 2, hour: 12, questions: ["How much does express shipping cost?"], feedback: ["down"] },
  { daysAgo: 2, hour: 16, questions: ["How long does a firmware update take?"], feedback: ["up"] },
  {
    daysAgo: 1,
    hour: 9,
    questions: ["My bike shows E07 after a restart"],
    handoff: { email: "maria.l@example.net", question: "E07 keeps coming back on my Glide even after restarting. Can someone help?" },
  },
  { daysAgo: 1, hour: 18, questions: ["What's the heaviest rider the Glide supports?"], feedback: ["up"] },
  { daysAgo: 0, hour: 8, questions: ["Is it ok to ride in heavy rain?"], feedback: ["up"] },
];

if (args.has("--traffic")) {
  const today = new Date();
  let conversations = 0;
  for (const visit of VISITS) {
    const at = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - visit.daysAgo, visit.hour, 7));
    if (at > today) at.setTime(today.getTime() - 60_000);
    clock = at;
    let conversationId: string | null = null;
    for (const [i, question] of visit.questions.entries()) {
      clock = new Date(at.getTime() + i * 90_000);
      let messageId: string | null = null;
      for await (const event of container.chat.handle({
        botId: config.BOT_ID,
        conversationId,
        message: question,
        origin: config.CUSTOMER_SITE_URL,
        ipHash: container.hashIp(`198.51.100.${conversations % 250}`),
      })) {
        if (event.type === "meta") {
          conversationId = event.conversationId;
          messageId = event.messageId;
        }
      }
      const vote = visit.feedback?.[i];
      if (vote && messageId) await container.repo.setFeedback(messageId, vote === "up" ? 1 : -1);
    }
    if (visit.handoff) {
      clock = new Date(at.getTime() + visit.questions.length * 90_000 + 60_000);
      await container.handoff.createTicket({
        botId: config.BOT_ID,
        conversationId,
        email: visit.handoff.email,
        name: visit.handoff.name ?? null,
        question: visit.handoff.question ?? (visit.questions.at(-1) as string),
      });
    }
    conversations++;
  }
  console.log(`traffic: ${conversations} demo conversations added`);
}

container.repo.close();
