create table public.west_music_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  music_only boolean not null default true
);

alter table public.west_music_preferences enable row level security;

revoke all on table public.west_music_preferences from public, anon, authenticated;
grant select, insert, update on table public.west_music_preferences to authenticated;

create policy west_music_preferences_read on public.west_music_preferences
  for select to authenticated using ((select auth.uid()) = user_id);

create policy west_music_preferences_create on public.west_music_preferences
  for insert to authenticated with check ((select auth.uid()) = user_id);

create policy west_music_preferences_edit on public.west_music_preferences
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
