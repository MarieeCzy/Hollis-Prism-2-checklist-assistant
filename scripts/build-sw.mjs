// Tworzy dist/sw.js z listą plików i wersją zależną od ich treści.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const files = readdirSync('dist', { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile() && !['sw.js', '.DS_Store'].includes(e.name))
  .map((e) => `${e.parentPath}/${e.name}`.replace(/^dist\//, '')).sort();
const hash = (list) => {
  const h = createHash('sha256');
  for (const f of list) h.update(f).update(readFileSync(`dist/${f}`));
  return h.digest('hex').slice(0, 12);
};
const ocr = files.filter((f) => f.startsWith('ocr/'));
const core = files.filter((f) => !f.startsWith('ocr/'));
const sw = readFileSync('src/sw.template.js', 'utf8')
  .replace('__CORE__', JSON.stringify(['./', ...core])).replace('__OCR__', JSON.stringify(ocr))
  .replace('__CORE_V__', hash(core)).replace('__OCR_V__', hash(ocr));
writeFileSync('dist/sw.js', sw);
writeFileSync('dist/.nojekyll', '');
console.log(`sw.js: ${core.length} core, ${ocr.length} OCR files`);
