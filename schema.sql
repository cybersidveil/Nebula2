-- =====================================================================
-- Nebula: Supabase schema
-- Run this ONCE in Supabase Dashboard -> SQL Editor -> New query -> Run
-- =====================================================================

-- ---------- Tables ----------
create table public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  username     text not null,
  avatar_color text not null default '#7c8cff',
  created_at   timestamptz not null default now()
);

create table public.servers (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 60),
  owner_id    uuid not null references public.profiles(id) on delete cascade,
  invite_code text not null unique
              default substr(md5(random()::text || clock_timestamp()::text), 1, 8),
  created_at  timestamptz not null default now()
);

create table public.server_members (
  server_id uuid not null references public.servers(id) on delete cascade,
  user_id   uuid not null references public.profiles(id) on delete cascade,
  role      text not null default 'member',
  joined_at timestamptz not null default now(),
  primary key (server_id, user_id)
);

create table public.channels (
  id         uuid primary key default gen_random_uuid(),
  server_id  uuid not null references public.servers(id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 40),
  created_at timestamptz not null default now()
);

create table public.messages (
  id         bigint generated always as identity primary key,
  channel_id uuid not null references public.channels(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  content    text not null check (char_length(content) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index messages_channel_created_idx on public.messages (channel_id, created_at desc);
create index server_members_user_idx on public.server_members (user_id);
create index channels_server_idx on public.channels (server_id);

-- ---------- Helper functions (security definer avoids RLS recursion) ----------
create or replace function public.is_member(sid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.server_members
    where server_id = sid and user_id = auth.uid()
  );
$$;

create or replace function public.is_owner(sid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.servers
    where id = sid and owner_id = auth.uid()
  );
$$;

create or replace function public.channel_server(cid uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select server_id from public.channels where id = cid;
$$;

create or replace function public.shares_server(other uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.server_members a
    join public.server_members b on a.server_id = b.server_id
    where a.user_id = auth.uid() and b.user_id = other
  );
$$;

-- ---------- Auto-create a profile on signup ----------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, username, avatar_color)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data->>'username', ''), split_part(new.email, '@', 1)),
    (array['#7c8cff','#ff7ca8','#7cf0c8','#ffc66b','#b07cff','#6bd5ff'])[1 + floor(random() * 6)::int]
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- RPCs ----------
create or replace function public.create_server(server_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if char_length(trim(server_name)) = 0 then raise exception 'Server name required'; end if;

  insert into public.servers (name, owner_id)
  values (trim(server_name), auth.uid())
  returning id into sid;

  insert into public.server_members (server_id, user_id, role)
  values (sid, auth.uid(), 'owner');

  insert into public.channels (server_id, name)
  values (sid, 'general'), (sid, 'random');

  return sid;
end;
$$;

create or replace function public.join_server(code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;

  select id into sid from public.servers where invite_code = lower(trim(code));
  if sid is null then raise exception 'Invalid invite code'; end if;

  insert into public.server_members (server_id, user_id)
  values (sid, auth.uid())
  on conflict do nothing;

  return sid;
end;
$$;

revoke execute on function public.create_server(text) from public, anon;
revoke execute on function public.join_server(text) from public, anon;
grant execute on function public.create_server(text) to authenticated;
grant execute on function public.join_server(text) to authenticated;

-- ---------- Row Level Security ----------
alter table public.profiles       enable row level security;
alter table public.servers        enable row level security;
alter table public.server_members enable row level security;
alter table public.channels       enable row level security;
alter table public.messages       enable row level security;

-- profiles: see yourself and people you share a server with
create policy "profiles_select" on public.profiles for select to authenticated
  using (id = auth.uid() or public.shares_server(id));
create policy "profiles_insert_own" on public.profiles for insert to authenticated
  with check (id = auth.uid());
create policy "profiles_update_own" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- servers: members can read, owner can edit/delete (creation goes through create_server)
create policy "servers_select" on public.servers for select to authenticated
  using (public.is_member(id));
create policy "servers_update_owner" on public.servers for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "servers_delete_owner" on public.servers for delete to authenticated
  using (owner_id = auth.uid());

-- server_members: see co-members, leave a server yourself (joining goes through join_server)
create policy "members_select" on public.server_members for select to authenticated
  using (public.is_member(server_id));
create policy "members_leave" on public.server_members for delete to authenticated
  using (user_id = auth.uid());

-- channels: members read, only the server owner manages
create policy "channels_select" on public.channels for select to authenticated
  using (public.is_member(server_id));
create policy "channels_insert_owner" on public.channels for insert to authenticated
  with check (public.is_owner(server_id));
create policy "channels_delete_owner" on public.channels for delete to authenticated
  using (public.is_owner(server_id));

-- messages: members read and post as themselves, authors can delete their own
create policy "messages_select" on public.messages for select to authenticated
  using (public.is_member(public.channel_server(channel_id)));
create policy "messages_insert" on public.messages for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.is_member(public.channel_server(channel_id))
  );
create policy "messages_delete_own" on public.messages for delete to authenticated
  using (user_id = auth.uid());

-- ---------- Realtime ----------
alter publication supabase_realtime add table public.messages;
alter publication supabase_realtime add table public.channels;
alter publication supabase_realtime add table public.server_members;
