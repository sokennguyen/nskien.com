# nskien.com CMS Worker

Hosts the Sveltia CMS at https://secretshit.nskien.com/ (root URL, no `/admin` path).

- `src/index.html` — Sveltia CMS shell, loaded at `/`
- `src/config.yml` — CMS config, served at `/config.yml` and linked via `<link rel="cms-config-url">`
- `src/index.js` — Worker: serves the two files above, adds `X-Robots-Tag: noindex, nofollow`, redirects `/admin` → `/`, 404s everything else

## Deploy

Requires wrangler authenticated to the Cloudflare account that owns `nskien.com`.

```sh
npx wrangler deploy
```

`wrangler.jsonc` binds the Worker to the custom domain `secretshit.nskien.com`; Cloudflare manages the DNS record and TLS certificate.

## Login

Open https://secretshit.nskien.com/ and sign in with the admin username and password created in the Sveltia CMS Additions setup wizard. The CMS uses the GitHub backend with `auth_type: additions` and `base_url` pointing at the Additions Worker (`../cms-additions-worker/`), which holds the GitHub App connection and hands the browser a short-lived token for `sokennguyen/nskien.com`. No GitHub token is pasted into the CMS anymore.

`publish_mode: simple` is set in `src/config.yml`, so every Save commits straight to `main` and Netlify deploys it. Posts and Songs have a Draft toggle; `draft: true` entries are excluded from the built site by `.eleventy.js`.
