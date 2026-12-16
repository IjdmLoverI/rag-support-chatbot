import Link from "next/link";
import { ArrowRight, FileText, Gauge, Layers, LifeBuoy, MessagesSquare, ShieldCheck } from "lucide-react";
import { WidgetScript } from "@/components/widget-script";
import { EXAMPLE_ADMIN_PASSWORD } from "@/lib/config";
import { getContainer } from "@/lib/container";

export const dynamic = "force-dynamic";

const steps = [
  { title: "Ingest", body: "PDF, Markdown, HTML, TXT, DOCX or a URL. Text is extracted, split by headings with overlap and embedded locally." },
  { title: "Retrieve", body: "BM25 keyword search and vector search run side by side and are merged with reciprocal rank fusion." },
  { title: "Answer", body: "Claude writes a short answer from the passages only, with numbered citations that link to the source chunk." },
  { title: "Hand off", body: "When the docs do not cover it, the bot says so and turns the chat into a ticket for a person." },
];

const features = [
  { icon: MessagesSquare, title: "One script tag", body: "Shadow DOM widget with theme colour, position and greeting from data attributes. Works cross-origin via an allowlist." },
  { icon: FileText, title: "Grounded answers", body: "Every claim cites a passage; unanswerable questions are detected before the model is called." },
  { icon: ShieldCheck, title: "Guardrails", body: "Documents are treated as data, not instructions. PII is masked in logs. Per-visitor and daily rate limits and message caps." },
  { icon: LifeBuoy, title: "Human handoff", body: "Email and question become a ticket with the transcript. Slack, Telegram and email adapters." },
  { icon: Gauge, title: "Analytics", body: "Conversations, unanswered questions, thumbs up and down, and which documents carry the load." },
  { icon: Layers, title: "Measured retrieval", body: "A golden set of questions with expected sources; hit@k and MRR are printed by a script and enforced in CI." },
];

export default async function HomePage() {
  const { config, provider } = await getContainer();
  return (
    <>
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-5 sm:px-6">
        <Link href="/" className="flex items-center gap-2 text-lg font-extrabold">
          <span aria-hidden="true" className="grid size-8 place-items-center rounded-lg bg-accent text-on-accent">
            <MessagesSquare className="size-5" />
          </span>
          Support Assistant
        </Link>
        <nav aria-label="Main">
          <ul className="flex items-center gap-1 text-sm font-semibold sm:gap-3">
            <li>
              <Link className="rounded-lg px-3 py-2 hover:bg-panel-2" href="/chat">
                Hosted chat
              </Link>
            </li>
            <li>
              <Link className="rounded-lg px-3 py-2 hover:bg-panel-2" href="/admin">
                Admin
              </Link>
            </li>
          </ul>
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
        <section className="grid gap-10 py-10 lg:grid-cols-[1.1fr_1fr] lg:items-center lg:py-16">
          <div>
            <p className="mb-3 inline-flex items-center gap-2 rounded-full bg-accent-soft px-3 py-1 text-sm font-semibold text-accent-text">
              {provider.id === "demo" ? "Demo mode: no API keys needed" : `Live: ${provider.label}`}
            </p>
            <h1 className="text-4xl font-extrabold tracking-tight text-balance sm:text-5xl">
              A support assistant that answers from your own help centre.
            </h1>
            <p className="mt-5 max-w-xl text-lg text-muted">
              Self-hosted retrieval-augmented chat: it reads your policies, FAQs and manuals, answers with citations, and
              hands the conversation to a person when the answer is not in the docs. This instance runs on a fictional
              e-bike brand, Kitebird.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a className="btn btn-primary min-h-12 px-5 text-base" href={config.CUSTOMER_SITE_URL}>
                Try it on the demo store <ArrowRight aria-hidden="true" className="size-4" />
              </a>
              <Link className="btn min-h-12 px-5 text-base" href="/admin">
                Open the admin
              </Link>
            </div>
            <p className="mt-4 text-sm text-muted">
              {config.ADMIN_PASSWORD === EXAMPLE_ADMIN_PASSWORD && (
                <>
                  Demo admin sign-in is in <code className="font-mono">.env.example</code>.{" "}
                </>
              )}
              The chat bubble in the corner is the same widget.
            </p>
          </div>
          <ol className="grid gap-3 sm:grid-cols-2" aria-label="How it works">
            {steps.map((step, i) => (
              <li key={step.title} className="card p-5">
                <span className="text-sm font-bold text-accent-text">Step {i + 1}</span>
                <h2 className="mt-1 text-lg font-bold">{step.title}</h2>
                <p className="mt-1 text-sm text-muted">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="features-title" className="py-6">
          <h2 id="features-title" className="text-2xl font-bold">
            What is inside
          </h2>
          <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {features.map(({ icon: Icon, title, body }) => (
              <li key={title} className="card p-5">
                <Icon aria-hidden="true" className="size-6 text-accent-text" />
                <h3 className="mt-3 font-bold">{title}</h3>
                <p className="mt-1 text-sm text-muted">{body}</p>
              </li>
            ))}
          </ul>
        </section>
      </main>
      <footer className="border-t border-line py-8 text-center text-sm text-muted">
        Portfolio demo. Kitebird and its help centre are fictional sample content.
      </footer>
      <WidgetScript
        botId={config.BOT_ID}
        suggestions={["How long does a full charge take?", "What does error E04 mean?", "Do you ship to Canada?"]}
      />
    </>
  );
}
