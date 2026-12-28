import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getContainer } from "@/lib/container";
import { sectionLabel } from "@/lib/search/chunk-text";
import { ChunkText } from "@/components/chunk-text";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Source" };

/** The address without its query: this page is public, and a query can hold a signature or a token. */
function OriginalLink({ url }: { url: string | null }) {
  if (!url) return null;
  const [address] = url.split(/[?#]/);
  return (
    <>
      {" "}
      &middot;{" "}
      <a className="font-semibold text-accent-text underline" href={address} rel="noopener noreferrer">
        Original page
      </a>
    </>
  );
}

/**
 * Public view of one help-centre passage, the target of every [n] citation link. Passage ids
 * survive re-indexing; when the passage text itself changed, the link's document id leads to
 * the current version of the whole document instead of a 404.
 */
export default async function SourcePage({
  params,
  searchParams,
}: {
  params: Promise<{ chunkId: string }>;
  searchParams: Promise<{ doc?: string | string[] }>;
}) {
  const { chunkId } = await params;
  const { doc } = await searchParams;
  const { config, repo } = await getContainer();
  const helpCentre = `${(await repo.getBot(config.BOT_ID))?.companyName ?? config.COMPANY_NAME} help centre`;
  const chunk = await repo.getChunk(chunkId);

  if (!chunk) {
    const document = typeof doc === "string" ? await repo.getDocument(doc) : null;
    if (!document || document.status !== "ready") notFound();
    const chunks = await repo.listChunks(document.id);
    return (
      <main className="mx-auto max-w-2xl px-4 py-10">
        <p className="text-sm font-semibold text-accent-text">{helpCentre} &middot; cited document</p>
        <h1 className="mt-2 text-2xl font-bold">{document.title}</h1>
        <p role="note" className="mt-3 rounded-lg bg-warn-soft p-3 text-sm text-warn">
          The passage this answer quoted has changed since. This is the current version of the document.
        </p>
        <div className="mt-6 space-y-4">
          {chunks.map((c) => {
            const section = sectionLabel(document.title, c.headingPath);
            return (
              <article key={c.id} className="card p-6">
                {section !== document.title && <h2 className="mb-2 font-semibold">{section}</h2>}
                <ChunkText text={c.text} />
              </article>
            );
          })}
        </div>
        <p className="mt-4 text-sm text-muted">
          {chunks.length} passages
          <OriginalLink url={document.url} />
        </p>
      </main>
    );
  }

  const section = sectionLabel(chunk.documentTitle, chunk.headingPath);
  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <p className="text-sm font-semibold text-accent-text">{helpCentre} &middot; cited passage</p>
      <h1 className="mt-2 text-2xl font-bold">{chunk.documentTitle}</h1>
      {section !== chunk.documentTitle && <p className="mt-1 text-muted">{section}</p>}
      <article className="card mt-6 p-6">
        <ChunkText text={chunk.text} />
      </article>
      <p className="mt-4 text-sm text-muted">
        Passage {chunk.ordinal + 1} of this document
        <OriginalLink url={chunk.documentUrl} />
      </p>
    </main>
  );
}
