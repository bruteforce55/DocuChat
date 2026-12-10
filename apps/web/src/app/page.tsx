import { FileText, ShieldCheck, BookOpen } from 'lucide-react';
import Link from 'next/link';

export default function HomePage() {
  return (
    <main className="min-h-screen bg-surface-muted text-ink flex flex-col justify-between">
      <header className="border-b border-slate-200 bg-surface">
        <div className="mx-auto max-w-6xl px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-accent flex items-center justify-center text-white">
              <FileText className="h-4 w-4" />
            </div>
            <span className="font-semibold text-lg tracking-tight">DocuChat</span>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/login"
              className="px-3.5 py-2 text-sm font-medium text-ink-muted hover:text-ink transition-colors"
            >
              Log in
            </Link>
            <Link
              href="/signup"
              className="px-4 py-2 text-sm font-medium rounded-lg bg-accent text-white hover:bg-accent-hover transition-colors"
            >
              Get started
            </Link>
          </div>
        </div>
      </header>

      <section className="mx-auto max-w-4xl px-6 py-20 text-center">
        <p className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-surface px-3 py-1 text-xs font-medium text-ink-muted mb-6">
          <ShieldCheck className="h-3.5 w-3.5 text-accent" />
          Evidence-first RAG with page-level citations
        </p>
        <h1 className="text-4xl sm:text-5xl font-semibold tracking-tight text-ink mb-5">
          Ask questions across your PDFs with verifiable answers.
        </h1>
        <p className="text-base sm:text-lg text-ink-muted max-w-2xl mx-auto mb-8">
          DocuChat answers exclusively from your uploaded documents, cites the exact document and
          page for every claim, and refuses to guess when evidence is missing.
        </p>
        <div className="flex items-center justify-center gap-4">
          <Link
            href="/signup"
            className="px-5 py-2.5 rounded-lg bg-accent text-white text-sm font-medium hover:bg-accent-hover transition-colors"
          >
            Create account
          </Link>
          <Link
            href="/login"
            className="px-5 py-2.5 rounded-lg border border-slate-300 bg-surface text-ink text-sm font-medium hover:bg-surface-subtle transition-colors"
          >
            Sign in
          </Link>
        </div>

        <div className="mt-16 grid grid-cols-1 sm:grid-cols-3 gap-5 text-left">
          <div className="rounded-xl border border-slate-200 bg-surface p-5">
            <FileText className="h-5 w-5 text-accent mb-3" />
            <h2 className="font-medium text-sm mb-1">Versioned PDF Library</h2>
            <p className="text-xs text-ink-muted leading-relaxed">
              Upload, replace, and delete documents safely with atomic active-version switching.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-surface p-5">
            <BookOpen className="h-5 w-5 text-accent mb-3" />
            <h2 className="font-medium text-sm mb-1">Verifiable Citations</h2>
            <p className="text-xs text-ink-muted leading-relaxed">
              Every factual claim maps to a validated chunk ID, document name, and page number.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-surface p-5">
            <ShieldCheck className="h-5 w-5 text-accent mb-3" />
            <h2 className="font-medium text-sm mb-1">Strict User Isolation</h2>
            <p className="text-xs text-ink-muted leading-relaxed">
              Private storage buckets, JWT verification, and database-enforced ownership checks.
            </p>
          </div>
        </div>
      </section>

      <footer className="border-t border-slate-200 bg-surface py-6 text-center text-xs text-ink-subtle">
        DocuChat &middot; Grounded Document Q&amp;A
      </footer>
    </main>
  );
}
