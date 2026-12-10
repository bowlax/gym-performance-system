# Owner API — bot/tool backend

Dedicated Cloudflare Worker. Steve never logs in. Incoming calls use a bot
API key. The Worker holds Lee's owner Supabase session (sealed in KV) and
proxies to the owner Edge Functions.

This is not the member web surface and does not use TeamUp.

## Routes

All `POST`. Header: `Authorization: Bearer <OWNER_BOT_KEY>`.

| Path | Upstream |
|---|---|
| `/api/owner/current-pbs` | `owner-current-pbs` |
| `/api/owner/pb-frequency` | `owner-pb-frequency` (JSON body passed through) |
| `/api/owner/members` | `owner-member-names` (`{"refresh":true}` or `?refresh=1` to sync names) |
| `/api/owner/session-activity` | PostgREST `owner_session_activity` (`member_id`, `from`, `to`) |
| `/api/owner/set-detail` | PostgREST `owner_set_detail` (`member_id`, `exercise_id`, `from`, `to`) |
| `/api/owner/exercise-catalogue` | PostgREST `owner_exercise_catalogue` (`name`, `category`) |

Raw-fact view routes accept an optional JSON object. Omitting filters is
gym-wide (same as unfiltered `current-pbs`); gym isolation is the owner
JWT on the view, not a required `member_id`. Unknown keys or malformed
UUIDs/dates return 400 and are not forwarded to PostgREST.

Missing key → 401. Wrong key → 403. Unprovisioned session → 503.

## `/api/owner/pb-frequency` response

Body is proxied unchanged from `owner-pb-frequency`. Request: `{ "period": "this_week" | "this_month" }` or `{ "from": "YYYY-MM-DD", "to": "YYYY-MM-DD" }`.

```
{
  "period": { "from": "YYYY-MM-DD", "to": "YYYY-MM-DD" },
  "members": [
    {
      "member_id": "uuid",
      "teamup_customer_id": "string | null",
      "count": 3,
      "exercises": ["Squat", "Bench"],
      "hits": [
        {
          "exercise_id": "uuid",
          "exercise_name": "Squat",
          "achieved_at": "YYYY-MM-DD",
          "measurement_type": "weightAndReps",
          "weight": 100,
          "reps": 5,
          "time_seconds": null,
          "distance": null
        }
      ]
    }
  ]
}
```

`hits` is additive. Members with no badges in the window are omitted.
`hits` is one row per historic PB badge in the window (same `badgeIds`
run as `count`), not a raw set list. `achieved_at` is a calendar date.

## One-time setup

1. Create KV: `npx wrangler kv namespace create OWNER_SESSION` and paste the
   id into `wrangler.jsonc`.
2. Secrets: `npx wrangler secret put OWNER_BOT_KEY`, `OWNER_SESSION_SECRET`
   (≥ 32 chars each), `SUPABASE_PUBLISHABLE_KEY`. Log-reminder cron is a
   separate worker (`src/client/web/log-reminder-cron`) and its secret is
   not set here.
3. Provision Auth users (real emails, no TeamUp):

```bash
OWNER_LEE_EMAIL=... OWNER_STEVE_EMAIL=... node scripts/provision-owner-auth.mjs
```

That writes `scripts/.owner-auth.json` (gitignored). Confirm the JWT has
top-level `app_role=owner` (Custom Access Token Hook must be on) and that
`owner_surface_grants` returns a row.

4. Seal Lee's session into KV (Worker always uses Lee's session as the
   service identity):

```bash
cd src/client/web/owner-api
# OWNER_SESSION_SECRET in .dev.vars must match the Worker secret
bun run seal-session
npx wrangler kv key put lee --binding OWNER_SESSION --remote --path .sealed-lee.txt
```

`seal-session` refreshes once locally so KV holds a live access token.
Do not run the refresh-proof script between sealing and the first live
Worker call — it rotates the refresh token.

5. Deploy Edge Functions (`owner-current-pbs`, `owner-pb-frequency`,
   `owner-member-names`) and this Worker (`npm run deploy`).
6. TeamUp names: Steve generates an M2M token (see
   `docs/teamup-m2m-token-checklist.md`). Probe first:

```bash
TEAMUP_M2M_TOKEN=... node scripts/probe-teamup-customers.mjs
```

Then `npx supabase secrets set TEAMUP_M2M_TOKEN=...` (plus existing
`TEAMUP_OAUTH_PROVIDER_ID`). Daily cron on this Worker refreshes names at
05:00 UTC. Log reminders are not this cron. See
`src/client/web/log-reminder-cron/README.md`.

## Live refresh proof

```bash
node scripts/prove-owner-session-refresh.mjs
```

Same GoTrue `refresh_token` grant as iOS. Does not print tokens. Re-seal
KV afterwards because the proof rotates the stored refresh token.

## Tests

```bash
bun test src
```
