-- =====================================================================
-- Nebula v3 migration: full profiles (DP, display name) + followers/following
-- Run AFTER schema.sql and schema_v2.sql, once, in Supabase -> SQL Editor.
-- =====================================================================

-- ---------- Profile fields ----------
alter table public.profiles
  add column if not exists display_name text
    check (display_name is null or char_length(display_name) between 1 and 40),
  add column if not exists avatar_url text;

grant update (display_name, avatar_url) on public.profiles to authenticated;

-- Profiles are public to signed-in users (name, DP, bio). Email is never stored here.
drop policy if exists "profiles_select" on public.profiles;
create policy "profiles_select_all" on public.profiles for select to authenticated using (true);

-- ---------- Follows ----------
create table public.follows (
  follower_id  uuid not null references public.profiles(id) on delete cascade,
  following_id uuid not null references public.profiles(id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (follower_id, following_id),
  check (follower_id <> following_id)
);
create index follows_following_idx on public.follows (following_id, created_at desc);
create index follows_follower_idx  on public.follows (follower_id, created_at desc);

alter table public.follows enable row level security;

create policy "follows_select" on public.follows for select to authenticated using (true);
create policy "follows_insert_own" on public.follows for insert to authenticated
  with check (
    follower_id = auth.uid()
    and not exists (
      select 1 from public.blocks b
      where (b.blocker_id = auth.uid() and b.blocked_id = following_id)
         or (b.blocker_id = following_id and b.blocked_id = auth.uid())
    )
  );
create policy "follows_delete_own" on public.follows for delete to authenticated
  using (follower_id = auth.uid());

-- Blocking someone removes the follow in both directions
create or replace function public.blocks_unfollow()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.follows
  where (follower_id = new.blocker_id and following_id = new.blocked_id)
     or (follower_id = new.blocked_id and following_id = new.blocker_id);
  return new;
end;
$$;
create trigger blocks_unfollow_trg after insert on public.blocks
  for each row execute function public.blocks_unfollow();

-- ---------- Counts and lists ----------
create or replace function public.profile_stats(uid uuid)
returns table (followers bigint, following bigint, is_following boolean)
language sql stable security definer set search_path = public as $$
  select
    (select count(*) from public.follows where following_id = uid),
    (select count(*) from public.follows where follower_id = uid),
    exists (select 1 from public.follows where follower_id = auth.uid() and following_id = uid);
$$;

create or replace function public.follow_list(uid uuid, kind text)
returns table (
  id uuid, username text, display_name text, avatar_url text,
  avatar_color text, bio text, is_following boolean
)
language sql stable security definer set search_path = public as $$
  select p.id, p.username, p.display_name, p.avatar_url, p.avatar_color, p.bio,
         exists (select 1 from public.follows x where x.follower_id = auth.uid() and x.following_id = p.id)
  from public.follows f
  join public.profiles p
    on p.id = case when kind = 'followers' then f.follower_id else f.following_id end
  where (kind = 'followers' and f.following_id = uid)
     or (kind = 'following' and f.follower_id = uid)
  order by f.created_at desc
  limit 200;
$$;

revoke execute on function public.profile_stats(uuid), public.follow_list(uuid, text) from public, anon;
grant execute on function public.profile_stats(uuid), public.follow_list(uuid, text) to authenticated;

-- ---------- Storage: profile pictures (2 MB, images only, own folder) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy "avatars_insert_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatars_update_own" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatars_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
