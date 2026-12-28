import type { Metadata } from "next";
import Link from "next/link";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { Badge, EmptyState, PageHeader } from "@/components/admin/ui";
import { adminPageContainer } from "@/lib/auth/guard";
import { formatDateTime, truncate } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Conversations" };

const PAGE_SIZE = 25;

export default async function ConversationsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { page: pageParam } = await searchParams;
  const page = Math.max(1, Number.parseInt(pageParam ?? "1", 10) || 1);
  const { repo } = await adminPageContainer();
  const [rows, total] = await Promise.all([
    repo.listConversations(PAGE_SIZE, (page - 1) * PAGE_SIZE),
    repo.countConversations(),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <>
      <PageHeader title="Conversations" description={`${total} conversation${total === 1 ? "" : "s"}, newest activity first.`} />
      {rows.length === 0 ? (
        <EmptyState title="No conversations yet">Ask the widget a question and it shows up here.</EmptyState>
      ) : (
        <div className="card relative overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-sm">
            <caption className="sr-only">Conversations</caption>
            <thead className="border-b border-line text-xs tracking-wide text-muted uppercase">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">First question</th>
                <th scope="col" className="px-3 py-3 text-right font-semibold">Messages</th>
                <th scope="col" className="px-3 py-3 font-semibold">Outcome</th>
                <th scope="col" className="px-3 py-3 font-semibold">Origin</th>
                <th scope="col" className="px-4 py-3 font-semibold">Last activity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3">
                    <Link className="font-semibold hover:underline" href={`/admin/conversations/${c.id}`}>
                      {truncate(c.firstQuestion ?? "(no messages)", 90)}
                    </Link>
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">{c.messageCount}</td>
                  <td className="px-3 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      {c.unanswered > 0 ? <Badge tone="warn">{c.unanswered} unanswered</Badge> : <Badge tone="ok">Answered</Badge>}
                      {c.hasTicket && <Badge tone="accent">Handed off</Badge>}
                      {c.feedbackUp > 0 && (
                        <Badge tone="ok">
                          <ThumbsUp aria-hidden="true" className="size-3" /> {c.feedbackUp}
                          <span className="sr-only">helpful</span>
                        </Badge>
                      )}
                      {c.feedbackDown > 0 && (
                        <Badge tone="danger">
                          <ThumbsDown aria-hidden="true" className="size-3" /> {c.feedbackDown}
                          <span className="sr-only">not helpful</span>
                        </Badge>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-muted">{c.origin ?? "direct"}</td>
                  <td className="px-4 py-3 whitespace-nowrap text-muted">{formatDateTime(c.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <nav aria-label="Pagination" className="mt-4 flex items-center justify-between text-sm">
          {page > 1 ? (
            <Link className="btn btn-sm" href={`/admin/conversations?page=${page - 1}`}>
              Previous
            </Link>
          ) : (
            <span />
          )}
          <span className="text-muted">
            Page {page} of {pages}
          </span>
          {page < pages ? (
            <Link className="btn btn-sm" href={`/admin/conversations?page=${page + 1}`}>
              Next
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </>
  );
}
