export type DocumentKind = "pdf" | "markdown" | "html" | "text" | "docx";
export type DocumentStatus = "queued" | "processing" | "ready" | "failed";
export type DocumentSource = "upload" | "url" | "sample";

export interface DocumentRecord {
  id: string;
  title: string;
  kind: DocumentKind;
  source: DocumentSource;
  filename: string | null;
  url: string | null;
  mime: string | null;
  sizeBytes: number;
  contentHash: string;
  status: DocumentStatus;
  error: string | null;
  chunkCount: number;
  flags: string[];
  embeddingModel: string | null;
  createdAt: string;
  updatedAt: string;
  indexedAt: string | null;
}

export type NewDocument = Pick<
  DocumentRecord,
  "title" | "kind" | "source" | "filename" | "url" | "mime" | "sizeBytes" | "contentHash"
>;

export interface ChunkRecord {
  id: string;
  documentId: string;
  ordinal: number;
  headingPath: string[];
  text: string;
  tokenCount: number;
  embedding: Float32Array | null;
  embeddingModel: string | null;
  flags: string[];
}

export type NewChunk = Omit<ChunkRecord, "id" | "documentId">;

/** A chunk joined with the fields retrieval and citations need from its document. */
export interface SearchableChunk extends ChunkRecord {
  documentTitle: string;
  documentUrl: string | null;
  documentFilename: string | null;
}

export interface BotRecord {
  id: string;
  name: string;
  companyName: string;
  greeting: string;
  color: string;
  allowedOrigins: string[];
  createdAt: string;
}

export interface ConversationRecord {
  id: string;
  botId: string;
  origin: string | null;
  ipHash: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Citation {
  n: number;
  chunkId: string;
  documentId: string;
  title: string;
  section: string;
}

export interface RetrievedRef {
  chunkId: string;
  score: number;
}

export type AnswerMode = "demo" | "anthropic" | "openai" | "none";

export interface MessageRecord {
  id: string;
  conversationId: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  /** For assistant messages: the user message being answered. */
  replyTo: string | null;
  answered: boolean | null;
  mode: AnswerMode | null;
  citations: Citation[];
  retrieved: RetrievedRef[];
  latencyMs: number | null;
  feedback: -1 | 0 | 1;
}

export type NewMessage = Omit<MessageRecord, "feedback">;

export interface ConversationSummary extends ConversationRecord {
  messageCount: number;
  firstQuestion: string | null;
  unanswered: number;
  feedbackUp: number;
  feedbackDown: number;
  hasTicket: boolean;
}

export type TicketStatus = "open" | "closed";

export interface TranscriptLine {
  role: "user" | "assistant";
  content: string;
  createdAt: string;
}

export interface TicketRecord {
  id: string;
  ref: string;
  conversationId: string | null;
  botId: string;
  email: string;
  name: string | null;
  question: string;
  status: TicketStatus;
  transcript: TranscriptLine[];
  createdAt: string;
  updatedAt: string;
}

export type NewTicket = Omit<TicketRecord, "id" | "ref" | "status" | "updatedAt">;

export type NotifyChannel = "slack" | "telegram" | "email";
export type OutboxStatus = "demo" | "sent" | "failed";

export interface OutboxRecord {
  id: string;
  channel: NotifyChannel;
  ticketId: string | null;
  subject: string;
  body: string;
  status: OutboxStatus;
  error: string | null;
  createdAt: string;
}

export type NewOutbox = Omit<OutboxRecord, "id">;

export interface DailyPoint {
  day: string;
  conversations: number;
  questions: number;
  answered: number;
  unanswered: number;
}

export interface AnalyticsSnapshot {
  rangeDays: number;
  conversations: number;
  questions: number;
  answered: number;
  unanswered: number;
  handoffs: number;
  feedbackUp: number;
  feedbackDown: number;
  daily: DailyPoint[];
  unansweredQuestions: { question: string; count: number; lastAskedAt: string }[];
  topSources: { documentId: string; title: string; citations: number }[];
  recentDownvotes: { messageId: string; conversationId: string; question: string; answer: string; createdAt: string }[];
}
