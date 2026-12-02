begin;

create schema fsm_instagram;
revoke all on schema fsm_instagram from public, anon, authenticated;
grant usage on schema fsm to service_role;

alter table fsm.posts add column instagram_auto boolean not null default false;

create table fsm_instagram.connections (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  instagram_id text not null,
  username text not null,
  encrypted_token text not null,
  expires_at timestamptz not null
);
create table fsm_instagram.oauth_states (
  state uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '10 minutes'
);
create table fsm_instagram.jobs (
  post_id uuid primary key references fsm.posts(id) on delete cascade,
  instagram_id text not null,
  run_at timestamptz not null,
  state text not null default 'queued' check (state in ('queued','processing','publishing','published','failed','review')),
  container_id text,
  media_id text,
  lease uuid,
  lease_until timestamptz,
  attempts integer not null default 0,
  error text
);
create index instagram_due on fsm_instagram.jobs (run_at) where state in ('queued','processing','publishing');
alter table fsm_instagram.connections enable row level security;
alter table fsm_instagram.oauth_states enable row level security;
alter table fsm_instagram.jobs enable row level security;

create function fsm_instagram.sync_job() returns trigger
language plpgsql security definer set search_path = '' as $$
declare job fsm_instagram.jobs; account_id text;
begin
  if tg_op <> 'INSERT' and old.instagram_auto then
    select * into job from fsm_instagram.jobs where post_id = old.id for update;
    if job.state in ('processing','publishing','review') then
      if tg_op = 'DELETE' then
        raise exception 'Instagram is processing this Reel or its delivery needs review.';
      end if;
      if row(new.instagram_auto,new.scheduled_at,new.caption,new.media_id,new.channels,new.format,new.owner_id,new.id,new.results->>'instagram')
         is distinct from row(old.instagram_auto,old.scheduled_at,old.caption,old.media_id,old.channels,old.format,old.owner_id,old.id,old.results->>'instagram')
         and not (coalesce(auth.role(),'') = 'service_role' and row(new.instagram_auto,new.scheduled_at,new.caption,new.media_id,new.channels,new.format,new.owner_id,new.id)
         is not distinct from row(old.instagram_auto,old.scheduled_at,old.caption,old.media_id,old.channels,old.format,old.owner_id,old.id)) then
        raise exception 'Instagram is processing this Reel or its delivery needs review.';
      end if;
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if new.instagram_auto is false then
    if tg_op = 'UPDATE' then delete from fsm_instagram.jobs where post_id = new.id and state = 'queued'; end if;
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if old.instagram_auto and job.state in ('processing','publishing','review','published','failed') then return new; end if;
    if old.instagram_auto and job.state = 'queued' and new.scheduled_at = old.scheduled_at
       and row(new.media_id,new.channels,new.format,new.results->>'instagram')
       is not distinct from row(old.media_id,old.channels,old.format,old.results->>'instagram') then return new; end if;
  end if;
  if exists (select 1 from fsm_instagram.jobs where post_id=new.id and state in ('published','failed')) then
    raise exception 'Create a new post to schedule this Reel again.';
  end if;
  if new.scheduled_at is null or new.scheduled_at <= now() or new.format <> 'Reel'
     or not ('instagram' = any(new.channels)) or new.results ? 'instagram' then
    raise exception 'Choose a future time and an unpublished Instagram Reel for automatic publishing.';
  end if;
  if char_length(new.caption) > 2200 then raise exception 'Instagram Reel captions can contain up to 2,200 characters.'; end if;
  if not exists (select 1 from fsm.media m where m.id = new.media_id and m.owner_id = new.owner_id and m.type in ('video/mp4','video/quicktime')) then
    raise exception 'Attach an MP4 or MOV video for automatic Instagram publishing.';
  end if;
  select instagram_id into account_id from fsm_instagram.connections where owner_id = new.owner_id and expires_at > now();
  if account_id is null then raise exception 'Connect your Instagram professional account before scheduling.'; end if;
  return new;
end;
$$;

create function fsm_instagram.queue_job() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.instagram_auto then
    insert into fsm_instagram.jobs (post_id, instagram_id, run_at)
    select new.id,c.instagram_id,new.scheduled_at from fsm_instagram.connections c where c.owner_id = new.owner_id
    on conflict (post_id) do update set run_at = excluded.run_at
    where fsm_instagram.jobs.state = 'queued' and fsm_instagram.jobs.run_at is distinct from excluded.run_at;
    if not exists (select 1 from fsm_instagram.jobs where post_id = new.id) then
      raise exception 'The Instagram connection is no longer available.';
    end if;
  end if;
  return null;
end;
$$;
create trigger instagram_guard before insert or update or delete on fsm.posts for each row execute function fsm_instagram.sync_job();
create trigger instagram_enqueue after insert or update on fsm.posts for each row execute function fsm_instagram.queue_job();

create function fsm.instagram_info(account uuid) returns jsonb
language sql security definer set search_path='' as $$
  select jsonb_build_object('username',username,'expires_at',expires_at)
  from fsm_instagram.connections where owner_id=account;
$$;

create function fsm.instagram_begin(account uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  delete from fsm_instagram.oauth_states where owner_id=account or expires_at <= now();
  insert into fsm_instagram.oauth_states(owner_id) values(account) returning state into result;
  return result;
end $$;
create function fsm.instagram_consume(nonce uuid) returns uuid
language sql security definer set search_path='' as $$
  delete from fsm_instagram.oauth_states where state=nonce and expires_at>now() returning owner_id;
$$;
create function fsm.instagram_connect(account uuid, ig_id text, handle text, cipher text, expiry timestamptz) returns void
language sql security definer set search_path='' as $$
  insert into fsm_instagram.connections values(account,ig_id,handle,cipher,expiry)
  on conflict (owner_id) do update set instagram_id=excluded.instagram_id, username=excluded.username,
    encrypted_token=excluded.encrypted_token, expires_at=excluded.expires_at;
$$;
create function fsm.instagram_refresh(account uuid, previous text, cipher text, expiry timestamptz) returns boolean
language sql security definer set search_path='' as $$
  with updated as (update fsm_instagram.connections set encrypted_token=cipher,expires_at=expiry
  where owner_id=account and encrypted_token=previous returning 1)
  select exists(select 1 from updated);
$$;
create function fsm.instagram_disconnect(account uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  delete from fsm_instagram.oauth_states where owner_id=account;
  delete from fsm_instagram.connections where owner_id=account;
end $$;

create function fsm.instagram_claim() returns jsonb
language sql security definer set search_path='' as $$
  with picked as (
    select j.post_id from fsm_instagram.jobs j
    where j.state in ('queued','processing','publishing') and j.run_at<=now()
      and (j.lease_until is null or j.lease_until<=now())
    order by j.run_at,j.post_id limit 1 for update skip locked
  ), claimed as (
    update fsm_instagram.jobs j set lease=gen_random_uuid(),lease_until=now()+interval '2 minutes',
      state=case when j.state='queued' then 'processing' else j.state end,attempts=j.attempts+1
    from picked where j.post_id=picked.post_id returning j.*
  )
  select to_jsonb(j)||jsonb_build_object('owner_id',p.owner_id,'caption',p.caption,'object_path',m.object_path,
    'encrypted_token',c.encrypted_token,'expires_at',c.expires_at)
  from claimed j join fsm.posts p on p.id=j.post_id
  left join fsm.media m on m.id=p.media_id and m.owner_id=p.owner_id
  left join fsm_instagram.connections c on c.owner_id=p.owner_id and c.instagram_id=j.instagram_id;
$$;

create function fsm.instagram_advance(job_id uuid, lock_id uuid, next_state text, container text default null,
  published_id text default null, failure text default null, postpone boolean default false) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  -- The editor takes locks in posts-then-jobs order. Use the same order here.
  perform 1 from fsm.posts where id=job_id for update;
  update fsm_instagram.jobs j set state=next_state,container_id=coalesce(container,j.container_id),
    media_id=coalesce(published_id,j.media_id),error=failure,
    lease=case when postpone or next_state in ('published','failed','review') then null else j.lease end,
    lease_until=case when postpone or next_state in ('published','failed','review') then null else j.lease_until end,
    run_at=case when postpone then now()+interval '1 minute' else j.run_at end
  where j.post_id=job_id and j.lease=lock_id and j.lease_until>now();
  if not found then return false; end if;
  if next_state in ('published','failed') then
    update fsm.posts set results=jsonb_set(results,'{instagram}',to_jsonb(case when next_state='published' then 'Published' else 'Failed' end))
    where id=job_id;
  end if;
  return true;
end $$;

create function fsm.instagram_worker_auth(value text) returns boolean
language sql security definer set search_path='' as $$
  select coalesce((select decrypted_secret=value from vault.decrypted_secrets where name='fsm_instagram_worker'),false);
$$;

create function fsm.instagram_job_status() returns table(post_id uuid, state text, error text)
language sql security definer set search_path='' as $$
  select j.post_id,j.state,j.error from fsm_instagram.jobs j join fsm.posts p on p.id=j.post_id
  where p.owner_id=(select auth.uid());
$$;

create function fsm.instagram_resolve_review(post uuid, published boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform 1 from fsm.posts where id=post and owner_id=(select auth.uid()) and instagram_auto for update;
  if not found then raise exception 'This Instagram delivery is unavailable.'; end if;
  update fsm_instagram.jobs set state=case when published then 'published' else 'failed' end,error=null
  where post_id=post and state='review';
  if not found then raise exception 'This Instagram delivery does not need review.'; end if;
  update fsm.posts set results=jsonb_set(results,'{instagram}',to_jsonb(case when published then 'Published' else 'Failed' end))
  where id=post;
end $$;

revoke all on function fsm.instagram_info(uuid),fsm.instagram_begin(uuid),fsm.instagram_consume(uuid),
  fsm.instagram_connect(uuid,text,text,text,timestamptz),fsm.instagram_refresh(uuid,text,text,timestamptz),fsm.instagram_disconnect(uuid),fsm.instagram_claim(),
  fsm.instagram_advance(uuid,uuid,text,text,text,text,boolean),fsm.instagram_worker_auth(text),fsm.instagram_job_status(),fsm.instagram_resolve_review(uuid,boolean)
  from public,anon,authenticated;
grant execute on function fsm.instagram_info(uuid),fsm.instagram_begin(uuid),fsm.instagram_consume(uuid),
  fsm.instagram_connect(uuid,text,text,text,timestamptz),fsm.instagram_refresh(uuid,text,text,timestamptz),fsm.instagram_disconnect(uuid),fsm.instagram_claim(),
  fsm.instagram_advance(uuid,uuid,text,text,text,text,boolean),fsm.instagram_worker_auth(text) to service_role;
grant execute on function fsm.instagram_job_status(),fsm.instagram_resolve_review(uuid,boolean) to authenticated;
revoke all on function fsm_instagram.sync_job(),fsm_instagram.queue_job() from public;

create extension if not exists pg_cron;
create extension if not exists pg_net;
select vault.create_secret(gen_random_uuid()::text||gen_random_uuid()::text,'fsm_instagram_worker');
notify pgrst, 'reload schema';
commit;
