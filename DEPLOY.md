# Deploying Nebula to Vercel

Follow the steps in order. Total time for a test launch: about 45 minutes. Going live with payments also needs Razorpay KYC approval, which takes a few days and is outside our control.

## 0. Before you start

- A GitHub account, a Vercel account, the Supabase project you already have, and a Razorpay account (for Plus).
- Edit `content/site.json` and confirm every value: company name, address, email, grievance officer name, prices. The legal pages are generated from it.
- Run the six SQL files in the Supabase SQL editor, in this order: `schema.sql`, `schema_v2.sql`, `schema_v3.sql`, `schema_v4.sql`, `schema_v5.sql`, `schema_v6.sql`. Then follow `ADMIN.md` to make yourself the first admin.
- Enable Realtime for the tables listed at the top of `schema.sql` if the script did not do it for you (Database, Replication).

## 1. Push to GitHub

```bash
cd nebula
git init
git add .
git commit -m "Nebula"
git branch -M main
git remote add origin https://github.com/<you>/nebula.git
git push -u origin main
```

Make sure `.env.local` is NOT committed. `.gitignore` already excludes it.

## 2. Import into Vercel

1. vercel.com, Add New, Project, pick the repo.
2. Framework is detected as Next.js. Leave build settings alone.
3. Add these Environment Variables (Production, Preview and Development):

| Name | Value | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | your project URL | public |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | publishable key | public |
| `SUPABASE_SECRET_KEY` | secret key | server only. Never prefix with NEXT_PUBLIC |
| `NEXT_PUBLIC_SITE_URL` | `https://yourdomain.com` | used by sitemap and links |
| `RAZORPAY_KEY_ID` | `rzp_test_...` first | server only |
| `RAZORPAY_KEY_SECRET` | test secret | server only |
| `RAZORPAY_WEBHOOK_SECRET` | any long random string | you set the same value in Razorpay |

(See `.env.example` for the exact names the code reads.)

4. Deploy. You get `https://nebula-xxxx.vercel.app`.

## 3. Tell Supabase about your URL (login breaks without this)

Supabase dashboard, Authentication, URL Configuration:

- Site URL: your production URL.
- Redirect URLs: add `https://yourdomain.com/**` and `https://*-<your-vercel-team>.vercel.app/**` (for preview deploys) and `http://localhost:3000/**`.

Authentication, Providers:

- Email: decide whether to require email confirmation. Keep it on for production.
- Google: create an OAuth client in Google Cloud Console. Authorised redirect URI is `https://<project-ref>.supabase.co/auth/v1/callback`. Paste client ID and secret into Supabase.

Authentication, SMTP: Supabase's built-in mail sender is heavily rate limited. Before real users arrive, add your own SMTP (Resend, Brevo, Zoho, etc.) or signup and password-reset emails will fail.

## 4. Custom domain

Vercel, Project, Settings, Domains, add the domain and set the DNS records it shows. HTTPS is automatic. After this, update `NEXT_PUBLIC_SITE_URL` and the Supabase URLs from step 3, then redeploy.

## 5. Razorpay (payments)

1. Complete KYC in the Razorpay dashboard. Razorpay reviews your website, so these pages must be live and linked in the footer: Contact, Pricing (landing page), Terms, Privacy, Cancellation and Refund, Delivery. They already exist in this project.
2. Test mode first: use `rzp_test_` keys, buy a plan with Razorpay's test card or UPI, and confirm Plus turns on and a row appears in the `payments` table.
3. Webhook: Razorpay dashboard, Settings, Webhooks, Add. URL `https://yourdomain.com/api/razorpay/webhook`, secret equal to `RAZORPAY_WEBHOOK_SECRET`, events `payment.captured`, `payment.failed`, `refund.processed`.
4. After approval, switch the three Razorpay variables to live values and redeploy.
5. Refunds: issue them from the Razorpay dashboard. The webhook then removes the matching Plus time automatically.

## 6. Vercel plan: important

Vercel's Hobby plan is for personal, non-commercial use. A product that takes payments is commercial. Use Hobby only while testing, and move to Pro before you start charging. Check Vercel's current Terms and pricing yourself; they change.

## 7. Go-live checklist

- [ ] `content/site.json` details are correct and the address and email are real and monitored
- [ ] A lawyer has read `content/legal.json`. The text is a careful starting draft, not legal advice
- [ ] SQL files run in order, Realtime enabled
- [ ] Storage buckets `attachments` and `avatars` exist (created by the SQL)
- [ ] Supabase Site URL and Redirect URLs set, SMTP configured
- [ ] Google login tested
- [ ] Razorpay live keys, webhook active, one real small payment tested and refunded
- [ ] GST: if your turnover needs registration, talk to a CA before charging. Prices are shown as tax inclusive
- [ ] `SUPABASE_SECRET_KEY` is set only in Vercel server variables
- [ ] Sign up with a fresh account, create a server, send a message, upload a file, change the profile photo, buy Plus, delete the account

## 8. Costs to expect

- Vercel: free for testing, Pro is a monthly per-seat fee once you charge.
- Supabase: the free tier works to start. Storage and bandwidth grow with uploads, so watch usage and upgrade when needed.
- Razorpay: no setup fee, a percentage of each payment.
- Domain: yearly fee, roughly a few hundred rupees.

## 9. Troubleshooting

- Login redirects to a wrong or blank page: Supabase URL Configuration (step 3).
- "Invalid API key" on payments: test and live keys mixed up between Key ID and Secret.
- Plus not activating after paying: check the Razorpay webhook delivery log and the Vercel function logs for `/api/razorpay/verify`.
- No signup emails: SMTP not configured, or you hit the built-in rate limit.
- Realtime not updating: table not added to the `supabase_realtime` publication.
