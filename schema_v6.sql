-- =====================================================================
-- Nebula v6 migration: login history, admin API keys, session revoke.
-- Run AFTER schema_v5.sql, once, in Supabase -> SQL Editor.
-- All tables below are server-only (RLS on, no policies, no client grants).
-- =====================================================================

-- ---------- Login history (time, IP, device) ----------
create table if not exists public.login_events (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  ip         text,
  user_agent text,
  created_at timestamptz not null default now()
);
create index if not exists login_events_user_idx on public.login_events (user_id, created_at desc);
create index if not exists login_events_time_idx on public.login_events (created_at desc);
alter table public.login_events enable row level security;
revoke all on public.login_events from anon, authenticated;

-- Copies every new login session into login_events. Never blocks a login if it fails.
create or replace function public.log_login()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    insert into public.login_events (user_id, ip, user_agent)
    values (new.user_id, host(new.ip), left(new.user_agent, 300));
  exception when others then
    null;
  end;
  return new;
end;
$$;

do $$
begin
  drop trigger if exists on_auth_session_created on auth.sessions;
  create trigger on_auth_session_created after insert on auth.sessions
    for each row execute function public.log_login();
exception when others then
  raise notice 'Could not create the login trigger (%). Last-login time still works; see ADMIN.md.', sqlerrm;
end $$;

-- ---------- Admin API keys (only a SHA-256 hash is stored, never the key) ----------
create table if not exists public.admin_api_keys (
  id           bigint generated always as identity primary key,
  name         text not null check (char_length(name) between 1 and 60),
  prefix       text not null,
  key_hash     text not null unique,
  created_by   uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);
alter table public.admin_api_keys enable row level security;
revoke all on public.admin_api_keys from anon, authenticated;

-- ---------- Force logout: delete all sessions of a user (server only) ----------
create or replace function public.admin_revoke_sessions(uid uuid)
returns void language sql security definer set search_path = public, auth as $$
  delete from auth.sessions where user_id = uid;
$$;
revoke execute on function public.admin_revoke_sessions(uuid) from public, anon, authenticated;
grant execute on function public.admin_revoke_sessions(uuid) to service_role;
