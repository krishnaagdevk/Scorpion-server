# scorpion-server

Tiny pass server for Sidenote. One Cloudflare Worker, one D1 (SQLite) database, no dependencies.

The app is free for 20 minutes from a machine's first contact. After that the user buys a pass:
the user opens `/buy` (from the app or the website), pays with Razorpay, gets a short code and pastes it
into the app. The server checks it and ties it to that computer; the app gets a signed token it verifies
offline with the public key. No accounts; no name, email or phone is stored. A computer is known only by
a one-way hash of its machine id.

## Test locally

```powershell
npm install
npm run keys -- --dev     # writes .dev.vars; prints the admin password and the PUBLIC KEY
npm run db:local          # creates the local database (after schema changes: delete .wrangler/ first)
npm run dev               # http://localhost:8787
```

`keys --dev` does not overwrite an existing `.dev.vars`. If yours predates passes, add the line
`DEV_TEST_PAYMENTS=1` to it.

- Admin: http://localhost:8787/admin (any username, the printed password).
- Test payment: with `DEV_TEST_PAYMENTS=1`, **no** Razorpay keys and a localhost address,
  `/buy` offers a "Fake a successful payment" button.
  `wrangler dev` reports your route's hostname instead of localhost once routes are configured;
  comment them out to use the fake button.
- Real Razorpay test mode: put test keys in `.dev.vars` as `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`,
  `RAZORPAY_WEBHOOK_SECRET` (the fake button switches off). The webhook needs a public URL, so test it
  on a deployed Worker or through a tunnel.
- Automated tests (no wrangler needed): `npm test`

To test with the real app, see `Scorpion/docs/LICENSING.md`.

## Deploy / go live

```powershell
npx wrangler login
npx wrangler d1 create scorpion          # copy database_id into wrangler.toml
npm run db:remote                        # safe to repeat: admin price edits are kept
npm run keys                              # prints SIGNING_KEY and PUBLIC KEY
npx wrangler secret put SIGNING_KEY       # paste the SIGNING_KEY
npx wrangler secret put ADMIN_PASSWORD    # choose a long password
npx wrangler secret put RAZORPAY_KEY_ID
npx wrangler secret put RAZORPAY_KEY_SECRET
npx wrangler secret put RAZORPAY_WEBHOOK_SECRET
npm run deploy
```

In the Razorpay dashboard:

1. Complete account activation (live keys and the site URL must be approved).
2. Turn on **automatic payment capture** (otherwise payments stay "authorized" and are refunded).
3. Add a webhook: URL `https://<your-host>/api/razorpay/webhook`, a long random secret (the same value
   as `RAZORPAY_WEBHOOK_SECRET`), events `order.paid` and `payment.captured`.
4. Do all of this with **test** keys first: buy a pass, check the code works in the app, check the
   webhook shows 200, recover the code by payment id. Then repeat with live keys and one small real payment.

Never set `DEV_TEST_PAYMENTS` on the deployed Worker. Put the PUBLIC KEY and your worker URL into the
app build (see Sidenote docs). Never commit the signing key or any Razorpay secret.

## Routes

| Route | What |
| --- | --- |
| `GET /api/status?d=` | ban state, free mode, plans on sale |
| `POST /api/trial` | 20-minute trial code (same expiry every time; 403 once expired) |
| `POST /api/free` | code until midnight while free mode is on |
| `POST /api/v1/app/startup-check` | `{app_version, platform}` -> `active`, `update_available` or `blocked` with message and download link |
| `POST /api/redeem` | checks a pass code and ties it to the computer |
| `GET /buy`, `POST /buy` | pick a plan, create the order, pay |
| `POST /buy/verify` | checks the Checkout signature and shows the code |
| `POST /api/razorpay/webhook` | second confirmation path, signature over the raw body |
| `GET/POST /recover` | same code again for a paid payment id |
| `/admin` | plans, orders, revenue, bans, free mode, app versions (active / soft update / blocked) |

The price and days always come from the plan in the database and are copied onto the order, so price
changes affect new orders only. There are exactly two passes, 1 day (24 hours) and 1 week (7 days), both
running from payment; admin edits only their prices. The app locks when the pass ends, also mid-session, and warns from an hour before. A new pass is added after any paid time the device still has.

## Code layout

```
src/index.js      router only
src/routes/       api.js (status/trial/free), buy.js (payment, code, recovery, webhook), admin.js
src/db/           one file per table (bans, orders, plans, settings, trials)
src/lib/          config, encoding, http, razorpay, time, tokens
src/views/        layout.js, pages.js (public), admin.js, styles.js
```

## Settings (wrangler.toml `[vars]`)

| Var | Meaning |
| --- | --- |
| `TZ_OFFSET_MINUTES` | Minutes ahead of UTC for displayed times and the free-mode reset. 330 = India. |
| `ADMIN_HOST` | Optional hostname that serves `/admin` (and only that). See below. |

## Separate admin hostname (recommended for production)

1. Add two routes to the Worker: your public hostname and e.g. `admin.yourdomain.com`.
2. Set `ADMIN_HOST = "admin.yourdomain.com"` in `wrangler.toml`.
3. Cloudflare Zero Trust -> Access -> add an application for `admin.yourdomain.com` (free for small
   teams) and allow only your email. Now `/admin` needs an email-code/Google login before the password.

With `ADMIN_HOST` set, `/admin` returns 404 on the public hostname and on `*.workers.dev`, and the admin
hostname serves nothing but `/admin`, so Access cannot be bypassed.

## Admin page (`/admin`)

Usage (computers that tried it, share that bought, active in the last 24 hours and 7 days, passes running now,
paid codes not used yet). The active counts need the `seen` table: run `npm run db:remote` before deploying. Website download links, revenue and order counts, plans (name, price in whole rupees, days, on sale, add new), recent paid
orders, find an order's code by payment, order or device id, **free mode** (everyone unlocked without
paying, for promos or outages), ban or unban a device. Basic-auth protected; POSTs must be same-origin.

## Abuse limits

`/api/trial` and order creation are limited per IP through Cloudflare's rate limiting binding
(`TRIAL_LIMIT`, `ORDER_LIMIT` in `wrangler.toml`, 10 per minute each; counts are per Cloudflare location,
so this only slows abuse). Orders are also limited per device. If a binding is missing, that limit is
skipped, so tests and `wrangler dev` need nothing. A banned device cannot start an order; a payment that
was already verified is still recorded, but its code is withheld while the ban lasts.

## What this does not stop

Codes are tied to one computer and the trial to a hash of its machine id, so sharing a code or
reinstalling gains nothing. A virtual machine or an OS reinstall gets a new id and a new trial, and
someone who patches the desktop app can skip the lock; neither can be fully prevented client-side.
Refunds and chargebacks do not revoke a code by themselves: ban the device in `/admin`.

## Cost

Cloudflare's free tier covers a small user base (check its current limits). Razorpay charges a fee per
payment, which matters on a 3 rupee pass (check their current pricing).
