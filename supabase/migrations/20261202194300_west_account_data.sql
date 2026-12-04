create schema if not exists west_private;

create table west_private.feedback (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('problem', 'suggestion', 'proposal')),
  area text not null check (char_length(area) between 2 and 50),
  detail text not null check (char_length(detail) between 12 and 4000),
  received_at timestamptz not null default now()
);
create index on west_private.feedback (owner, received_at desc);

create table west_private.usage_consent (
  owner uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null
);
create table west_private.usage_daily (
  owner uuid references auth.users(id) on delete cascade,
  device uuid not null,
  day date not null,
  study_seconds integer not null check (study_seconds between 0 and 86400),
  music_seconds integer not null check (music_seconds between 0 and 86400),
  downloads integer not null check (downloads between 0 and 10000),
  primary key (owner, device, day)
);
create index on west_private.usage_daily (day);

create table west_private.backups (
  owner uuid primary key references auth.users(id) on delete cascade,
  revision integer not null default 1,
  updated_at timestamptz not null default now(),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 6000000)
);

alter table west_private.feedback enable row level security;
alter table west_private.usage_consent enable row level security;
alter table west_private.usage_daily enable row level security;
alter table west_private.backups enable row level security;

create function public.west_is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.users where id = auth.uid()
    and email_confirmed_at is not null and lower(email) = 'maxcerronbarrial@gmail.com');
$$;

create function public.west_feedback(p_kind text, p_area text, p_detail text, p_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'Cuenta requerida' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_user::text, 41));
  if exists (select 1 from west_private.feedback where id = p_id and owner = v_user) then return p_id; end if;
  if (select count(*) from west_private.feedback where owner = v_user and received_at > now() - interval '1 day') >= 10 then
    raise exception 'Límite diario de reportes alcanzado';
  end if;
  insert into west_private.feedback(id, owner, kind, area, detail) values (p_id, v_user, p_kind, trim(p_area), trim(p_detail));
  return p_id;
end; $$;

create function public.west_usage_consent(p_enabled boolean default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'Cuenta requerida' using errcode = '42501'; end if;
  if p_enabled is not null then
    perform pg_advisory_xact_lock(hashtextextended(v_user::text, 42));
    insert into west_private.usage_consent values (v_user, p_enabled) on conflict (owner) do update set enabled = excluded.enabled;
    if not p_enabled then delete from west_private.usage_daily where owner = v_user; end if;
    return p_enabled;
  end if;
  return coalesce((select enabled from west_private.usage_consent where owner = v_user), false);
end; $$;

create function public.west_usage_record(p_device uuid, p_day date, p_study integer, p_music integer, p_downloads integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'Cuenta requerida' using errcode = '42501'; end if;
  if p_day is null or p_day < current_date - 7 or p_day > current_date + 1 then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_user::text, 42));
  if not coalesce((select enabled from west_private.usage_consent where owner = v_user), false) then return false; end if;
  insert into west_private.usage_daily values (v_user, p_device, p_day, p_study, p_music, p_downloads)
    on conflict (owner, device, day) do update set study_seconds = greatest(west_private.usage_daily.study_seconds, excluded.study_seconds),
      music_seconds = greatest(west_private.usage_daily.music_seconds, excluded.music_seconds),
      downloads = greatest(west_private.usage_daily.downloads, excluded.downloads);
  return true;
end; $$;

create function public.west_backup(p_revision integer default null, p_payload jsonb default null, p_read boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_result west_private.backups;
begin
  if v_user is null then raise exception 'Cuenta requerida' using errcode = '42501'; end if;
  if p_payload is null then
    select * into v_result from west_private.backups where owner = v_user;
  elsif p_revision = 0 then
    insert into west_private.backups(owner,payload) values (v_user,p_payload) on conflict (owner) do nothing returning * into v_result;
  else
    update west_private.backups set payload = p_payload, revision = revision + 1, updated_at = now()
      where owner = v_user and revision = p_revision returning * into v_result;
  end if;
  if v_result.owner is null then
    if p_payload is not null then raise exception 'La copia cambió en otro equipo'; end if;
    return null;
  end if;
  return jsonb_build_object('revision',v_result.revision,'updatedAt',v_result.updated_at,
    'payload', case when p_payload is null and p_read then v_result.payload else null end);
end; $$;

create function public.west_admin_summary() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.west_is_owner() then raise exception 'Acceso reservado' using errcode = '42501'; end if;
  return jsonb_build_object(
    'accounts', (select count(*) from auth.users where email_confirmed_at is not null),
    'days', (select coalesce(jsonb_agg(to_jsonb(d) order by d.day), '[]'::jsonb) from
      (select day, count(distinct owner) as users, sum(study_seconds) as study, sum(music_seconds) as music, sum(downloads) as downloads
       from west_private.usage_daily where day >= current_date - 29 group by day) d),
    'feedback', (select coalesce(jsonb_agg(to_jsonb(r) order by r.received_at desc), '[]'::jsonb) from
      (select f.id, f.kind, f.area, f.detail, f.received_at, u.email, coalesce(u.raw_user_meta_data ->> 'full_name','') as name
       from west_private.feedback f join auth.users u on u.id = f.owner order by f.received_at desc limit 50) r)
  );
end; $$;

revoke all on schema west_private from public, anon, authenticated;
revoke all on function public.west_is_owner(), public.west_feedback(text,text,text,uuid), public.west_usage_consent(boolean),
  public.west_usage_record(uuid,date,integer,integer,integer), public.west_backup(integer,jsonb,boolean), public.west_admin_summary() from public, anon;
grant execute on function public.west_is_owner(), public.west_feedback(text,text,text,uuid), public.west_usage_consent(boolean),
  public.west_usage_record(uuid,date,integer,integer,integer), public.west_backup(integer,jsonb,boolean), public.west_admin_summary() to authenticated;
