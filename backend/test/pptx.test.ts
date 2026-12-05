import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractPptx, PptxError } from '../src/imports/pptx.js';
import { fixtureImage, fixturePptx } from './pptxFixture.js';

test('PPTX extraction retains presentation order, labeled evidence, duplicates, images and review flags', async () => {
  const { slides, duplicates } = await extractPptx(await fixturePptx());
  assert.deepEqual(slides.map(slide => slide.slideNumber), [1, 2]);
  assert.deepEqual(slides[0].itemNumbers, ['ROSCOSQ134']);
  assert.deepEqual(slides[0].relatedItemNumbers, ['25882', '25527', '25208']);
  assert.deepEqual(slides[0].pantones, ['202 C']);
  assert.deepEqual(slides[1].pantones, ['19-2024 TCX']);
  assert.equal(slides[0].evidence.filter(entry => entry.field === 'component').length, 2);
  assert.equal(slides[0].evidence.filter(entry => entry.field === 'shade').length, 2);
  assert.equal(slides[0].images.length, 1);
  assert.deepEqual(slides[0].images[0].bytes, fixtureImage);
  assert.equal(slides[0].images[0].x, '10');
  assert.equal(slides[0].warnings.length, 2);
  assert.deepEqual(duplicates, [{ itemNumber: 'ROSCOSQ134', slideNumbers: [1, 2] }]);
});

test('PPTX extraction rejects malformed archives and XML entity declarations', async () => {
  await assert.rejects(extractPptx(Buffer.from('invalid archive')), PptxError);
  await assert.rejects(extractPptx(await fixturePptx(true)), PptxError);
});
