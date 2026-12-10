'use client';

import type { DocumentRecord } from '@docuchat/shared';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/api';

function formatBytes(bytes?: number): string {
  if (bytes === undefined) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function StatusBadge({ status }: { status: DocumentRecord['status'] }) {
  switch (status) {
    case 'ready':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 border border-emerald-200">
          <CheckCircle2 className="h-3 w-3" />
          Ready
        </span>
      );
    case 'processing':
    case 'uploading':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700 border border-amber-200">
          <Loader2 className="h-3 w-3 animate-spin" />
          {status === 'uploading' ? 'Uploading' : 'Processing'}
        </span>
      );
    case 'failed':
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-700 border border-red-200">
          <AlertCircle className="h-3 w-3" />
          Failed
        </span>
      );
  }
}

export function DocumentsView() {
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const replaceTargetIdRef = useRef<string | null>(null);

  const loadDocuments = useCallback(async () => {
    try {
      setError(null);
      const data = await apiFetch<{ documents: DocumentRecord[]; total: number }>(
        '/api/documents?limit=50&offset=0',
      );
      setDocuments(data.documents);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load documents.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  const handleUploadFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    setBanner(null);
    setUploading(true);

    try {
      const formData = new FormData();
      Array.from(fileList).forEach((file) => {
        formData.append('files', file);
      });

      const res = await apiFetch<{
        results: Array<{ fileName: string; success: boolean; error?: string }>;
      }>('/api/documents/upload', {
        method: 'POST',
        body: formData,
      });

      const failed = res.results.filter((r) => !r.success);
      const succeeded = res.results.filter((r) => r.success);

      if (succeeded.length > 0) {
        setBanner(`Processed ${succeeded.length} document${succeeded.length > 1 ? 's' : ''}.`);
      }
      if (failed.length > 0) {
        setError(failed.map((f) => `${f.fileName}: ${f.error ?? 'Upload failed'}`).join(' | '));
      }

      await loadDocuments();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const triggerReplace = (documentId: string) => {
    replaceTargetIdRef.current = documentId;
    replaceInputRef.current?.click();
  };

  const handleReplaceFile = async (fileList: FileList | null) => {
    const targetId = replaceTargetIdRef.current;
    const file = fileList?.[0];
    if (!targetId || !file) return;

    setReplacingId(targetId);
    setError(null);
    setBanner(null);

    try {
      const formData = new FormData();
      formData.append('file', file);

      await apiFetch(`/api/documents/${targetId}/replace`, {
        method: 'POST',
        body: formData,
      });

      setBanner(`Replaced document with ${file.name}.`);
      await loadDocuments();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to replace document.');
    } finally {
      setReplacingId(null);
      replaceTargetIdRef.current = null;
      if (replaceInputRef.current) {
        replaceInputRef.current.value = '';
      }
    }
  };

  const handleDownload = async (documentId: string) => {
    try {
      setError(null);
      const { url } = await apiFetch<{ url: string }>(`/api/documents/${documentId}/download`);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to download document.');
    }
  };

  const handleDelete = async (doc: DocumentRecord) => {
    if (!window.confirm(`Delete "${doc.name}" and all its versions and embeddings?`)) {
      return;
    }

    setDeletingId(doc.id);
    setError(null);
    setBanner(null);

    try {
      await apiFetch(`/api/documents/${doc.id}`, { method: 'DELETE' });
      setDocuments((prev) => prev.filter((item) => item.id !== doc.id));
      setBanner(`Deleted "${doc.name}".`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to delete document.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="p-6 md:p-8 max-w-5xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-ink">Documents</h1>
          <p className="text-sm text-ink-muted">
            Upload PDFs to index them for grounded Q&amp;A. Replace or delete documents anytime.
          </p>
        </div>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60 transition-colors self-start"
        >
          {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
          {uploading ? 'Uploading & Indexing...' : 'Upload PDF'}
        </button>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,application/pdf"
        multiple
        className="hidden"
        onChange={(e) => void handleUploadFiles(e.target.files)}
      />

      <input
        ref={replaceInputRef}
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        onChange={(e) => void handleReplaceFile(e.target.files)}
      />

      {/* Drag and drop zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          void handleUploadFiles(e.dataTransfer.files);
        }}
        className={`rounded-xl border-2 border-dashed p-8 text-center transition-colors ${
          dragActive
            ? 'border-accent bg-accent-soft'
            : 'border-slate-300 bg-surface hover:border-slate-400'
        }`}
      >
        <Upload className="h-7 w-7 text-ink-subtle mx-auto mb-2.5" />
        <p className="text-sm font-medium text-ink">
          Drag and drop PDF files here, or{' '}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="text-accent hover:underline"
          >
            browse your computer
          </button>
        </p>
        <p className="text-xs text-ink-subtle mt-1">
          Text-based PDFs only &middot; Maximum 20 MB per file
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      {banner && (
        <div
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {banner}
        </div>
      )}

      {/* Document table */}
      <div className="rounded-xl border border-slate-200 bg-surface overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-ink-muted flex items-center justify-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading documents...
          </div>
        ) : documents.length === 0 ? (
          <div className="p-10 text-center">
            <FileText className="h-8 w-8 text-slate-300 mx-auto mb-2" />
            <p className="text-sm font-medium text-ink">No documents yet</p>
            <p className="text-xs text-ink-muted mt-1">
              Upload your first PDF above to start asking questions.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-surface-subtle text-xs font-medium text-ink-muted">
                <tr>
                  <th className="px-4 py-3">Document</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Version</th>
                  <th className="px-4 py-3">Size</th>
                  <th className="px-4 py-3">Updated</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {documents.map((doc) => (
                  <tr key={doc.id} className="hover:bg-surface-muted/60">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <FileText className="h-4 w-4 text-accent shrink-0" />
                        <div className="min-w-0">
                          <p className="font-medium text-ink truncate max-w-xs">{doc.name}</p>
                          {doc.errorMessage && (
                            <p className="text-xs text-red-600 truncate max-w-xs">
                              {doc.errorMessage}
                            </p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={doc.status} />
                    </td>
                    <td className="px-4 py-3 text-ink-muted">
                      v{doc.latestVersionNumber ?? 1}
                    </td>
                    <td className="px-4 py-3 text-ink-muted">{formatBytes(doc.fileSize)}</td>
                    <td className="px-4 py-3 text-ink-muted">
                      {new Date(doc.updatedAt).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleDownload(doc.id)}
                          disabled={!doc.activeVersionId}
                          title="Download active version"
                          className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-subtle hover:text-ink disabled:opacity-40"
                        >
                          <Download className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => triggerReplace(doc.id)}
                          disabled={replacingId === doc.id}
                          title="Replace with new version"
                          className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-subtle hover:text-ink disabled:opacity-40"
                        >
                          {replacingId === doc.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <RefreshCw className="h-4 w-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(doc)}
                          disabled={deletingId === doc.id}
                          title="Delete document"
                          className="rounded-lg p-1.5 text-ink-muted hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                        >
                          {deletingId === doc.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Trash2 className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
