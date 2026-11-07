import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getContainer } from "@/lib/container";
import { sectionLabel } from "@/lib/search/chunk-text";
import { ChunkText } from "@/components/chunk-text";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Source" };

/** Public view of one help-centre passage, the target of every [n] citation link. */
export default async function SourcePage({ params }: { params: Promise<{ chunkId: string }> }) {
  const { chunkId } = await params;
  const { repo } = await getContainer();
  const chunk = await repo.getChunk(chunkId);
  if (!chunk) notFound();
  const section = sectionLabel(chunk.documentTitle, chunk.headingPath);

  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <p className="text-sm font-semibold text-accent-text">Kitebird help centre (fictional) &middot; cited passage</p>
      <h1 className="mt-2 text-2xl font-bold">{chunk.documentTitle}</h1>
      {section !== chunk.documentTitle && <p className="mt-1 text-muted">{section}</p>}
      <article className="card mt-6 p-6">
        <ChunkText text={chunk.text} />
      </article>
      <p className="mt-4 text-sm text-muted">
        Passage {chunk.ordinal + 1} of this document
        {chunk.documentUrl ? (
          <>
            {" "}
            &middot;{" "}
            <a className="font-semibold text-accent-text underline" href={chunk.documentUrl} rel="noopener noreferrer">
              Original page
            </a>
          </>
        ) : null}
      </p>
    </main>
  );
}
