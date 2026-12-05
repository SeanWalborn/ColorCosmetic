import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const companyA = '00000000-0000-4000-8000-000000002001';
const companyB = '00000000-0000-4000-8000-000000002010';
const item = '00000000-0000-4000-8000-000000002003';
const color = '00000000-0000-4000-8000-000000002005';
const otherColor = '00000000-0000-4000-8000-000000002011';

before(async () => {
  for (const file of ['../migrations/001_initial.sql', '../migrations/002_tenant_policies.sql', '../seeds/demo.sql', '../seeds/demo.sql']) {
    await db.exec(await readFile(new URL(file, import.meta.url), 'utf8'));
  }
  await db.query('INSERT INTO companies (id, name, email) VALUES ($1, $2, $3)', [companyB, 'Other company', 'other@example.test']);
  await db.query('INSERT INTO library_colors (company_id, id, internal_code, name) VALUES ($1, $2, $3, $4)', [companyB, otherColor, 'LIP-202', 'Other color']);
  await db.exec('CREATE ROLE api_fixture NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA public TO api_fixture; GRANT SELECT, INSERT, UPDATE, DELETE ON library_colors TO api_fixture');
});
after(async () => { await db.close(); });

test('two items can reference one library color and seed can run twice', async () => {
  const { rows } = await db.query(
    'SELECT name FROM item_color_selections WHERE company_id = $1 AND library_color_id = $2 ORDER BY name',
    [companyA, color],
  );
  assert.deepEqual(rows, [{ name: 'Crimson Rose' }, { name: 'Watermelon Dew' }]);
});

test('tenant foreign keys reject a selection pointing at another company’s color', async () => {
  await assert.rejects(db.query(
    'INSERT INTO item_color_selections (company_id, item_id, selection_number, library_color_id, name) VALUES ($1,$2,2,$3,$4)',
    [companyA, item, otherColor, 'Cross-tenant color'],
  ), { code: '23503' });
});

test('non-owner role sees no colors without context and cannot read or insert another tenant’s rows', async () => {
  await db.exec('SET ROLE api_fixture');
  try {
    assert.deepEqual((await db.query('SELECT id FROM library_colors')).rows, []);
    await db.exec('BEGIN');
    await db.query("SELECT set_config('app.company_id', $1, true)", [companyA]);
    assert.deepEqual((await db.query('SELECT id FROM library_colors')).rows, [{ id: color }]);
    assert.deepEqual((await db.query('SELECT id FROM library_colors WHERE id = $1', [otherColor])).rows, []);
    assert.equal((await db.query("UPDATE library_colors SET name = 'Forbidden' WHERE id = $1", [otherColor])).affectedRows, 0);
    assert.equal((await db.query('DELETE FROM library_colors WHERE id = $1', [otherColor])).affectedRows, 0);
    await assert.rejects(db.query(
      "INSERT INTO library_colors (company_id, internal_code, name) VALUES ($1, 'NOPE', 'Forbidden')", [companyB],
    ), { code: '42501' });
  } finally {
    await db.exec('ROLLBACK; RESET ROLE');
  }
  await db.exec('SET ROLE api_fixture');
  try {
    assert.deepEqual((await db.query('SELECT id FROM library_colors')).rows, []);
  } finally {
    await db.exec('RESET ROLE');
  }
});
