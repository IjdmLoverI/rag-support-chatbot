import type {
  AnalyticsSnapshot,
  BotRecord,
  ChunkRecord,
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

export type DocumentPatch = Partial<
  Pick<
    DocumentRecord,
    | "title"
    | "status"
    | "error"
    | "chunkCount"
    | "flags"
    | "embeddingModel"
    | "indexedAt"
    | "updatedAt"
    | "contentHash"
    | "sizeBytes"
  >
>;

/**
 * Storage boundary. The app ships a SQLite implementation (`sqlite.ts`); a Postgres + pgvector
 * implementation only has to satisfy this interface (see docs/postgres.md).
 */
export interface Repository {
  // Documents and chunks
  createDocument(doc: NewDocument, blob: Uint8Array, at: string): Promise<DocumentRecord>;
  getDocument(id: string): Promise<DocumentRecord | null>;
  getDocumentBlob(id: string): Promise<Uint8Array | null>;
  setDocumentBlob(id: string, blob: Uint8Array): Promise<void>;
  findDocumentByHash(hash: string): Promise<DocumentRecord | null>;
  listDocuments(): Promise<DocumentRecord[]>;
  updateDocument(id: string, patch: DocumentPatch): Promise<void>;
  deleteDocument(id: string): Promise<void>;
  replaceChunks(documentId: string, chunks: NewChunk[]): Promise<void>;
  listChunks(documentId: string): Promise<ChunkRecord[]>;
  getChunk(id: string): Promise<SearchableChunk | null>;
  listSearchableChunks(): Promise<SearchableChunk[]>;
  /** Bumped on every chunk change; retrievers rebuild their in-memory index when it moves. */
  getIndexVersion(): Promise<number>;

  // Admin sessions
  /** Part of every admin session's version; bumping it signs every admin out. */
  getSessionEpoch(): Promise<number>;
  bumpSessionEpoch(): Promise<number>;

  // Bots
  getBot(id: string): Promise<BotRecord | null>;
  listBots(): Promise<BotRecord[]>;
  upsertBot(bot: BotRecord): Promise<void>;

  // Conversations
  createConversation(c: ConversationRecord): Promise<void>;
  getConversation(id: string): Promise<ConversationRecord | null>;
  touchConversation(id: string, at: string): Promise<void>;
  listConversations(limit: number, offset: number): Promise<ConversationSummary[]>;
  countConversations(): Promise<number>;
  addMessage(m: NewMessage): Promise<void>;
  getMessage(id: string): Promise<MessageRecord | null>;
  listMessages(conversationId: string): Promise<MessageRecord[]>;
  setFeedback(messageId: string, value: -1 | 0 | 1): Promise<void>;

  // Handoff
  createTicket(t: NewTicket): Promise<TicketRecord>;
  getTicket(id: string): Promise<TicketRecord | null>;
  listTickets(status?: TicketStatus): Promise<TicketRecord[]>;
  setTicketStatus(id: string, status: TicketStatus, at: string): Promise<void>;
  addOutbox(o: NewOutbox): Promise<OutboxRecord>;
  listOutbox(limit: number): Promise<OutboxRecord[]>;

  /** Deletes every conversation, ticket and notification; documents and settings stay. */
  clearVisitorData(): Promise<void>;

  // Analytics
  getAnalytics(sinceIso: string, days: number): Promise<AnalyticsSnapshot>;

  close(): void;
}
