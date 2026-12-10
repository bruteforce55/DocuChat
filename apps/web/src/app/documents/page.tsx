import { redirect } from 'next/navigation';
import { DocumentsView } from '@/components/documents/DocumentsView';
import { AppShell } from '@/components/layout/AppShell';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export default async function DocumentsPage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  return (
    <AppShell userEmail={user.email ?? 'Authenticated User'}>
      <DocumentsView />
    </AppShell>
  );
}
