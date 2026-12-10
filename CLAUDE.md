# CLAUDE.md — AI Development Guidelines for DocuChat

## Project Rules & Conventions

1. **Monorepo Structure**:
   - `apps/web`: Next.js App Router frontend (never import backend secrets or OpenAI/service-role keys).
   - `apps/api`: Express REST backend (independently verifies Supabase JWTs on every protected route).
   - `packages/shared`: Shared Zod schemas and TypeScript types (`@docuchat/shared`).
   - `supabase/migrations`: Versioned SQL migrations (never make manual-only schema changes).
2. **Security & Isolation**:
   - Never trust `userId` from request bodies or query parameters; always derive `req.user.id` from the verified JWT.
   - All retrieval queries must enforce `user_id`, `status = 'ready'`, and `active_version_id`.
   - Validate all LLM citations server-side against the retrieved `chunk_id` set.
3. **Code Quality**:
   - Run `npm run typecheck`, `npm run lint`, and `npm run test` after every subsystem change.
   - Keep commits small, focused, and phase-aligned.

---

## Documented AI Issue & Correction Log

### Incident 1: Heading Detection Regex Bug in `chunker.ts`
- **What happened**: During Phase 4, the initial `detectHeading` regex in `apps/api/src/services/chunker.ts` was written as:
  `/^(\d+(\.\d+)*\.?\s+[A-Z]|Section\s+\d+|CHAPTER\s+\d+|[A-Z][A-Z0-9\s,&-]{4,})$/`
  Because the `$` anchor applied to the entire group and the first branch ended at `[A-Z]` without `.*`, numbered headings such as `"1. Introduction"` failed to match and returned `null`.
- **How it was identified**: The unit test `preserves page numbers and skips empty pages` in `apps/api/src/services/__tests__/chunker.test.ts` failed with `expected null to be '1. Introduction'`.
- **How it was corrected**: Updated the numbered, `Section`, and `CHAPTER` branches to include `.*` before the end anchor, and re-ran `vitest` to confirm all chunker tests passed.

### Incident 2: Next.js Build Prerender Failure on Authenticated Routes
- **What happened**: During Phase 6, `npm run build` failed while prerendering `/documents` because Next.js attempted static generation on an authenticated Server Component calling `createServerSupabaseClient()` when `NEXT_PUBLIC_SUPABASE_URL` was not set in the build environment.
- **How it was identified**: `next build` exited with `Error occurred prerendering page "/documents"`.
- **How it was corrected**: Added `export const dynamic = 'force-dynamic';` to `apps/web/src/app/dashboard/page.tsx` and `apps/web/src/app/documents/page.tsx` (appropriate since both routes read request cookies for per-user sessions), and switched `layout.tsx` from `next/font/google` to a system font stack so builds succeed offline as well as online.
