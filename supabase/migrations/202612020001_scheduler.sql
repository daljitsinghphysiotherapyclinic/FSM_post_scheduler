begin;

create schema fsm;
revoke all on schema fsm from public, anon;
grant usage on schema fsm to authenticated;

create table fsm.media (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  type text not null check (type in ('image/jpeg','image/png','image/webp','video/mp4','video/quicktime','video/webm')),
  size_bytes bigint not null check (size_bytes between 1 and 52428800),
  object_path text not null unique,
  created_at timestamptz not null default now(),
  unique (id, owner_id),
  check (split_part(object_path, '/', 1) = owner_id::text),
  check (split_part(split_part(object_path, '/', 2), '.', 1) = id::text)
);

create table fsm.posts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 100),
  caption text not null default '' check (char_length(caption) <= 5000),
  format text not null check (format in ('Post', 'Reel', 'Image')),
  channels text[] not null default '{}',
  media_id uuid,
  series_id uuid,
  scheduled_at timestamptz,
  results jsonb not null default '{}',
  created_at timestamptz not null default now(),
  check (array_position(channels, null) is null),
  check (channels <@ array['instagram','facebook','profile','youtube','google','threads']),
  check (scheduled_at is null or cardinality(channels) > 0),
  check (jsonb_typeof(results) = 'object' and results - channels = '{}'::jsonb),
  check (not jsonb_path_exists(results, '$.* ? (@ != "Published" && @ != "Failed")')),
  check (scheduled_at is not null or results = '{}'::jsonb),
  foreign key (media_id, owner_id) references fsm.media (id, owner_id) on delete set null (media_id)
);
create index fsm_posts_owner_scheduled on fsm.posts (owner_id, scheduled_at);
create index fsm_posts_media on fsm.posts (media_id, owner_id);
create index fsm_media_owner_created on fsm.media (owner_id, created_at desc);

alter table fsm.posts enable row level security;
alter table fsm.media enable row level security;

create policy fsm_posts_owner on fsm.posts for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
create policy fsm_media_owner on fsm.media for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
revoke all on fsm.posts, fsm.media from public, anon, authenticated;
grant select, insert, update, delete on fsm.posts to authenticated;
grant select, insert on fsm.media to authenticated;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('fsm-media','fsm-media',false,52428800,
  array['image/jpeg','image/png','image/webp','video/mp4','video/quicktime','video/webm']);

create policy fsm_storage_select on storage.objects for select to authenticated
  using (bucket_id = 'fsm-media' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy fsm_storage_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'fsm-media' and (storage.foldername(name)) = array[(select auth.uid())::text]);
create policy fsm_storage_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'fsm-media' and (storage.foldername(name))[1] = (select auth.uid())::text
    and not exists (select 1 from fsm.media where object_path = storage.objects.name)
  );

notify pgrst, 'reload schema';
commit;
