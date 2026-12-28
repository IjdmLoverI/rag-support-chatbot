import { ThumbsDown, ThumbsUp } from "lucide-react";
import { AnswerText } from "@/components/answer-text";
import { Badge } from "@/components/admin/ui";
import type { MessageRecord } from "@/lib/db/types";
import { formatDateTime, sourceHref } from "@/lib/format";

const MODE_LABEL: Record<string, string> = {
  demo: "Demo (extractive)",
  anthropic: "Claude",
  openai: "OpenAI",
  none: "No matching docs",
};

export function Transcript({ messages }: { messages: MessageRecord[] }) {
  return (
    <ol className="space-y-4">
      {messages.map((m) => (
        <li key={m.id} className={`flex flex-col gap-1.5 ${m.role === "user" ? "items-end" : "items-start"}`}>
          <div
            className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm ${
              m.role === "user" ? "rounded-br-md bg-accent text-on-accent" : "rounded-bl-md border border-line bg-panel"
            }`}
          >
            {m.role === "user" ? <p className="whitespace-pre-wrap">{m.content}</p> : <AnswerText text={m.content} citations={m.citations} />}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
            <span>
              {m.role === "user" ? "Customer" : "Assistant"} &middot; {formatDateTime(m.createdAt)}
            </span>
            {m.role === "assistant" && (
              <>
                {m.mode && <Badge>{MODE_LABEL[m.mode] ?? m.mode}</Badge>}
                {m.answered === false && <Badge tone="warn">Not answered</Badge>}
                {m.answered === null && m.mode && <Badge>Visitor left before the answer finished</Badge>}
                {m.latencyMs !== null && <span>{m.latencyMs} ms</span>}
                {m.feedback === 1 && (
                  <Badge tone="ok">
                    <ThumbsUp aria-hidden="true" className="size-3" /> Helpful
                  </Badge>
                )}
                {m.feedback === -1 && (
                  <Badge tone="danger">
                    <ThumbsDown aria-hidden="true" className="size-3" /> Not helpful
                  </Badge>
                )}
              </>
            )}
          </div>
          {m.role === "assistant" && m.citations.length > 0 && (
            <ul className="max-w-[85%] space-y-0.5 text-xs text-muted" aria-label="Cited sources">
              {m.citations.map((c) => (
                <li key={c.n}>
                  <span className="font-bold text-accent-text">{c.n}.</span>{" "}
                  <a className="hover:underline" href={sourceHref(c.chunkId, c.documentId)}>
                    {c.title}
                    {c.section !== c.title ? ` › ${c.section}` : ""}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ol>
  );
}
