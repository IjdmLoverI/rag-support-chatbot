import type { Metadata } from "next";
import Link from "next/link";
import { Mail } from "lucide-react";
import { AnswerText } from "@/components/answer-text";
import { TicketStatusButton } from "@/components/admin/ticket-status-button";
import { Badge, EmptyState, PageHeader } from "@/components/admin/ui";
import { adminPageContainer } from "@/lib/auth/guard";
import type { TicketStatus } from "@/lib/db/types";
import { formatDateTime, truncate } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Handoff inbox" };

const FILTERS: { key: "open" | "closed" | "all"; label: string }[] = [
  { key: "open", label: "Open" },
  { key: "closed", label: "Closed" },
  { key: "all", label: "All" },
];

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ status?: string; ticket?: string }> }) {
  const params = await searchParams;
  const filter = FILTERS.some((f) => f.key === params.status) ? (params.status as "open" | "closed" | "all") : "open";
  const { repo } = await adminPageContainer();
  const all = await repo.listTickets();
  const tickets = filter === "all" ? all : all.filter((t) => t.status === (filter as TicketStatus));
  const selected = (params.ticket ? all.find((t) => t.id === params.ticket) : undefined) ?? tickets[0];
  const counts = { open: all.filter((t) => t.status === "open").length, closed: all.filter((t) => t.status === "closed").length, all: all.length };

  return (
    <>
      <PageHeader
        title="Handoff inbox"
        description="Questions the assistant passed to a person. Each ticket carries the visitor's email and the conversation so far."
      />
      <nav aria-label="Ticket filter" className="mb-4 flex gap-2">
        {FILTERS.map((f) => (
          <Link
            key={f.key}
            href={`/admin/inbox?status=${f.key}`}
            aria-current={filter === f.key ? "page" : undefined}
            className={`btn btn-sm ${filter === f.key ? "btn-primary" : ""}`}
          >
            {f.label} <span className="tabular-nums">({counts[f.key]})</span>
          </Link>
        ))}
      </nav>

      {all.length === 0 ? (
        <EmptyState title="No tickets yet">When a visitor chooses &quot;Talk to a person&quot; in the widget, the ticket lands here.</EmptyState>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,340px)_1fr]">
          <ul className="card divide-y divide-line self-start" aria-label="Tickets">
            {tickets.length === 0 && <li className="p-4 text-sm text-muted">No {filter} tickets.</li>}
            {tickets.map((t) => (
              <li key={t.id}>
                <Link
                  href={`/admin/inbox?status=${filter}&ticket=${t.id}`}
                  aria-current={selected?.id === t.id ? "true" : undefined}
                  className={`block p-4 text-sm hover:bg-panel-2 ${selected?.id === t.id ? "bg-accent-soft" : ""}`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold">{t.ref}</span>
                    <Badge tone={t.status === "open" ? "accent" : "neutral"}>{t.status === "open" ? "Open" : "Closed"}</Badge>
                  </span>
                  <span className="mt-1 block font-semibold">{truncate(t.question, 80)}</span>
                  <span className="mt-0.5 block text-xs text-muted">
                    {t.email} &middot; {formatDateTime(t.createdAt)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>

          {selected && (
            <article className="card p-5" aria-labelledby="ticket-title" data-testid="ticket-detail">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-mono text-xs font-bold text-muted">{selected.ref}</p>
                  <h2 id="ticket-title" className="mt-1 text-lg font-bold">
                    {selected.question}
                  </h2>
                  <p className="mt-1 text-sm text-muted">
                    From {selected.name ? `${selected.name}, ` : ""}
                    <span className="font-medium text-text">{selected.email}</span> &middot; {formatDateTime(selected.createdAt)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <a
                    className="btn btn-sm"
                    href={`mailto:${selected.email}?subject=${encodeURIComponent(`Re: ${selected.question.slice(0, 60)} [${selected.ref}]`)}`}
                  >
                    <Mail aria-hidden="true" className="size-4" /> Reply by email
                  </a>
                  <TicketStatusButton id={selected.id} status={selected.status} />
                </div>
              </div>

              <h3 className="mt-6 mb-2 text-sm font-bold">Conversation before the handoff</h3>
              {selected.transcript.length ? (
                <ol className="space-y-2 text-sm">
                  {selected.transcript.map((line, i) => (
                    <li key={i} className={`rounded-lg p-3 ${line.role === "user" ? "bg-accent-soft" : "bg-panel-2"}`}>
                      <span className="text-xs font-semibold text-muted">
                        {line.role === "user" ? "Customer" : "Assistant"} &middot; {formatDateTime(line.createdAt)}
                      </span>
                      <div className="mt-1">
                        {line.role === "user" ? (
                          <p className="whitespace-pre-line">{line.content}</p>
                        ) : (
                          <AnswerText text={line.content.replace(/\s*\[\d+\]/g, "")} />
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-sm text-muted">The visitor opened the form before asking anything.</p>
              )}
              {selected.conversationId && (
                <Link className="mt-4 inline-block text-sm font-semibold text-accent-text underline" href={`/admin/conversations/${selected.conversationId}`}>
                  Open the full conversation with citations
                </Link>
              )}
            </article>
          )}
        </div>
      )}
    </>
  );
}
