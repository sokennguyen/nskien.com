# nskien.com CMS Additions Worker

Cloudflare Worker deployment of [Sveltia CMS Additions](https://github.com/sveltia/sveltia-cms-additions) for the nskien.com CMS at <https://secretshit.nskien.com>. It gives the CMS username + password sign-in instead of a GitHub token, plus entry locks, comments and shared credentials. The CMS config points at this Worker with `auth_type: additions` and `base_url` (see `cms-worker/src/config.yml`).

The whole app comes from the `@sveltia/cms-additions` npm package; this folder only holds the wrapper from the upstream `templates/cloudflare` folder.

## Deploying

```sh
pnpm install
pnpm exec wrangler secret put ADMIN_SECRET   # paste the ADMIN_SECRET value when prompted
pnpm run deploy
```

`ADMIN_SECRET` (at least 32 characters, generated with `openssl rand -base64 32`) is stored outside this repository in Kien's secure notes, never in git. It unlocks the first-run setup wizard in the CMS and encrypts the service's stored secrets (such as the GitHub App private key).

See the [setup guide](https://github.com/sveltia/sveltia-cms-additions/blob/main/docs/setup.md) for the wizard, connecting the GitHub App, and the security checklist.

## Updating

Change the `@sveltia/cms-additions` version in `package.json` to the new release and run `pnpm install && pnpm run deploy`. The service migrates its own database after an update.
