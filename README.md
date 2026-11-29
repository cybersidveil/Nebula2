# Nebula

Liquid glass, Discord-style realtime chat. Next.js 15 + Supabase.

Servers, text channels, invite codes, realtime messages, online presence and
Row Level Security on every table.

## Setup

1. Install dependencies

   ```bash
   npm install
   ```

2. Create the database. Open the Supabase dashboard, go to **SQL Editor** and
   run these four files in order, each pasted whole, then **Run**:
   `schema.sql`, `schema_v2.sql`, `schema_v3.sql`, then `schema_v4.sql` (all in `supabase/`).

3. For quick testing, go to **Authentication -> Providers -> Email** and turn
   off **Confirm email**. Turn it back on before launch.

4. Start the app

   ```bash
   npm run dev
   ```

   Open http://localhost:3000, sign up, create a server, copy the invite code
   and join from a second browser to see realtime chat and presence.

## Deploy

Full Vercel guide, env vars, Supabase auth URLs, Razorpay setup and the go-live
checklist are in **DEPLOY.md**.

## Pages

`/` landing and pricing, `/login`, `/channels` (the app), and the legal pages
`/terms`, `/privacy`, `/refund`, `/delivery`, `/guidelines`, `/contact`, `/about`.
Legal text lives in `content/legal.json`; your company details live in
`content/site.json`. Confirm both, and get a lawyer to review them, before launch.

## Membership

Nebula Plus is a prepaid pass paid through Razorpay (no auto-renewal). Price is
decided on the server from `content/site.json`; payments are verified by signature
and by webhook. Add your Razorpay keys as described in DEPLOY.md.
