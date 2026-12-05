# Deploy Color Cosmetics to Render

Repository: `SeanWalborn/ColorCosmetic`, branch `main`, checkout `/workspace/ColorCosmetic` in Codex. Render reads `render.yaml` from the repository root. The Blueprint provisions the Static Site and Web Service. Create PostgreSQL, roles, and credentials separately.

The deployable application includes the public site, browser demo, and authenticated company administration and projects. Product items, formulas, sample approvals, and image uploads currently run in the demo. Demo images live in browser IndexedDB. The API has no production image upload or delivery route, so no file persistence or object-storage settings apply to this release. Keep customer files out of the demo.

## 1. Provision PostgreSQL and migrate

In the Render Dashboard, create a PostgreSQL 17 database in the API's region. Copy the owner connection information into your deployment shell or secret manager. Run these commands from a checkout of the release revision with Node.js 22. Run migrations from a machine that can reach the database. An external connection needs verified TLS and an access rule permitting the migration machine.

```bash
cd /workspace/ColorCosmetic/backend
npm ci --include=dev
npm run build
read -r -s -p 'Migration database URL: ' MIGRATION_DATABASE_URL
printf '\n'
export MIGRATION_DATABASE_URL
npm run migrate
psql "$MIGRATION_DATABASE_URL" -v ON_ERROR_STOP=1 -c 'SELECT name, applied_at FROM schema_migrations ORDER BY name'
unset MIGRATION_DATABASE_URL
```

The expected migration names are `001_initial.sql`, `002_tenant_policies.sql`, and `003_accounts.sql`. The migration runner takes a transaction-scoped lock, records checksums, and skips files that have already been applied. Run it before each release that adds migrations. Leave the demo SQL seed out of production.

Using the migration role in an interactive `psql` session, create a separate login and grant the current API permissions. The `\password` command prompts for the password. Use a generated password and store it in the API service's Render settings.

```sql
CREATE ROLE color_api LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
\password color_api
GRANT CONNECT ON DATABASE color_cosmetics TO color_api;
GRANT USAGE ON SCHEMA public TO color_api;
GRANT SELECT, INSERT, UPDATE ON companies, users, company_memberships, company_invitations TO color_api;
GRANT SELECT, INSERT, DELETE ON account_sessions, password_resets TO color_api;
GRANT SELECT, INSERT, UPDATE ON projects TO color_api;
```

Replace `color_cosmetics` with the database name you selected. Use the new login in the Web Service's internal `DATABASE_URL`. Keep the owner URL out of the running service. Tenant RLS assumes the API role does not own the tables and cannot bypass RLS.

## 2. Create the Render services

Import the Blueprint from GitHub in the Dashboard, or create the services manually using the settings below. Select a Web Service plan that can reach your SMTP provider. Render Free Web Services restrict outbound SMTP on standard mail ports. Verify reachability with the plan and provider before enabling invitations or password resets.

| Setting | Static Site | Web Service |
| --- | --- | --- |
| Branch | `main` | `main` |
| Root Directory | Leave blank, repository root | `backend` |
| Build Command | `npm ci --include=dev && npm run build -- --base=/` | `npm ci --include=dev && npm run build` |
| Publish Directory | `dist` | Managed by the service |
| Start Command | Static hosting | `npm start` |
| Health Check Path | — | `/api/health` |
| Rewrite | `/*` → `/index.html` | — |

The app uses hash routes. A direct company URL looks like `https://app.example.com/#/company/<company-id>`. Keep the static site build separate from the GitHub Pages build, which uses the `/ColorCosmetic/` base.

In the Dashboard, attach HTTPS domains on the same registrable domain, such as `app.example.com` and `api.example.com`. Add the DNS records and wait for both certificates. The session cookie uses `SameSite=Lax`. Use the same-site custom domains for account flows and rebuild the frontend after changing its API URL.

## 3. Set environment variables

| Variable | Where | Value or purpose |
| --- | --- | --- |
| `NODE_VERSION` | Static Site and Web Service | `22` |
| `VITE_API_BASE_URL` | Static Site | Public API origin, e.g. `https://api.example.com`, without `/api`. Required for company accounts and visible in the built frontend. |
| `NODE_ENV` | Web Service | `production` |
| `PORT` | Web Service | Render supplies this. Express binds to `0.0.0.0`. |
| `DATABASE_URL` | Web Service | Internal PostgreSQL URL for the restricted API role. Secret. |
| `FRONTEND_ORIGINS` | Web Service | Exact allowed HTTPS frontend origins, comma-separated and without trailing slashes. For example, `https://app.example.com`. |
| `ACCOUNT_FRONTEND_URL` | Web Service | Full frontend URL, e.g. `https://app.example.com/`. Required to enable company accounts and generate email links. Its origin must appear in `FRONTEND_ORIGINS`. |
| `SMTP_URL` | Web Service | Provider's `smtp://` URL with STARTTLS or `smtps://` URL with implicit TLS. Required with `MAIL_FROM` for invitations and resets. URL-encode credentials and save as a secret. |
| `MAIL_FROM` | Web Service | Sender address authorized by the SMTP provider. |
| `TRUST_PROXY_HOPS` | Web Service | Set to the verified number of trusted hops. Use `1` only if requests arrive through exactly one trusted reverse proxy. Default is `0`. Confirm rate limiting uses the actual client IP on the deployed service. |
| `MIGRATION_DATABASE_URL` | Migration shell only | PostgreSQL owner/migration connection. Secret. |

Keep test variables, database credentials, and SMTP credentials out of the static build environment.

## 4. Verify the live release

1. Deploy both services. Check that the API health endpoint returns HTTP 200 and `{"ok":true,"database":"connected"}`. Review migration history separately. The health endpoint only checks database connectivity.
2. Open the homepage, enter the demo, and refresh a hash route. Confirm its data is isolated from account traffic.
3. Use disposable test companies to sign up and sign in. Confirm the browser receives a `Secure`, `HttpOnly`, host-only cookie and the frontend sends it to the API. Verify an unexpected origin is rejected.
4. Create projects in two companies. Confirm that an unauthenticated request and each company's attempt to open the other's project are rejected.
5. Send a test invitation and password-reset email through the provider. Follow the links on the custom frontend domain and confirm successful delivery and expiry behavior.
6. Verify PostgreSQL backup and restore procedures. Keep GitHub Pages available until the Render release passes these checks.

Public customer rollout still requires signup email ownership verification. The current rate limiter is process-local. A multi-instance rollout needs shared rate-limit state. Production product workflows and protected file storage require their own implementation and tenant testing.
