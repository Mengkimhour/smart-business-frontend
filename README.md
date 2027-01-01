# Smart Business System: web page

React page for the POS, orders, refunds, inventory, purchases, expenses and reports, in English and Khmer.
It needs the API from the project `smart-business-backend-api`.

## Requirements

- Node.js 22 or newer (tested with 24)
- The running API, see its README

## Start on your computer

```bash
cp .env.example .env
npm ci
npm run dev        # http://localhost:5173
```

| Value in `.env` | Meaning |
| --- | --- |
| `VITE_API_URL` | Address of the API, with `/api/v1`. Leave it empty when the same domain serves the page and `/api/v1`. |
| `VITE_USE_MOCK` | Only `true` starts the demo mode: sample data in the browser, no server, and a clear "Demo" banner. Everything else uses the real API. |

The values are read when the page is **built**. Build again after a change. Never put a secret in them: every visitor can read the page.

The API must allow the address of the page: set `FRONTEND_URL` in the `.env` of the API.

## Checks

```bash
npm run lint
npm test           # rules, currency, exports, sign-in and POS, without a server
npm run build
```

### Browser tests

They click through the real page with the real API and a real PostgreSQL. They create many records, so use a separate database, **never** your own data.

1. In the API project, create the database and start a second API on port 8010:

   ```bash
   docker compose exec postgres sh -c 'createdb -U "$POSTGRES_USER" sbs_e2e'
   docker compose run --rm -p 8010:8010 \
     -e DB_DATABASE=sbs_e2e -e APP_URL=http://127.0.0.1:8010 -e FRONTEND_URL=http://127.0.0.1:4173 \
     -e MAIL_MAILER=log -e API_REQUESTS_PER_MINUTE=3000 -e API_REQUESTS_PER_MINUTE_PER_ADDRESS=20000 -e SIGN_IN_REQUESTS_PER_MINUTE=300 -e PHP_CLI_SERVER_WORKERS=8 \
     laravel.test sh -c "php artisan storage:link --force; php artisan migrate --seed --force; php artisan queue:work database --queue=emails,default --sleep=1 & php artisan serve --host=0.0.0.0 --port=8010 --no-reload"
   ```

2. Here, once: `npx playwright install chromium`
3. Run the tests. The password is the one of the demo users:

   ```bash
   E2E_API_URL=http://127.0.0.1:8010/api/v1 E2E_PASSWORD='…' npm run test:e2e
   ```

Optional: `E2E_CHROMIUM` (path of an installed Chromium), `E2E_MAIL_LOG` (`storage/logs/mail.log` of the API, for the password reset test), `E2E_OTHER_EMAIL` (owner of a second business with the same password, made with `php artisan sbs:create-owner`). Tests without their value are skipped.

GitHub runs all of this on every push (`.github/workflows/tests.yml`). If the API repository is private, add a token that may read it as the secret `BACKEND_REPO_TOKEN`.

## Deployment

```bash
VITE_API_URL=https://api.example.com/api/v1 npm run build
```

The production setup of the API project builds this page into its nginx image and serves it together with the API, with HTTPS and security headers. Follow `docs/DEPLOYMENT.md` there.

With another web server: copy everything in `dist/`. Send `index.html` with `Cache-Control: no-cache`, so that everybody gets the new version. The names of the files in `dist/assets` change with their content, so they may be cached for a year. The addresses look like `/#/orders`, so the server needs no special rules. Update the page and the API together. To go back, copy the old `dist/`.

`SINGLE_FILE=1 npm run build` puts the page into `index.html` and the small file `theme.js`, for example for a demo without a server. Do not use it in production: it does not work with the security headers.

## Where things are

| Folder | Content |
| --- | --- |
| `src/pages` | One file for each page |
| `src/components` | Shared parts. Most tables and forms use `data-display/ResourcePage.jsx`. |
| `src/services` | Requests to the API. `mockApi.js` is only the demo mode. |
| `src/services` | Contains `saleTotals.js`, which must give the same result as `FinancialService` in the API. |
| `src/i18n` | Texts. Every key must be in `en.js` and `km.js`; a test checks this. |
| `tests/unit`, `e2e` | Tests |
