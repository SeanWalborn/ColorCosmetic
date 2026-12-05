# Deploy Color Cosmetics to Render

Repository: `SeanWalborn/ColorCosmetic`, branch `main`, checkout `/workspace/ColorCosmetic` in Codex. Render reads `render.yaml` from the repository root. The Blueprint provisions the Static Site and Web Service. Create PostgreSQL, roles, and credentials separately.

The deployable application includes the public site, browser demo, and authenticated company administration and projects. Company product management and PowerPoint imports are described in [the product workspace guide](PRODUCT_WORKSPACE.md), including private object storage and local verification. Demo data remains separate in browser storage.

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

The expected migration names are `001_initial.sql`, `002_tenant_policies.sql`, `003_accounts.sql`, `004_product_workspace.sql`, `005_pptx_import.sql`, `006_workspace_history.sql`, `007_references_documents_reports.sql`, and `008_formula_context.sql`. See the [staging and rollout checklist](STAGING_ROLLOUT.md) before deploying the product workspace or importer. The migration runner takes a transaction-scoped lock, records checksums, and skips files that have already been applied. Run it before each release that adds migrations. Leave the demo SQL seed out of production.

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

### Workspace release

Before deploying the workspace update, complete the [staging and rollout checklist](STAGING_ROLLOUT.md), including any pending migrations through `008_formula_context.sql` and the additional grants. Keep the current restricted `DATABASE_URL`. Migration 006 adds history, item details, and run and image associations. It does not reconstruct past changes. Migration 007 adds product references, manufacturing documents, and report archive support. Migration 008 adds optional company-scoped supplier and factory links on formula versions. The existing formula table grants cover these columns. No new environment variables are required. Photos and documents use the existing private object storage settings.

## 2. Update the existing Render Web Service

Open **color-cosmetics-api → Settings → Build & Deploy** in the Render Dashboard. Keep the current service and its hostname. Select the release branch containing the consolidated build after reviewing the changes. The database and the current Static Site stay in place. The Blueprint retains both entries. For the existing deployment, update the Web Service in place.

| Setting | Web Service value |
| --- | --- |
| Root Directory | Clear `backend`. Leave this field blank for the repository root. |
| Build Command | `npm ci --include=dev && npm run build:render` |
| Start Command | `npm --prefix backend start` |
| Health Check Path | `/api/health` |
| Public URL | `https://color-cosmetics-api.onrender.com` |

The build compiles the Vite frontend in `render` mode with base `/` and then builds the API. Express serves `dist/` and all `/api` routes on the same origin. Hash URLs such as `https://color-cosmetics-api.onrender.com/#/company/<company-id>` remain supported. There is no custom domain or DNS step.

The current Static Site at `https://color-cosmetic-web.onrender.com` remains available for the public site and demo. Its cross-site login limitation remains during the transition. Keep its build settings and environment variables in place.

## 3. Set Web Service environment variables

| Variable | Value or purpose |
| --- | --- |
| `NODE_VERSION` | `22` |
| `NODE_ENV` | `production` |
| `PORT` | Render supplies this. Express binds to `0.0.0.0`. |
| `DATABASE_URL` | Preserve the existing internal PostgreSQL URL for the restricted `color_api` role. Secret. |
| `FRONTEND_ORIGINS` | `https://color-cosmetics-api.onrender.com`, without a trailing slash. Keep the existing Static Site origin as an additional comma-separated entry only if needed for rollback or legacy requests. |
| `ACCOUNT_FRONTEND_URL` | `https://color-cosmetics-api.onrender.com/`. Invitation and password-reset links use this URL. |
| `SMTP_URL`, `MAIL_FROM` | Preserve the existing mail-provider configuration. Required for invitations and password resets. |
| `TRUST_PROXY_HOPS` | Preserve the verified reverse-proxy configuration. |
| `VITE_API_BASE_URL` | Omit from the Web Service. The consolidated build makes relative requests to `/api`. The old Static Site retains its own setting. |
| `MIGRATION_DATABASE_URL` | Migration shell only, when applying schema changes. The consolidation adds no migrations. |

## 4. Verify and cut over

1. Deploy the Web Service and check that `/api/health` returns HTTP 200 with `{"ok":true,"database":"connected"}`. Open the homepage and demo on the same hostname. Refresh a hash route and confirm it renders.
2. With an authorized existing test account, verify login, a same-origin `/api/account/me` response of 200, refresh, and logout. Confirm the response cookie is `Secure`, `HttpOnly`, `SameSite=Lax`, and host-only. Run any signup or cross-company checks that create or modify records in a disposable environment.
3. After verification, give users the consolidated URL. Existing users may need to sign in again. Keep the Static Site and GitHub Pages available as backups.
4. For rollback, restore the previous Web Service release and its prior root directory (`backend`), build command (`npm ci --include=dev && npm run build`), start command (`npm start`), and frontend-origin settings. No database rollback is needed for this change.

Public customer rollout still requires signup email ownership verification. The current rate limiter is process-local. A multi-instance rollout needs shared rate-limit state. Verify product management, imports, and the private storage settings in staging before enabling these workflows for real company data.
