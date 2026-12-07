-- Predeterminar estadísticas compartidas en true por cuenta (siempre respetando el retiro manual).
create or replace function west_private.west_usage_consent(p_enabled boolean default null) returns boolean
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
  return coalesce((select enabled from west_private.usage_consent where owner = v_user), true);
end; $$;

create or replace function west_private.west_usage_record(p_device uuid, p_day date, p_study integer, p_music integer, p_downloads integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'Cuenta requerida' using errcode = '42501'; end if;
  if p_day is null or p_day < current_date - 7 or p_day > current_date + 1 then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_user::text, 42));
  if not coalesce((select enabled from west_private.usage_consent where owner = v_user), true) then return false; end if;
  insert into west_private.usage_daily values (v_user, p_device, p_day, p_study, p_music, p_downloads)
    on conflict (owner, device, day) do update set study_seconds = greatest(west_private.usage_daily.study_seconds, excluded.study_seconds),
      music_seconds = greatest(west_private.usage_daily.music_seconds, excluded.music_seconds),
      downloads = greatest(west_private.usage_daily.downloads, excluded.downloads);
  return true;
end; $$;

notify pgrst, 'reload schema';
