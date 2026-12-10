import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { ChatWorkspace } from '@/components/chat/ChatWorkspace';
import { AppShell } from '@/components/layout/AppShell';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  return (
    <Suspense fallback={<div className="p-8 text-sm text-ink-muted">Loading workspace...</div>}>
      <AppShell userEmail={user.email ?? 'Authenticated User'}>
        <ChatWorkspace />
      </AppShell>
    </Suspense>
  );
}
