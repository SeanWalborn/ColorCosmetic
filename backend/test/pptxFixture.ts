import { ZipFile } from 'yazl';

const root = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const xml = (body: string) => `<p:root xmlns:p="fixture" xmlns:a="fixture" xmlns:r="${root}">${body}</p:root>`;
const relation = (id: string, type: string, target: string, mode = '') =>
  `<Relationship Id="${id}" Type="${root}/${type}" Target="${target}" ${mode}/>`;
const paragraphs = (lines: string[]) => lines.map(line => `<a:p><a:r><a:t>${line}</a:t></a:r></a:p>`).join('');
export const fixtureImage = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jN1sAAAAASUVORK5CYII=', 'base64');

export async function fixturePptx(badXml = false) {
  const zip = new ZipFile();
  const parts: Record<string, string | Buffer> = {
    '[Content_Types].xml': '<Types/>',
    'ppt/presentation.xml': xml('<p:sldIdLst><p:sldId r:id="first"/><p:sldId r:id="second"/></p:sldIdLst>'),
    'ppt/_rels/presentation.xml.rels': xml(relation('first', 'slide', 'slides/slide7.xml') + relation('second', 'slide', 'slides/slide2.xml')),
    'ppt/slides/slide7.xml': (badXml ? '<!DOCTYPE root [<!ENTITY example "unsafe">]>' : '') + xml(
      '<p:sp>' + paragraphs(['ROSCOSQ134', 'Description: Lip duo', 'Component: Lipstick', 'Shade: Berry PANTONE 202 C',
        'Component: Gloss', 'Shade: Nude', 'Ingredient notes: Castor oil', 'Supplier: Example supplier', 'Factory: Example factory',
        'Packaging: Twin case', 'Development instructions: Refer to 25882, 25527 and 25208.']) + '</p:sp>' +
      '<p:pic><p:cNvPr descr="Reference photo"/><a:blip r:embed="img"/><a:xfrm><a:off x="10" y="20"/></a:xfrm></p:pic>' +
      '<p:pic><a:blip r:embed="external"/></p:pic>'),
    'ppt/slides/_rels/slide7.xml.rels': xml(relation('img', 'image', '../media/image1.png') +
      relation('external', 'image', 'https://invalid.example/photo.png', 'TargetMode="External"')),
    'ppt/slides/slide2.xml': xml('<p:sp>' + paragraphs(['ROSCOSQ 134', 'ROSCOSQ135', 'Shade: Plum Pantone 19-2024 TCX']) + '</p:sp>'),
    'ppt/media/image1.png': fixtureImage,
  };
  for (const [path, content] of Object.entries(parts)) zip.addBuffer(Buffer.from(content), path);
  zip.end();
  const chunks: Buffer[] = [];
  for await (const chunk of zip.outputStream) chunks.push(chunk);
  return Buffer.concat(chunks);
}
