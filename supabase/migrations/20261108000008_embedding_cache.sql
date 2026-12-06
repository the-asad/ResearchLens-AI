-- ResearchLens AI — Milestone 4: durable, content-addressed embedding cache (L2).
--
-- Rows hold a compatibility key (sha256 of provider/model/dims/task/modality/config/content hash),
-- the content hash and the vector — NEVER the text. Scoped per owner: entries are not shared
-- across tenants (ADR 0010). Only the service role can read or write; users have no access.

create table public.embedding_cache (
  owner_id uuid not null references auth.users (id) on delete cascade,
  cache_key text not null check (cache_key ~ '^[0-9a-f]{64}$'),
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  provider text not null check (char_length(provider) <= 40),
  model text not null check (char_length(model) <= 100),
  dimensions integer not null check (dimensions between 1 and 4096),
  task_type text not null check (task_type in ('RETRIEVAL_DOCUMENT', 'RETRIEVAL_QUERY')),
  modality text not null default 'text' check (modality in ('text', 'image')),
  config_version text not null check (char_length(config_version) <= 40),
  embedding extensions.vector not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  primary key (owner_id, cache_key),
  check (extensions.vector_dims(embedding) = dimensions)
);
create index embedding_cache_owner_content_idx on public.embedding_cache (owner_id, content_hash);

alter table public.embedding_cache enable row level security;
revoke all on public.embedding_cache from anon, authenticated;
grant select, insert, update, delete on public.embedding_cache to service_role;
-- No policies: no end-user access path exists.
