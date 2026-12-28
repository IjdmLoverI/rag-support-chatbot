import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { Repository } from "@/lib/db/repository";
import type { DocumentRecord, DocumentSource, NewChunk } from "@/lib/db/types";
import type { Embedder, EmbedderStatus } from "@/lib/embeddings/types";
import { INJECTION_FLAG, scanForInjection } from "@/lib/guard/injection";
import { errorMessage, type Logger } from "@/lib/guard/logger";
import { chunkMarkdown, type ChunkOptions } from "@/lib/ingest/chunker";
import { ACCEPTED_EXTENSIONS, detectKind, extractDocument, UnsupportedDocumentError } from "@/lib/ingest/extract";
import type { FetchedDocument } from "@/lib/ingest/fetch-url";
import { indexText } from "@/lib/search/chunk-text";
import { searchableText } from "@/lib/search/retriever";

export interface EmbedderProvider {
  get(): Promise<Embedder>;
  status(): EmbedderStatus | null;
}

export interface IngestionDeps {
  repo: Repository;
  embedder: EmbedderProvider;
  logger: Logger;
  now: () => Date;
  maxBytes: number;
  fetchUrl: (url: string) => Promise<FetchedDocument>;
  chunkOptions?: Partial<ChunkOptions>;
}

export interface AddResult {
  document: DocumentRecord;
  duplicate: boolean;
}

export class DocumentTooLargeError extends Error {}
export class DuplicateDocumentError extends Error {}

const hashBytes = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

const EMBED_BATCH = 16;

/** On a document whose indexing was cut off by a stop or crash and started once more. */
const RETRIED_FLAG = "retried-after-restart";

export class IngestionService {
  private readonly queue: string[] = [];
  private draining: Promise<void> | null = null;

  constructor(private readonly deps: IngestionDeps) {}

  async addFile(input: {
    filename: string;
    mime: string | null;
    bytes: Uint8Array;
    source?: DocumentSource;
    url?: string | null;
  }): Promise<AddResult> {
    const { repo, now, maxBytes } = this.deps;
    if (input.bytes.byteLength > maxBytes) {
      throw new DocumentTooLargeError(`Files are limited to ${Math.round(maxBytes / 1e6)} MB.`);
    }
    if (!input.bytes.byteLength) throw new UnsupportedDocumentError("The file is empty.");
    const kind = detectKind(input.bytes, input.filename, input.mime);
    const contentHash = hashBytes(input.bytes);
    const existing = await repo.findDocumentByHash(contentHash);
    if (existing) return { document: existing, duplicate: true };

    const document = await repo.createDocument(
      {
        title: path.basename(input.filename),
        kind,
        source: input.source ?? "upload",
        filename: path.basename(input.filename),
        url: input.url ?? null,
        mime: input.mime,
        sizeBytes: input.bytes.byteLength,
        contentHash,
      },
      input.bytes,
      now().toISOString(),
    );
    this.enqueue(document.id);
    return { document, duplicate: false };
  }

  async addUrl(url: string): Promise<AddResult> {
    const fetched = await this.deps.fetchUrl(url);
    return this.addFile({
      filename: fetched.filename,
      mime: fetched.mime,
      bytes: fetched.bytes,
      source: "url",
      url: fetched.finalUrl,
    });
  }

  /**
   * Re-fetches a URL document and re-indexes it only if the content changed. The stored hash and
   * size follow the new content, so duplicate detection keeps matching what is indexed.
   */
  async refreshUrl(id: string): Promise<{ document: DocumentRecord; changed: boolean } | null> {
    const { repo, now } = this.deps;
    const doc = await repo.getDocument(id);
    if (!doc) return null;
    if (!doc.url) return { document: doc, changed: false };
    const fetched = await this.deps.fetchUrl(doc.url);
    if (fetched.bytes.byteLength > this.deps.maxBytes) {
      throw new DocumentTooLargeError(`Files are limited to ${Math.round(this.deps.maxBytes / 1e6)} MB.`);
    }
    const contentHash = hashBytes(fetched.bytes);
    if (contentHash === doc.contentHash) return { document: doc, changed: false };
    const twin = await repo.findDocumentByHash(contentHash);
    if (twin && twin.id !== id) {
      throw new DuplicateDocumentError(`The page now has the same content as "${twin.title}". Delete one of the two first.`);
    }
    await repo.setDocumentBlob(id, fetched.bytes);
    await repo.updateDocument(id, {
      contentHash,
      sizeBytes: fetched.bytes.byteLength,
      status: "queued",
      error: null,
      updatedAt: now().toISOString(),
    });
    this.enqueue(id);
    return { document: (await repo.getDocument(id)) as DocumentRecord, changed: true };
  }

  async reindex(id: string): Promise<boolean> {
    const doc = await this.deps.repo.getDocument(id);
    if (!doc) return false;
    await this.deps.repo.updateDocument(id, { status: "queued", error: null, updatedAt: this.deps.now().toISOString() });
    this.enqueue(id);
    return true;
  }

  /**
   * Picks up documents a stopped server left half done; without this they show "Indexing" for ever.
   * One that was being indexed gets a single new try: if the server stopped on it twice, the document
   * itself is the likely cause, and trying again at every start would never let the server up.
   */
  async resume(): Promise<number> {
    const { repo, logger, now } = this.deps;
    let resumed = 0;
    for (const d of await repo.listDocuments()) {
      if (d.status !== "queued" && d.status !== "processing") continue;
      if (d.status === "processing") {
        const updatedAt = now().toISOString();
        if (d.flags.includes(RETRIED_FLAG)) {
          const error = "The server stopped twice while indexing this document. It may be too large or damaged. Re-index it to try again.";
          await repo.updateDocument(d.id, { status: "failed", error, updatedAt });
          logger.error("ingest.gave_up", { documentId: d.id });
          continue;
        }
        await repo.updateDocument(d.id, { flags: [...d.flags, RETRIED_FLAG], updatedAt });
      }
      this.enqueue(d.id);
      resumed++;
    }
    return resumed;
  }

  async reindexAll(): Promise<number> {
    const docs = await this.deps.repo.listDocuments();
    for (const d of docs) await this.reindex(d.id);
    return docs.length;
  }

  async remove(id: string): Promise<void> {
    const index = this.queue.indexOf(id);
    if (index !== -1) this.queue.splice(index, 1);
    await this.deps.repo.deleteDocument(id);
  }

  /** Imports every supported file in a folder (the bundled sample help centre, or your own). */
  async importFolder(dir: string, source: DocumentSource = "sample"): Promise<AddResult[]> {
    const names = (await fs.readdir(dir)).filter((n) =>
      (ACCEPTED_EXTENSIONS as readonly string[]).includes(path.extname(n).toLowerCase()),
    );
    const results: AddResult[] = [];
    for (const name of names.sort()) {
      const bytes = new Uint8Array(await fs.readFile(path.join(dir, name)));
      results.push(await this.addFile({ filename: name, mime: null, bytes, source }));
    }
    return results;
  }

  enqueue(id: string): void {
    if (!this.queue.includes(id)) this.queue.push(id);
    this.draining ??= this.drain();
  }

  /** Resolves once the queue is empty; used by the seed script and tests. */
  async whenIdle(): Promise<void> {
    while (this.draining) await this.draining;
  }

  get pending(): number {
    return this.queue.length;
  }

  private async drain(): Promise<void> {
    try {
      for (let id = this.queue.shift(); id !== undefined; id = this.queue.shift()) {
        await this.process(id);
      }
    } finally {
      // In the same step as the last look at the queue, so nothing can be queued in between and wait.
      this.draining = null;
    }
  }

  private async process(id: string): Promise<void> {
    const { repo, logger, now } = this.deps;
    const started = Date.now();
    const doc = await repo.getDocument(id);
    if (!doc) return;
    try {
      await repo.updateDocument(id, { status: "processing", error: null, updatedAt: now().toISOString() });
      const bytes = await repo.getDocumentBlob(id);
      if (!bytes) throw new Error("The stored copy of this document is missing.");

      const extraction = await extractDocument({ bytes, filename: doc.filename, mime: doc.mime });
      const pieces = chunkMarkdown(extraction.markdown, this.deps.chunkOptions);
      if (!pieces.length) throw new UnsupportedDocumentError("No text could be split into chunks.");

      const suspicious = (text: string) => scanForInjection(text).flagged;
      const badTitle = suspicious(extraction.title);
      const scanned = pieces.map((p) => ({
        ...p,
        flags: badTitle || suspicious(p.text) || p.headingPath.some(suspicious) ? [INJECTION_FLAG] : [],
      }));
      const embedder = await this.deps.embedder.get();
      const vectors: Float32Array[] = [];
      for (let i = 0; i < scanned.length; i += EMBED_BATCH) {
        const batch = scanned.slice(i, i + EMBED_BATCH);
        vectors.push(
          ...(await embedder.embed(batch.map((p) => indexText(extraction.title, p.headingPath, searchableText(p))))),
        );
      }

      const chunks: NewChunk[] = scanned.map((p, i) => ({
        ordinal: p.ordinal,
        headingPath: p.headingPath,
        text: p.text,
        tokenCount: p.tokenCount,
        embedding: vectors[i] ?? null,
        embeddingModel: embedder.id,
        flags: p.flags,
      }));
      const flagged = chunks.some((c) => c.flags.includes(INJECTION_FLAG));

      await repo.replaceChunks(id, chunks);
      const at = now().toISOString();
      await repo.updateDocument(id, {
        title: extraction.title,
        status: "ready",
        error: null,
        chunkCount: chunks.length,
        flags: flagged ? [INJECTION_FLAG] : [],
        embeddingModel: embedder.id,
        indexedAt: at,
        updatedAt: at,
      });
      logger.info("ingest.ready", {
        documentId: id,
        kind: extraction.kind,
        chunks: chunks.length,
        flagged,
        embedder: embedder.id,
        ms: Date.now() - started,
      });
    } catch (error) {
      if (!(await repo.getDocument(id))) return;
      await repo.updateDocument(id, { status: "failed", error: errorMessage(error), updatedAt: now().toISOString() });
      logger.warn("ingest.failed", { documentId: id, error: errorMessage(error) });
    }
  }
}
