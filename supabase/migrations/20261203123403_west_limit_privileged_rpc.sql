-- Preserve the existing PostgREST contract while keeping privileged routines
-- and tables behind the private schema.
alter function public.west_is_owner() set schema west_private;
alter function public.west_feedback(text,text,text,uuid) set schema west_private;
alter function public.west_usage_consent(boolean) set schema west_private;
alter function public.west_usage_record(uuid,date,integer,integer,integer) set schema west_private;
alter function public.west_backup(integer,jsonb,boolean) set schema west_private;
alter function public.west_admin_summary() set schema west_private;

create function public.west_is_owner() returns boolean
language sql stable security invoker set search_path = ''
as $$ select west_private.west_is_owner() $$;

create function public.west_feedback(p_kind text, p_area text, p_detail text, p_id uuid) returns uuid
language sql security invoker set search_path = ''
as $$ select west_private.west_feedback(p_kind,p_area,p_detail,p_id) $$;

create function public.west_usage_consent(p_enabled boolean default null) returns boolean
language sql security invoker set search_path = ''
as $$ select west_private.west_usage_consent(p_enabled) $$;

create function public.west_usage_record(p_device uuid, p_day date, p_study integer, p_music integer, p_downloads integer) returns boolean
language sql security invoker set search_path = ''
as $$ select west_private.west_usage_record(p_device,p_day,p_study,p_music,p_downloads) $$;

create function public.west_backup(p_revision integer default null, p_payload jsonb default null, p_read boolean default false) returns jsonb
language sql security invoker set search_path = ''
as $$ select west_private.west_backup(p_revision,p_payload,p_read) $$;

create function public.west_admin_summary() returns jsonb
language sql stable security invoker set search_path = ''
as $$ select west_private.west_admin_summary() $$;

revoke all on all tables in schema west_private from public, anon, authenticated;
revoke all on schema west_private from public, anon;
grant usage on schema west_private to authenticated;
revoke execute on function public.west_is_owner(), public.west_feedback(text,text,text,uuid), public.west_usage_consent(boolean),
  public.west_usage_record(uuid,date,integer,integer,integer), public.west_backup(integer,jsonb,boolean), public.west_admin_summary() from public, anon;
grant execute on function public.west_is_owner(), public.west_feedback(text,text,text,uuid), public.west_usage_consent(boolean),
  public.west_usage_record(uuid,date,integer,integer,integer), public.west_backup(integer,jsonb,boolean), public.west_admin_summary() to authenticated;
notify pgrst, 'reload schema';
