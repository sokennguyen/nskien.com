# nskien.com contact Worker

Cloudflare Worker for the Sivers-style contact flow at https://nskien.com/contact/.

## Flow

- `GET /contact` and `GET /contact/*` pass through to the origin, so Netlify serves the Eleventy-built page from `src/contact.njk`.
- `POST /contact` validates the form:
  - `name` — required
  - `email` — required, valid address
  - `url` — hidden honeypot; must stay empty
  - `lastname` — human check; must be `Nguyen` (trimmed, case-insensitive)
- Invalid submissions return the form (status 400) with a short error and **send no email**.
- Valid submissions make the Worker send an email through Gmail SMTP (`smtp.gmail.com:465`, implicit TLS, AUTH LOGIN):
  - `From: Kien Nguyen <nsongkien@gmail.com>`
  - `To: <visitor email>`
  - `Reply-To: nsongkien@gmail.com`
  - `Subject: nskien.com`
  - Body invites the visitor to reply with what's on their mind, so the reply lands in Kien's Gmail inbox.
- Then the Worker renders the personalised confirmation page (`reply to my email`, `Thanks {name}.`, ...). Name and email are HTML-escaped.
- Sending is throttled in memory per IP (5 / 10 min) and per email (2 / 10 min). In-memory throttling is best-effort per Worker isolate.
- If `GMAIL_APP_PASSWORD` is missing, or Gmail rejects/fails, POST returns a 503 temporary error page without sending anything. Errors are logged without secrets.

## Files

- `wrangler.jsonc` — Worker `nskien-contact`, route `nskien.com/contact*` on zone `nskien.com`
- `src/index.js` — Cloudflare entry; passes `connect` from `cloudflare:sockets` into the app
- `src/app.js` — routing, validation, throttle, response handling
- `src/smtp.js` — small Gmail SMTP client
- `src/templates.js` — form, confirmation, and error HTML using the site's `/css/index.css` + `/css/contact.css`
- `test/` — `node --test` suite with an in-memory SMTP mock

## Secrets

`GMAIL_USER` = `nsongkien@gmail.com` is set as a Worker secret. `GMAIL_APP_PASSWORD` must be a fresh Google app password (Google Account → Security → 2-Step Verification → App passwords) for `nsongkien@gmail.com`; never commit it.

```sh
cd contact-worker
npx wrangler secret put GMAIL_APP_PASSWORD
npx wrangler secret list
```

Until `GMAIL_APP_PASSWORD` is set, valid POSTs return the temporary error page (503) and no email is sent.

## Deploy

Requires wrangler authenticated to Kien's Cloudflare account (the same account as `cms-worker`).

```sh
cd contact-worker
npx wrangler deploy
```

## Test

```sh
cd contact-worker
npm test
```

Optional environment overrides are for local development and tests only; production uses Gmail defaults:

- `CONTACT_ORIGIN` — origin used for GET pass-through (e.g. `https://nskien.com` while running `wrangler dev`)
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_TLS=off` — point at a local mock SMTP server
- `SMTP_TIMEOUT_MS` — overall SMTP deadline (default 15000)
