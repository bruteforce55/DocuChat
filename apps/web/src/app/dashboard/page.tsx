import { redirect } from 'next/navigation';
import { AppShell } from '@/components/layout/AppShell';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export default async function DashboardPage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  return (
    <AppShell userEmail={user.email ?? 'Authenticated User'}>
      <div className="p-6 md:p-8 max-w-4xl">
        <h1 className="text-2xl font-semibold text-ink mb-2">Workspace</h1>
        <p className="text-sm text-ink-muted mb-6">
          Welcome, {user.email}. Your documents and conversations are isolated to your account.
        </p>
        <div className="rounded-xl border border-slate-200 bg-surface p-6 text-sm text-ink-muted">
          Upload PDFs in the Documents tab and ask grounded questions in Chat (coming in the next
          phases).
        </div>
      </div>
    </AppShell>
  );
}
