-- 0131: the cinema bot's library of a person's own things (src/cinema/scene/assets.ts, docs/cinema-3d.md 4f): the models they bring
-- and the images they put on surfaces.
--
-- cinema_assets  one row a thing. name is how a scene says it ("the chair"): the scene's charset (lower-case letters, digits, single
--                hyphens), unique for one person. kind is 'model' (kept as one GLB of ours, written by the intake run, never the file
--                they sent) or 'image'. file_key / thumb_key are keys in the bucket under c/<person>/lib/<id>/ (a model's thumbnail; an
--                image is its own). bytes is the kept file's size. For a model, tris is its triangle count and bounds its size in metres
--                as brought in, [x, y, z]. detail is the line the scene model reads after the name. Times are epoch milliseconds.
--
-- An account deleted takes its things with it (and the server removes their files). Written and read by the server with the service key
-- only: row-level security is on with no policies. Run after 0130. It can be run again.

create table if not exists public.cinema_assets (
  id         uuid primary key,
  owner_id   uuid not null references auth.users (id) on delete cascade,
  name       text not null check (name ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(name) <= 40),
  kind       text not null check (kind in ('model', 'image')),
  ext        text not null default '' check (char_length(ext) <= 8),
  file_key   text not null check (char_length(file_key) <= 300),
  thumb_key  text check (thumb_key is null or char_length(thumb_key) <= 300),
  bytes      bigint not null default 0 check (bytes >= 0),
  tris       integer check (tris is null or tris >= 0),
  bounds     jsonb check (bounds is null or (jsonb_typeof(bounds) = 'array' and jsonb_array_length(bounds) = 3)),
  detail     text not null default '' check (char_length(detail) <= 200),
  created_ms bigint not null
);
create unique index if not exists cinema_assets_owner_name on public.cinema_assets (owner_id, name);
create index if not exists cinema_assets_owner_idx on public.cinema_assets (owner_id, created_ms desc);

alter table public.cinema_assets enable row level security;
