/**
 * The text that gets embedded and keyword-indexed for a chunk: the document title and heading
 * path go first, because "Returns > Exchanges" says more about a paragraph than its own words.
 */
export function indexText(documentTitle: string, headingPath: string[], text: string): string {
  const path = headingPath[0] === documentTitle ? headingPath : [documentTitle, ...headingPath];
  return `${path.join(" > ")}\n\n${text}`;
}

export function sectionLabel(documentTitle: string, headingPath: string[]): string {
  const rest = headingPath[0] === documentTitle ? headingPath.slice(1) : headingPath;
  return rest.length ? rest.join(" › ") : documentTitle;
}
