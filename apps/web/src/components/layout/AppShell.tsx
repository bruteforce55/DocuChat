'use client';

import type { ConversationRecord } from '@docuchat/shared';
import {
  FileText,
  LogOut,
  MessageSquare,
  Plus,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';
import { createClient } from '@/lib/supabase/client';

interface AppShellProps {
  userEmail: string;
  children: React.ReactNode;
}

export function AppShell({ userEmail, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeConversationId = searchParams.get('c');

  const [loggingOut, setLoggingOut] = useState(false);
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);

  const loadConversations = useCallback(async () => {
    try {
      const data = await apiFetch<{ conversations: ConversationRecord[] }>(
        '/api/conversations?limit=30&offset=0',
      );
      setConversations(data.conversations);
    } catch {
      // Sidebar gracefully degrades if API is unreachable
    }
  }, []);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations, activeConversationId, pathname]);

  const handleNewConversation = () => {
    router.push('/dashboard');
  };

  const handleDeleteConversation = async (e: React.MouseEvent, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      await apiFetch(`/api/conversations/${id}`, { method: 'DELETE' });
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeConversationId === id) {
        router.push('/dashboard');
      }
    } catch {
      // Ignore transient errors
    }
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
      router.push('/login');
      router.refresh();
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface-muted flex flex-col md:flex-row">
      <aside className="w-full md:w-64 shrink-0 border-b md:border-b-0 md:border-r border-slate-200 bg-surface flex flex-col justify-between md:h-screen md:sticky md:top-0">
        <div className="flex flex-col min-h-0 flex-1">
          <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between shrink-0">
            <Link href="/dashboard" className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-lg bg-accent flex items-center justify-center text-white">
                <FileText className="h-4 w-4" />
              </div>
              <span className="font-semibold text-base tracking-tight text-ink">DocuChat</span>
            </Link>
          </div>

          <div className="p-3 space-y-2 shrink-0">
            <button
              type="button"
              onClick={handleNewConversation}
              className="w-full flex items-center justify-center gap-2 rounded-lg bg-accent px-3 py-2 text-sm font-medium text-white hover:bg-accent-hover transition-colors"
            >
              <Plus className="h-4 w-4" />
              New conversation
            </button>

            <nav className="space-y-1 pt-1">
              <Link
                href="/dashboard"
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  pathname === '/dashboard'
                    ? 'bg-accent-soft text-accent'
                    : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
                }`}
              >
                <MessageSquare className="h-4 w-4" />
                Chat
              </Link>
              <Link
                href="/documents"
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  pathname.startsWith('/documents')
                    ? 'bg-accent-soft text-accent'
                    : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
                }`}
              >
                <FileText className="h-4 w-4" />
                Documents
              </Link>
            </nav>
          </div>

          {/* Conversation History */}
          <div className="px-3 pb-3 flex-1 overflow-y-auto min-h-0">
            <p className="px-2 pb-1.5 text-[11px] font-medium uppercase tracking-wider text-ink-subtle">
              Recent chats
            </p>
            {conversations.length === 0 ? (
              <p className="px-2 text-xs text-ink-subtle">No conversations yet.</p>
            ) : (
              <ul className="space-y-0.5">
                {conversations.map((conv) => {
                  const isActive = pathname === '/dashboard' && activeConversationId === conv.id;
                  return (
                    <li key={conv.id}>
                      <Link
                        href={`/dashboard?c=${conv.id}`}
                        className={`group flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
                          isActive
                            ? 'bg-surface-subtle font-medium text-ink'
                            : 'text-ink-muted hover:bg-surface-subtle/70 hover:text-ink'
                        }`}
                      >
                        <span className="truncate">{conv.title}</span>
                        <button
                          type="button"
                          onClick={(e) => void handleDeleteConversation(e, conv.id)}
                          aria-label={`Delete ${conv.title}`}
                          className="opacity-0 group-hover:opacity-100 rounded p-1 text-ink-subtle hover:text-red-600 transition-opacity shrink-0"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        <div className="p-3 border-t border-slate-200 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <p className="text-xs font-medium text-ink truncate">{userEmail}</p>
            <p className="text-[11px] text-ink-subtle">Signed in</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            aria-label="Log out"
            className="rounded-lg p-2 text-ink-muted hover:bg-surface-subtle hover:text-ink disabled:opacity-50 transition-colors"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </aside>

      <main className="flex-1 min-w-0 flex flex-col">{children}</main>
    </div>
  );
}
