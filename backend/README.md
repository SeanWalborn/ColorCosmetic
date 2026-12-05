# Color Cosmetics API

The existing React application and the Express API live in one repository. Node.js 22 or later is required. Render can build the frontend from the repository root and the API from `backend/`. GitHub Pages continues to use the root Vite build and the existing GitHub Actions workflow.

## Local development

From `backend/`:

```sh
npm ci
cp .env.example .env
npm run build
npm run test
npm run dev
```

Edit the local `.env` to configure PostgreSQL and accounts. The API binds to `0.0.0.0` and defaults to port 3001. `GET /api/health` checks PostgreSQL when configured. It returns 503 for a configured but unavailable database. Development can run in health-only mode with no database configured.

To use the account pages, set the root frontend's `VITE_API_BASE_URL` to `http://localhost:3001` and run `npm run dev` from the root. Use `localhost` for both services so the browser treats the session cookie as same-site. Set the API's `FRONTEND_ORIGINS` and `ACCOUNT_FRONTEND_URL` to the corresponding origin and application URL. A local SMTP capture service can receive password reset and invitation emails. The demo needs no API, database, or mail service.

## PostgreSQL migrations

Create a database and a migration/owner role. Set `MIGRATION_DATABASE_URL` in the backend's local `.env` or the migration shell, then run `npm run build` and `npm run migrate` from `backend/`. Migration execution takes a transaction-scoped advisory lock and records SQL checksums. Applied migrations are skipped. Applied files should be treated as immutable. Add subsequent migrations as new SQL files. The application startup command never migrates or seeds automatically.

For a disposable development database only, apply `seeds/demo.sql` with the migration role and `psql -v ON_ERROR_STOP=1`. This fixture inserts one company, one project, two items, and one shared Pantone reference. It creates no account credentials. The public demo uses its own browser fixture and never reads this seed.

Use a separate runtime login in `DATABASE_URL`. The runtime role should have `NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`, should own no tables, and should have no membership in the migration role. As the database owner, grant only the privileges needed by implemented routes. Replace `color_api` with your provisioned runtime role.

```sql
GRANT USAGE ON SCHEMA public TO color_api;
GRANT SELECT, INSERT, UPDATE ON companies, users, company_memberships, company_invitations TO color_api;
GRANT SELECT, INSERT, DELETE ON account_sessions, password_resets TO color_api;
GRANT SELECT, INSERT, UPDATE ON projects TO color_api;
```

Do not grant access to the other customer tables until their APIs enforce authorization. Keep the database URL for migrations out of the API service environment.

## Data relationships and authorization

- An account can belong to multiple companies through a membership that assigns its role. Removed memberships are deactivated to preserve audit references. Role changes and removals use a company lock to prevent concurrent loss of the final administrator.
- Projects belong to a company and have product items. Item numbers are unique per company. Items contain numbered selections which reference one library color and can use separate formulas, suppliers, factories, and names.
- A library color can be reused by multiple selections. Factory samples reference a master color and can be attached to a selection using that same color. Each sample has its own numbered revisions with a formula version, appearance, approval user, and timestamp.
- Images store an object key and can link to a color, selection, or sample revision. Reports snapshot a project. Production runs record manufacturing separately from color reuse. Foreign keys preserve published samples and report references and allow dependent items or versions to cascade only where the schema explicitly specifies it.
- Company-scoped foreign keys use both the company ID and resource ID. The API derives the user from the opaque session cookie and checks an active database membership before setting a transaction-local tenant context. Product tables have RLS policies that deny access without that context under a non-owner runtime role. Account and membership tables are accessed through the account service's explicit authorization checks. RLS does not authenticate clients and the migration owner can bypass it.
- Passwords use salted scrypt. Only SHA-256 token digests are stored for sessions, resets, and invitations. Browser sessions use an HTTP-only cookie with SameSite=Lax and Secure in production. Mutations require an exact allowed Origin. Invite links are single-use and email-bound. A reset invalidates existing sessions.
- Profile and administration routes are available for authenticated users. Projects support tenant-scoped listing, creation, and edits. The remaining product tables are schema foundations. The existing item, color, sample, report, and image workflows currently run in the browser demo.

## Tests

`npm test` runs HTTP foundation checks and PostgreSQL schema tests using PGlite. `npm run test:accounts` additionally uses a disposable migrated PostgreSQL instance and a local SMTP capture server. Set `TEST_DATABASE_URL` to its restricted runtime login. These tests write test accounts and projects. Never point them at production.

## Render setup

1. Provision Render PostgreSQL in the API service's region. Use the database owner connection for the explicit migration step. Configure verified TLS for external connections. Create a separate runtime login and apply the grants above.
2. Import the Blueprint from GitHub. Select service plans appropriate for your project. The Static Site publishes `dist` with Vite base `/` and a fallback to `index.html`. The existing hash routes support direct links and refreshes. The Web Service builds from `backend/`, uses Render's `PORT`, and probes `/api/health`.
3. For production cookie sessions, use HTTPS custom subdomains on the same registrable domain, for example `app.example.com` and `api.example.com`. Set `VITE_API_BASE_URL` to the public API origin, `FRONTEND_ORIGINS` to the exact frontend origin, and `ACCOUNT_FRONTEND_URL` to the complete frontend application URL. Configure the proxy hop count for the verified service topology. Never put private values in `VITE_*`.
4. Set the API's restricted PostgreSQL URL, SMTP URL, and sender in Render's secret settings. Verify the provider supports delivery from the service. Exercise registration, email, session cookies, private projects, and health through the actual Render URLs before changing GitHub Pages.
5. Production images and company/profile uploads require a private object store and authorized server endpoints. Provision a private bucket and configure short-lived authorized object access only after those endpoints are implemented. Demo images remain in IndexedDB.

The Blueprint describes the web services. PostgreSQL roles, migration credentials, service domains, and SMTP are configured manually. No Render deployment is performed by this repository.

### Release boundaries

The current account endpoints rate-limit per API process and registration does not verify ownership of the administrator's email address. Before opening a public production registration flow, add email verification and a shared abuse-control store if you run multiple instances. Verify real email delivery, HTTPS cookie behavior, reverse-proxy settings, and backup/restore procedures on the selected infrastructure.

Production product items, color reuse, sample approval, image authorization, and report exports still need authenticated API and frontend wiring and two-company end-to-end coverage. Company logos and user profile images depend on the protected object-storage integration. Keep the existing GitHub Pages deployment during this work.
