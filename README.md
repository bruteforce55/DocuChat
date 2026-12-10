# DocuChat

## How to Run It

1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Apply Supabase SQL migrations** in the Supabase SQL Editor (in order):
   - `supabase/migrations/0001_initial_schema.sql`
   - `supabase/migrations/0002_storage_and_rpcs.sql`
   - `supabase/migrations/0003_grants.sql`
3. **Configure environment variables**:
   - Copy `.env.example` to `.env` at the repo root and fill in your Supabase keys and `GEMINI_API_KEY` (or `OPENAI_API_KEY` with `AI_PROVIDER=openai`).
   - Copy the `NEXT_PUBLIC_*` variables (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_API_URL`) into `apps/web/.env.local`.
4. **Start both apps**:
   ```bash
   npm run dev
   ```
   Frontend runs on `http://localhost:3000` and API runs on `http://localhost:4000`.
5. **Run checks & tests**:
   ```bash
   npm run typecheck && npm run lint && npm run test
   ```

## How It Works

1. **Auth & Isolation**: Next.js uses Supabase Auth (`@supabase/ssr`). Every request to the Express API sends a Bearer JWT, which Express verifies independently via `supabaseAdmin.auth.getUser(token)`. Ownership is enforced in service queries, PostgreSQL RLS, and the `match_document_chunks` RPC.
2. **Ingestion**: Uploaded PDFs are validated (`.pdf`, MIME type, `%PDF-` magic bytes, SHA-256 checksum), stored in a private Supabase Storage bucket, extracted page-by-page with `pdfjs-dist`, split into ~800-token overlapping chunks (~120-token overlap), embedded, and stored in `document_chunks` (`pgvector`).
3. **Versioning & Deletion**: Replacing a document keeps the current `active_version_id` live until the new version finishes processing, then atomically switches `active_version_id` and cleans up superseded chunks/files. Deleting a document removes the DB record first (cascading to chunks/versions) and deletes storage objects.
4. **RAG & Citations**: Questions are embedded and matched via `match_document_chunks` against ready, active versions only. If no chunks pass `RAG_SIMILARITY_THRESHOLD`, the API abstains without calling the LLM. Otherwise, the LLM returns strict JSON (`answer`, `citations`, `insufficient_evidence`), and the backend validates every cited `chunk_id` against the retrieved set.

## Decisions and Trade-offs

- **Direct RAG pipeline vs. LangChain**: Built extraction, chunking, retrieval, and citation validation directly for full transparency, fewer dependencies, and strict control over fail-closed abstention.
- **HNSW vs. IVFFlat (`pgvector`)**: Chose HNSW (`vector_cosine_ops`) because it needs no training step and preserves recall across frequent inserts/replacements/deletions, trading higher memory usage.
- **Synchronous ingestion vs. job queue**: Runs in-process during upload for a simple single-API deployment; `DocumentService` is modular so a background queue can wrap it later.
- **Modular AI providers**: Abstracted `EmbeddingProvider` and `LlmProvider` so Gemini (free tier) and OpenAI can be swapped via `AI_PROVIDER` without changing the pipeline.

## What We Chose Not to Build (and Why)

- **OCR for scanned PDFs**: Excluded to keep MVP scope focused; `PdfExtractor` is abstracted so an OCR adapter can be added later.
- **Token-by-token streaming**: Excluded so the backend can validate the full JSON schema and citation IDs against retrieved chunks before showing any answer.
- **Team workspaces / sharing**: Excluded to keep user isolation simple, strict, and auditable.
- **Non-PDF formats (DOCX, HTML)**: Excluded to optimize page-level citation accuracy first.

## Biggest Risks

1. **Prompt injection inside untrusted PDFs**: Mitigated by system prompt rules treating excerpts as untrusted data and server-side citation ID validation.
2. **Hallucinated or misattributed citations**: Mitigated by strict JSON schema output, allow-listing cited IDs against retrieved chunks, and failing closed to `insufficient_evidence` if no valid citations remain.
3. **Cross-tenant data leakage**: Mitigated by independent JWT verification, private storage buckets, `user_id` filters, RLS, and RPC-level active-version checks.
