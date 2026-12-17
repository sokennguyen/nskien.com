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

Open https://secretshit.nskien.com/ and sign in with a GitHub fine-grained token that has read/write access to `sokennguyen/nskien.com` (Contents: Read and write). The token is entered in the browser only and is not stored in this repo or served by the Worker.
