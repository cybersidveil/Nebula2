-- =====================================================================
-- Nebula v4 migration: membership (Nebula Plus), payments, privacy settings,
-- consent record, data export, server limits.
-- Run AFTER schema.sql, schema_v2.sql and schema_v3.sql, once, in the SQL Editor.
-- =====================================================================

-- ---------- Profile columns ----------
alter table public.profiles
  add column if not exists plus_until timestamptz,
  add column if not exists banner text
    check (banner is null or banner in ('aurora', 'sunset', 'ocean', 'forest', 'grape', 'mono')),
  add column if not exists dm_policy text not null default 'everyone'
    check (dm_policy in ('everyone', 'following', 'nobody')),
  add column if not exists show_online boolean not null default true,
  add column if not exists terms_version text,
  add column if not exists terms_accepted_at timestamptz;

-- Clients may change these. plus_until is NOT here: only the server can grant Plus.
grant update (banner, dm_policy, show_online, terms_version, terms_accepted_at) on public.profiles to authenticated;

create or replace function public.is_plus(uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select plus_until > now() from public.profiles where id = uid), false);
$$;

-- A banner can only be set by an active Plus member (removing it is always allowed)
create or replace function public.profiles_banner_guard()
returns trigger language plpgsql as $$
begin
  if new.banner is distinct from old.banner and new.banner is not null
     and not (old.plus_until is not null and old.plus_until > now()) then
    raise exception 'Profile banners are a Nebula Plus feature';
  end if;
  return new;
end;
$$;
drop trigger if exists profiles_banner_guard_trg on public.profiles;
create trigger profiles_banner_guard_trg before update on public.profiles
  for each row execute function public.profiles_banner_guard();

-- New accounts record when and which terms were accepted (sent by the signup form)
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare base text; candidate text; n int := 0; agreed boolean;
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

  agreed := new.raw_user_meta_data->>'age_confirmed' = 'true';

  insert into public.profiles (id, username, avatar_color, age_confirmed_at, terms_version, terms_accepted_at)
  values (
    new.id, candidate,
    (array['#7c8cff','#ff7ca8','#7cf0c8','#ffc66b','#b07cff','#6bd5ff'])[1 + floor(random() * 6)::int],
    case when agreed then now() end,
    case when agreed then new.raw_user_meta_data->>'terms_version' end,
    case when agreed then now() end
  );
  return new;
end;
$$;

-- ---------- Payments (written only by the server with the service role key) ----------
create table if not exists public.payments (
  id                  bigint generated always as identity primary key,
  user_id             uuid references public.profiles(id) on delete set null,
  plan                text not null,
  days                int  not null check (days > 0),
  amount_paise        int  not null check (amount_paise > 0),
  currency            text not null default 'INR',
  razorpay_order_id   text not null unique,
  razorpay_payment_id text unique,
  status              text not null default 'created' check (status in ('created', 'paid', 'failed', 'refunded')),
  created_at          timestamptz not null default now(),
  paid_at             timestamptz
);
create index if not exists payments_user_idx on public.payments (user_id, created_at desc);

alter table public.payments enable row level security;
-- Members can read their own payment history. No client can write.
create policy "payments_select_own" on public.payments for select to authenticated
  using (user_id = auth.uid());
revoke insert, update, delete on public.payments from authenticated, anon;

-- Marks an order paid and extends Plus. Safe to call twice (verify + webhook race).
create or replace function public.settle_payment(p_order text, p_payment text)
returns boolean language plpgsql security definer set search_path = public as $$
declare pay public.payments;
begin
  select * into pay from public.payments where razorpay_order_id = p_order for update;
  if pay.id is null then raise exception 'Unknown order'; end if;
  if pay.status = 'paid' or pay.status = 'refunded' then return false; end if;

  update public.payments set status = 'paid', razorpay_payment_id = p_payment, paid_at = now() where id = pay.id;
  if pay.user_id is not null then
    update public.profiles
    set plus_until = greatest(coalesce(plus_until, now()), now()) + make_interval(days => pay.days)
    where id = pay.user_id;
  end if;
  return true;
end;
$$;

create or replace function public.fail_payment(p_order text)
returns void language sql security definer set search_path = public as $$
  update public.payments set status = 'failed' where razorpay_order_id = p_order and status = 'created';
$$;

-- Refund processed: mark it and take the purchased days back off the membership
create or replace function public.refund_payment(p_payment text)
returns boolean language plpgsql security definer set search_path = public as $$
declare pay public.payments;
begin
  select * into pay from public.payments where razorpay_payment_id = p_payment for update;
  if pay.id is null or pay.status = 'refunded' then return false; end if;
  update public.payments set status = 'refunded' where id = pay.id;
  if pay.user_id is not null then
    update public.profiles
    set plus_until = case
      when plus_until - make_interval(days => pay.days) > now() then plus_until - make_interval(days => pay.days)
      else null end
    where id = pay.user_id;
  end if;
  return true;
end;
$$;

revoke execute on function public.settle_payment(text, text), public.fail_payment(text), public.refund_payment(text)
  from public, anon, authenticated;
grant execute on function public.settle_payment(text, text), public.fail_payment(text), public.refund_payment(text)
  to service_role;

-- ---------- Server limits: 3 for free, 15 with Plus ----------
create or replace function public.create_server(server_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare sid uuid; owned int; cap int;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if char_length(trim(server_name)) = 0 then raise exception 'Server name required'; end if;

  select count(*) into owned from public.servers where owner_id = auth.uid() and kind = 'server';
  cap := case when public.is_plus(auth.uid()) then 15 else 3 end;
  if owned >= cap then
    raise exception 'You own % servers, which is the limit%.', owned,
      case when cap = 3 then '. Nebula Plus raises it to 15' else '' end;
  end if;

  insert into public.servers (name, owner_id) values (trim(server_name), auth.uid()) returning id into sid;
  insert into public.server_members (server_id, user_id, role) values (sid, auth.uid(), 'owner');
  insert into public.channels (server_id, name) values (sid, 'general'), (sid, 'random');
  return sid;
end;
$$;

-- ---------- Direct messages respect the other person's setting ----------
create or replace function public.open_dm(other uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare k text; sid uuid; pol text;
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
    select dm_policy into pol from public.profiles where id = other;
    if pol = 'nobody' then raise exception 'This person is not accepting new messages'; end if;
    if pol = 'following' and not exists (
      select 1 from public.follows where follower_id = other and following_id = auth.uid()
    ) then raise exception 'This person only accepts messages from people they follow'; end if;

    insert into public.servers (name, owner_id, kind, dm_key) values ('dm', auth.uid(), 'dm', k) returning id into sid;
    insert into public.server_members (server_id, user_id, role) values (sid, auth.uid(), 'member'), (sid, other, 'member');
    insert into public.channels (server_id, name) values (sid, 'chat');
  end if;
  return sid;
end;
$$;

-- ---------- Download my data (right to access) ----------
create or replace function public.export_my_data()
returns jsonb language plpgsql security definer set search_path = public, auth as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Not authenticated'; end if;
  return jsonb_build_object(
    'exported_at', now(),
    'account', (select jsonb_build_object('id', u.id, 'email', u.email, 'created_at', u.created_at) from auth.users u where u.id = uid),
    'profile', (select to_jsonb(p) from public.profiles p where p.id = uid),
    'servers_you_are_in', coalesce((
      select jsonb_agg(jsonb_build_object('server_id', s.id, 'name', s.name, 'kind', s.kind, 'role', m.role, 'joined_at', m.joined_at))
      from public.server_members m join public.servers s on s.id = m.server_id where m.user_id = uid), '[]'::jsonb),
    'messages_you_sent', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'channel_id', x.channel_id, 'content', x.content,
        'attachment_url', x.attachment_url, 'created_at', x.created_at, 'edited_at', x.edited_at) order by x.created_at)
      from public.messages x where x.user_id = uid), '[]'::jsonb),
    'reactions', coalesce((select jsonb_agg(to_jsonb(r)) from public.message_reactions r where r.user_id = uid), '[]'::jsonb),
    'following', coalesce((select jsonb_agg(jsonb_build_object('user_id', f.following_id, 'since', f.created_at)) from public.follows f where f.follower_id = uid), '[]'::jsonb),
    'followers', coalesce((select jsonb_agg(jsonb_build_object('user_id', f.follower_id, 'since', f.created_at)) from public.follows f where f.following_id = uid), '[]'::jsonb),
    'blocked_users', coalesce((select jsonb_agg(jsonb_build_object('user_id', b.blocked_id, 'since', b.created_at)) from public.blocks b where b.blocker_id = uid), '[]'::jsonb),
    'reports_you_filed', coalesce((select jsonb_agg(jsonb_build_object('reason', r.reason, 'status', r.status, 'created_at', r.created_at)) from public.reports r where r.reporter_id = uid), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('plan', p.plan, 'amount_paise', p.amount_paise, 'status', p.status,
      'razorpay_order_id', p.razorpay_order_id, 'razorpay_payment_id', p.razorpay_payment_id, 'created_at', p.created_at))
      from public.payments p where p.user_id = uid), '[]'::jsonb)
  );
end;
$$;
revoke execute on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;
