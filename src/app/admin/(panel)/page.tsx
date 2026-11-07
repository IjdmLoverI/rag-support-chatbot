import type { Metadata } from "next";
import Link from "next/link";
import { ThumbsDown } from "lucide-react";
import { QuestionsChart } from "@/components/admin/questions-chart";
import { EmptyState, PageHeader, StatCard } from "@/components/admin/ui";
import { adminPageContainer } from "@/lib/auth/guard";
import { formatDateTime, percent, truncate } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Analytics" };

const RANGE_DAYS = 14;

/** One-line preview of a stored answer: no intro line, list markers or citation numbers. */
function plainAnswer(text: string): string {
  return text
    .replace(/^Here is what the help centre says:\s*/, "")
    .replace(/\s*\[\d+\]/g, "")
    .replace(/\n+-\s*/g, " \u00b7 ")
    .replace(/^-\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
}

export default async function AnalyticsPage() {
  const { repo, now } = await adminPageContainer();
  const today = now();
  const since = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - (RANGE_DAYS - 1)));
  const a = await repo.getAnalytics(since.toISOString(), RANGE_DAYS);
  const rated = a.feedbackUp + a.feedbackDown;
  const maxSource = Math.max(1, ...a.topSources.map((s) => s.citations));

  return (
    <>
      <PageHeader title="Analytics" description={`Last ${RANGE_DAYS} days. Times are UTC.`} />

      <section aria-label="Key numbers" className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Conversations" value={a.conversations} />
        <StatCard label="Questions" value={a.questions} />
        <StatCard label="Answered from docs" value={percent(a.answered, a.answered + a.unanswered)} hint={`${a.answered} of ${a.answered + a.unanswered}`} />
        <StatCard label="Helpful ratings" value={percent(a.feedbackUp, rated)} hint={`${a.feedbackUp} up, ${a.feedbackDown} down`} />
        <StatCard label="Handoffs to a person" value={a.handoffs} hint={<Link className="text-accent-text underline" href="/admin/inbox">Open the inbox</Link>} />
      </section>

      <section aria-labelledby="daily-title" className="card mt-4 p-5">
        <h2 id="daily-title" className="font-bold">
          Questions per day
        </h2>
        <p className="mb-4 text-sm text-muted">Answered from the help centre versus questions the docs did not cover.</p>
        <QuestionsChart
          data={a.daily.map((d) => ({ day: d.day, answered: Math.max(0, d.questions - d.unanswered), unanswered: d.unanswered }))}
        />
      </section>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <section aria-labelledby="gaps-title" className="card p-5">
          <h2 id="gaps-title" className="font-bold">
            Unanswered questions
          </h2>
          <p className="mb-3 text-sm text-muted">Gaps in the docs. Write an article, upload it, and the bot learns it.</p>
          {a.unansweredQuestions.length ? (
            <ol className="divide-y divide-line">
              {a.unansweredQuestions.map((q) => (
                <li key={q.question} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                  <span>{q.question}</span>
                  <span className="shrink-0 rounded-full bg-warn-soft px-2 py-0.5 text-xs font-semibold text-warn tabular-nums">
                    {q.count}&times;
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted">Nothing yet. Every question so far was answered from the docs.</p>
          )}
        </section>

        <section aria-labelledby="sources-title" className="card p-5">
          <h2 id="sources-title" className="font-bold">
            Top sources
          </h2>
          <p className="mb-3 text-sm text-muted">Documents cited most often in answers.</p>
          {a.topSources.length ? (
            <ol className="space-y-2.5">
              {a.topSources.map((s) => (
                <li key={s.documentId} className="text-sm">
                  <div className="flex justify-between gap-3">
                    <Link className="font-medium hover:underline" href={`/admin/documents/${s.documentId}`}>
                      {s.title}
                    </Link>
                    <span className="text-muted tabular-nums">{s.citations}</span>
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-panel-2" aria-hidden="true">
                    <div className="h-1.5 rounded-full" style={{ width: `${(s.citations / maxSource) * 100}%`, background: "var(--chart-1)" }} />
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted">No cited answers yet.</p>
          )}
        </section>
      </div>

      <section aria-labelledby="down-title" className="mt-4">
        <h2 id="down-title" className="mb-3 font-bold">
          Recent thumbs-down
        </h2>
        {a.recentDownvotes.length ? (
          <ul className="grid gap-3 md:grid-cols-2">
            {a.recentDownvotes.map((d) => (
              <li key={d.messageId} className="card p-4 text-sm">
                <p className="flex items-center gap-2 font-semibold">
                  <ThumbsDown aria-hidden="true" className="size-4 text-danger" /> {d.question || "(question not stored)"}
                </p>
                <p className="mt-2 text-muted">{truncate(plainAnswer(d.answer), 220)}</p>
                <p className="mt-2 text-xs text-muted">
                  {formatDateTime(d.createdAt)} &middot;{" "}
                  <Link className="text-accent-text underline" href={`/admin/conversations/${d.conversationId}`}>
                    View conversation
                  </Link>
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="No negative feedback in this period" />
        )}
      </section>
    </>
  );
}
