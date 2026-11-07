import { Fragment } from "react";
import type { Citation } from "@/lib/db/types";
import { sourceHref } from "@/lib/format";
import { splitCitationMarkers } from "@/lib/llm/citations";

function Inline({ text, citations }: { text: string; citations: Citation[] }) {
  return (
    <>
      {text.split(/(\*\*[^*]+\*\*)/g).map((run, i) => {
        const bold = /^\*\*([^*]+)\*\*$/.exec(run);
        const parts = splitCitationMarkers(bold ? (bold[1] as string) : run).map((part, j) => {
          if (typeof part === "string") return <Fragment key={j}>{part}</Fragment>;
          const c = citations.find((x) => x.n === part);
          if (!c) return <Fragment key={j}>[{part}]</Fragment>;
          return (
            <a
              key={j}
              href={sourceHref(c.chunkId, c.documentId)}
              className="mx-0.5 inline-grid h-[18px] min-w-[18px] place-items-center rounded-md border border-line bg-panel px-1 align-[2px] text-[11px] leading-none font-bold text-accent-text no-underline hover:border-accent-text"
              aria-label={`Source ${part}: ${c.title}, ${c.section}`}
            >
              {part}
            </a>
          );
        });
        return bold ? <strong key={i}>{parts}</strong> : <Fragment key={i}>{parts}</Fragment>;
      })}
    </>
  );
}

/** Same Markdown subset as the widget renderer, for admin transcripts. */
export function AnswerText({ text, citations = [] }: { text: string; citations?: Citation[] }) {
  const blocks = text.split(/\n{2,}/).filter((b) => b.trim());
  return (
    <div className="space-y-2">
      {blocks.map((block, i) => {
        const lines = block.split("\n").filter((l) => l.trim());
        if (lines.every((l) => /^\s*[-*]\s+/.test(l))) {
          return (
            <ul key={i} className="list-disc space-y-1 pl-5">
              {lines.map((l, j) => (
                <li key={j}>
                  <Inline text={l.replace(/^\s*[-*]\s+/, "")} citations={citations} />
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={i} className="whitespace-pre-line">
            <Inline text={block} citations={citations} />
          </p>
        );
      })}
    </div>
  );
}
