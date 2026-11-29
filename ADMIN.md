# Nebula Admin Panel

Open `https://yourdomain.com/admin` while logged in with an admin account. Everyone else gets a plain 404.

## One-time setup (5 minutes)
1. Run `supabase/schema_v5.sql`, then `supabase/schema_v6.sql` in Supabase, SQL editor (v6 adds login history, API keys, force logout).
2. Make sure `SUPABASE_SECRET_KEY` is set in Vercel (server variable, Sensitive). Nothing else new is needed.
3. Sign up in Nebula with your own account, then run in the SQL editor (your email):
   ```sql
   insert into public.platform_admins (user_id)
   select id from auth.users where email = 'you@yourcompany.com'
   on conflict do nothing;
   ```
4. Open `/admin`. To add a co-admin later, run the same statement with their email. There is deliberately no button for this: nobody can be promoted from the browser.

## What you control
| Tab | What it does |
|---|---|
| Overview | Users, new signups, servers, messages, open reports, bans, Plus members, revenue |
| Users | Search by username, email or id. **View** opens the full record: email, phone, joined date, last login, login method, login history (time, IP, device), servers, payments, reports, recent public messages. Ban / unban, force logout on all devices, give or remove Plus, delete account |
| Servers | All servers, owner, member count. Open one to see channels and members; delete a server (type its name) |
| Messages | Search message text across public servers; delete any message |
| Logins | Latest 100 logins across the platform: time, user, email, IP, device |
| API keys | Create / revoke admin API keys for scripts and cron jobs (key shown once, only a hash is stored) |
| Reports | Open reports with the reported message. Resolve, dismiss, delete message, ban user |
| Offers | Diwali / Holi / any popup. ON/OFF switch, optional start and end date, edit text and button. Users see it once and can close it |
| Backup & Export | 1-click full backup (.json.gz). Excel export of users, payments, reports or messages with date/status/Plus/banned filters |
| Audit log | Every admin action, who did it, when |

## Admin API
Same endpoints the panel uses. Send `Authorization: Bearer nbk_...` (create the key in the API keys tab):
```bash
curl -H "Authorization: Bearer nbk_YOUR_KEY" "https://yourdomain.com/api/admin?view=stats"
curl -X POST -H "Authorization: Bearer nbk_YOUR_KEY" https://yourdomain.com/api/admin/backup -o backup.json.gz
```
Views: `stats, users, user&id=, servers, server&id=, messages, logins, reports, offers, audit`. Actions: `POST /api/admin` with `{"action": "..."}`. A key cannot create or list keys, and it stops working the moment you revoke it or remove its owner from `platform_admins`.

## Privacy choices (on purpose)
- Private DMs are not browsable. A DM message shows up only inside a report that one of the two people filed. Reading everyone's private chats would create legal and trust risk under DPDP and for your brand.
- IP and device are personal data. Mention them in `content/legal.json` (Privacy Policy) and decide how long you keep `login_events` (the DPDP guide you uploaded talks about log retention; confirm the period with your advisor).
- Force logout deletes the user's sessions; an already-issued access token can keep working for up to an hour.
- If `schema_v6.sql` prints a notice that the login trigger could not be created, last-login time still works but the login history list stays empty.

## How it is secured
- Admin check runs on the server on every request (`lib/admin.ts`), against `platform_admins`. The browser is never trusted.
- Service-role key is used only in server code. No `NEXT_PUBLIC_` secrets. Admin tables have RLS on with zero policies, so even a logged-in user's browser cannot read them.
- POST requests need a same-origin `Origin` header (CSRF), are rate limited, and return generic errors (details only in server logs).
- You cannot ban, delete or demote yourself or another admin from the panel.
- Backups and exports are written to the audit log. Pages are `no-store`, `noindex`, blocked in `robots.txt`.
- Offer button links must be `https://` or a single-slash path; text is rendered as plain text, never HTML.
- CSV cells starting with `= + - @` are escaped so a malicious username cannot run a formula in Excel.

## Limits you should know
- The backup is a data export of your tables, not a full Postgres dump, and it does not include uploaded images. Use it as an extra copy. For real disaster recovery turn on Supabase's own backups (Pro plan) or run `pg_dump`.
- Vercel limits function time (Hobby 10s by default, up to 60s set in code, Pro more). If backup or export times out once you have lots of messages, move it to a scheduled `pg_dump`.
- Rate limiting is in-memory per server instance (best effort). Fine for admin traffic.
- Strongly recommended: switch on 2FA for your Google/email login and for Supabase and Vercel accounts. Whoever controls the admin login controls all user data.
