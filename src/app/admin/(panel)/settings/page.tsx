import type { Metadata } from "next";
import { BotSettingsForm } from "@/components/admin/bot-settings-form";
import { EmbedSnippet } from "@/components/admin/embed-snippet";
import { RetrievalPlayground } from "@/components/admin/retrieval-playground";
import { Badge, PageHeader } from "@/components/admin/ui";
import { adminPageContainer } from "@/lib/auth/guard";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Widget and settings" };

export default async function SettingsPage() {
  const { repo, config, provider, embedder, handoff } = await adminPageContainer();
  const bot = await repo.getBot(config.BOT_ID);
  const status = embedder.status();
  const rows: [string, React.ReactNode][] = [
    ["Answering", <span key="a">{provider.label} {provider.id === "demo" && <Badge tone="info">demo</Badge>}</span>],
    ["Embeddings", status ? `${status.id}${status.fallbackReason ? " (fallback)" : ""}` : "loads on first use"],
    ["Notifications", handoff.channels.map((c) => `${c.channel}${c.live ? "" : " (demo)"}`).join(", ") || "none"],
    [
      "Rate limits",
      `${config.RATE_LIMIT_PER_MINUTE} messages per minute and ${config.HANDOFF_LIMIT_PER_HOUR} handoffs per hour per visitor; ${config.CHAT_DAILY_LIMIT} messages and ${config.HANDOFF_DAILY_LIMIT} handoffs a day in total`,
    ],
    [
      "Visitor address",
      config.CLIENT_IP_HEADER
        ? `from the ${config.CLIENT_IP_HEADER} header`
        : config.TRUST_PROXY_HOPS
          ? `from X-Forwarded-For behind ${config.TRUST_PROXY_HOPS} trusted proxy hop(s)`
          : "not trusted: no proxy configured, so all visitors share the per-visitor limits",
    ],
    ["Message length", `${config.MAX_MESSAGE_CHARS} characters`],
    ["Prompt-injection filter", config.INJECTION_FILTER === "redact" ? "On: suspicious sentences are removed from passages" : "Off"],
    ["Global allowed origins", config.WIDGET_ALLOWED_ORIGINS.join(", ") || "none"],
  ];

  return (
    <>
      <PageHeader title="Widget and settings" description="Embed code, the widget's look, and how this instance is configured." />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <section aria-labelledby="embed-title" className="card p-5">
          <h2 id="embed-title" className="font-bold">
            Embed on your site
          </h2>
          <p className="mt-1 mb-3 text-sm text-muted">
            Paste before the closing body tag. The page&apos;s origin must be on the allowed list below.
          </p>
          <EmbedSnippet appUrl={config.APP_URL} botId={config.BOT_ID} color={bot?.color ?? config.BOT_COLOR} />
        </section>
        <section aria-labelledby="bot-title" className="card p-5">
          <h2 id="bot-title" className="mb-3 font-bold">
            Bot
          </h2>
          {bot && <BotSettingsForm bot={bot} />}
        </section>
        <section aria-labelledby="config-title" className="card p-5">
          <h2 id="config-title" className="mb-3 font-bold">
            Instance configuration
          </h2>
          <dl className="divide-y divide-line text-sm">
            {rows.map(([k, v]) => (
              <div key={k} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:grid-cols-[150px_minmax(0,1fr)] gap-3 py-2">
                <dt className="text-muted">{k}</dt>
                <dd className="break-words">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-xs text-muted">Set through environment variables; see .env.example.</p>
        </section>
        <section aria-labelledby="playground-title" className="card p-5">
          <h2 id="playground-title" className="font-bold">
            Retrieval playground
          </h2>
          <p className="mt-1 mb-3 text-sm text-muted">See which passages the bot would read for a question, and how each retriever ranked them.</p>
          <RetrievalPlayground />
        </section>
      </div>
    </>
  );
}
