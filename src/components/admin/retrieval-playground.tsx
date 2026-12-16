"use client";

import { useState, type FormEvent } from "react";
import { Badge } from "@/components/admin/ui";
import { plainText } from "@/lib/format";
import type { RetrievalResult } from "@/lib/search/retriever";

export function RetrievalPlayground() {
  const [result, setResult] = useState<RetrievalResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const q = String(data.get("q") ?? "").trim();
    if (!q) return;
    setPending(true);
    setError(null);
    const response = await fetch(`/api/admin/retrieval?q=${encodeURIComponent(q)}&mode=${data.get("mode")}`);
    const body = (await response.json().catch(() => ({}))) as RetrievalResult & { message?: string };
    setPending(false);
    if (!response.ok) {
      setError(body.message ?? "Search failed.");
      return;
    }
    setResult(body);
  }

  return (
    <div>
      <form onSubmit={onSubmit} className="flex flex-wrap gap-2">
        <label className="sr-only" htmlFor="rp-q">
          Test question
        </label>
        <input className="input min-w-0 flex-1" id="rp-q" name="q" placeholder="How long does charging take?" />
        <label className="sr-only" htmlFor="rp-mode">
          Retriever
        </label>
        <select id="rp-mode" name="mode" className="input w-auto" defaultValue="hybrid">
          <option value="hybrid">Hybrid (RRF)</option>
          <option value="bm25">BM25 only</option>
          <option value="vector">Vector only</option>
        </select>
        <button className="btn btn-primary" type="submit" disabled={pending}>
          {pending ? "Searching…" : "Search"}
        </button>
      </form>
      <div aria-live="polite" className="mt-3">
        {error && <p className="text-sm text-danger">{error}</p>}
        {result && (
          <>
            <p className="mb-2 flex flex-wrap gap-2 text-xs">
              <Badge tone={result.confidence.answerable ? "ok" : "warn"}>
                {result.confidence.answerable ? "Answerable" : "Would hand off"}
              </Badge>
              <Badge>coverage {result.confidence.coverage.toFixed(2)}</Badge>
              <Badge>top cosine {result.confidence.topCosine === null ? "n/a" : result.confidence.topCosine.toFixed(2)}</Badge>
            </p>
            <ol className="space-y-2 text-sm">
              {result.passages.map((p, i) => (
                <li key={p.chunkId} className="rounded-lg border border-line p-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                    <span className="font-bold text-text">{i + 1}.</span>
                    <span className="font-semibold text-text">{p.documentTitle}</span>
                    <span>{p.section}</span>
                    <span className="ml-auto tabular-nums">
                      BM25 #{p.bm25Rank ?? "–"} &middot; vector #{p.vectorRank ?? "–"}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-3 whitespace-pre-line text-muted">{plainText(p.text)}</p>
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </div>
  );
}
