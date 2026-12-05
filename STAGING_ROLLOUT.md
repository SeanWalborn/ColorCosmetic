# Color Cosmetics staging and rollout checklist

This runbook covers the company product workspace and administrator-only PowerPoint review. Use a new staging service, database, and bucket. Keep the existing Web Service, Static Site, and production database in place. Production migration, deployment, and committing real imports require separate approval.

## 1. Create an isolated staging database and service

1. In the Render Dashboard, select **New → Postgres**. Name it `color-cosmetics-staging-db`, set the database name to `color_cosmetics_staging`, select PostgreSQL **17**, and select the region for the new staging Web Service. Use a plan appropriate for confidential test data and the expected storage. Start with an empty database.
2. On the database's **Connect** menu, identify its **Internal Database URL** and database owner. Under **Networking**, restrict external access. A Render Shell in the same workspace and region can use the internal URL. If using an external migration client, add only its authorized source IP temporarily and use the External Database URL with verified TLS.
3. In **New → Web Service**, connect `SeanWalborn/ColorCosmetic`, select branch `work` or the exact approved staging commit, and name the service `color-cosmetics-staging`. Select the same region as staging PostgreSQL. Turn off automatic deploys while configuring and reviewing. Update this new service through the Dashboard, independently of the production Blueprint.
4. Leave **Root Directory** blank. Set **Build Command** to `npm ci --include=dev && npm run build:render`, **Start Command** to `npm --prefix backend start`, and **Health Check Path** to `/api/health`. Use the staging service's actual HTTPS URL for all origin values below.
5. Use private staging access before uploading confidential material. Limit staging to authorized staff and test identities, and keep the real deck out of public demos, logs, Git, and public issue attachments. If you cannot restrict staging access as required by your organization, use the synthetic fixture only.

## 2. Apply migrations and grant runtime permissions

Use Node.js 22 and a checkout at the exact release revision on a host that can reach **staging** PostgreSQL, such as a Render Shell or one-off job on the private network. For first-time setup before the application Web Service is available, use a temporary private Render runner or an authorized external client with the temporary IP rule above. Supply the database owner URL through the hidden shell prompt or a short-lived secret in the migration runner. Keep it out of the application's persistent environment.

From the repository root:

```bash
(
  set -euo pipefail
  set +x
  cd backend
  npm ci --include=dev
  npm run build
  read -rs -p 'Staging migration database URL: ' MIGRATION_DATABASE_URL
  printf '\n'
  export MIGRATION_DATABASE_URL
  trap 'unset MIGRATION_DATABASE_URL' EXIT

  node --input-type=module <<'NODE'
  import { Pool } from 'pg';
  const pool = new Pool({ connectionString: process.env.MIGRATION_DATABASE_URL });
  try {
    const { rows: [target] } = await pool.query('SELECT current_database() AS database, current_user AS role');
    console.log(target);
    if (target.database !== 'color_cosmetics_staging') throw new Error('Unexpected staging database name.');
  } finally { await pool.end(); }
NODE

  npm run migrate
  npm run migrate
)
```

Confirm the host from Render as well as the database name. On a fresh staging DB the first run applies `001` through `008`. On a database already at `003`, only `004_product_workspace.sql`, `005_pptx_import.sql`, `006_workspace_history.sql`, `007_references_documents_reports.sql`, and `008_formula_context.sql` should apply. The second run should apply zero migrations. The runner takes an advisory lock, checks recorded file checksums, and commits the changes in one transaction. Do not edit applied files or seed staging with a production export.

Use an owner `psql` session to verify migration history and create the role. The interactive `\password` command avoids putting the password in SQL history. Use a generated password. Skip `CREATE ROLE` if the restricted role already exists **on this database instance**, and verify its attributes instead.

```sql
SELECT current_database(), current_user;
SELECT name, applied_at FROM schema_migrations ORDER BY name;

CREATE ROLE color_api LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
\password color_api

GRANT CONNECT ON DATABASE color_cosmetics_staging TO color_api;
GRANT USAGE ON SCHEMA public TO color_api;
GRANT SELECT, INSERT, UPDATE ON companies, users, company_memberships, company_invitations, projects TO color_api;
GRANT SELECT, INSERT, DELETE ON account_sessions, password_resets TO color_api;
GRANT SELECT, INSERT, UPDATE ON product_items, item_components, library_colors, item_color_selections,
  suppliers, factories, formulas, factory_samples, sample_revisions, image_metadata,
  import_jobs, import_candidates, production_runs, product_references, manufacturing_documents TO color_api;
GRANT SELECT, INSERT ON import_slides, import_media, workspace_history, reports TO color_api;
GRANT DELETE ON projects, product_items, library_colors, image_metadata TO color_api;

SELECT rolname, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls
FROM pg_roles WHERE rolname = 'color_api';
```

Verify the four role flags are false. Confirm the role owns no application tables and has no membership in an owner or privileged role. No application grants are needed for `schema_migrations`, and these tables use UUID defaults. Preserve RLS on all company catalog and import tables. For a later production rollout, keep the existing production runtime role and apply the new grants after the approved migrations. Substitute the real database name for `color_cosmetics_staging` when granting database access.

## 3. Configure private storage and staging environment variables

**Recommended provider: Amazon S3.** The app already uses the AWS S3 SDK. Create separate general-purpose buckets for staging and production. Use the closest AWS region permitted by the company's data policy.

1. In **AWS Console → S3 → Create bucket**, choose a globally unique staging bucket name and region. Keep **Bucket owner enforced**, all four **Block Public Access** settings enabled, and default encryption set to **SSE-S3**. Enable versioning and record the bucket name and region. Leave public ACLs and public website hosting disabled.
2. In **IAM → Users**, create a staging-only service identity with no console access. Attach this policy, substituting the real staging bucket name. The application uses server-side signed S3 requests. Browser bucket CORS settings are unnecessary.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
      "Resource": "arn:aws:s3:::YOUR-STAGING-BUCKET/companies/*"
    }
  ]
}
```

3. Under the IAM user's **Security credentials**, create a programmatic access key for the Render service. Save the values directly in **Render → staging Web Service → Environment** as secret variables. Use an independent service identity and bucket for production after approval. Do not add these keys to a shared environment group or a Static Site.
4. Keep source decks according to the company's retention policy. Avoid a blanket expiration rule on the import prefix. Committed image metadata can still reference objects under that prefix. Review object versions and reconcile private objects against PostgreSQL before cleanup.

| Environment variable | Staging Web Service value |
| --- | --- |
| `NODE_VERSION` and `NODE_ENV` | `22` and `production` |
| `DATABASE_URL` | Staging Internal Database URL with the restricted role and its staging password |
| `FRONTEND_ORIGINS` | Exact staging Web Service HTTPS origin, without a trailing slash |
| `ACCOUNT_FRONTEND_URL` | Same staging HTTPS URL, with a trailing slash |
| `OBJECT_STORAGE_BUCKET` | Staging S3 bucket name |
| `OBJECT_STORAGE_REGION` | Bucket region, for example `us-east-1` |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Staging IAM service credentials, as secrets |
| `OBJECT_STORAGE_ENDPOINT` | Leave unset for Amazon S3. Set an HTTPS endpoint only for another S3-compatible provider. |
| `TRUST_PROXY_HOPS` | Configure according to the verified Render proxy path. Preserve the verified setting on production. |
| `SMTP_URL`, `MAIL_FROM` | Optional for these catalog and import checks. Use a staging mail identity if testing invitation and reset flows. |
| `PORT` | Render supplies it. |
| `VITE_API_BASE_URL`, `MIGRATION_DATABASE_URL` | Omit from the Web Service. The consolidated frontend uses relative URLs. The owner URL belongs only in the migration shell. |

Manually deploy **staging** after migrations and grants. Expect `/api/health` to report `database: connected`. Sign in and confirm `/api/account/me` returns 200 on the staging origin. Health only establishes database connectivity. Perform the feature and object-access checks before relying on the rollout.

## 4. Verify manual product development

1. Create two independent synthetic staging companies in separate browser profiles. In company A, create a project, then open **Product and color workspace**. Create an item with an item number and packaging instructions. Add two components.
2. Create one **Color Library** record. Link it from two shade selections, including a component-specific selection. Confirm a second item entry with the same normalized item number is rejected.
3. Add a supplier and two factories. Create formula version 1 with ingredient notes and link it to a shade. Create two factory samples against the same library color. Give their revisions different appearance notes and approximate HEX values. Open each sample's and revision's **View details** and compare their values. Add a second revision to one factory's sample and verify the other's history is unchanged. Select **Compare** on both sample records for the company side-by-side view. Repeat from **Revisions** to compare specific versions.
4. Approve a revision as an administrator or manager. Verify a viewer cannot write and a developer cannot approve. Create formula version 2 for new work and confirm the approved revision still displays version 1.
5. Add an **Image reference**, link it to the item or sample revision, and attach a synthetic JPEG, PNG, or WebP. Open it, reload, and open it again. Confirm catalogs and images remain available after reload. See [testing commands and fixtures](PRODUCT_WORKSPACE.md).

## 5. Review the Ross Cos deck privately without committing

1. Use a dedicated, restricted staging company and project for the confidential deck. First run the synthetic import end to end in a separate test project. Confirm that the real file fits the current 64 MB limit and that the staging bucket meets the company's policy.
2. In **PowerPoint import**, select that staging project, upload `Ross Cos Q1 2027 – Color Selection (COMPLETED).pptx`, then let processing reach **review**. Use **Process document** if the upload is saved and processing needs to be retried.
3. Compare the candidates and slide provenance with your own slide inventory. Check the expected approximate slide and unique-code counts, all occurrences of `ROSCOSQ134`, and references to `25882`, `25527`, and `25208`. Compare green outlines, red X marks, components, shades, and image placement with the original deck. The extractor flags visual review and preserves source evidence.
4. It is safe to edit and save draft review decisions in staging. **Leave the import in review and do not click Commit import.** Confirm the destination project has no newly committed items and the job appears in **Import history**. Uploading creates private staging rows and objects, so follow the agreed retention and deletion process afterward.

## 6. Verify company isolation

1. Use synthetic data to run these checks first. As company A's administrator, copy an authenticated import preview, source download, extracted image, and catalog image URL from the browser Network panel. Also record the item ID and candidate ID. Use a fresh browser session for company B.
2. In company B's session, request A's URLs. Expect a rejection and zero private response data. Substitute B's company ID while keeping A's resource IDs and repeat. Check both the original and substituted URLs in an incognito session. Expect `401` when signed out. A signed-in unauthorized request should yield `403` or `404` depending on the route and membership.
3. As B, attempt to edit a synthetic A candidate or commit its synthetic import through the authenticated API. Confirm denial and verify A's draft remains unchanged. Within A, confirm a non-administrator cannot list imports or download the source or extracted images. Verify protected image responses use `Cache-Control: no-store`.
4. Attempt an unsigned direct S3 request for a synthetic object. Expect S3 to deny access. Confirm the same image works through the authorized app route. Keep copied URLs, credentials, and fixture evidence in private notes. Run the automated checks documented in [PRODUCT_WORKSPACE.md](PRODUCT_WORKSPACE.md) against the disposable environment.

## 7. Production backup and release gates

1. Obtain explicit approval for the production maintenance window, database migration, and deployment. Record the existing Render deployment revision, build/start settings, and environment variable names. Disable or pause automatic production deploys for the release window if your workflow could deploy on merge.
2. In **Render → production Postgres → Recovery**, check the plan's backup or point-in-time recovery availability and capture the recovery point. From an authorized client, take a logical `pg_dump` using a PostgreSQL 17 client and the production owner or backup role. Use a restricted, encrypted backup destination. The command prompts for the password without echoing it. Substitute the host, database name, and backup username from the approved production connection. For an external connection, keep hostname verification enabled and use your client's trusted CA configuration.

```bash
(
  set -euo pipefail
  set +x
  umask 077
  PGSSLMODE=verify-full PGSSLROOTCERT=system pg_dump \
    --host 'PRODUCTION_EXTERNAL_HOST' --port 5432 \
    --username 'BACKUP_ROLE' --dbname 'PRODUCTION_DATABASE_NAME' --password \
    --format=custom --no-owner --no-acl --file=color-cosmetics-pre-product-release.dump
  pg_restore --list color-cosmetics-pre-product-release.dump
)
```

3. Restore that dump to a **separate** restricted recovery database and validate migration history, record counts, and representative company records. Because the dump omits ACLs and ownership, keep the role and grants in this runbook and reapply them on restoration. Confirm object-storage versioning and capture an inventory of any already-referenced keys. A database dump preserves metadata and references, while files remain in object storage.
4. After approval and successful staging, check the correct database and migration history. Run the migration runner using the approved release and the authorized production migration URL. Apply the additional SQL grants. Deploy the approved Web Service revision, verify health, login, and approved read-only smoke checks, and keep both existing services available. A production import requires its own explicit approval.

## 8. Rollback

1. **Application:** In the production Web Service's **Events** or deploy history, select the last known good deploy and use **Rollback** if available, or deploy the recorded revision with its previous build/start settings. Check environment settings separately. Keep the existing database URL and existing Static Site. Verify health and sign-in as soon as the rollback completes.
2. **Database:** Migrations `004` through `008` add tables, columns, and history triggers and leave prior tables in place. For a code-only rollback, retain the schema and preserve records created after the release. There are no down migrations. Do not drop tables, delete migration history, or restore over a live primary as routine rollback.
3. **Recovery when schema or data is damaged:** Pause writes, capture a backup of the current state, and restore the chosen backup or point-in-time snapshot to a **new** database. Validate it, reapply restricted roles and grants, and reconcile writes after the recovery point. With explicit approval, switch the Web Service's `DATABASE_URL` to the validated recovery instance. Keep the old instance and the private objects for reconciliation. Restoring to an earlier point can lose later writes. Object keys in restored database rows must remain readable from the corresponding bucket versions. Verify tenant isolation before resuming writes.

### Release compatibility

Keep the migration 006 history grants during a code-only rollback. Its triggers still run when an older application writes catalog or project rows. Earlier app revisions may record these entries without an actor. Leave the new tables and private storage objects in place. Do not grant UPDATE or DELETE on `workspace_history` to the API role.

### Final workspace smoke checks

After applying migration 007 and the grants, create an unresolved prior-item reference and confirm it against a company item. Prefill a shade from that item's library color and confirm both items use the same reference. Upload a synthetic manufacturing PDF, verify download and a second company's denial, and check a bookmarked company route at a mobile width. Save a report, edit its source record, and reopen and download the snapshot. Retain the bucket objects used by saved report images. The existing bucket policy for `companies/*` covers manufacturing documents, and the Web Service uses the same storage environment variables.

After migration 008, create two versions of a synthetic formula and set the supplier, factory, and ingredient callouts. Link the first version to a shade and verify that its associations and special-ingredient flags survive approval, sign-out, sign-in, and a reload. The existing formula table grants cover migration 008. During private PowerPoint preview, compare the original slide with the selected, excluded, and reused decisions. For reuse, confirm the corresponding shade links to the intended library color. Leave the real deck uncommitted until authorized.
