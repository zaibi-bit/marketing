# MailPilot Gmail Setup — 300 emails/day, safe pace

This version sends through **Gmail SMTP** and tracks replies through **Gmail IMAP**.
No Resend account, no sending domain, and no inbound provider are needed.

**Configured pace (safe option):** daily target **300 emails**, spread over a
**12-hour window (08:00–20:00 Asia/Karachi)**, with an automatic gap of about
**140 seconds** between emails. 300 × 140s ≈ 11 hours 40 minutes.

> Only email people who explicitly opted in. Sending bulk mail to purchased,
> scraped, or guessed lists can get the Gmail account restricted or banned,
> and may break anti-spam law where recipients live.

## 1. Prepare a dedicated Gmail account

Use a **separate Gmail account only for MailPilot** — not your main business
Gmail. If sending ever gets the account flagged, your main mail stays safe.

1. Sign in to the dedicated Gmail account.
2. Turn on **2-Step Verification**: Google Account → Security → 2-Step Verification.
3. Create an **App Password**: Google Account → Security → App passwords → name it `MailPilot`.
4. Copy the 16-character password. You will paste it into `.env` only —
   never send it to anyone in chat, email, or screenshots.
5. In Gmail Settings → See all settings → Forwarding and POP/IMAP, make sure
   **IMAP is enabled** (needed for reply tracking).

Note: a free Gmail account can send to about 500 recipients per day. The
300/day target stays under that, but Google can still throttle or flag an
account that suddenly sends bulk mail. Warm up gradually (step 6).

## 2. Configure environment variables

```bash
cp .env.example .env        # Windows PowerShell: Copy-Item .env.example .env
```

Fill in:

- `DATABASE_URL` — your PostgreSQL connection string (e.g. Neon).
- `AUTH_SECRET`, `CRON_SECRET`, `INBOUND_WEBHOOK_SECRET` — three different
  long random values:
  `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
- `GMAIL_USER` — the dedicated Gmail address.
- `GMAIL_APP_PASSWORD` — the 16-character App Password from step 1.
- `GMAIL_FROM_NAME` — sender name recipients see, e.g. your business name.
- `APP_URL` — public HTTPS URL after deployment (`http://localhost:3000` locally).
  Unsubscribe links use this, so it must be correct before real sending.

Pace defaults are already set: `DAILY_EMAIL_TARGET=300`,
`SEND_GAP_SECONDS=140`, window 08:00–20:00 `Asia/Karachi`.
To send around the clock instead, delete the two `SEND_WINDOW_*` lines.

## 3. Install and create the database

```bash
npm install
npx prisma generate
npx prisma db push
npm run dev
```

Open http://localhost:3000 and create your MailPilot account. Use an email
address you can access — reply alerts and campaign-finished alerts go there.

If you already had users from the old version, their daily cap is still 200.
Update existing rows once in your database:

```sql
UPDATE "User" SET "dailyLimit" = 300;
```

## 4. Background jobs (queue + reply sync)

Two protected endpoints must be called on a schedule with the header
`Authorization: Bearer YOUR_CRON_SECRET`:

| Endpoint | Schedule | What it does |
|---|---|---|
| `/api/worker` | every 1 minute | Sends the next queued email if the 140s gap and daily target allow it |
| `/api/gmail/sync-replies` | every 5 minutes | Reads Gmail INBOX, matches replies to campaigns, creates notifications |

**Vercel Hobby warning:** Vercel's free Hobby plan only allows cron jobs
once per day, and a more frequent `vercel.json` schedule makes the whole
deployment fail. That is why `vercel.json` in this package has no crons.
Use a free external scheduler instead (e.g. cron-job.org): create two jobs
that call the two URLs above with the `Authorization: Bearer ...` header,
worker every 1 minute and reply sync every 5 minutes. The gap is enforced
in code, so calling more often never sends faster than one email per
140 seconds.

Worker responses tell you what happened, e.g.
`{"ok":true,"sent":1,...}`, `{"waiting":"queue-gap","nextSendInSeconds":83}`,
`{"waiting":"outside-send-window"}`, or `{"waiting":"daily-target-reached"}`.

## 5. How reply tracking works

Every campaign email gets `Reply-To: yourname+reply-CAMPAIGNID@gmail.com`.
When a recipient replies, it lands in the Gmail INBOX. The sync job matches
the plus-alias (or the In-Reply-To header), then:

- saves the reply in the **Replies** page,
- marks that recipient as **REPLIED**,
- creates an **in-app notification** (bell icon; clicking it marks alerts read),
- sends an **email alert** to your MailPilot account email.

Sync is deduped by Message-ID, so running it twice never duplicates a reply.
Replies from people who were not campaign recipients are ignored.

## 6. Warm-up plan (do not skip)

A new Gmail account that jumps straight to 300/day looks like spam to Google.
Ramp up over about two weeks, only to opted-in contacts, and watch replies,
bounces, and spam complaints:

- Days 1–3: 20/day (`DAILY_EMAIL_TARGET=20`)
- Days 4–6: 50/day
- Days 7–9: 100/day
- Days 10–12: 200/day
- Day 13+: 300/day

First test: add only your own email as a contact, queue a campaign, and
confirm the email arrives, the unsubscribe link works, and your reply
appears in the Replies page within 5 minutes.

## 7. Troubleshooting

| Problem | Check |
|---|---|
| Worker returns 503 "Gmail is not configured" | `GMAIL_USER` / `GMAIL_APP_PASSWORD` missing in the deployment environment; restart/redeploy after changing env vars |
| Gmail login/auth error in worker | App Password wrong or revoked; 2-Step Verification must stay ON; regenerate the App Password |
| Campaign stays queued | Scheduler calling `/api/worker` every minute with the CRON_SECRET header? Inside the 08:00–20:00 window? Daily target already reached? Read the worker JSON response |
| Emails send slower than expected | That is the 140s gap working. 300 emails take ~11h40m by design |
| Reply not in Replies page | IMAP enabled? Sync job running every 5 minutes? Reply sent to the plus-address (normal Reply button keeps it)? Check sync JSON: `matched` / `ignored` counts |
| No alert email | Account email correct? Check spam folder; alerts come from the same Gmail account |
| Google warns about unusual activity | Stop sending, lower `DAILY_EMAIL_TARGET`, check list quality and consent, resume slowly |

## 8. What changed from the Resend version

- Sending: Gmail SMTP (nodemailer) instead of Resend. No delivery/open/click
  webhooks exist with Gmail, so recipient status goes PENDING → SENT →
  REPLIED (or FAILED after 3 attempts with backoff).
- Reply tracking: Gmail IMAP sync instead of an inbound provider webhook.
  The old `/api/webhooks/inbound` endpoint still exists if you ever add one.
- Pace: 1 email per worker run, 140s automatic gap, 12-hour window,
  300/day target (was 40 per run, 200/day).
- Fixed: production build failure (duplicate icon import), ESLint config,
  unsubscribed contacts being resurrected by re-import, duplicate reply
  notifications, notification bell never marking alerts read.
