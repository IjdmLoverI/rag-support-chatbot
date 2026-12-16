import type { Metadata } from "next";
import { Hash, Mail, Send } from "lucide-react";
import { Badge, EmptyState, PageHeader } from "@/components/admin/ui";
import { adminPageContainer } from "@/lib/auth/guard";
import type { NotifyChannel, OutboxRecord } from "@/lib/db/types";
import { formatDateTime } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Notification outbox" };

const CHANNEL: Record<NotifyChannel, { label: string; icon: typeof Mail; env: string }> = {
  slack: { label: "Slack", icon: Hash, env: "SLACK_WEBHOOK_URL" },
  telegram: { label: "Telegram", icon: Send, env: "TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID" },
  email: { label: "Email", icon: Mail, env: "RESEND_API_KEY + EMAIL_FROM + EMAIL_TO" },
};

function StatusBadge({ item }: { item: OutboxRecord }) {
  if (item.status === "sent") return <Badge tone="ok">Sent</Badge>;
  if (item.status === "failed") return <Badge tone="danger">Failed</Badge>;
  return <Badge tone="info">Demo: not sent</Badge>;
}

export default async function OutboxPage() {
  const { repo, handoff } = await adminPageContainer();
  const items = await repo.listOutbox(60);
  return (
    <>
      <PageHeader
        title="Notification outbox"
        description="Every handoff notifies the support team on each configured channel. Channels without keys run in demo mode: the message is recorded here instead of being sent."
      />
      <ul className="mb-6 grid gap-3 sm:grid-cols-3" aria-label="Channels">
        {handoff.channels.map(({ channel, live }) => {
          const meta = CHANNEL[channel];
          const Icon = meta.icon;
          return (
            <li key={channel} className="card flex items-start gap-3 p-4 text-sm">
              <Icon aria-hidden="true" className="mt-0.5 size-5 text-accent-text" />
              <div>
                <p className="font-semibold">{meta.label}</p>
                <p className="mt-0.5 text-muted">{live ? "Live: messages are delivered." : `Demo mode. Set ${meta.env} to deliver.`}</p>
              </div>
            </li>
          );
        })}
      </ul>
      {items.length === 0 ? (
        <EmptyState title="Nothing in the outbox yet">Create a handoff from the widget to see the notifications.</EmptyState>
      ) : (
        <ol className="space-y-3">
          {items.map((item) => {
            const meta = CHANNEL[item.channel];
            const Icon = meta.icon;
            return (
              <li key={item.id} className="card p-4">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Icon aria-hidden="true" className="size-4 text-accent-text" />
                  <span className="font-semibold">{meta.label}</span>
                  <StatusBadge item={item} />
                  <span className="ml-auto text-xs text-muted">{formatDateTime(item.createdAt)}</span>
                </div>
                <p className="mt-2 text-sm font-semibold">{item.subject}</p>
                <pre className="mt-2 rounded-lg bg-panel-2 p-3 font-mono text-xs break-words whitespace-pre-wrap">{item.body}</pre>
                {item.error && <p className="mt-2 text-xs text-danger">{item.error}</p>}
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}
