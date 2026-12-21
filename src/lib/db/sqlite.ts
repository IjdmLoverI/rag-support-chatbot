import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import type { DocumentPatch, Repository } from "@/lib/db/repository";
import type {
  AnalyticsSnapshot,
  BotRecord,
  ChunkRecord,
  Citation,
  ConversationRecord,
  ConversationSummary,
  DocumentRecord,
  MessageRecord,
  NewChunk,
  NewDocument,
  NewMessage,
  NewOutbox,
  NewTicket,
  OutboxRecord,
  SearchableChunk,
  TicketRecord,
  TicketStatus,
} from "@/lib/db/types";
import { fromBlob, toBlob } from "@/lib/search/vector";

const MIGRATIONS: string[] = [
  `
  CREATE TABLE documents (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    kind TEXT NOT NULL,
    source TEXT NOT NULL,
    filename TEXT,
    url TEXT,
    mime TEXT,
    size_bytes INTEGER NOT NULL DEFAULT 0,
    content_hash TEXT NOT NULL,
    status TEXT NOT NULL,
    error TEXT,
    chunk_count INTEGER NOT NULL DEFAULT 0,
    flags TEXT NOT NULL DEFAULT '[]',
    embedding_model TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    indexed_at TEXT
  );
  CREATE INDEX documents_hash ON documents(content_hash);

  CREATE TABLE document_blobs (
    document_id TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
    data BLOB NOT NULL
  );

  CREATE TABLE chunks (
    id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    ordinal INTEGER NOT NULL,
    heading_path TEXT NOT NULL,
    text TEXT NOT NULL,
    token_count INTEGER NOT NULL,
    embedding BLOB,
    embedding_model TEXT,
    flags TEXT NOT NULL DEFAULT '[]'
  );
  CREATE INDEX chunks_document ON chunks(document_id, ordinal);

  CREATE TABLE bots (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    company_name TEXT NOT NULL,
    greeting TEXT NOT NULL,
    color TEXT NOT NULL,
    allowed_origins TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
  );

  CREATE TABLE conversations (
    id TEXT PRIMARY KEY,
    bot_id TEXT NOT NULL,
    origin TEXT,
    ip_hash TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX conversations_updated ON conversations(updated_at);

  CREATE TABLE messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL,
    reply_to TEXT,
    answered INTEGER,
    mode TEXT,
    citations TEXT NOT NULL DEFAULT '[]',
    retrieved TEXT NOT NULL DEFAULT '[]',
    latency_ms INTEGER,
    feedback INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX messages_conversation ON messages(conversation_id, created_at);
  CREATE INDEX messages_created ON messages(created_at);

  CREATE TABLE tickets (
    id TEXT PRIMARY KEY,
    seq INTEGER NOT NULL UNIQUE,
    conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
    bot_id TEXT NOT NULL,
    email TEXT NOT NULL,
    name TEXT,
    question TEXT NOT NULL,
    status TEXT NOT NULL,
    transcript TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE outbox (
    id TEXT PRIMARY KEY,
    channel TEXT NOT NULL,
    ticket_id TEXT REFERENCES tickets(id) ON DELETE SET NULL,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    status TEXT NOT NULL,
    error TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE meta (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
  INSERT INTO meta (key, value) VALUES ('index_version', 0);
  `,
];

type Row = Record<string, unknown>;

/**
 * Chunk ids come from the document and the passage text (plus a counter for repeated text), so
 * re-indexing, switching the embedder or refreshing an unchanged page keeps every citation link
 * working. UUID-shaped (version 8) so they fit wherever ids are validated as UUIDs.
 */
export function stableChunkId(documentId: string, text: string, occurrence: number): string {
  const h = createHash("sha256").update(`${documentId}\u0000${occurrence}\u0000${text}`).digest("hex");
  const variant = ((Number.parseInt(h[16] as string, 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const json = <T>(value: unknown, fallback: T): T => {
  if (typeof value !== "string") return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
};

const str = (v: unknown): string => String(v ?? "");
const strOrNull = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));

function toDocument(r: Row): DocumentRecord {
  return {
    id: str(r.id),
    title: str(r.title),
    kind: str(r.kind) as DocumentRecord["kind"],
    source: str(r.source) as DocumentRecord["source"],
    filename: strOrNull(r.filename),
    url: strOrNull(r.url),
    mime: strOrNull(r.mime),
    sizeBytes: Number(r.size_bytes ?? 0),
    contentHash: str(r.content_hash),
    status: str(r.status) as DocumentRecord["status"],
    error: strOrNull(r.error),
    chunkCount: Number(r.chunk_count ?? 0),
    flags: json<string[]>(r.flags, []),
    embeddingModel: strOrNull(r.embedding_model),
    createdAt: str(r.created_at),
    updatedAt: str(r.updated_at),
    indexedAt: strOrNull(r.indexed_at),
  };
}

function toChunk(r: Row): ChunkRecord {
  return {
    id: str(r.id),
    documentId: str(r.document_id),
    ordinal: Number(r.ordinal),
    headingPath: json<string[]>(r.heading_path, []),
    text: str(r.text),
    tokenCount: Number(r.token_count),
    embedding: r.embedding instanceof Uint8Array ? fromBlob(r.embedding) : null,
    embeddingModel: strOrNull(r.embedding_model),
    flags: json<string[]>(r.flags, []),
  };
}

function toSearchable(r: Row): SearchableChunk {
  return {
    ...toChunk(r),
    documentTitle: str(r.document_title),
    documentUrl: strOrNull(r.document_url),
    documentFilename: strOrNull(r.document_filename),
  };
}

function toBot(r: Row): BotRecord {
  return {
    id: str(r.id),
    name: str(r.name),
    companyName: str(r.company_name),
    greeting: str(r.greeting),
    color: str(r.color),
    allowedOrigins: json<string[]>(r.allowed_origins, []),
    createdAt: str(r.created_at),
  };
}

function toConversation(r: Row): ConversationRecord {
  return {
    id: str(r.id),
    botId: str(r.bot_id),
    origin: strOrNull(r.origin),
    ipHash: strOrNull(r.ip_hash),
    createdAt: str(r.created_at),
    updatedAt: str(r.updated_at),
  };
}

function toMessage(r: Row): MessageRecord {
  return {
    id: str(r.id),
    conversationId: str(r.conversation_id),
    role: str(r.role) as MessageRecord["role"],
    content: str(r.content),
    createdAt: str(r.created_at),
    replyTo: strOrNull(r.reply_to),
    answered: r.answered === null || r.answered === undefined ? null : Number(r.answered) === 1,
    mode: strOrNull(r.mode) as MessageRecord["mode"],
    citations: json<Citation[]>(r.citations, []),
    retrieved: json<MessageRecord["retrieved"]>(r.retrieved, []),
    latencyMs: r.latency_ms === null || r.latency_ms === undefined ? null : Number(r.latency_ms),
    feedback: Math.sign(Number(r.feedback ?? 0)) as -1 | 0 | 1,
  };
}

function toTicket(r: Row): TicketRecord {
  return {
    id: str(r.id),
    ref: `KB-${Number(r.seq)}`,
    conversationId: strOrNull(r.conversation_id),
    botId: str(r.bot_id),
    email: str(r.email),
    name: strOrNull(r.name),
    question: str(r.question),
    status: str(r.status) as TicketStatus,
    transcript: json<TicketRecord["transcript"]>(r.transcript, []),
    createdAt: str(r.created_at),
    updatedAt: str(r.updated_at),
  };
}

function toOutbox(r: Row): OutboxRecord {
  return {
    id: str(r.id),
    channel: str(r.channel) as OutboxRecord["channel"],
    ticketId: strOrNull(r.ticket_id),
    subject: str(r.subject),
    body: str(r.body),
    status: str(r.status) as OutboxRecord["status"],
    error: strOrNull(r.error),
    createdAt: str(r.created_at),
  };
}

const CHUNK_COLUMNS =
  "c.id, c.document_id, c.ordinal, c.heading_path, c.text, c.token_count, c.embedding, c.embedding_model, c.flags";
const SEARCHABLE_SELECT = `SELECT ${CHUNK_COLUMNS}, d.title AS document_title, d.url AS document_url,
  d.filename AS document_filename FROM chunks c JOIN documents d ON d.id = c.document_id`;

export function normalizeQuestion(q: string): string {
  return q
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export class SqliteRepository implements Repository {
  private readonly db: Database.Database;

  constructor(filename: string) {
    if (filename !== ":memory:") fs.mkdirSync(path.dirname(path.resolve(filename)), { recursive: true });
    this.db = new Database(filename);
    if (filename !== ":memory:") this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    this.db.pragma("busy_timeout = 5000");
    this.migrate();
  }

  private migrate(): void {
    const current = Number(this.db.pragma("user_version", { simple: true }));
    for (let v = current; v < MIGRATIONS.length; v++) {
      this.db.transaction(() => {
        this.db.exec(MIGRATIONS[v] as string);
        this.db.pragma(`user_version = ${v + 1}`);
      })();
    }
  }

  private bumpIndexVersion(): void {
    this.db.prepare("UPDATE meta SET value = value + 1 WHERE key = 'index_version'").run();
  }

  async createDocument(doc: NewDocument, blob: Uint8Array, at: string): Promise<DocumentRecord> {
    const id = randomUUID();
    this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO documents (id, title, kind, source, filename, url, mime, size_bytes, content_hash,
            status, created_at, updated_at)
           VALUES (@id, @title, @kind, @source, @filename, @url, @mime, @sizeBytes, @contentHash, 'queued', @at, @at)`,
        )
        .run({ ...doc, id, at });
      this.db.prepare("INSERT INTO document_blobs (document_id, data) VALUES (?, ?)").run(id, Buffer.from(blob));
    })();
    return (await this.getDocument(id)) as DocumentRecord;
  }

  async getDocument(id: string): Promise<DocumentRecord | null> {
    const row = this.db.prepare("SELECT * FROM documents WHERE id = ?").get(id) as Row | undefined;
    return row ? toDocument(row) : null;
  }

  async getDocumentBlob(id: string): Promise<Uint8Array | null> {
    const row = this.db.prepare("SELECT data FROM document_blobs WHERE document_id = ?").get(id) as
      | { data: Buffer }
      | undefined;
    return row ? new Uint8Array(row.data) : null;
  }

  async setDocumentBlob(id: string, blob: Uint8Array): Promise<void> {
    this.db
      .prepare(
        "INSERT INTO document_blobs (document_id, data) VALUES (?, ?) ON CONFLICT(document_id) DO UPDATE SET data = excluded.data",
      )
      .run(id, Buffer.from(blob));
  }

  async findDocumentByHash(hash: string): Promise<DocumentRecord | null> {
    const row = this.db.prepare("SELECT * FROM documents WHERE content_hash = ? LIMIT 1").get(hash) as
      | Row
      | undefined;
    return row ? toDocument(row) : null;
  }

  async listDocuments(): Promise<DocumentRecord[]> {
    const rows = this.db.prepare("SELECT * FROM documents ORDER BY created_at DESC, title").all() as Row[];
    return rows.map(toDocument);
  }

  async updateDocument(id: string, patch: DocumentPatch): Promise<void> {
    const columns: Record<keyof DocumentPatch, string> = {
      title: "title",
      status: "status",
      error: "error",
      chunkCount: "chunk_count",
      flags: "flags",
      embeddingModel: "embedding_model",
      indexedAt: "indexed_at",
      updatedAt: "updated_at",
      contentHash: "content_hash",
      sizeBytes: "size_bytes",
    };
    const sets: string[] = [];
    const values: Record<string, unknown> = { id };
    for (const [key, value] of Object.entries(patch) as [keyof DocumentPatch, unknown][]) {
      if (value === undefined) continue;
      sets.push(`${columns[key]} = @${key}`);
      values[key] = key === "flags" ? JSON.stringify(value) : value;
    }
    if (!sets.length) return;
    this.db.prepare(`UPDATE documents SET ${sets.join(", ")} WHERE id = @id`).run(values);
    if (patch.title !== undefined) this.bumpIndexVersion();
  }

  async deleteDocument(id: string): Promise<void> {
    this.db.transaction(() => {
      this.db.prepare("DELETE FROM documents WHERE id = ?").run(id);
      this.bumpIndexVersion();
    })();
  }

  async replaceChunks(documentId: string, chunks: NewChunk[]): Promise<void> {
    const insert = this.db.prepare(
      `INSERT INTO chunks (id, document_id, ordinal, heading_path, text, token_count, embedding, embedding_model, flags)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const seen = new Map<string, number>();
    this.db.transaction(() => {
      this.db.prepare("DELETE FROM chunks WHERE document_id = ?").run(documentId);
      for (const c of chunks) {
        const occurrence = seen.get(c.text) ?? 0;
        seen.set(c.text, occurrence + 1);
        insert.run(
          stableChunkId(documentId, c.text, occurrence),
          documentId,
          c.ordinal,
          JSON.stringify(c.headingPath),
          c.text,
          c.tokenCount,
          c.embedding ? toBlob(c.embedding) : null,
          c.embeddingModel,
          JSON.stringify(c.flags),
        );
      }
      this.bumpIndexVersion();
    })();
  }

  async listChunks(documentId: string): Promise<ChunkRecord[]> {
    const rows = this.db
      .prepare(`SELECT ${CHUNK_COLUMNS} FROM chunks c WHERE c.document_id = ? ORDER BY c.ordinal`)
      .all(documentId) as Row[];
    return rows.map(toChunk);
  }

  async getChunk(id: string): Promise<SearchableChunk | null> {
    const row = this.db.prepare(`${SEARCHABLE_SELECT} WHERE c.id = ?`).get(id) as Row | undefined;
    return row ? toSearchable(row) : null;
  }

  async listSearchableChunks(): Promise<SearchableChunk[]> {
    const rows = this.db.prepare(`${SEARCHABLE_SELECT} ORDER BY d.created_at, d.title, c.ordinal`).all() as Row[];
    return rows.map(toSearchable);
  }

  async getIndexVersion(): Promise<number> {
    const row = this.db.prepare("SELECT value FROM meta WHERE key = 'index_version'").get() as { value: number };
    return row.value;
  }

  async getSessionEpoch(): Promise<number> {
    const row = this.db.prepare("SELECT value FROM meta WHERE key = 'session_epoch'").get() as { value: number } | undefined;
    return row?.value ?? 0;
  }

  async bumpSessionEpoch(): Promise<number> {
    this.db
      .prepare(
        "INSERT INTO meta (key, value) VALUES ('session_epoch', 1) ON CONFLICT(key) DO UPDATE SET value = value + 1",
      )
      .run();
    return this.getSessionEpoch();
  }

  async getBot(id: string): Promise<BotRecord | null> {
    const row = this.db.prepare("SELECT * FROM bots WHERE id = ?").get(id) as Row | undefined;
    return row ? toBot(row) : null;
  }

  async listBots(): Promise<BotRecord[]> {
    return (this.db.prepare("SELECT * FROM bots ORDER BY created_at").all() as Row[]).map(toBot);
  }

  async upsertBot(bot: BotRecord): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO bots (id, name, company_name, greeting, color, allowed_origins, created_at)
         VALUES (@id, @name, @companyName, @greeting, @color, @allowedOrigins, @createdAt)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, company_name = excluded.company_name,
           greeting = excluded.greeting, color = excluded.color, allowed_origins = excluded.allowed_origins`,
      )
      .run({ ...bot, allowedOrigins: JSON.stringify(bot.allowedOrigins) });
  }

  async createConversation(c: ConversationRecord): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO conversations (id, bot_id, origin, ip_hash, created_at, updated_at)
         VALUES (@id, @botId, @origin, @ipHash, @createdAt, @updatedAt)`,
      )
      .run(c);
  }

  async getConversation(id: string): Promise<ConversationRecord | null> {
    const row = this.db.prepare("SELECT * FROM conversations WHERE id = ?").get(id) as Row | undefined;
    return row ? toConversation(row) : null;
  }

  async touchConversation(id: string, at: string): Promise<void> {
    this.db.prepare("UPDATE conversations SET updated_at = ? WHERE id = ?").run(at, id);
  }

  async listConversations(limit: number, offset: number): Promise<ConversationSummary[]> {
    const rows = this.db
      .prepare(
        `SELECT c.*,
          (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS message_count,
          (SELECT m.content FROM messages m WHERE m.conversation_id = c.id AND m.role = 'user'
             ORDER BY m.created_at, m.rowid LIMIT 1) AS first_question,
          (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.role = 'assistant' AND m.answered = 0) AS unanswered,
          (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.feedback = 1) AS feedback_up,
          (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.feedback = -1) AS feedback_down,
          EXISTS (SELECT 1 FROM tickets t WHERE t.conversation_id = c.id) AS has_ticket
         FROM conversations c ORDER BY c.updated_at DESC LIMIT ? OFFSET ?`,
      )
      .all(limit, offset) as Row[];
    return rows.map((r) => ({
      ...toConversation(r),
      messageCount: Number(r.message_count),
      firstQuestion: strOrNull(r.first_question),
      unanswered: Number(r.unanswered),
      feedbackUp: Number(r.feedback_up),
      feedbackDown: Number(r.feedback_down),
      hasTicket: Number(r.has_ticket) === 1,
    }));
  }

  async countConversations(): Promise<number> {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM conversations").get() as { n: number }).n;
  }

  async addMessage(m: NewMessage): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO messages (id, conversation_id, role, content, created_at, reply_to, answered, mode, citations,
           retrieved, latency_ms)
         VALUES (@id, @conversationId, @role, @content, @createdAt, @replyTo, @answered, @mode, @citations,
           @retrieved, @latencyMs)`,
      )
      .run({
        ...m,
        answered: m.answered === null ? null : m.answered ? 1 : 0,
        citations: JSON.stringify(m.citations),
        retrieved: JSON.stringify(m.retrieved),
      });
  }

  async getMessage(id: string): Promise<MessageRecord | null> {
    const row = this.db.prepare("SELECT * FROM messages WHERE id = ?").get(id) as Row | undefined;
    return row ? toMessage(row) : null;
  }

  async listMessages(conversationId: string): Promise<MessageRecord[]> {
    const rows = this.db
      .prepare("SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at, rowid")
      .all(conversationId) as Row[];
    return rows.map(toMessage);
  }

  async setFeedback(messageId: string, value: -1 | 0 | 1): Promise<void> {
    this.db.prepare("UPDATE messages SET feedback = ? WHERE id = ? AND role = 'assistant'").run(value, messageId);
  }

  async createTicket(t: NewTicket): Promise<TicketRecord> {
    const id = randomUUID();
    this.db.transaction(() => {
      const { next } = this.db.prepare("SELECT COALESCE(MAX(seq), 1000) + 1 AS next FROM tickets").get() as {
        next: number;
      };
      this.db
        .prepare(
          `INSERT INTO tickets (id, seq, conversation_id, bot_id, email, name, question, status, transcript, created_at, updated_at)
           VALUES (@id, @seq, @conversationId, @botId, @email, @name, @question, 'open', @transcript, @createdAt, @createdAt)`,
        )
        .run({ ...t, id, seq: next, transcript: JSON.stringify(t.transcript) });
    })();
    return (await this.getTicket(id)) as TicketRecord;
  }

  async getTicket(id: string): Promise<TicketRecord | null> {
    const row = this.db.prepare("SELECT * FROM tickets WHERE id = ?").get(id) as Row | undefined;
    return row ? toTicket(row) : null;
  }

  async listTickets(status?: TicketStatus): Promise<TicketRecord[]> {
    const rows = (
      status
        ? this.db.prepare("SELECT * FROM tickets WHERE status = ? ORDER BY created_at DESC").all(status)
        : this.db.prepare("SELECT * FROM tickets ORDER BY created_at DESC").all()
    ) as Row[];
    return rows.map(toTicket);
  }

  async setTicketStatus(id: string, status: TicketStatus, at: string): Promise<void> {
    this.db.prepare("UPDATE tickets SET status = ?, updated_at = ? WHERE id = ?").run(status, at, id);
  }

  async addOutbox(o: NewOutbox): Promise<OutboxRecord> {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO outbox (id, channel, ticket_id, subject, body, status, error, created_at)
         VALUES (@id, @channel, @ticketId, @subject, @body, @status, @error, @createdAt)`,
      )
      .run({ ...o, id });
    return { ...o, id };
  }

  async listOutbox(limit: number): Promise<OutboxRecord[]> {
    const rows = this.db.prepare("SELECT * FROM outbox ORDER BY created_at DESC, rowid DESC LIMIT ?").all(limit) as Row[];
    return rows.map(toOutbox);
  }

  async clearVisitorData(): Promise<void> {
    this.db.transaction(() => {
      for (const table of ["outbox", "tickets", "messages", "conversations"]) this.db.exec(`DELETE FROM ${table}`);
    })();
  }

  async getAnalytics(sinceIso: string, days: number): Promise<AnalyticsSnapshot> {
    const one = (sql: string, ...params: unknown[]) =>
      Number((this.db.prepare(sql).get(...params) as { n: number | null }).n ?? 0);

    const conversations = one("SELECT COUNT(*) AS n FROM conversations WHERE created_at >= ?", sinceIso);
    const questions = one("SELECT COUNT(*) AS n FROM messages WHERE role = 'user' AND created_at >= ?", sinceIso);
    const answered = one(
      "SELECT COUNT(*) AS n FROM messages WHERE role = 'assistant' AND answered = 1 AND created_at >= ?",
      sinceIso,
    );
    const unanswered = one(
      "SELECT COUNT(*) AS n FROM messages WHERE role = 'assistant' AND answered = 0 AND created_at >= ?",
      sinceIso,
    );
    const handoffs = one("SELECT COUNT(*) AS n FROM tickets WHERE created_at >= ?", sinceIso);
    const feedbackUp = one("SELECT COUNT(*) AS n FROM messages WHERE feedback = 1 AND created_at >= ?", sinceIso);
    const feedbackDown = one("SELECT COUNT(*) AS n FROM messages WHERE feedback = -1 AND created_at >= ?", sinceIso);

    const perDay = (sql: string) =>
      new Map(
        (this.db.prepare(sql).all(sinceIso) as { day: string; n: number }[]).map((r) => [r.day, Number(r.n)]),
      );
    const convByDay = perDay(
      "SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM conversations WHERE created_at >= ? GROUP BY day",
    );
    const qByDay = perDay(
      "SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM messages WHERE role = 'user' AND created_at >= ? GROUP BY day",
    );
    const unByDay = perDay(
      "SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM messages WHERE role = 'assistant' AND answered = 0 AND created_at >= ? GROUP BY day",
    );
    const ansByDay = perDay(
      "SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM messages WHERE role = 'assistant' AND answered = 1 AND created_at >= ? GROUP BY day",
    );
    const start = new Date(`${sinceIso.slice(0, 10)}T00:00:00.000Z`);
    const daily = Array.from({ length: days }, (_, i) => {
      const day = new Date(start.getTime() + i * 86_400_000).toISOString().slice(0, 10);
      return {
        day,
        conversations: convByDay.get(day) ?? 0,
        questions: qByDay.get(day) ?? 0,
        answered: ansByDay.get(day) ?? 0,
        unanswered: unByDay.get(day) ?? 0,
      };
    });

    const missRows = this.db
      .prepare(
        `SELECT u.content AS question, a.created_at AS at FROM messages a
         JOIN messages u ON u.id = a.reply_to
         WHERE a.role = 'assistant' AND a.answered = 0 AND a.created_at >= ?
         ORDER BY a.created_at DESC`,
      )
      .all(sinceIso) as { question: string; at: string }[];
    const grouped = new Map<string, { question: string; count: number; lastAskedAt: string }>();
    for (const row of missRows) {
      const key = normalizeQuestion(row.question);
      const entry = grouped.get(key);
      if (entry) entry.count++;
      else grouped.set(key, { question: row.question, count: 1, lastAskedAt: row.at });
    }
    const unansweredQuestions = [...grouped.values()]
      .sort((a, b) => b.count - a.count || b.lastAskedAt.localeCompare(a.lastAskedAt))
      .slice(0, 10);

    const sourceRows = this.db
      .prepare(
        `SELECT json_extract(j.value, '$.documentId') AS document_id,
                MAX(json_extract(j.value, '$.title')) AS cited_title,
                COUNT(*) AS n
         FROM messages m, json_each(m.citations) j
         WHERE m.role = 'assistant' AND m.created_at >= ?
         GROUP BY document_id ORDER BY n DESC LIMIT 8`,
      )
      .all(sinceIso) as { document_id: string; cited_title: string; n: number }[];
    const titles = new Map(
      (this.db.prepare("SELECT id, title FROM documents").all() as { id: string; title: string }[]).map((d) => [
        d.id,
        d.title,
      ]),
    );
    const topSources = sourceRows.map((r) => ({
      documentId: r.document_id,
      title: titles.get(r.document_id) ?? r.cited_title,
      citations: Number(r.n),
    }));

    const recentDownvotes = (
      this.db
        .prepare(
          `SELECT a.id AS message_id, a.conversation_id, a.content AS answer, a.created_at, u.content AS question
           FROM messages a LEFT JOIN messages u ON u.id = a.reply_to
           WHERE a.role = 'assistant' AND a.feedback = -1 AND a.created_at >= ?
           ORDER BY a.created_at DESC LIMIT 5`,
        )
        .all(sinceIso) as Row[]
    ).map((r) => ({
      messageId: str(r.message_id),
      conversationId: str(r.conversation_id),
      question: str(r.question),
      answer: str(r.answer),
      createdAt: str(r.created_at),
    }));

    return {
      rangeDays: days,
      conversations,
      questions,
      answered,
      unanswered,
      handoffs,
      feedbackUp,
      feedbackDown,
      daily,
      unansweredQuestions,
      topSources,
      recentDownvotes,
    };
  }

  close(): void {
    this.db.close();
  }
}
