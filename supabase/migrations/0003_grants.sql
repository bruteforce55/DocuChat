-- Ensure service_role and authenticated have explicit table and function privileges
-- in case default privileges were not applied when creating tables via SQL Editor.
grant usage on schema public to authenticated, service_role;

grant select, insert, update, delete on table
  public.documents,
  public.document_versions,
  public.document_chunks,
  public.conversations,
  public.messages
to authenticated, service_role;

grant execute on function public.match_document_chunks(
  vector,
  uuid,
  double precision,
  integer,
  uuid[],
  text
) to authenticated, service_role;
