-- =====================================================================
-- Nebula v5 migration: admin panel (platform admins, platform bans,
-- offer popup, audit log).
-- Run AFTER schema.sql .. schema_v4.sql, once, in Supabase -> SQL Editor.
--
-- SECURITY MODEL: the four admin tables below have Row Level Security ON and
-- NO policies, and all client grants are revoked. Only the server (service
-- role key, used inside /api/admin and /admin) can read or write them.
-- =====================================================================

-- ---------- Who is a platform admin ----------
create table if not exists public.platform_admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- ---------- Platform-wide bans (reason stays private to admins) ----------
create table if not exists public.platform_bans (
  user_id   uuid primary key references auth.users(id) on delete cascade,
  reason    text check (reason is null or char_length(reason) <= 300),
  banned_by uuid references auth.users(id) on delete set null,
  banned_at timestamptz not null default now()
);

-- ---------- Audit log of every admin action (never stores secrets) ----------
create table if not exists public.admin_audit_log (
  id         bigint generated always as identity primary key,
  admin_id   uuid references auth.users(id) on delete set null,
  action     text not null check (char_length(action) <= 60),
  target     text check (target is null or char_length(target) <= 200),
  meta       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists admin_audit_created_idx on public.admin_audit_log (created_at desc);

alter table public.platform_admins enable row level security;
alter table public.platform_bans   enable row level security;
alter table public.admin_audit_log enable row level security;
revoke all on public.platform_admins, public.platform_bans, public.admin_audit_log from anon, authenticated;

-- ---------- Offer popup (Diwali / Holi / anything) ----------
create table if not exists public.site_offers (
  id         bigint generated always as identity primary key,
  slug       text not null unique check (slug ~ '^[a-z0-9-]{2,40}$'),
  title      text not null check (char_length(title) between 1 and 80),
  body       text not null check (char_length(body) between 1 and 300),
  cta_label  text check (cta_label is null or char_length(cta_label) <= 30),
  cta_url    text check (cta_url is null or cta_url ~ '^(https://|/)'),
  theme      text not null default 'default' check (theme in ('default', 'diwali', 'holi', 'sale')),
  enabled    boolean not null default false,
  starts_at  timestamptz,
  ends_at    timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.site_offers enable row level security;

-- Signed-in users may READ only offers that are ON right now. Nobody can write from the client.
drop policy if exists "offers_read_active" on public.site_offers;
create policy "offers_read_active" on public.site_offers for select to authenticated
  using (enabled and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now()));
revoke insert, update, delete on public.site_offers from anon, authenticated;
revoke all on public.site_offers from anon;

-- Starter offers, switched OFF. Turn them on from the admin panel.
insert into public.site_offers (slug, title, body, cta_label, cta_url, theme, enabled) values
  ('diwali', 'Happy Diwali from Nebula', 'Festival offer: get Nebula Plus at a special price for a limited time.', 'See Plus', '/channels', 'diwali', false),
  ('holi',   'Happy Holi from Nebula',   'Colour your profile this Holi with special Nebula Plus pricing.',       'See Plus', '/channels', 'holi',   false)
on conflict (slug) do nothing;

-- ---------- Enforce platform bans instantly (auth ban stops new logins; this stops live sessions) ----------
create or replace function public.messages_ban_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.platform_bans where user_id = new.user_id) then
    raise exception 'Your account has been suspended';
  end if;
  return new;
end;
$$;
drop trigger if exists messages_ban_guard_trg on public.messages;
create trigger messages_ban_guard_trg before insert on public.messages
  for each row execute function public.messages_ban_guard();

-- ---------- Make yourself the first admin ----------
-- 1) Sign up / log in to Nebula once with your own account.
-- 2) Replace the email below with yours and run this single statement:
--
--   insert into public.platform_admins (user_id)
--   select id from auth.users where email = 'you@yourcompany.com'
--   on conflict do nothing;
