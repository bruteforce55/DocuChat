# DocuChat — Grounded Document Question-Answering

DocuChat is a full-stack, multi-user Retrieval-Augmented Generation (RAG) web application that allows users to upload PDF documents, manage document versions, and ask natural-language questions answered **exclusively** from their uploaded documents with verifiable page-level citations.

---

## 1. Project Overview

DocuChat prioritizes **answer reliability over answer generation**. Every factual claim is tied to a validated `chunk_id` retrieved from PostgreSQL (`pgvector`), and if the retrieved context does not meet the similarity threshold or lacks sufficient evidence, the system explicitly abstains rather than fabricating answers or citations.

---

## 2. Features

- **User Authentication & Isolation**: Email/password registration, login, logout, session persistence via Supabase Auth, and independent JWT verification on every Express endpoint.
- **Versioned PDF Library**: Multi-file drag-and-drop PDF upload, processing status tracking (`uploading`, `processing`, `ready`, `failed`), atomic document version replacement, short-lived signed downloads, and complete deletion.
- **Direct RAG Pipeline**: Page-aware PDF extraction (`pdfjs-dist`), token-aware overlapping chunking, batched OpenAI embeddings with bounded exponential backoff, `pgvector` HNSW similarity search, and OpenAI structured JSON output.
- **Verifiable Citation System**: Server-side citation ID validation against retrieved chunks, clickable inline citations, and a **Source Preview** panel showing document name, version, page number, similarity score, verbatim excerpt, and a direct PDF page link.
- **Multi-Conversation Chat**: Persistent conversation history, document scoping (query all ready documents or a selected subset), starter prompts, Markdown rendering, and rate-limited Q&A endpoints.

---

## 3. Technology Stack

- **Frontend (`apps/web`)**: Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS, Lucide React, React Hook Form, Zod, `@supabase/ssr`.
- **Backend (`apps/api`)**: Node.js, Express, TypeScript, Zod, Multer 2.x, Helmet, `express-rate-limit`, `pdfjs-dist`, OpenAI SDK, `@supabase/supabase-js`.
- **Shared (`packages/shared`)**: Shared TypeScript types and Zod request/response schemas.
- **Database & Storage (`supabase/migrations`)**: Supabase PostgreSQL, `pgvector` (HNSW cosine index), Supabase Auth, private Supabase Storage bucket (`documents`), Row Level Security (RLS).
- **Testing & Tooling**: Vitest, npm workspaces, ESLint, Prettier.

---

## 4. Architecture Diagram

```
+-----------------------+        REST + Bearer JWT        +-------------------------+
|  Next.js App Router   | ------------------------------> |   Express REST API      |
|  (apps/web :3000)     |                                 |   (apps/api :4000)      |
|  - Supabase Auth SSR  |                                 |   - JWT Verification    |
|  - Documents UI       |                                 |   - PDF Extractor/Chunk |
|  - Chat & Citations   |                                 |   - Embedding & RAG     |
+-----------------------+                                 +------------+------------+
            |                                                          |
            | Supabase Auth                                            | Service Role
            v                                                          v
+-----------------------------------------------------------------------------------+
|                                  Supabase Platform                                |
|  - Auth (JWT)   - Storage (Private `documents` bucket)   - PostgreSQL + pgvector  |
+-----------------------------------------------------------------------------------+
```

---

## 5. Database Schema

Defined in [0001_initial_schema.sql](supabase/migrations/0001_initial_schema.sql), [0002_storage_and_rpcs.sql](supabase/migrations/0002_storage_and_rpcs.sql), and [0003_grants.sql](supabase/migrations/0003_grants.sql):

- `documents`: Logical document owned by `user_id`, tracking `name`, `active_version_id`, and `status`.
- `document_versions`: Immutable uploaded versions with `version_number` (`UNIQUE(document_id, version_number)`), `storage_path`, `file_size`, `mime_type`, `checksum`, `status` (`uploaded`, `processing`, `ready`, `failed`, `superseded`), `error_message`, and `embedding_model`.
- `document_chunks`: Extracted text chunks with `page_number`, `chunk_index`, `content`, `embedding vector(1536)` indexed with HNSW (`vector_cosine_ops`), and `metadata` JSONB.
- `conversations`: User-owned chat threads.
- `messages`: Ordered `user` and `assistant` messages with validated `citations` JSONB.
- `match_document_chunks(...)`: PostgreSQL RPC enforcing user ownership, `documents.status = 'ready'`, `active_version_id` match, optional `filter_document_ids`, `expected_embedding_model`, similarity threshold, and `LIMIT`.

---

## 6. Environment Configuration

Copy [.env.example](.env.example) to `.env` at the repository root and populate:

- **Supabase**: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`
- **Frontend**: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_API_URL`
- **Backend**: `PORT`, `NODE_ENV`, `CORS_ORIGIN`
- **AI (Backend Only)**: `AI_PROVIDER` (`gemini` or `openai`), `EMBEDDING_DIMENSIONS` (`1536`), `GEMINI_API_KEY`, `GEMINI_EMBEDDING_MODEL`, `GEMINI_CHAT_MODEL`, `OPENAI_API_KEY`, `OPENAI_EMBEDDING_MODEL`, `OPENAI_CHAT_MODEL`
- **RAG & Ingestion**: `MAX_FILE_SIZE_MB`, `CHUNK_TARGET_TOKENS`, `CHUNK_OVERLAP_TOKENS`, `RAG_TOP_K`, `RAG_SIMILARITY_THRESHOLD`

> **Security**: `SUPABASE_SERVICE_ROLE_KEY` and `OPENAI_API_KEY` are used exclusively by `apps/api` and are never exposed to `apps/web`.

---

## 7. Local Setup Instructions

1. **Prerequisites**: Node.js `>= 20`, npm `>= 10`, and a Supabase project (Cloud or local).
2. **Install dependencies**:
   ```bash
   npm install
   ```
3. **Apply SQL migrations**:
   Run `supabase/migrations/0001_initial_schema.sql`, `supabase/migrations/0002_storage_and_rpcs.sql`, and `supabase/migrations/0003_grants.sql` in your Supabase SQL Editor (or via `supabase db push` if using the Supabase CLI).
4. **Configure environment**:
   ```bash
   cp .env.example .env
   ```
   Fill in your Supabase URL/keys and Gemini (or OpenAI) API key in root `.env`. Also copy the three `NEXT_PUBLIC_*` variables (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_API_URL`) into `apps/web/.env.local` so Next.js loads them at build/runtime.

---

## 8. One-Command Startup Instructions

From the repository root:

```bash
npm run dev
```

This starts both `apps/web` (`http://localhost:3000`) and `apps/api` (`http://localhost:4000`) concurrently.

---

## 9. How Document Ingestion Works

1. User uploads one or more `.pdf` files to `POST /api/documents/upload`.
2. Multer streams the upload to a temporary disk file (avoiding holding large PDFs in memory).
3. `validateUploadedPdf` checks the `.pdf` extension, `application/pdf` MIME type, file size, and `%PDF-` magic bytes, and computes a streaming SHA-256 checksum.
4. `documents` and `document_versions` rows are created, and the file stream is uploaded to the private `documents` Supabase Storage bucket.
5. `PdfJsExtractor` extracts text page-by-page, reconstructing reading order and preserving tabular columns (`|`) using coordinate sorting.
6. `chunkExtractedPages` splits text into ~800-token chunks with ~120-token overlap while preserving `pageNumber`, line/row boundaries, and detected section headings.
7. `OpenAIEmbeddingProvider` batches chunks (64 per request), retries transient errors with bounded exponential backoff, and validates 1536-dim vectors.
8. Chunks are inserted into `document_chunks`, and the version + document are marked `ready`. Temp files are always deleted in `finally`.

---

## 10. How the RAG Pipeline Works

1. `POST /api/conversations/:id/messages` authenticates the user, validates the payload, and enforces rate limiting (20 req/min/user).
2. `SupabaseVectorRetriever` verifies ownership/readiness of any selected `documentIds`, embeds the question, and calls `match_document_chunks`.
3. If zero chunks pass `RAG_SIMILARITY_THRESHOLD`, `RagService` returns an explicit insufficient-evidence response without calling the LLM.
4. Otherwise, `OpenAILlmProvider` receives the system prompt (with prompt-injection defenses), limited recent history (for follow-up resolution only), and formatted `[SOURCE chunk_id="..." document="..." page=...]` blocks, returning strict JSON (`{ answer, citations, insufficient_evidence }`).
5. `validateCitations` verifies every returned `chunk_id` against the retrieved set and drops any fabricated IDs. If `insufficient_evidence` is false but zero valid citations remain, the service fails closed to an insufficient-evidence response.

---

## 11. Authentication and Authorization Decisions

- **Supabase Auth**: Offloads password hashing, email verification, and session tokens.
- **Independent Backend Verification**: `requireAuth` calls `supabaseAdmin.auth.getUser(token)` on every protected route and ignores any user ID in request bodies or query params.
- **Defense in Depth**: Ownership is enforced in Express service queries (`eq('user_id', userId)`), inside `match_document_chunks`, and via PostgreSQL RLS policies.

---

## 12. Document Versioning Strategy

- Each replacement (`POST /api/documents/:id/replace`) creates a new `document_versions` row (`version_number + 1`).
- The previous `active_version_id` remains live while the replacement is uploaded, extracted, chunked, and embedded.
- Only after the new version succeeds is `documents.active_version_id` atomically updated; the previous version is marked `superseded` and its chunks and storage object are cleaned up.
- If replacement fails, the new version is marked `failed` and the previous working version stays active.

---

## 13. Deletion Strategy

- `DELETE /api/documents/:id` verifies ownership, collects all `storage_path`s across all versions, and deletes the `documents` row first (`ON DELETE CASCADE` immediately removes `document_versions` and `document_chunks` so retrieval stops at once).
- It then removes all associated objects from Supabase Storage.
- **Limitation**: While active database records, chunks, embeddings, and storage objects are deleted immediately, underlying cloud provider database backups and point-in-time recovery snapshots follow Supabase's retention schedule and are not instantaneously purged.

---

## 14. Known Limitations

- **Text-based PDFs only**: Scanned or image-only PDFs fail extraction with an explicit message; OCR is not yet implemented (though `PdfExtractor` is abstracted for future OCR integration).
- **Synchronous ingestion**: Ingestion runs during the upload request for MVP simplicity; very large PDFs near the 20 MB limit may take several seconds.
- **Heuristic token counting**: Chunking uses a deterministic ~4 chars/token approximation rather than a model-specific BPE tokenizer.

---

## 15. Technical Trade-offs

- **HNSW vs. IVFFlat**: Chose HNSW (`vector_cosine_ops`) because it requires no training step and handles incremental inserts/deletes cleanly, trading higher memory usage for consistent recall.
- **Direct RAG pipeline vs. LangChain**: Implemented extraction, chunking, retrieval, and structured output validation directly for full transparency, fewer dependencies, and strict citation control.
- **Synchronous ingestion vs. background queue**: Kept ingestion in-process inside `DocumentService` for a simple single-backend deployment; `DocumentService` is structured so a job queue (e.g., BullMQ/pg-boss) can wrap `ingestVersion` later.

---

## 16. Features Deliberately Excluded

- OCR for scanned PDFs
- Team workspaces / shared documents
- Streaming token-by-token responses (prioritized strict JSON schema validation before rendering)
- Multi-format ingestion (DOCX, HTML, CSV)

---

## 17. Biggest Risks in This Product

1. **Prompt injection inside untrusted PDFs**: Mitigated by explicit system prompt rules treating excerpts as untrusted data and server-side citation ID validation.
2. **Hallucinated or misattributed citations**: Mitigated by `json_schema` structured output, `validateCitations` allow-listing, and fail-closed insufficient-evidence handling.
3. **Cross-tenant data leakage**: Mitigated by JWT verification, private storage, `user_id` filters, RLS, and RPC-level active-version + ownership checks.

---

## 18. Testing Instructions

Run typechecking, linting, unit/security/RAG-quality tests, and production builds:

```bash
npm run typecheck
npm run lint
npm run test
npm run build
```
