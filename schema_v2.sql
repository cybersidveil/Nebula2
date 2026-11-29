-- =====================================================================
-- Nebula v2 migration
-- Run AFTER schema.sql, once, in Supabase -> SQL Editor.
-- Adds: unique usernames, DMs, reactions, edit/delete/reply, pins, uploads,
-- unread tracking, roles, kick/ban, reports, blocks, rate limit, account delete.
-- =====================================================================

-- ---------- Profiles ----------
alter table public.profiles
  add column if not exists bio text check (bio is null or char_length(bio) <= 160),
  add column if not exists age_confirmed_at timestamptz;

create unique index if not exists profiles_username_lower_idx on public.profiles (lower(username));
alter table public.profiles
  add constraint profiles_username_format check (username ~ '^[A-Za-z0-9_.]{2,24}$') not valid;

-- Clients may only change these columns on their own profile
revoke update on public.profiles from authenticated;
grant update (username, bio, avatar_color, age_confirmed_at) on public.profiles to authenticated;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare base text; candidate text; n int := 0;
begin
  base := regexp_replace(
    lower(coalesce(nullif(new.raw_user_meta_data->>'username', ''), split_part(new.email, '@', 1))),
    '[^a-z0-9_.]', '', 'g');
  if char_length(base) < 2 then base := 'user' || floor(random() * 9999)::int; end if;
  base := left(base, 20);
  candidate := base;
  while exists (select 1 from public.profiles where lower(username) = candidate) loop
    n := n + 1;
    candidate := base || n::text;
  end loop;

  insert into public.profiles (id, username, avatar_color, age_confirmed_at)
  values (
    new.id, candidate,
    (array['#7c8cff','#ff7ca8','#7cf0c8','#ffc66b','#b07cff','#6bd5ff'])[1 + floor(random() * 6)::int],
    case when new.raw_user_meta_data->>'age_confirmed' = 'true' then now() end
  );
  return new;
end;
$$;

create or replace function public.username_available(name text)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.profiles where lower(username) = lower(trim(name)));
$$;
grant execute on function public.username_available(text) to anon, authenticated;

-- ---------- Servers: kind (server | dm) ----------
alter table public.servers
  add column if not exists kind text not null default 'server' check (kind in ('server', 'dm')),
  add column if not exists dm_key text unique;

alter table public.server_members
  add constraint server_members_role_check check (role in ('owner', 'admin', 'member'));

create or replace function public.is_mod(sid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.server_members
    where server_id = sid and user_id = auth.uid() and role in ('owner', 'admin')
  );
$$;

-- Channels can only be managed by owner/admin, and never inside a DM
drop policy if exists "channels_insert_owner" on public.channels;
drop policy if exists "channels_delete_owner" on public.channels;
create policy "channels_insert_mod" on public.channels for insert to authenticated
  with check (public.is_mod(server_id) and exists (select 1 from public.servers s where s.id = server_id and s.kind = 'server'));
create policy "channels_delete_mod" on public.channels for delete to authenticated
  using (public.is_mod(server_id) and exists (select 1 from public.servers s where s.id = server_id and s.kind = 'server'));

-- ---------- Bans, reports, blocks ----------
create table public.server_bans (
  server_id uuid not null references public.servers(id) on delete cascade,
  user_id   uuid not null references public.profiles(id) on delete cascade,
  banned_at timestamptz not null default now(),
  primary key (server_id, user_id)
);

create table public.blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

alter table public.server_bans enable row level security;
alter table public.blocks      enable row level security;

create policy "bans_select_mod" on public.server_bans for select to authenticated using (public.is_mod(server_id));
create policy "blocks_own" on public.blocks for all to authenticated
  using (blocker_id = auth.uid()) with check (blocker_id = auth.uid());

-- ---------- Messages: edit, reply, attachment, pin ----------
alter table public.messages
  add column if not exists edited_at timestamptz,
  add column if not exists reply_to bigint references public.messages(id) on delete set null,
  add column if not exists attachment_url text,
  add column if not exists pinned boolean not null default false;

alter table public.messages drop constraint if exists messages_content_check;
alter table public.messages add constraint messages_content_check
  check (char_length(content) <= 2000 and (char_length(content) > 0 or attachment_url is not null));

create index if not exists messages_user_created_idx on public.messages (user_id, created_at desc);

-- Authors can edit their own text. Everything else (pin, channel, author) is locked.
create policy "messages_update_own" on public.messages for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke update on public.messages from authenticated;
grant update (content) on public.messages to authenticated;

create policy "messages_delete_mod" on public.messages for delete to authenticated
  using (public.is_mod(public.channel_server(channel_id)));

create or replace function public.messages_touch()
returns trigger language plpgsql as $$
begin
  if new.content is distinct from old.content then new.edited_at := now(); end if;
  return new;
end;
$$;
create trigger messages_touch_trg before update on public.messages
  for each row execute function public.messages_touch();

-- Spam guard: max 8 messages per 10 seconds per user
create or replace function public.messages_rate_limit()
returns trigger language plpgsql as $$
begin
  if (select count(*) from public.messages
      where user_id = new.user_id and created_at > now() - interval '10 seconds') >= 8 then
    raise exception 'Slow down, you are sending messages too fast';
  end if;
  return new;
end;
$$;
create trigger messages_rate_limit_trg before insert on public.messages
  for each row execute function public.messages_rate_limit();

create or replace function public.toggle_pin(mid bigint)
returns void language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  select c.server_id into sid
  from public.messages m join public.channels c on c.id = m.channel_id
  where m.id = mid;
  if sid is null or not public.is_mod(sid) then raise exception 'Not allowed'; end if;
  update public.messages set pinned = not pinned where id = mid;
end;
$$;

-- ---------- Reactions ----------
create or replace function public.message_server(mid bigint)
returns uuid language sql stable security definer set search_path = public as $$
  select c.server_id from public.messages m join public.channels c on c.id = m.channel_id where m.id = mid;
$$;

create table public.message_reactions (
  message_id bigint not null references public.messages(id) on delete cascade,
  user_id    uuid   not null references public.profiles(id) on delete cascade,
  emoji      text   not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);
alter table public.message_reactions enable row level security;
create policy "reactions_select" on public.message_reactions for select to authenticated
  using (public.is_member(public.message_server(message_id)));
create policy "reactions_insert" on public.message_reactions for insert to authenticated
  with check (user_id = auth.uid() and public.is_member(public.message_server(message_id)));
create policy "reactions_delete_own" on public.message_reactions for delete to authenticated
  using (user_id = auth.uid());

-- ---------- Unread tracking ----------
create table public.read_states (
  user_id      uuid not null references public.profiles(id) on delete cascade,
  channel_id   uuid not null references public.channels(id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (user_id, channel_id)
);
alter table public.read_states enable row level security;
create policy "read_states_own" on public.read_states for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create or replace function public.unread_counts()
returns table (channel_id uuid, server_id uuid, unread bigint)
language sql stable as $$
  select m.channel_id, c.server_id, count(*)::bigint
  from public.messages m
  join public.channels c on c.id = m.channel_id
  join public.server_members sm on sm.server_id = c.server_id and sm.user_id = auth.uid()
  left join public.read_states r on r.channel_id = m.channel_id and r.user_id = auth.uid()
  where m.user_id <> auth.uid()
    and m.created_at > coalesce(r.last_read_at, sm.joined_at)
  group by m.channel_id, c.server_id;
$$;

-- ---------- Reports ----------
create table public.reports (
  id               bigint generated always as identity primary key,
  reporter_id      uuid not null references public.profiles(id) on delete cascade,
  reported_user_id uuid references public.profiles(id) on delete set null,
  server_id        uuid not null references public.servers(id) on delete cascade,
  message_id       bigint references public.messages(id) on delete set null,
  reason           text not null check (char_length(reason) between 1 and 300),
  status           text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  created_at       timestamptz not null default now()
);
alter table public.reports enable row level security;
create policy "reports_insert" on public.reports for insert to authenticated
  with check (reporter_id = auth.uid() and public.is_member(server_id));
create policy "reports_select" on public.reports for select to authenticated
  using (reporter_id = auth.uid() or public.is_mod(server_id));
create policy "reports_update_mod" on public.reports for update to authenticated
  using (public.is_mod(server_id)) with check (public.is_mod(server_id));
revoke update on public.reports from authenticated;
grant update (status) on public.reports to authenticated;

-- ---------- Moderation RPCs ----------
create or replace function public.kick_member(sid uuid, target uuid)
returns void language plpgsql security definer set search_path = public as $$
declare my_role text; their_role text;
begin
  if (select kind from public.servers where id = sid) is distinct from 'server' then raise exception 'Not allowed'; end if;
  select role into my_role from public.server_members where server_id = sid and user_id = auth.uid();
  select role into their_role from public.server_members where server_id = sid and user_id = target;
  if coalesce(my_role, '') not in ('owner', 'admin') then raise exception 'Not allowed'; end if;
  if their_role is null then raise exception 'Not a member'; end if;
  if their_role = 'owner' or (their_role = 'admin' and my_role <> 'owner') then raise exception 'Not allowed'; end if;
  delete from public.server_members where server_id = sid and user_id = target;
end;
$$;

create or replace function public.ban_member(sid uuid, target uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.kick_member(sid, target);
  insert into public.server_bans (server_id, user_id) values (sid, target) on conflict do nothing;
end;
$$;

create or replace function public.set_role(sid uuid, target uuid, new_role text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner(sid) then raise exception 'Only the owner can change roles'; end if;
  if new_role not in ('admin', 'member') then raise exception 'Invalid role'; end if;
  update public.server_members set role = new_role
  where server_id = sid and user_id = target and role <> 'owner';
end;
$$;

-- join_server now refuses DMs and banned users
create or replace function public.join_server(code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  select id into sid from public.servers where invite_code = lower(trim(code)) and kind = 'server';
  if sid is null then raise exception 'Invalid invite code'; end if;
  if exists (select 1 from public.server_bans where server_id = sid and user_id = auth.uid()) then
    raise exception 'You are banned from this server';
  end if;
  insert into public.server_members (server_id, user_id) values (sid, auth.uid()) on conflict do nothing;
  return sid;
end;
$$;

-- ---------- Direct messages: a DM is a hidden 2-person server with one channel ----------
create or replace function public.open_dm(other uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare k text; sid uuid;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if other = auth.uid() then raise exception 'You cannot message yourself'; end if;
  if exists (
    select 1 from public.blocks
    where (blocker_id = auth.uid() and blocked_id = other) or (blocker_id = other and blocked_id = auth.uid())
  ) then raise exception 'You cannot message this user'; end if;

  k := least(auth.uid()::text, other::text) || ':' || greatest(auth.uid()::text, other::text);
  select id into sid from public.servers where dm_key = k;
  if sid is null then
    insert into public.servers (name, owner_id, kind, dm_key) values ('dm', auth.uid(), 'dm', k) returning id into sid;
    insert into public.server_members (server_id, user_id, role) values (sid, auth.uid(), 'member'), (sid, other, 'member');
    insert into public.channels (server_id, name) values (sid, 'chat');
  end if;
  return sid;
end;
$$;

-- ---------- Account deletion (servers you own are deleted with you) ----------
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public, auth as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  delete from auth.users where id = auth.uid();
end;
$$;

-- ---------- Function permissions ----------
revoke execute on function
  public.toggle_pin(bigint), public.kick_member(uuid, uuid), public.ban_member(uuid, uuid),
  public.set_role(uuid, uuid, text), public.open_dm(uuid), public.delete_my_account(),
  public.unread_counts()
from public, anon;
grant execute on function
  public.toggle_pin(bigint), public.kick_member(uuid, uuid), public.ban_member(uuid, uuid),
  public.set_role(uuid, uuid, text), public.open_dm(uuid), public.delete_my_account(),
  public.unread_counts()
to authenticated;

-- ---------- Storage: image uploads (8 MB, images only, own folder) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('attachments', 'attachments', true, 8388608, array['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do nothing;

create policy "attachments_upload_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "attachments_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------- Realtime ----------
alter publication supabase_realtime add table public.message_reactions;
alter table public.message_reactions replica identity full;
alter table public.server_members replica identity full;
