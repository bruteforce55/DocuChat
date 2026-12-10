'use client';

import { FileText, LogOut, MessageSquare } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';

interface AppShellProps {
  userEmail: string;
  children: React.ReactNode;
}

export function AppShell({ userEmail, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);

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
      <aside className="w-full md:w-64 border-b md:border-b-0 md:border-r border-slate-200 bg-surface flex flex-col justify-between">
        <div>
          <div className="h-16 px-5 border-b border-slate-200 flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-accent flex items-center justify-center text-white">
              <FileText className="h-4 w-4" />
            </div>
            <span className="font-semibold text-base tracking-tight text-ink">DocuChat</span>
          </div>

          <nav className="p-3 space-y-1">
            <Link
              href="/dashboard"
              className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                pathname === '/dashboard'
                  ? 'bg-accent-soft text-accent'
                  : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
              }`}
            >
              <MessageSquare className="h-4 w-4" />
              Workspace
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

        <div className="p-3 border-t border-slate-200 flex items-center justify-between gap-2">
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

      <main className="flex-1 min-w-0">{children}</main>
    </div>
  );
}
