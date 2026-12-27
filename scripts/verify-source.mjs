// Użycie: npm run verify-source -- <plik.pdf>   (wymaga pdftotext z poppler-utils)
// Sprawdza, że każdy tekst listy jest w PDF i że w PDF nie ma nic, czego brakuje w aplikacji.
import { execFileSync } from 'node:child_process';
import { SOURCE as S, STEPS } from '../src/checklist.ts';

const pdf = process.argv[2];
if (!pdf) { console.error('Podaj ścieżkę do PDF'); process.exit(2); }
// Kolejność czytania: słowa grupowane w wiersze w obrębie kolumny.
const words = [...execFileSync('pdftotext', ['-bbox', pdf, '-'], { encoding: 'utf8' })
  .matchAll(/xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)</g)]
  .map(([, x, y, X, Y, t]) => ({ x: +x, y: (+y + +Y) / 2, w: +X - +x, h: +Y - +y, t: t.replaceAll('&gt;', '>').replaceAll('&lt;', '<').replaceAll('&amp;', '&') }));
for (const w of words) if (w.h < 7) w.y -= 3; // indeksy dolne (O2) należą do swojego wiersza
const column = (ws) => {
  const rows = [];
  for (const w of [...ws].sort((a, b) => a.y - b.y)) {
    const row = rows.at(-1);
    if (row && w.y - row.y < 4.2) row.ws.push(w); else rows.push({ y: w.y, ws: [w] });
  }
  return rows.map((r) => r.ws.sort((a, b) => a.x - b.x).map((w) => w.t).join(' ')).join(' ');
};
const side = (w) => w.x > 566; // pionowa zakładka rozdziału na marginesie
const isPage = (w) => w.y > 750;
const body = words.filter((w) => !side(w) && !isPage(w) && w.t !== 'o');
const top = body.filter((w) => w.y < 153);
const text = column(top) + column(body.filter((w) => w.y >= 153 && w.x < 293)) + column(body.filter((w) => w.y >= 153 && w.x >= 293));
const norm = (s) => s.replace(/\s+/g, '');

const out = [S.title, S.level, S.name, S.date, S.dateBlank, S.before, S.no, S.yes, S.scrubber, S.scrubberNew, S.scrubberUsed, S.total, S.used];
let label = '';
for (const s of STEPS) {
  if (s.n === 15) out.push(S.nowIf, S.nowDo, S.laterIf, S.laterDo, S.finalTitle);
  out.push(`${s.n}.`, s.title, s.hint ?? '');
  for (const p of s.points) {
    if (p.label && p.label !== label) out.push((label = p.label));
    if (p.letter) out.push(`${p.letter}.`, p.text);
  }
}
const want = norm(text), got = norm(out.join(' '));
if (want === got) {
  const pts = STEPS.flatMap((s) => s.points);
  console.log(`OK: ${STEPS.length} kroków, ${pts.filter((p) => p.letter).length} podpunktów, ${got.length} znaków identycznych ze źródłem.`);
} else {
  let i = 0; while (want[i] === got[i]) i++;
  console.error(`RÓŻNICA na znaku ${i}\n PDF: …${want.slice(Math.max(0, i - 40), i + 60)}\n APP: …${got.slice(Math.max(0, i - 40), i + 60)}`);
  process.exit(1);
}
