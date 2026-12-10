-- Create private storage bucket for uploaded PDFs
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'documents',
  'documents',
  false,
  20971520, -- 20 MB default limit
  array['application/pdf']
)
on conflict (id) do nothing;

-- Secure vector similarity search RPC
-- Enforces:
--   1. Authenticated user owns the document and chunks
--   2. Document status is 'ready'
--   3. Retrieved version is the document's active_version_id and status is 'ready'
--   4. Optional filter_document_ids restricts search to selected documents
--   5. Optional expected_embedding_model prevents mixing incompatible embedding spaces
--   6. Similarity threshold and result limit are respected
create or replace function public.match_document_chunks(
  query_embedding vector(1536),
  match_user_id uuid,
  match_threshold double precision default 0.32,
  match_count integer default 6,
  filter_document_ids uuid[] default null,
  expected_embedding_model text default null
)
returns table (
  chunk_id uuid,
  document_id uuid,
  document_name text,
  version_id uuid,
  version_number integer,
  chunk_index integer,
  page_number integer,
  content text,
  metadata jsonb,
  similarity double precision
)
language sql
stable
security invoker
as $$
  select
    dc.id as chunk_id,
    d.id as document_id,
    d.name as document_name,
    dv.id as version_id,
    dv.version_number,
    dc.chunk_index,
    dc.page_number,
    dc.content,
    dc.metadata,
    1 - (dc.embedding <=> query_embedding) as similarity
  from public.document_chunks dc
  inner join public.documents d
    on d.id = dc.document_id
  inner join public.document_versions dv
    on dv.id = dc.version_id
  where dc.user_id = match_user_id
    and d.user_id = match_user_id
    and d.status = 'ready'
    and d.active_version_id is not null
    and dv.id = d.active_version_id
    and dv.status = 'ready'
    and (
      filter_document_ids is null
      or array_length(filter_document_ids, 1) is null
      or d.id = any(filter_document_ids)
    )
    and (
      expected_embedding_model is null
      or dv.embedding_model = expected_embedding_model
    )
    and (1 - (dc.embedding <=> query_embedding)) >= match_threshold
  order by dc.embedding <=> query_embedding asc
  limit greatest(1, least(match_count, 25));
$$;
