'use client';

import type {
  Citation,
  ConversationRecord,
  DocumentRecord,
  MessageRecord,
} from '@docuchat/shared';
import {
  AlertCircle,
  BookOpen,
  FileText,
  Loader2,
  Send,
  Sparkles,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { apiFetch, ApiError } from '@/lib/api';
import { SourcePreviewPanel } from './SourcePreviewPanel';

const STARTER_PROMPTS = [
  'Summarize this document.',
  'What are the key deadlines?',
  'What are the termination conditions?',
  'Compare the policies in my documents.',
];

export function ChatWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const conversationId = searchParams.get('c');

  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [messages, setMessages] = useState<MessageRecord[]>([]);
  const [question, setQuestion] = useState('');
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeCitation, setActiveCitation] = useState<Citation | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  const loadReadyDocuments = useCallback(async () => {
    try {
      const data = await apiFetch<{ documents: DocumentRecord[] }>(
        '/api/documents?limit=50&offset=0',
      );
      setDocuments(data.documents.filter((d) => d.status === 'ready'));
    } catch {
      // Handled gracefully in UI
    }
  }, []);

  const loadConversation = useCallback(async (id: string) => {
    setLoadingMessages(true);
    setError(null);
    setActiveCitation(null);
    try {
      const data = await apiFetch<{
        conversation: ConversationRecord;
        messages: MessageRecord[];
      }>(`/api/conversations/${id}`);
      setMessages(data.messages);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load conversation.');
      setMessages([]);
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  useEffect(() => {
    void loadReadyDocuments();
  }, [loadReadyDocuments]);

  useEffect(() => {
    if (conversationId) {
      void loadConversation(conversationId);
    } else {
      setMessages([]);
      setActiveCitation(null);
      setError(null);
    }
  }, [conversationId, loadConversation]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const toggleDocSelection = (docId: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId],
    );
  };

  const handleSend = async (promptText?: string) => {
    const trimmed = (promptText ?? question).trim();
    if (!trimmed || sending) return;

    if (documents.length === 0) {
      setError('Upload and process at least one PDF document before asking questions.');
      return;
    }

    setSending(true);
    setError(null);
    if (!promptText) {
      setQuestion('');
    }

    try {
      let targetConversationId = conversationId;
      if (!targetConversationId) {
        const created = await apiFetch<{ conversation: ConversationRecord }>(
          '/api/conversations',
          {
            method: 'POST',
            body: JSON.stringify({}),
          },
        );
        targetConversationId = created.conversation.id;
        router.replace(`/dashboard?c=${targetConversationId}`);
      }

      const response = await apiFetch<{
        userMessage: MessageRecord;
        assistantMessage: MessageRecord;
      }>(`/api/conversations/${targetConversationId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          question: trimmed,
          documentIds: selectedDocIds.length > 0 ? selectedDocIds : undefined,
        }),
      });

      setMessages((prev) => [...prev, response.userMessage, response.assistantMessage]);
      if (response.assistantMessage.citations.length > 0) {
        setActiveCitation(response.assistantMessage.citations[0] ?? null);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to send question.');
      if (!promptText) {
        setQuestion(trimmed);
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 h-[calc(100vh-4rem)] md:h-screen">
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* Document Scope Bar */}
        <div className="border-b border-slate-200 bg-surface px-4 sm:px-6 py-3 flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-ink-muted mr-1">Sources:</span>
          {documents.length === 0 ? (
            <Link
              href="/documents"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline"
            >
              <FileText className="h-3.5 w-3.5" />
              Upload a PDF to begin
            </Link>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setSelectedDocIds([])}
                className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors border ${
                  selectedDocIds.length === 0
                    ? 'bg-accent text-white border-accent'
                    : 'bg-surface text-ink-muted border-slate-200 hover:border-slate-300'
                }`}
              >
                All ready ({documents.length})
              </button>
              {documents.map((doc) => {
                const selected = selectedDocIds.includes(doc.id);
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => toggleDocSelection(doc.id)}
                    className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors border truncate max-w-[180px] ${
                      selected
                        ? 'bg-accent-soft text-accent border-accent'
                        : 'bg-surface text-ink-muted border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    {doc.name}
                  </button>
                );
              })}
            </>
          )}
        </div>

        {/* Messages Area */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6 space-y-6">
          {loadingMessages ? (
            <div className="flex items-center justify-center h-full text-sm text-ink-muted gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading conversation...
            </div>
          ) : messages.length === 0 ? (
            <div className="max-w-2xl mx-auto pt-10 text-center space-y-6">
              <div>
                <div className="h-11 w-11 rounded-xl bg-accent-soft text-accent flex items-center justify-center mx-auto mb-3">
                  <Sparkles className="h-5 w-5" />
                </div>
                <h1 className="text-xl font-semibold text-ink">Ask your documents anything</h1>
                <p className="text-sm text-ink-muted mt-1">
                  Answers are generated strictly from your uploaded PDFs with verifiable page
                  citations.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-left">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void handleSend(prompt)}
                    disabled={sending || documents.length === 0}
                    className="rounded-xl border border-slate-200 bg-surface p-3.5 text-xs font-medium text-ink hover:border-accent hover:bg-accent-soft/40 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="max-w-3xl mx-auto space-y-5">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${
                      msg.role === 'user'
                        ? 'bg-accent text-white'
                        : 'bg-surface border border-slate-200 text-ink shadow-sm'
                    }`}
                  >
                    {msg.role === 'user' ? (
                      <p className="whitespace-pre-wrap">{msg.content}</p>
                    ) : (
                      <div className="space-y-3">
                        <div className="prose prose-sm max-w-none prose-slate">
                          <ReactMarkdown>{msg.content}</ReactMarkdown>
                        </div>

                        {msg.citations.length > 0 && (
                          <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-1.5">
                            {msg.citations.map((citation, idx) => {
                              const isSelected = activeCitation?.chunkId === citation.chunkId;
                              return (
                                <button
                                  key={citation.chunkId}
                                  type="button"
                                  onClick={() => setActiveCitation(citation)}
                                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium border transition-colors ${
                                    isSelected
                                      ? 'bg-accent text-white border-accent'
                                      : 'bg-surface-muted text-ink-muted border-slate-200 hover:border-accent hover:text-accent'
                                  }`}
                                >
                                  <BookOpen className="h-3 w-3" />
                                  [{idx + 1}] {citation.documentName} &middot; p.{citation.pageNumber}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {sending && (
                <div className="flex justify-start">
                  <div className="rounded-2xl bg-surface border border-slate-200 px-4 py-3 text-sm text-ink-muted flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin text-accent" />
                    Searching documents and verifying citations...
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        {/* Error Banner */}
        {error && (
          <div className="px-4 sm:px-6 pb-2">
            <div
              role="alert"
              className="max-w-3xl mx-auto rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700 flex items-center gap-2"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          </div>
        )}

        {/* Input Bar */}
        <div className="border-t border-slate-200 bg-surface p-4 sm:px-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSend();
            }}
            className="max-w-3xl mx-auto flex items-end gap-2"
          >
            <textarea
              rows={1}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder={
                documents.length === 0
                  ? 'Upload a PDF document first...'
                  : 'Ask a question about your documents...'
              }
              disabled={sending}
              className="flex-1 resize-none rounded-xl border border-slate-300 bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-slate-400 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={sending || !question.trim()}
              aria-label="Send question"
              className="rounded-xl bg-accent p-2.5 text-white hover:bg-accent-hover disabled:opacity-50 disabled:cursor-not-allowed transition-colors shrink-0"
            >
              {sending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
            </button>
          </form>
        </div>
      </div>

      <SourcePreviewPanel citation={activeCitation} onClose={() => setActiveCitation(null)} />
    </div>
  );
}
