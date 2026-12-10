'use client';

import type { Citation } from '@docuchat/shared';
import { BookOpen, ExternalLink, FileText, X } from 'lucide-react';
import { useState } from 'react';
import { apiFetch } from '@/lib/api';

interface SourcePreviewPanelProps {
  citation: Citation | null;
  onClose: () => void;
}

export function SourcePreviewPanel({ citation, onClose }: SourcePreviewPanelProps) {
  const [openingPdf, setOpeningPdf] = useState(false);

  if (!citation) return null;

  const handleOpenPdf = async () => {
    setOpeningPdf(true);
    try {
      const { url } = await apiFetch<{ url: string }>(
        `/api/documents/${citation.documentId}/download`,
      );
      window.open(`${url}#page=${citation.pageNumber}`, '_blank', 'noopener,noreferrer');
    } finally {
      setOpeningPdf(false);
    }
  };

  return (
    <aside className="w-full lg:w-80 xl:w-96 shrink-0 border-t lg:border-t-0 lg:border-l border-slate-200 bg-surface flex flex-col">
      <div className="h-14 px-4 border-b border-slate-200 flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-semibold text-ink">
          <BookOpen className="h-4 w-4 text-accent" />
          Verified Source
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close source preview"
          className="rounded-lg p-1.5 text-ink-subtle hover:bg-surface-subtle hover:text-ink"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="p-4 space-y-4 overflow-y-auto flex-1">
        <div className="rounded-lg border border-slate-200 bg-surface-muted p-3 space-y-1.5">
          <div className="flex items-center gap-2 text-sm font-medium text-ink">
            <FileText className="h-4 w-4 text-accent shrink-0" />
            <span className="truncate">{citation.documentName}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
            <span className="rounded bg-surface px-2 py-0.5 border border-slate-200">
              Page {citation.pageNumber}
            </span>
            <span className="rounded bg-surface px-2 py-0.5 border border-slate-200">
              Version v{citation.versionNumber}
            </span>
            {citation.similarity !== undefined && (
              <span className="rounded bg-surface px-2 py-0.5 border border-slate-200">
                Match {(citation.similarity * 100).toFixed(0)}%
              </span>
            )}
          </div>
        </div>

        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-subtle mb-2">
            Verbatim Document Excerpt
          </p>
          <blockquote className="rounded-lg border-l-4 border-accent bg-accent-soft/50 p-3.5 text-xs leading-relaxed text-ink">
            &ldquo;{citation.excerpt}&rdquo;
          </blockquote>
        </div>

        <button
          type="button"
          onClick={() => void handleOpenPdf()}
          disabled={openingPdf}
          className="w-full flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-surface px-3 py-2 text-xs font-medium text-ink hover:bg-surface-subtle disabled:opacity-60 transition-colors"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          {openingPdf ? 'Opening PDF...' : `Open PDF at Page ${citation.pageNumber}`}
        </button>
      </div>
    </aside>
  );
}
