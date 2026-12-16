import { Fragment } from "react";

const cells = (row: string) =>
  row
    .replace(/^\s*\|/, "")
    .replace(/\|\s*$/, "")
    .split("|")
    .map((c) => c.trim());

function Inline({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((part, i) =>
        /^\*\*[^*]+\*\*$/.test(part) ? <strong key={i}>{part.slice(2, -2)}</strong> : <Fragment key={i}>{part}</Fragment>,
      )}
    </>
  );
}

/** Renders chunk text (paragraphs, "- " lists, pipe tables) without trusting it as HTML. */
export function ChunkText({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/).filter((b) => b.trim());
  return (
    <div className="space-y-3 text-[15px] leading-relaxed">
      {blocks.map((block, i) => {
        const lines = block.split("\n").filter((l) => l.trim());
        if (lines.every((l) => /^\s*\|/.test(l))) {
          const [head, ...rest] = lines.filter((l) => !/^\s*\|?\s*:?-{3,}/.test(l));
          return (
            <div key={i} className="overflow-x-auto" tabIndex={0} role="region" aria-label="Table">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr>
                    {cells(head ?? "").map((c, j) => (
                      <th key={j} scope="col" className="border-b border-line px-2 py-1.5 text-left font-semibold">
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rest.map((row, r) => (
                    <tr key={r}>
                      {cells(row).map((c, j) => (
                        <td key={j} className="border-b border-line px-2 py-1.5 align-top">
                          <Inline text={c} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        if (lines.every((l) => /^\s*-\s+/.test(l))) {
          return (
            <ul key={i} className="list-disc space-y-1 pl-5">
              {lines.map((l, j) => (
                <li key={j}>
                  <Inline text={l.replace(/^\s*-\s+/, "")} />
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={i} className="whitespace-pre-line">
            <Inline text={block} />
          </p>
        );
      })}
    </div>
  );
}
