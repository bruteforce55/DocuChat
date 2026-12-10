# CLAUDE.md — AI Setup & Rules

## Rules Used

- **Architecture**: Monorepo (`apps/web`, `apps/api`, `packages/shared`, `supabase/migrations`). Never expose `SUPABASE_SERVICE_ROLE_KEY` or AI API keys to `apps/web`.
- **Auth & Security**: Verify Supabase JWT on every protected Express route via `requireAuth`; never trust `userId` from request body or query params. Enforce `user_id`, `status = 'ready'`, and `active_version_id` on all retrieval.
- **Reliability**: Implement one subsystem at a time; run `npm run typecheck`, `npm run lint`, and `npm run test` after each phase; never mock core functionality.

## Main Prompts Used

1. **Foundation & Schema**: Scaffold npm workspaces monorepo with Next.js App Router, Express, shared Zod schemas, and Supabase `pgvector` migrations with RLS and `match_document_chunks` RPC.
2. **Ingestion & Lifecycle**: Build streaming PDF upload validation (`%PDF-` magic bytes), `pdfjs-dist` page extraction, token-aware chunking, batched embeddings, atomic version replacement, and immediate-unindex deletion.
3. **Grounded RAG**: Implement thresholded `pgvector` retrieval, structured JSON LLM output, server-side citation ID validation, fail-closed `insufficient_evidence` handling, and the chat/citation preview UI.

## Where the AI Was Wrong (and How We Caught It)

In `apps/api/src/services/chunker.ts`, the AI wrote the section-heading regex as:
`/^(\d+(\.\d+)*\.?\s+[A-Z]|Section\s+\d+|CHAPTER\s+\d+|[A-Z][A-Z0-9\s,&-]{4,})$/`

Because `$` anchored the end of the line and the numbered branch ended at `[A-Z]` without `.*`, headings like `"1. Introduction"` failed to match and returned `null`.

**How it was caught & fixed**: The unit test `preserves page numbers and skips empty pages` in `apps/api/src/services/__tests__/chunker.test.ts` failed with `expected null to be '1. Introduction'`. Adding `.*` to the numbered, `Section`, and `CHAPTER` branches fixed it, and `vitest` passed.
