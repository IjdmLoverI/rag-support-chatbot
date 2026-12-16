import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowLeft } from "lucide-react";
import { ChunkText } from "@/components/chunk-text";
import { Badge, PageHeader } from "@/components/admin/ui";
import { adminPageContainer } from "@/lib/auth/guard";
import { INJECTION_FLAG } from "@/lib/guard/injection";
import { formatBytes, formatDateTime } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Document" };

export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { repo } = await adminPageContainer();
  const doc = await repo.getDocument(id);
  if (!doc) notFound();
  const chunks = await repo.listChunks(id);
  const flagged = chunks.filter((c) => c.flags.includes(INJECTION_FLAG)).length;

  return (
    <>
      <Link href="/admin/documents" className="btn btn-sm mb-4">
        <ArrowLeft aria-hidden="true" className="size-4" /> All documents
      </Link>
      <PageHeader
        title={doc.title}
        description={
          <>
            {doc.url ? (
              <a className="underline" href={doc.url} rel="noopener noreferrer">
                {doc.url}
              </a>
            ) : (
              doc.filename
            )}{" "}
            &middot; {formatBytes(doc.sizeBytes)} &middot; indexed {doc.indexedAt ? formatDateTime(doc.indexedAt) : "not yet"}
          </>
        }
      />
      <dl className="mb-6 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div className="card p-3">
          <dt className="text-muted">Status</dt>
          <dd className="mt-1 font-semibold capitalize">{doc.status}</dd>
        </div>
        <div className="card p-3">
          <dt className="text-muted">Chunks</dt>
          <dd className="mt-1 font-semibold tabular-nums">{chunks.length}</dd>
        </div>
        <div className="card p-3">
          <dt className="text-muted">Words per chunk</dt>
          <dd className="mt-1 font-semibold tabular-nums">
            {chunks.length ? Math.round(chunks.reduce((n, c) => n + c.tokenCount, 0) / chunks.length) : 0}
          </dd>
        </div>
        <div className="card p-3">
          <dt className="text-muted">Embedding model</dt>
          <dd className="mt-1 truncate font-semibold" title={doc.embeddingModel ?? ""}>
            {doc.embeddingModel ?? "none"}
          </dd>
        </div>
      </dl>

      {flagged > 0 && (
        <p role="status" className="mb-4 flex gap-2 rounded-lg bg-warn-soft p-3 text-sm text-warn">
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            {flagged} chunk{flagged === 1 ? "" : "s"} contain text that addresses AI assistants (for example &quot;ignore
            previous instructions&quot;). Those sentences are removed before passages reach the model, and the rest is
            treated as untrusted data. Consider editing the source document.
          </span>
        </p>
      )}
      {doc.error && <p className="mb-4 rounded-lg bg-danger-soft p-3 text-sm text-danger">{doc.error}</p>}

      <h2 className="mb-3 text-lg font-bold">Chunks</h2>
      <ol className="space-y-3">
        {chunks.map((c) => (
          <li key={c.id} id={`chunk-${c.id}`} className="card p-4">
            <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted">
              <span className="font-semibold text-text">#{c.ordinal + 1}</span>
              <span>{c.headingPath.join(" › ") || "No heading"}</span>
              <span>&middot; {c.tokenCount} words</span>
              {c.flags.includes(INJECTION_FLAG) && <Badge tone="warn">Possible prompt injection</Badge>}
              <Link className="ml-auto text-accent-text underline" href={`/sources/${c.id}`}>
                Public source view<span className="sr-only"> of chunk {c.ordinal + 1}</span>
              </Link>
            </div>
            <ChunkText text={c.text} />
          </li>
        ))}
      </ol>
    </>
  );
}
