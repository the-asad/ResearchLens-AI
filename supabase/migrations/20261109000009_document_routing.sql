-- ResearchLens AI — Milestone 4: document-level representation for document-aware ranking.
--
-- documents.doc_embedding = embedding of a deterministic "Paper: <title> / Abstract: <abstract>"
-- representation (ADR 0011). Written only by the service-role ingestion path (users have no
-- UPDATE grant on these columns). match_documents() is SECURITY INVOKER + explicit owner filter.

alter table public.documents
  add column doc_embedding extensions.vector(768),
  add column doc_embedding_model text check (char_length(doc_embedding_model) <= 100),
  add column doc_rep_version text check (char_length(doc_rep_version) <= 60);

create or replace function public.match_documents(
  query_embedding extensions.vector(768),
  p_project_id uuid,
  p_embedding_model text,
  p_document_ids uuid[] default null
)
returns table (document_id uuid, similarity double precision)
language sql
stable
security invoker
set search_path = ''
as $$
  select d.id, 1 - (d.doc_embedding operator(extensions.<=>) query_embedding)
  from public.documents d
  where d.owner_id = (select auth.uid())
    and d.project_id = p_project_id
    and d.status = 'ready'
    and d.doc_embedding is not null
    and d.doc_embedding_model = p_embedding_model
    and (p_document_ids is null or d.id = any (p_document_ids))
  order by d.doc_embedding operator(extensions.<=>) query_embedding
  limit 200;
$$;
revoke execute on function public.match_documents(extensions.vector, uuid, text, uuid[]) from public, anon;
grant execute on function public.match_documents(extensions.vector, uuid, text, uuid[]) to authenticated;

-- Chunk writer: also persist the document representation vector when the patch carries one
-- (phase 1); phase 2 omits it and keeps the existing value.
create or replace function public.replace_document_chunks(
  p_document_id uuid,
  p_owner_id uuid,
  p_chunks jsonb,
  p_document_patch jsonb
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_project_id uuid;
  v_count integer;
begin
  select project_id into v_project_id
  from public.documents
  where id = p_document_id and owner_id = p_owner_id and status = 'processing'
  for update;
  if v_project_id is null then
    raise exception 'document % is not in processing state for this owner', p_document_id;
  end if;

  delete from public.document_chunks where document_id = p_document_id;

  insert into public.document_chunks (
    document_id, owner_id, project_id, chunk_index, page_start, page_end, section_title,
    section_kind, content_type, content, token_count, embedding, embedding_model, metadata,
    bbox, structured, derivation, source_asset_path, confidence, embedding_modality, parent_chunk_index
  )
  select
    p_document_id, p_owner_id, v_project_id,
    (c ->> 'chunk_index')::integer,
    (c ->> 'page_start')::integer,
    (c ->> 'page_end')::integer,
    nullif(c ->> 'section_title', ''),
    coalesce(c ->> 'section_kind', 'body'),
    coalesce(c ->> 'content_type', 'text'),
    c ->> 'content',
    (c ->> 'token_count')::integer,
    (c ->> 'embedding')::extensions.vector(768),
    c ->> 'embedding_model',
    coalesce(c -> 'metadata', '{}'::jsonb),
    c -> 'bbox',
    c -> 'structured',
    coalesce(c ->> 'derivation', 'pdf_text'),
    c ->> 'source_asset_path',
    (c ->> 'confidence')::real,
    coalesce(c ->> 'embedding_modality', 'text'),
    (c ->> 'parent_chunk_index')::integer
  from jsonb_array_elements(p_chunks) as c;
  get diagnostics v_count = row_count;

  update public.documents
  set status = 'ready',
      error_message = null,
      title = coalesce(nullif(p_document_patch ->> 'title', ''), title),
      page_count = (p_document_patch ->> 'page_count')::integer,
      doc_embedding = coalesce((p_document_patch ->> 'doc_embedding')::extensions.vector(768), doc_embedding),
      doc_embedding_model = coalesce(p_document_patch ->> 'doc_embedding_model', doc_embedding_model),
      doc_rep_version = coalesce(p_document_patch ->> 'doc_rep_version', doc_rep_version),
      processing_metadata = processing_metadata || coalesce(p_document_patch -> 'processing_metadata', '{}'::jsonb)
  where id = p_document_id and owner_id = p_owner_id;

  return v_count;
end;
$$;
revoke execute on function public.replace_document_chunks(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.replace_document_chunks(uuid, uuid, jsonb, jsonb) to service_role;
