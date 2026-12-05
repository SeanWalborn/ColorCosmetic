# Company product development and PowerPoint review

Test these features with a disposable PostgreSQL 17 database and a private development bucket. This release adds migrations `004_product_workspace.sql`, `005_pptx_import.sql`, `006_workspace_history.sql`, `007_references_documents_reports.sql`, and `008_formula_context.sql`. It does not apply them on startup.

## Local setup

From the repository root, install dependencies and build the consolidated app:

```sh
npm ci
npm run build:render
npm --prefix backend run migrate
npm --prefix backend start
```

Before running the migration command, set `MIGRATION_DATABASE_URL` to the disposable database's migration login. Give the application its separate restricted `DATABASE_URL`. Apply the existing account and project grants in [DEPLOYMENT.md](DEPLOYMENT.md) and the additional grants below as the migration role. Replace `color_api` with the test runtime login.

```sql
GRANT SELECT, INSERT, UPDATE ON
  product_items, item_components, library_colors, item_color_selections,
  suppliers, factories, formulas, factory_samples, sample_revisions, image_metadata,
  import_jobs, import_candidates, production_runs, product_references, manufacturing_documents
TO color_api;
GRANT SELECT, INSERT ON import_slides, import_media, workspace_history, reports TO color_api;
GRANT DELETE ON projects, product_items, library_colors, image_metadata TO color_api;
```

For a local HTTP check, set `NODE_ENV=development`, `FRONTEND_ORIGINS=http://localhost:3001`, and `ACCOUNT_FRONTEND_URL=http://localhost:3001/`. Open `http://localhost:3001/`. For production-cookie testing use HTTPS with the matching frontend origin.

File operations require `OBJECT_STORAGE_BUCKET` and `OBJECT_STORAGE_REGION`. Set `OBJECT_STORAGE_ENDPOINT` for an S3-compatible provider that needs a custom URL. A production endpoint must use HTTPS. Supply credentials through the AWS SDK's runtime credential provider, for example secret environment variables `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`. Keep the bucket private, enable server-side encryption, and restrict the application's permissions to read, write, and clean up files under its `companies/` prefix. Use a separate bucket for local tests. Downloads go through the authenticated API and are marked `no-store`.

## Test from the company dashboard

**Manual workflow.** Create a company in the disposable instance and add a project under **Company Projects**. Open **Product and color workspace**. Use **Record type** and **Add record** to create a product item. Then add components, a reusable library color, suppliers and factories, a formula version, and shade selections linked to the item. Add a factory sample and revisions. Revision numbers are assigned per sample. Managers and administrators can approve samples. An approved revision keeps its formulation history, so create a new formula version before changing a formula used by a sample revision. Under **Image references**, save the description and associations, then attach and open a JPEG, PNG, or WebP file. Reload and verify the saved records are still available.

**Import workflow.** Sign in as an administrator and open **PowerPoint import**. Choose a project and upload a synthetic PPTX. Processing starts in the background of the API process. Open each candidate’s source slides and inspect the original deck for green outlines, red X marks, and layout clues. Confirm visual review when the slide is flagged. Record selected, excluded, or reused decisions by slide, add notes, and pick the existing library color for reuse. For a new item, add a shade linked to each confirmed reused color. Edit the candidate and choose Create, Update, or Skip. Use **Add shade** to link confirmed library colors and existing formulas, suppliers, and factories. Close and reopen the panel to refresh catalog choices after manually adding a missing reference. Updates change existing item fields only. Edit existing component and shade records in the workspace. Each source photo can be assigned to one item per import. Save all review decisions and explicitly choose **Commit import**. Reopen the production catalog to see the saved items and images. Use **Import history** to inspect the saved decisions, source deck, slides, and resulting records.

The parser recognizes labeled fields and common item and Pantone patterns. It preserves other text and possible referenced item numbers as evidence. Layout marks and shade-to-component assignments require a reviewer. Unsupported image formats and external media are flagged. The actual company deck still needs an authorized private staging review.

**Automated checks.** Run `npm --prefix backend test` for the synthetic extractor and schema tests. Set `TEST_DATABASE_URL` to the disposable runtime login and run `npm --prefix backend run test:accounts` for product persistence, tenant checks, object uploads and downloads through a test S3-compatible server, and staging, validation, and repeat-commit behavior. Run `npm run test:company` against a local app with `COMPANY_TEST_BASE_URL` set. For the import browser check, generate the synthetic fixture and point `PPTX_TEST_FILE` at the generated file:

```sh
backend/node_modules/.bin/tsx -e "import {fixturePptx} from './backend/test/pptxFixture.ts'; import {writeFile} from 'node:fs/promises'; fixturePptx().then(data=>writeFile('/tmp/color-cosmetics-synthetic.pptx',data));"
PPTX_TEST_FILE=/tmp/color-cosmetics-synthetic.pptx npm run test:import
```

## Before a production rollout

- Use a separate Render staging Web Service, database, and private object store to validate the real file with approval. The staged source and extracted images are company-private and are never used by Demo Mode.
- The background task runs within the API service. After a restart interrupts processing, an administrator can retry once the 15-minute processing window has passed. A dedicated worker and automated recovery are follow-up work for larger or concurrent imports.
- Agree on document retention with the company. Never expire all objects under the import prefix indiscriminately since committed image records can still refer to those objects. Define cleanup that checks PostgreSQL references before removing private objects.

### Dashboard and reports

In the signed-in company, the navigation opens real projects, colors, formulations, samples, revisions, production runs, photos, and reports. Use **Change history** on a record for before/after changes since migration 006. Select **Compare** on up to four samples or revisions. Under **Reports**, choose a project, product specification, or color library view, select sections, and generate the report. Administrators and managers can use the application’s **Print / Save PDF** action. See the [parity matrix](WORKSPACE_PARITY.md) for the remaining workflow differences.

### References, documents, and report snapshots

- In **Product references**, select the new item, enter the earlier number or source text, and choose a relationship. Leave **Confirmed earlier product** blank to retain an unresolved reference. Search by number or product name to confirm it later. Open **Colors on the earlier product** and choose **Reuse color on this product** to prefill a shade tied to the existing library color.
- In **Documents**, create a reference linked to an item, component, factory, or run and enter the intended filename. Upload the matching PDF, PPTX, DOCX, or XLSX (20 MB maximum). Downloads require company membership. PDFs have a separate view link. Office files are downloaded to open in an appropriate application. File signatures and bounded Office package structure are validated. Treat incoming documents as untrusted and retain your organization's file-scanning procedures.
- In **Reports**, an administrator or manager can select sections and choose **Generate and save snapshot**. Edit a source record, then open the saved report and confirm the previous content remains. Download HTML or open the saved report and print to PDF. Archived photo links require an authorized session. Keep object keys referenced by archive snapshots when reconciling storage.
