# MailPilot — Full-stack email marketing platform (Gmail edition)

> **Gmail edition:** sending through Gmail SMTP, reply tracking through Gmail IMAP, safe pace of 300 emails/day over a 12-hour window with ~140-second gaps. Start with [SETUP-GMAIL.md](SETUP-GMAIL.md). The Resend instructions below are kept for reference only and are not needed for the Gmail setup.

MailPilot is a Next.js App Router SaaS starter with PostgreSQL persistence, account authentication, contact management, CSV import, campaign drafting/queueing, a protected batch sender, unsubscribe handling, delivery webhooks, an inbound-reply inbox, and both in-app and email notifications.

> **Important:** The source code is provided, but a real deployment needs a PostgreSQL database, a Resend account, verified sending domain, inbound email routing, secrets, and a reachable HTTPS URL. Provider quotas are independent of the app's default 200-message daily cap. Do not send unsolicited mail, purchased lists, or scraped addresses. Import only contacts who explicitly opted in, include accurate sender identification, and honor unsubscribe requests and applicable laws.

## Requirements

- Node.js 20.9+ (Node 22 LTS recommended)
- npm
- PostgreSQL 14+ (Neon is a convenient hosted option)
- Resend account and a domain you control

## 1. Install and configure

```bash
npm install
cp .env.example .env
```

On Windows PowerShell, use `Copy-Item .env.example .env` instead of `cp`.

Generate strong secrets:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Use a different generated value for `AUTH_SECRET`, `CRON_SECRET`, and `INBOUND_WEBHOOK_SECRET`. Never commit `.env` or publish these values.

Fill `DATABASE_URL`, `RESEND_API_KEY`, `EMAIL_FROM`, and `APP_URL`. `EMAIL_FROM` must use a verified sender domain. For local development, `APP_URL` can be `http://localhost:3000`; for production, use your real HTTPS URL.

## 2. Set up PostgreSQL

Create an empty PostgreSQL database and put its connection string in `DATABASE_URL`. For Neon, use the pooled connection string for runtime and a direct connection string if your migration workflow requires it.

```bash
npx prisma generate
npx prisma db push
```

`db push` creates/updates the schema for this starter. For a production team workflow, replace it with checked-in Prisma migrations before making schema changes in production.

## 3. Run locally

```bash
npm run dev
```

Open <http://localhost:3000>, choose **Create account**, and register. Use your own account email because MailPilot sends campaign completion and reply alerts to that address.

Useful scripts:

```bash
npm run dev        # development server
npm run build      # Prisma client generation + Next.js production build
npm run start      # serve production build
npm run lint       # ESLint
npm run typecheck  # TypeScript check
npm run db:push    # apply Prisma schema to configured database
```

## 4. Configure Resend sending

1. Add a domain you control in Resend.
2. Publish the DNS records Resend provides (typically SPF/DKIM; follow the current Resend dashboard instructions).
3. Wait for domain verification.
4. Set `RESEND_API_KEY` and `EMAIL_FROM` in `.env` or your deployment's environment settings.
5. Add a contact only after you have permission/consent to email them.
6. Create a campaign and queue it.

The worker sends up to 40 messages per invocation and enforces a per-account daily application cap (default 200 UTC-day messages). Your provider may impose lower limits, especially on new or unverified accounts. The app does not override those provider limits or guarantee inbox placement.

## 5. Configure the background worker

The worker endpoint is `/api/worker`. It accepts `GET` or `POST` only when the request contains:

`Authorization: Bearer YOUR_CRON_SECRET`

Call it every five minutes from a scheduler that can send this header (for example, a secured external cron service). Configure `CRON_SECRET` in the same deployment environment. Each run inspects up to 40 queued recipients. Recipient claiming and atomic daily quota reservation reduce duplicate sends and concurrent quota overrun. A provider timeout after accepting a message can still create an ambiguous delivery; inspect provider events before manually retrying failed campaigns.

Do not expose the cron secret in browser code or public client-side environment variables.

## 6. Configure delivery events

In Resend, create a webhook pointing to:

`https://YOUR_DOMAIN/api/webhooks/resend`

Subscribe to the delivery events supported by your account, including delivered, opened, clicked, and bounced. Copy the webhook signing secret into `RESEND_WEBHOOK_SECRET`. The route validates Svix signatures. A bounce suppresses the affected contact from future sends.

## 7. Configure reply receiving and notifications

1. Choose a subdomain you control, e.g. `replies.yourdomain.com`.
2. Set `REPLY_DOMAIN=replies.yourdomain.com`.
3. Configure your inbound email provider to receive mail for that subdomain (MX records / inbound route depend on the provider).
4. Configure the provider's inbound webhook to POST parsed messages to `https://YOUR_DOMAIN/api/webhooks/inbound`.
5. Send the header `Authorization: Bearer YOUR_INBOUND_WEBHOOK_SECRET` and set `INBOUND_WEBHOOK_SECRET` to the same value in MailPilot.
6. The expected JSON includes `to`, `from`, `subject`, and `text` (optional `html`). The `to` address should preserve the `reply+CAMPAIGN_ID@...` alias.

When a reply is matched to a campaign, MailPilot saves it in **Replies**, creates an in-app notification, and sends an alert email to the account owner. The actual reply inbox and email alert cannot work until an inbound provider is configured and the webhook can reach your deployed app. Never expose inbound message bodies to another account.

## 8. Use the application

- **Overview:** today's sent count, subscriber count, recent campaigns, and recent alerts.
- **Contacts:** add one contact or import a CSV with `name,email` headers. Confirm the imported list explicitly opted in. CSV parsing supports quoted commas and newlines.
- **Campaigns:** view campaign status and send counts.
- **Create campaign:** write a campaign name, subject, and HTML body. Personalization token: `{{name}}`. Save as draft or queue it.
- **Replies:** read inbound messages associated with your campaigns.
- **Settings:** view account and daily sending cap.

The app appends an unsubscribe link and `List-Unsubscribe` headers to each campaign message. An unsubscribe suppresses the contact immediately.

## 9. Deploy

A typical deployment is Vercel (Next.js) + Neon (PostgreSQL) + Resend. Import the Git repository into Vercel, add every `.env` variable in Project Settings → Environment Variables, deploy, and run `npx prisma db push` against the production database as a controlled deployment step. Configure your external scheduler and provider webhooks with the production URL. Do not assume a free hosting tier includes frequent cron execution or high-volume email delivery; verify the current quotas for each provider.

## Security and production hardening still recommended

Before offering this as a public multi-tenant SaaS, add rate limiting for authentication and write endpoints, email verification/password reset, CSRF/origin protections, audit logs, consent evidence and source tracking, abuse reporting, complaint-event suppression, robust retry/backoff and dead-letter handling, idempotent webhook event storage, campaign pause/resume, and formal Prisma migrations. Review local privacy and marketing-email laws for every recipient region. The default 200/day cap is an application setting, not a provider guarantee or legal permission to email someone.

## Main routes

- `/` — dashboard
- `/login`, `/register` — authentication
- `/contacts` — contacts and CSV import
- `/campaigns`, `/new-campaign` — campaign management
- `/replies` — inbound reply inbox
- `/settings` — account settings
- `/api/worker` — protected batch sender
- `/api/webhooks/resend` — signed delivery events
- `/api/webhooks/inbound` — authenticated inbound replies
- `/api/unsubscribe` — unsubscribe endpoint
