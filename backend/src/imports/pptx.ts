import { posix } from 'node:path';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { imageType } from '../services/objectStorage.js';
import { fromBuffer } from 'yauzl';

const maxFileSize = 64 * 1024 * 1024;
const maxExpandedSize = 160 * 1024 * 1024;
const maxPartSize = 10 * 1024 * 1024;
const maxXmlSize = 2 * 1024 * 1024;
const parser = new XMLParser({ preserveOrder: true, ignoreAttributes: false, processEntities: false, parseTagValue: false });
type Xml = Record<string, unknown>;

export class PptxError extends Error {}

function readPackage(file: Buffer) {
  if (file.length > maxFileSize) throw new PptxError('The PPTX exceeds the 64 MB upload limit.');
  return new Promise<Map<string, Buffer>>((resolve, reject) => {
    fromBuffer(file, { lazyEntries: true, strictFileNames: true }, (error, archive) => {
      if (error || !archive) return reject(new PptxError('The file is not a readable PowerPoint package.'));
      const parts = new Map<string, Buffer>();
      const seen = new Set<string>();
      let size = 0;
      let stopped = false;
      function fail() {
        if (stopped) return;
        stopped = true;
        archive!.close();
        reject(new PptxError('The PowerPoint package is invalid or exceeds its processing limits.'));
      }
      archive.on('error', fail);
      archive.on('end', () => { if (!stopped) resolve(parts); });
      archive.on('entry', entry => {
        if (stopped) return;
        const name = entry.fileName;
        size += entry.uncompressedSize;
        if (seen.has(name) || seen.size >= 3000 || size > maxExpandedSize || entry.isEncrypted()) return fail();
        seen.add(name);
        const xml = name.endsWith('.xml') || name.endsWith('.rels');
        if (!name.startsWith('ppt/') || (!xml && !name.startsWith('ppt/media/'))) return archive.readEntry();
        if (name.endsWith('/')) return archive.readEntry();
        if (entry.uncompressedSize > (xml ? maxXmlSize : maxPartSize)) return fail();
        archive.openReadStream(entry, (streamError, stream) => {
          if (streamError || !stream) return fail();
          const chunks: Buffer[] = [];
          let bytes = 0;
          stream.on('error', fail);
          stream.on('data', (chunk: Buffer) => {
            bytes += chunk.length;
            if (bytes > entry.uncompressedSize) { stream.destroy(); fail(); }
            else chunks.push(chunk);
          });
          stream.on('end', () => {
            if (stopped) return;
            parts.set(name, Buffer.concat(chunks));
            archive.readEntry();
          });
        });
      });
      archive.readEntry();
    });
  });
}

function xmlPart(parts: Map<string, Buffer>, path: string, optional = false): Xml[] {
  const part = parts.get(path);
  if (!part && optional) return [];
  if (!part) throw new PptxError('A required PowerPoint part is missing.');
  const source = part.toString('utf8');
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(source) || XMLValidator.validate(source) !== true) {
    throw new PptxError('The PowerPoint contains invalid or unsupported XML.');
  }
  return parser.parse(source);
}

function* elements(nodes: Xml[], localName: string): Generator<{ children: Xml[]; attrs: Record<string, string> }> {
  const stack = [nodes[Symbol.iterator]()];
  while (stack.length) {
    const iterator = stack.at(-1)!;
    const { value, done } = iterator.next();
    if (done) { stack.pop(); continue; }
    for (const [key, content] of Object.entries(value)) {
      if (!Array.isArray(content)) continue;
      if (key.split(':').at(-1) === localName) yield { children: content, attrs: (value[':@'] ?? {}) as Record<string, string> };
      stack.push(content[Symbol.iterator]());
    }
  }
}

function relationshipParts(parts: Map<string, Buffer>, source: string) {
  const directory = posix.dirname(source);
  return new Map([...elements(xmlPart(parts, posix.join(directory, '_rels', posix.basename(source) + '.rels'), true), 'Relationship')]
    .filter(({ attrs }) => attrs['@_TargetMode']?.toLowerCase() !== 'external')
    .flatMap(({ attrs }) => {
      const target = attrs['@_Target'];
      if (!target || /[\\?#%]|^[a-z][\w+.-]*:/i.test(target)) return [];
      const path = target.startsWith('/') ? posix.normalize(target.slice(1)) : posix.join(directory, target);
      return path.startsWith('ppt/') ? [[attrs['@_Id'], { path, kind: attrs['@_Type']?.split('/').at(-1) }] as const] : [];
    }));
}

const productCode = /\bROSCOSQ\s*[-–]?\s*\d+\b/gi;
const labeledItem = /\b(?:item|product)\s*(?:no\.?|number|code|#)\s*[:#-]?\s*([a-z0-9][a-z0-9-]{2,39})\b/gi;
const pantone = /\bPANTONE\s*[:#]?\s*((?:\d{2}-\d{4}|\d{3,4})(?:\s*(?:TPX|TCX|TPG|C|U))?)\b/gi;
const labeledEvidence = /^(description|product description|component|shade|color|colour|ingredient(?:s| notes)?|supplier|factory|packaging(?: specifications)?|production notes|development instructions)\s*[:–-]\s*(.+)$/i;

export async function extractPptx(file: Buffer) {
  const parts = await readPackage(file);
  const presentation = 'ppt/presentation.xml';
  const links = relationshipParts(parts, presentation);
  const slideIds = [...elements(xmlPart(parts, presentation), 'sldId')];
  if (!slideIds.length || slideIds.length > 300) throw new PptxError('A PowerPoint must contain between 1 and 300 slides.');

  const slides = slideIds.map(({ attrs }, index) => {
    const slideNumber = index + 1;
    const link = links.get(attrs['@_r:id']);
    if (!link || link.kind !== 'slide') throw new PptxError('The PowerPoint slide order could not be resolved.');
    const content = xmlPart(parts, link.path);
    const paragraphs = [...elements(content, 'p')].map(({ children }) => [...elements(children, 't')]
      .flatMap(({ children: text }) => text.map(node => String(node['#text'] ?? ''))).join('').trim()).filter(Boolean);
    const text = paragraphs.join('\n');
    const itemNumbers = [...new Set([...text.matchAll(productCode)].map(match => match[0].replace(/[\s–-]/g, '').toUpperCase())
      .concat([...text.matchAll(labeledItem)].map(match => match[1].toUpperCase())))];
    const relatedItemNumbers = [...new Set([...text.matchAll(/\b\d{5}\b/g)].map(match => match[0]).filter(value => !itemNumbers.includes(value)))];
    const pantones = [...new Set([...text.matchAll(pantone)].map(match => match[1].trim().toUpperCase()))];
    const evidence = paragraphs.flatMap(line => {
      const match = line.match(labeledEvidence);
      return match ? [{ field: match[1].toLowerCase(), text: match[2] }] : [];
    });
    const mediaLinks = relationshipParts(parts, link.path);
    const warnings: string[] = [];
    const images = [...elements(content, 'pic')].flatMap(({ children }) => {
      const picture = [...elements(children, 'blip')][0];
      const relation = mediaLinks.get(picture?.attrs['@_r:embed']);
      const bytes = relation?.kind === 'image' && relation.path.startsWith('ppt/media/') ? parts.get(relation.path) : undefined;
      const type = bytes && imageType(bytes);
      if (!type || !bytes || !relation) {
        if (!warnings.includes('An unsupported or external image needs review.')) warnings.push('An unsupported or external image needs review.');
        return [];
      }
      const position = [...elements(children, 'off')][0]?.attrs;
      return [{ path: relation.path, bytes, contentType: type,
        x: position?.['@_x'] ?? null, y: position?.['@_y'] ?? null,
        alt: [...elements(children, 'cNvPr')][0]?.attrs['@_descr'] ?? '' }];
    });
    if ([...elements(content, 'sp'), ...elements(content, 'pic')].length) {
      warnings.push('Review visual marks, layout, and associations against the original slide.');
    }
    return { slideNumber, text, itemNumbers, relatedItemNumbers, pantones, evidence, images, warnings };
  });

  const occurrences = new Map<string, number[]>();
  for (const slide of slides) for (const item of slide.itemNumbers) {
    occurrences.set(item, [...(occurrences.get(item) ?? []), slide.slideNumber]);
  }
  return { slides, duplicates: [...occurrences].filter(([, slideNumbers]) => slideNumbers.length > 1)
    .map(([itemNumber, slideNumbers]) => ({ itemNumber, slideNumbers })) };
}
