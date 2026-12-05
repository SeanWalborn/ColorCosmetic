import { createHash, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { HttpError } from '../middleware/errors.js';
import { companyAccess, transaction } from '../services/accounts.js';
import { catalog, saveCatalog } from '../services/catalog.js';
import { getPrivateObject, putPrivateObject, removePrivateObject } from '../services/objectStorage.js';
import { extractPptx, PptxError } from './pptx.js';

export const pptxMime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const reviewInput = z.object({
  decision: z.enum(['create', 'update', 'skip']),
  draft: z.object({
    item: catalog.items.input.omit({ project_id: true }),
    components: z.array(catalog.components.input.omit({ item_id: true })).max(30),
    shades: z.array(catalog.selections.input.omit({ item_id: true, component_id: true, status: true }).extend({
      component_index: z.number().int().min(0).nullable().default(null),
    })).max(50),
    image_ids: z.array(z.uuid()).max(60),
    visual_review_confirmed: z.boolean().default(false),
    visual_decisions: z.array(z.object({
      slide: z.number().int().positive(), label: z.string().trim().min(1).max(160),
      disposition: z.enum(['selected', 'excluded', 'reused']), notes: z.string().trim().max(1000),
      color_id: z.uuid().nullable(),
    }).strict().refine(decision => decision.disposition !== 'reused' || !!decision.color_id)).max(100).default([]),
  }).strict(),
}).strict().superRefine(({ draft }, context) => {
  if (new Set(draft.shades.map(shade => shade.selection_number)).size !== draft.shades.length ||
      draft.shades.some(shade => shade.component_index !== null && shade.component_index >= draft.components.length)) {
    context.addIssue({ code: 'custom', message: 'Shade numbers must be unique and component links must be valid.' });
  }
  if (new Set(draft.image_ids).size !== draft.image_ids.length) {
    context.addIssue({ code: 'custom', message: 'Choose each image only once.' });
  }
});

export function adminImport<T>(company: string, actor: string, work: (client: PoolClient) => Promise<T>, lock = false) {
  return transaction(async client => {
    await companyAccess(client, company, actor, 'administrator', lock);
    return work(client);
  });
}

export async function createImport(company: string, actor: string, project: string, filename: string, bytes: Buffer) {
  if (!bytes.length || !/\.pptx$/i.test(filename)) throw new HttpError(400, 'Choose a PowerPoint .pptx file.');
  const id = randomUUID();
  const key = `companies/${company}/imports/${id}/source.pptx`;
  let stored = false;
  try {
    await adminImport(company, actor, async client => {
      if (!(await client.query('SELECT id FROM projects WHERE company_id=$1 AND id=$2', [company, project])).rowCount) {
        throw new HttpError(404, 'The selected project is unavailable.');
      }
      await putPrivateObject(key, bytes, pptxMime);
      stored = true;
      await client.query(
        'INSERT INTO import_jobs (company_id,id,project_id,uploaded_by,source_name,source_sha256,source_key) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [company, id, project, actor, filename, createHash('sha256').update(bytes).digest('hex'), key]);
    });
  } catch (error) {
    if (stored) await adminImport(company, actor, async client => {
      if (!(await client.query('SELECT id FROM import_jobs WHERE company_id=$1 AND id=$2', [company, id])).rowCount) {
        await removePrivateObject(key);
      }
    }).catch(() => console.error('Import source cleanup could not be confirmed.'));
    throw error;
  }
  return id;
}

async function importJob(client: PoolClient, company: string, id: string, lock = false) {
  const { rows: [job] } = await client.query(
    `SELECT *, updated_at::text AS claim FROM import_jobs WHERE company_id=$1 AND id=$2${lock ? ' FOR UPDATE' : ''}`, [company, id]);
  if (!job) throw new HttpError(404, 'Import not found.');
  return job;
}

let extracting = false;
export async function prepareImport(company: string, actor: string, id: string) {
  if (extracting) throw new HttpError(409, 'Another document is being processed. Try again shortly.');
  extracting = true;
  try {
    const source = await adminImport(company, actor, async client => {
      const job = await importJob(client, company, id, true);
      if (job.state === 'review' || job.state === 'committed') return null;
      if (job.state === 'processing' && Date.now() - Date.parse(job.updated_at) < 15 * 60 * 1000) {
        throw new HttpError(409, 'This document is already being processed.');
      }
      const { rows: [lease] } = await client.query(
        "UPDATE import_jobs SET state='processing',message=NULL WHERE company_id=$1 AND id=$2 RETURNING updated_at::text AS claim",
        [company, id]);
      return { key: job.source_key as string, claim: lease.claim as string };
    });
    if (source) void extractAndStage(company, actor, id, source.key, source.claim).finally(() => { extracting = false; });
    else extracting = false;
  } catch (error) {
    extracting = false;
    throw error;
  }
}

async function extractAndStage(company: string, actor: string, id: string, key: string, claim: string) {
  const uploaded: string[] = [];
  try {
    const { slides } = await extractPptx(await getPrivateObject(key));
    const candidates = new Map<string, typeof slides>();
    for (const slide of slides) for (const item of slide.itemNumbers) {
      const sources = candidates.get(item) ?? [];
      sources.push(slide);
      candidates.set(item, sources);
    }
    if (!candidates.size) throw new PptxError('No item numbers were recognized. Check the source and item-number labels.');
    await adminImport(company, actor, async client => {
      const job = await importJob(client, company, id, true);
      if (job.state !== 'processing' || job.claim !== claim) return;
      for (const slide of slides) {
        const { slideNumber, images, ...evidence } = slide;
        await client.query('INSERT INTO import_slides (company_id,job_id,slide_number,evidence) VALUES ($1,$2,$3,$4)',
          [company, id, slideNumber, JSON.stringify(evidence)]);
        for (const image of images) {
          const { bytes, contentType, ...placement } = image;
          const object = `companies/${company}/imports/${id}/media/${randomUUID()}`;
          await putPrivateObject(object, bytes, contentType);
          uploaded.push(object);
          await client.query(`INSERT INTO import_media (company_id,job_id,slide_number,object_key,mime_type,byte_size,evidence)
            VALUES ($1,$2,$3,$4,$5,$6,$7)`, [company, id, slideNumber, object, contentType, bytes.length, JSON.stringify(placement)]);
        }
      }
      for (const [itemNumber, sources] of candidates) {
        const entries = sources.flatMap(slide => slide.evidence);
        const first = (field: string) => entries.find(entry => entry.field.startsWith(field))?.text ?? '';
        const components = [...new Set(entries.filter(entry => entry.field === 'component').map(entry => entry.text))]
          .slice(0, 30).map(name => ({ name: name.slice(0, 160) }));
        const draft = {
          item: { item_number: itemNumber, name: (first('description') || first('product description') || itemNumber).slice(0, 160), category: 'Cosmetics',
            description: (first('description') || first('product description')).slice(0, 4000), packaging: first('packaging').slice(0, 4000),
            production_notes: entries.filter(entry => !['description', 'product description', 'component'].includes(entry.field))
              .map(entry => `${entry.field}: ${entry.text}`).join('\n').slice(0, 4000) },
          components, shades: [], image_ids: [],
        };
        await client.query('INSERT INTO import_candidates (company_id,job_id,item_number,source_slides,draft) VALUES ($1,$2,$3,$4,$5)',
          [company, id, itemNumber, sources.map(slide => slide.slideNumber), JSON.stringify(draft)]);
      }
      await client.query("UPDATE import_jobs SET state='review' WHERE company_id=$1 AND id=$2", [company, id]);
    });
  } catch (error) {
    try {
      await adminImport(company, actor, async client => {
        const job = await importJob(client, company, id, true);
        if (job.state !== 'processing' || job.claim !== claim) return;
        await client.query("UPDATE import_jobs SET state='failed',message=$3 WHERE company_id=$1 AND id=$2",
          [company, id, error instanceof PptxError ? error.message : 'Processing failed. Retry or contact your administrator.']);
        for (const object of uploaded) {
          await removePrivateObject(object).catch(() => console.error('Import image cleanup could not be confirmed.'));
        }
      });
    } catch {
      console.error('Import processing state could not be saved.');
    }
  }
}

export async function importPreview(company: string, actor: string, id?: string) {
  return adminImport(company, actor, async client => {
    const summary = 'id,project_id,source_name,source_sha256,state,message,created_at,committed_at';
    if (!id) return (await client.query(`SELECT ${summary} FROM import_jobs WHERE company_id=$1 ORDER BY created_at DESC LIMIT 100`, [company])).rows;
    const { rows: [job] } = await client.query(`SELECT ${summary} FROM import_jobs WHERE company_id=$1 AND id=$2`, [company, id]);
    if (!job) throw new HttpError(404, 'Import not found.');
    const slides = await client.query('SELECT slide_number,evidence FROM import_slides WHERE company_id=$1 AND job_id=$2 ORDER BY slide_number', [company, id]);
    const candidates = await client.query(`SELECT c.id,c.item_number,c.source_slides,c.draft,c.decision,c.item_id,
      i.id AS existing_item_id, i.project_id AS existing_project_id
      FROM import_candidates c LEFT JOIN product_items i
      ON i.company_id=c.company_id AND lower(btrim(i.item_number))=lower(btrim(c.draft#>>'{item,item_number}'))
      WHERE c.company_id=$1 AND c.job_id=$2 ORDER BY c.source_slides[1],c.item_number`, [company, id]);
    const images = await client.query('SELECT id,slide_number,evidence FROM import_media WHERE company_id=$1 AND job_id=$2 ORDER BY slide_number,id', [company, id]);
    return { ...job, slides: slides.rows, candidates: candidates.rows, images: images.rows };
  });
}

export async function reviewCandidate(company: string, actor: string, jobId: string, candidate: string, data: unknown) {
  const review = reviewInput.parse(data);
  await adminImport(company, actor, async client => {
    const job = await importJob(client, company, jobId, true);
    if (job.state !== 'review') throw new HttpError(409, 'This import is not editable.');
    const { rows: [source] } = await client.query(
      'SELECT source_slides FROM import_candidates WHERE company_id=$1 AND job_id=$2 AND id=$3', [company, jobId, candidate]);
    if (!source) throw new HttpError(404, 'Import item not found.');
    const visual = review.draft.visual_decisions;
    if (visual.some(decision => !source.source_slides.includes(decision.slide))) {
      throw new HttpError(400, 'Visual decisions must reference this candidate’s source slides.');
    }
    const colors = [...new Set(visual.flatMap(decision => decision.color_id ? [decision.color_id] : []))];
    if (colors.length && (await client.query(
      'SELECT id FROM library_colors WHERE company_id=$1 AND id=ANY($2::uuid[])', [company, colors])).rowCount !== colors.length) {
      throw new HttpError(400, 'Choose a library color from this company.');
    }
    let target = null;
    if (review.decision === 'update') {
      const { rows } = await client.query(
        'SELECT id FROM product_items WHERE company_id=$1 AND project_id=$2 AND lower(btrim(item_number))=lower(btrim($3))',
        [company, job.project_id, review.draft.item.item_number]);
      if (!rows[0]) throw new HttpError(409, 'An update must match an existing item in the destination project.');
      target = rows[0].id;
    }
    const result = await client.query('UPDATE import_candidates SET decision=$4,draft=$5,item_id=$6 WHERE company_id=$1 AND job_id=$2 AND id=$3',
      [company, jobId, candidate, review.decision, JSON.stringify(review.draft), target]);
    if (!result.rowCount) throw new HttpError(404, 'Import item not found.');
  });
}

export async function commitImport(company: string, actor: string, id: string) {
  return adminImport(company, actor, async client => {
    const job = await importJob(client, company, id, true);
    if (!['review', 'committed'].includes(job.state)) throw new HttpError(409, 'This import is not ready for commit.');
    const { rows } = await client.query('SELECT * FROM import_candidates WHERE company_id=$1 AND job_id=$2 ORDER BY id', [company, id]);
    if (job.state === 'committed') return { itemIds: rows.flatMap(row => row.item_id ? [row.item_id] : []) };
    if (!rows.length || rows.some(row => row.decision === 'review')) throw new HttpError(409, 'Make a decision on every import item first.');
    const reviewed = rows.map(row => ({ row, review: reviewInput.parse({ decision: row.decision, draft: row.draft }) }));
    const chosen = reviewed.filter(({ review }) => review.decision !== 'skip');
    if (!chosen.length) throw new HttpError(400, 'Choose at least one item to import.');
    if (new Set(chosen.map(({ review }) => review.draft.item.item_number.toLowerCase())).size !== chosen.length) {
      throw new HttpError(409, 'The reviewed import contains duplicate item numbers.');
    }
    const itemIds: string[] = [];
    for (const { row, review } of chosen) {
      const { item, components, shades, image_ids, visual_review_confirmed, visual_decisions } = review.draft;
      if (!visual_review_confirmed && (await client.query(
        `SELECT 1 FROM import_slides WHERE company_id=$1 AND job_id=$2 AND slide_number=ANY($3::integer[])
         AND jsonb_array_length(coalesce(evidence->'warnings','[]'::jsonb)) > 0 LIMIT 1`,
        [company, id, row.source_slides])).rowCount) {
        throw new HttpError(409, 'Confirm review of the original slides before committing this item.');
      }
      const reused = [...new Set(visual_decisions.flatMap(decision => decision.disposition === 'reused' ? [decision.color_id] : []))];
      if (review.decision === 'create' && reused.some(color => !shades.some(shade => shade.library_color_id === color))) {
        throw new HttpError(400, 'Add an item shade for each confirmed reused library color.');
      }
      const existing = await client.query('SELECT id,project_id FROM product_items WHERE company_id=$1 AND lower(btrim(item_number))=lower(btrim($2))',
        [company, item.item_number]);
      if (review.decision === 'create' && existing.rows.length) throw new HttpError(409, 'An item number already exists. Review the conflict.');
      if (review.decision === 'update' && (!existing.rows.length || existing.rows[0].project_id !== job.project_id || existing.rows[0].id !== row.item_id)) {
        throw new HttpError(409, 'An update must match an existing item in the destination project.');
      }
      if (review.decision === 'update' && (components.length || shades.length)) {
        throw new HttpError(400, 'Updates change item fields only. Edit existing components and shades in the company workspace.');
      }
      const { quantity, vessel_details, reference_notes, ...reviewedItem } = item;
      const product = await saveCatalog(client, company, actor, 'administrator', 'items', {
        ...(review.decision === 'update' ? reviewedItem : item), project_id: job.project_id,
      }, existing.rows[0]?.id);
      const { rows: references } = await client.query(
        `SELECT DISTINCT reference.number FROM import_slides slide
          CROSS JOIN LATERAL jsonb_array_elements_text(slide.evidence->'relatedItemNumbers') AS reference(number)
          WHERE slide.company_id=$1 AND slide.job_id=$2 AND slide.slide_number=ANY($3::integer[])`,
        [company, id, row.source_slides]);
      for (const { number } of references) {
        if (number.toLowerCase() === item.item_number.toLowerCase()) continue;
        await client.query(
          `INSERT INTO product_references (company_id,item_id,source_text,relationship,notes)
           VALUES ($1,$2,$3,'reference','Possible reference from PowerPoint. Confirm the linked record.')
           ON CONFLICT DO NOTHING`, [company, product.id, number]);
      }
      const componentIds: string[] = [];
      for (const component of components) componentIds.push((await saveCatalog(client, company, actor, 'administrator', 'components',
        { ...component, item_id: product.id })).id);
      for (const { component_index, ...shade } of shades) await saveCatalog(client, company, actor, 'administrator', 'selections',
        { ...shade, item_id: product.id, component_id: component_index === null ? null : componentIds[component_index] });
      for (const image of image_ids) {
        const { rows: [media] } = await client.query(`SELECT object_key,mime_type,byte_size,slide_number FROM import_media
          WHERE company_id=$1 AND job_id=$2 AND id=$3 AND slide_number=ANY($4::integer[])`, [company, id, image, row.source_slides]);
        if (!media) throw new HttpError(400, 'Choose images from the item’s source slides.');
        if ((await client.query('SELECT 1 FROM image_metadata WHERE company_id=$1 AND object_key=$2', [company, media.object_key])).rowCount) {
          throw new HttpError(409, 'A source image may be attached to one item in this import.');
        }
        await client.query(`INSERT INTO image_metadata (company_id,object_key,mime_type,byte_size,description,item_id,uploaded_by)
          VALUES ($1,$2,$3,$4,$5,$6,$7)`, [company, media.object_key, media.mime_type, media.byte_size,
          `Imported photo · slide ${media.slide_number}`, product.id, actor]);
      }
      await client.query('UPDATE import_candidates SET item_id=$3 WHERE company_id=$1 AND id=$2', [company, row.id, product.id]);
      itemIds.push(product.id);
    }
    await client.query("UPDATE import_jobs SET state='committed',committed_at=now(),committed_by=$3 WHERE company_id=$1 AND id=$2", [company, id, actor]);
    return { itemIds };
  }, true);
}
