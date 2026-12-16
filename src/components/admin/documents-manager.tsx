"use client";

import { AlertTriangle, FileUp, Link2, Loader2, RefreshCw, Trash2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import type { DocumentRecord } from "@/lib/db/types";
import type { EmbedderStatus } from "@/lib/embeddings/types";
import { formatBytes, formatDateTime } from "@/lib/format";
import { Badge, EmptyState } from "@/components/admin/ui";

const KIND_LABEL: Record<DocumentRecord["kind"], string> = {
  pdf: "PDF",
  markdown: "Markdown",
  html: "HTML",
  text: "Text",
  docx: "DOCX",
};

interface Props {
  initialDocuments: DocumentRecord[];
  initialEmbedder: EmbedderStatus | null;
  maxUploadMb: number;
}

interface Notice {
  tone: "ok" | "danger" | "info";
  text: string;
}

async function call(url: string, init?: RequestInit): Promise<{ ok: boolean; body: Record<string, unknown> }> {
  const response = await fetch(url, init);
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: response.ok, body };
}

function StatusBadge({ doc }: { doc: DocumentRecord }) {
  if (doc.status === "ready") return <Badge tone="ok">Ready</Badge>;
  if (doc.status === "failed") return <Badge tone="danger">Failed</Badge>;
  return (
    <Badge tone="info">
      <Loader2 aria-hidden="true" className="size-3 animate-spin" />
      {doc.status === "queued" ? "Queued" : "Indexing"}
    </Badge>
  );
}

export function DocumentsManager({ initialDocuments, initialEmbedder, maxUploadMb }: Props) {
  const [documents, setDocuments] = useState(initialDocuments);
  const [embedder, setEmbedder] = useState(initialEmbedder);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    const { ok, body } = await call("/api/admin/documents");
    if (ok) {
      setDocuments(body.documents as DocumentRecord[]);
      setEmbedder((body.embedder as EmbedderStatus | null) ?? null);
    }
  }, []);

  const working = documents.some((d) => d.status === "queued" || d.status === "processing");
  useEffect(() => {
    if (!working) return;
    const timer = window.setInterval(() => void refresh(), 1200);
    return () => window.clearInterval(timer);
  }, [working, refresh]);

  async function upload(files: FileList | File[]) {
    const list = [...files];
    if (!list.length) return;
    const form = new FormData();
    for (const f of list) form.append("files", f);
    setBusy("upload");
    setNotice(null);
    try {
      const { body } = await call("/api/admin/documents", { method: "POST", body: form });
      const results = (body.results as { filename: string; ok: boolean; duplicate?: boolean; error?: string }[]) ?? [];
      const added = results.filter((r) => r.ok && !r.duplicate).length;
      const dupes = results.filter((r) => r.duplicate).length;
      const failed = results.filter((r) => !r.ok);
      const parts = [`${added} file${added === 1 ? "" : "s"} added`];
      if (dupes) parts.push(`${dupes} already in the library`);
      if (failed.length) parts.push(`${failed.length} rejected (${failed.map((f) => `${f.filename}: ${f.error}`).join("; ")})`);
      setNotice({ tone: failed.length && !added ? "danger" : "ok", text: `${parts.join(", ")}.` });
      if (!results.length && typeof body.message === "string") setNotice({ tone: "danger", text: body.message });
    } finally {
      setBusy(null);
      if (fileInput.current) fileInput.current.value = "";
      await refresh();
    }
  }

  async function addUrl(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formEl = event.currentTarget;
    const url = String(new FormData(formEl).get("url") ?? "").trim();
    if (!url) return;
    setBusy("url");
    setNotice(null);
    try {
      const { ok, body } = await call("/api/admin/documents/url", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url }),
      });
      if (ok) {
        setNotice({ tone: "ok", text: body.duplicate ? "That page is already in the library." : "Page fetched. Indexing it now." });
        formEl.reset();
      } else {
        setNotice({ tone: "danger", text: String(body.message ?? "Could not add that URL.") });
      }
    } finally {
      setBusy(null);
      await refresh();
    }
  }

  async function action(label: string, url: string, method = "POST", success?: string) {
    setBusy(label);
    setNotice(null);
    try {
      const { ok, body } = await call(url, { method });
      setNotice(
        ok
          ? { tone: "ok", text: String(body.message ?? success ?? "Done.") }
          : { tone: "danger", text: String(body.message ?? "Request failed.") },
      );
    } finally {
      setBusy(null);
      setConfirming(null);
      await refresh();
    }
  }

  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    void upload(event.dataTransfer.files);
  }

  const totalChunks = documents.reduce((n, d) => n + d.chunkCount, 0);
  const stale = embedder ? documents.filter((d) => d.status === "ready" && d.embeddingModel !== embedder.id).length : 0;

  return (
    <div className="space-y-4">
      {embedder?.fallbackReason && (
        <p role="status" className="flex gap-2 rounded-lg bg-warn-soft p-3 text-sm text-warn">
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            Using the hashing embedder as a fallback. {embedder.fallbackReason} Keyword search still works; semantic
            matches are weaker until the local model can load.
          </span>
        </p>
      )}
      {stale > 0 && (
        <p role="status" className="rounded-lg bg-info-soft p-3 text-sm text-info">
          {stale} document{stale === 1 ? " was" : "s were"} embedded with a different model. Re-index to use vector search on {stale === 1 ? "it" : "them"}.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <label
          htmlFor="file-upload"
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={`card flex cursor-pointer flex-col items-center justify-center gap-2 border-2 border-dashed p-6 text-center ${
            dragging ? "border-accent bg-accent-soft" : ""
          }`}
        >
          {busy === "upload" ? (
            <Loader2 aria-hidden="true" className="size-7 animate-spin text-accent-text" />
          ) : (
            <FileUp aria-hidden="true" className="size-7 text-accent-text" />
          )}
          <span className="font-semibold">Upload documents</span>
          <span className="text-sm text-muted">
            Drop files here or choose them. PDF, Markdown, HTML, TXT or DOCX, up to {maxUploadMb} MB each.
          </span>
          <input
            ref={fileInput}
            id="file-upload"
            name="files"
            type="file"
            multiple
            accept=".pdf,.md,.markdown,.html,.htm,.txt,.docx"
            className="sr-only"
            onChange={(e) => e.target.files && void upload(e.target.files)}
          />
        </label>

        <form onSubmit={addUrl} className="card flex flex-col gap-3 p-5">
          <label className="label mb-0 flex items-center gap-2" htmlFor="doc-url">
            <Link2 aria-hidden="true" className="size-4 text-accent-text" /> Add from a URL
          </label>
          <input className="input" id="doc-url" name="url" type="url" placeholder="https://help.example.com/returns" required />
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary" type="submit" disabled={busy === "url"}>
              {busy === "url" ? "Fetching…" : "Fetch and index"}
            </button>
          </div>
          <p className="text-xs text-muted">Only public http(s) pages. Private network addresses are blocked.</p>
        </form>
      </div>

      <div aria-live="polite">
        {notice && (
          <p
            className={`rounded-lg p-3 text-sm ${
              notice.tone === "danger" ? "bg-danger-soft text-danger" : notice.tone === "ok" ? "bg-ok-soft text-ok" : "bg-info-soft text-info"
            }`}
          >
            {notice.text}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          {documents.length} document{documents.length === 1 ? "" : "s"}, {totalChunks} chunks
          {embedder ? ` · embeddings: ${embedder.id}` : ""}
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            className="btn btn-sm"
            type="button"
            disabled={busy !== null}
            onClick={() => void action("samples", "/api/admin/documents/import-samples", "POST", "Sample help centre queued for indexing.")}
          >
            Import sample help centre
          </button>
          <button
            className="btn btn-sm"
            type="button"
            disabled={busy !== null || !documents.length}
            onClick={() => void action("reindex-all", "/api/admin/documents/reindex", "POST", "All documents queued for re-indexing.")}
          >
            <RefreshCw aria-hidden="true" className="size-3.5" /> Re-index all
          </button>
        </div>
      </div>

      {documents.length === 0 ? (
        <EmptyState title="No documents yet">
          Upload your help-centre files, add a URL, or import the bundled Kitebird sample help centre to try the bot.
        </EmptyState>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <caption className="sr-only">Indexed documents</caption>
            <thead className="border-b border-line text-xs tracking-wide text-muted uppercase">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">Document</th>
                <th scope="col" className="px-3 py-3 font-semibold">Type</th>
                <th scope="col" className="px-3 py-3 font-semibold">Status</th>
                <th scope="col" className="px-3 py-3 text-right font-semibold">Chunks</th>
                <th scope="col" className="px-3 py-3 font-semibold">Updated</th>
                <th scope="col" className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {documents.map((doc) => (
                <tr key={doc.id} data-testid="document-row">
                  <td className="px-4 py-3 align-top">
                    <Link href={`/admin/documents/${doc.id}`} className="font-semibold hover:underline">
                      {doc.title}
                    </Link>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted">
                      <span>{doc.url ?? doc.filename}</span>
                      <span>{formatBytes(doc.sizeBytes)}</span>
                      {doc.flags.includes("possible-prompt-injection") && (
                        <Badge tone="warn">
                          <AlertTriangle aria-hidden="true" className="size-3" /> Possible prompt injection
                        </Badge>
                      )}
                    </div>
                    {doc.error && <p className="mt-1 text-xs text-danger">{doc.error}</p>}
                  </td>
                  <td className="px-3 py-3 align-top">
                    <Badge>{KIND_LABEL[doc.kind]}</Badge>
                  </td>
                  <td className="px-3 py-3 align-top">
                    <StatusBadge doc={doc} />
                  </td>
                  <td className="px-3 py-3 text-right align-top tabular-nums">{doc.chunkCount}</td>
                  <td className="px-3 py-3 align-top whitespace-nowrap text-muted">{formatDateTime(doc.updatedAt)}</td>
                  <td className="px-4 py-3 align-top">
                    <div className="flex justify-end gap-1.5">
                      {confirming === doc.id ? (
                        <>
                          <button
                            className="btn btn-sm btn-danger"
                            type="button"
                            disabled={busy !== null}
                            onClick={() => void action(`delete-${doc.id}`, `/api/admin/documents/${doc.id}`, "DELETE", `Deleted "${doc.title}".`)}
                          >
                            Confirm delete
                          </button>
                          <button className="btn btn-sm" type="button" onClick={() => setConfirming(null)}>
                            Cancel
                          </button>
                        </>
                      ) : (
                        <>
                          {doc.url && (
                            <button
                              className="btn btn-sm"
                              type="button"
                              disabled={busy !== null}
                              onClick={() => void action(`refresh-${doc.id}`, `/api/admin/documents/${doc.id}/refresh`, "POST", "Fetching the latest version.")}
                            >
                              Refresh
                            </button>
                          )}
                          <button
                            className="btn btn-sm"
                            type="button"
                            disabled={busy !== null}
                            aria-label={`Re-index ${doc.title}`}
                            onClick={() => void action(`reindex-${doc.id}`, `/api/admin/documents/${doc.id}/reindex`, "POST", `Re-indexing "${doc.title}".`)}
                          >
                            <RefreshCw aria-hidden="true" className="size-3.5" />
                            <span className="sr-only sm:not-sr-only">Re-index</span>
                          </button>
                          <button
                            className="btn btn-sm btn-danger"
                            type="button"
                            disabled={busy !== null}
                            aria-label={`Delete ${doc.title}`}
                            onClick={() => setConfirming(doc.id)}
                          >
                            <Trash2 aria-hidden="true" className="size-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
