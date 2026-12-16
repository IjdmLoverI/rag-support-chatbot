import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Transcript } from "@/components/admin/transcript";
import { PageHeader } from "@/components/admin/ui";
import { adminPageContainer } from "@/lib/auth/guard";
import { formatDateTime } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Conversation" };

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { repo } = await adminPageContainer();
  const conversation = await repo.getConversation(id);
  if (!conversation) notFound();
  const messages = await repo.listMessages(id);
  const tickets = (await repo.listTickets()).filter((t) => t.conversationId === id);

  return (
    <>
      <Link href="/admin/conversations" className="btn btn-sm mb-4">
        <ArrowLeft aria-hidden="true" className="size-4" /> All conversations
      </Link>
      <PageHeader
        title="Conversation"
        description={`Started ${formatDateTime(conversation.createdAt)} from ${conversation.origin ?? "a direct request"}.`}
        actions={tickets.map((t) => (
          <Link key={t.id} className="btn btn-sm" href={`/admin/inbox?ticket=${t.id}`}>
            Ticket {t.ref}
          </Link>
        ))}
      />
      <div className="card p-5">
        <Transcript messages={messages} />
      </div>
    </>
  );
}
