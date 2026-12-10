# Log reminder cron

A worker whose only job is to call `log-reminders` on the London schedule.
It holds `LOG_REMINDER_CRON_SECRET` and the Supabase publishable key. It does
not have the owner bot key or the sealed owner session.

HTTP requests return 404. Nothing on the public URL can start a run.

## Setup

Deploy this worker before removing the reminder cron from `gymperf-owner-api`.
Sends for a member and day are recorded once, so a short overlap does not
send a second email.

```bash
cd src/client/web/log-reminder-cron
npm install
npx wrangler secret put LOG_REMINDER_CRON_SECRET
npx wrangler secret put SUPABASE_PUBLISHABLE_KEY
npm run deploy
```

Then deploy the owner API so its cron list is only the 05:00 UTC name sync,
and delete `LOG_REMINDER_CRON_SECRET` from that worker:

```bash
cd src/client/web/owner-api
npx wrangler secret delete LOG_REMINDER_CRON_SECRET
npm run deploy
```
