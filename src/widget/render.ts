import { splitCitationMarkers } from "../lib/llm/citations";
import type { Source } from "./api";

function appendInline(parent: HTMLElement, text: string, sources: Source[]): void {
  // **bold** runs, then citation markers inside each run.
  const runs = text.split(/(\*\*[^*]+\*\*)/g);
  for (const run of runs) {
    if (!run) continue;
    const bold = /^\*\*([^*]+)\*\*$/.exec(run);
    const target = bold ? parent.appendChild(document.createElement("strong")) : parent;
    for (const part of splitCitationMarkers(bold ? (bold[1] as string) : run)) {
      if (typeof part === "string") {
        target.appendChild(document.createTextNode(part));
        continue;
      }
      const source = sources.find((s) => s.n === part);
      if (!source) {
        target.appendChild(document.createTextNode(`[${part}]`));
        continue;
      }
      const link = document.createElement("a");
      link.className = "cite";
      link.href = source.url;
      link.target = "_blank";
      link.rel = "noopener";
      link.textContent = String(part);
      link.setAttribute("aria-label", `Source ${part}: ${source.title}, ${source.section}`);
      target.appendChild(link);
    }
  }
}

/**
 * Renders the small Markdown subset the assistant uses (paragraphs, "- " lists, **bold**,
 * [n] citations) with DOM APIs only, so model or document text can never inject markup.
 */
export function renderAnswer(container: HTMLElement, text: string, sources: Source[]): void {
  container.replaceChildren();
  const blocks = text.replace(/\r\n?/g, "\n").split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split("\n").filter((l) => l.trim());
    if (!lines.length) continue;
    if (lines.every((l) => /^\s*[-*]\s+/.test(l))) {
      const ul = document.createElement("ul");
      for (const line of lines) {
        const li = document.createElement("li");
        appendInline(li, line.replace(/^\s*[-*]\s+/, ""), sources);
        ul.appendChild(li);
      }
      container.appendChild(ul);
      continue;
    }
    const p = document.createElement("p");
    lines.forEach((line, i) => {
      if (i > 0) p.appendChild(document.createElement("br"));
      appendInline(p, line, sources);
    });
    container.appendChild(p);
  }
}

export function citedSources(text: string, sources: Source[]): Source[] {
  const used = new Set(splitCitationMarkers(text).filter((p): p is number => typeof p === "number"));
  return sources.filter((s) => used.has(s.n));
}
