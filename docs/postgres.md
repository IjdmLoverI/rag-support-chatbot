# Moving to Postgres + pgvector

The app ships with SQLite (one file, no server, zero setup), which is the right choice for a single
instance with a help centre of up to a few thousand chunks. Everything that touches storage goes
through the `Repository` interface in `src/lib/db/repository.ts`, so a Postgres deployment is an
adapter swap, not a rewrite.

## When to switch

- You run more than one app instance (SQLite is a local file).
- The corpus grows past roughly 20k chunks and the in-memory vector scan becomes noticeable.
- You already operate Postgres and want backups, replicas and access control in one place.

## Schema

The tables mirror the SQLite schema in `src/lib/db/sqlite.ts`. The differences: `vector(384)`
instead of a BLOB (dimension of the configured embedder: 384 for all-MiniLM-L6-v2, 1536 for
`text-embedding-3-small`), `jsonb` for JSON columns, `timestamptz` for times, and a generated
`tsvector` column for keyword search.

```sql
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE documents (
  id uuid PRIMARY KEY,
  title text NOT NULL,
  kind text NOT NULL,
  source text NOT NULL,
  filename text,
  url text,
  mime text,
  size_bytes integer NOT NULL DEFAULT 0,
  content_hash text NOT NULL,
  status text NOT NULL,
  error text,
  chunk_count integer NOT NULL DEFAULT 0,
  flags jsonb NOT NULL DEFAULT '[]',
  embedding_model text,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  indexed_at timestamptz
);
CREATE INDEX documents_hash ON documents (content_hash);

CREATE TABLE document_blobs (
  document_id uuid PRIMARY KEY REFERENCES documents (id) ON DELETE CASCADE,
  data bytea NOT NULL
);

CREATE TABLE chunks (
  id uuid PRIMARY KEY,
  document_id uuid NOT NULL REFERENCES documents (id) ON DELETE CASCADE,
  ordinal integer NOT NULL,
  heading_path jsonb NOT NULL,
  text text NOT NULL,
  token_count integer NOT NULL,
  embedding vector(384),
  embedding_model text,
  flags jsonb NOT NULL DEFAULT '[]',
  search tsvector GENERATED ALWAYS AS (to_tsvector('english', text)) STORED
);
CREATE INDEX chunks_document ON chunks (document_id, ordinal);
CREATE INDEX chunks_search ON chunks USING gin (search);
CREATE INDEX chunks_embedding ON chunks USING hnsw (embedding vector_cosine_ops);

-- bots, conversations, messages, tickets, outbox: same columns as SQLite,
-- with jsonb for allowed_origins / citations / retrieved / transcript.
```

## What changes in code

1. **`PostgresRepository implements Repository`** using `pg` (`Pool`). The methods are plain
   CRUD; `createTicket` takes the next sequence number inside a transaction (or uses a
   `SEQUENCE`), and `getAnalytics` uses `jsonb_array_elements(citations)` where SQLite uses
   `json_each`.
2. **Search can move into the database.** Today `HybridRetriever` builds its BM25 index and
   vector list in memory from `listSearchableChunks()`. With pgvector, the two candidate lists
   come from SQL and RRF stays in TypeScript:

   ```sql
   -- vector candidates
   SELECT id FROM chunks WHERE embedding_model = $2
   ORDER BY embedding <=> $1 LIMIT 20;

   -- keyword candidates (ts_rank_cd is not BM25, but plays the same role in fusion)
   SELECT id FROM chunks, websearch_to_tsquery('english', $1) q
   WHERE search @@ q ORDER BY ts_rank_cd(search, q) DESC LIMIT 20;
   ```

   RRF only looks at ranks, so mixing `ts_rank_cd` with cosine distance needs no score
   calibration. For true BM25 inside Postgres, ParadeDB's `pg_search` extension is a drop-in.
3. **Index versioning** becomes unnecessary when search runs in SQL; keep `getIndexVersion()`
   returning a counter from a one-row table if you keep the in-memory path.
4. **Wiring:** pick the adapter in `createContainer()` from a `DATABASE_URL` env var.

## Testing without Docker

`@electric-sql/pglite` runs Postgres in WebAssembly inside Node and ships the `vector` extension,
so the adapter can be unit-tested in-process with the same API tests the SQLite repository passes.
The adapter is not included in this repository yet; the interface and the SQL above are the
starting point.
