import { createWorker, OEM, PSM, type Worker } from 'tesseract.js';
import { extractNumbers } from './numbers';

const asset = (p: string) => new URL(`ocr/${p}`, document.baseURI).href;
let worker: Promise<Worker> | null = null;

function getWorker() {
  worker ??= (async () => {
    const w = await createWorker('eng', OEM.LSTM_ONLY, {
      workerPath: asset('worker.min.js'), corePath: asset('core.wasm.js'), langPath: asset('').replace(/\/$/, ''),
      workerBlobURL: false, cacheMethod: 'none', gzip: true,
    });
    await w.setParameters({ tessedit_char_whitelist: '0123456789.,' });
    return w;
  })();
  worker.catch(() => { worker = null; });
  return worker;
}

export interface Rect { x: number; y: number; w: number; h: number }

interface Box { x0: number; y0: number; x1: number; y1: number }
/** Jedna liczba na zdjęciu: jej obszar, cyfry i to, ile cyfr stoi za kropką (0 = nie widać kropki).
 *  sure = false: w jednej z plam są sklejone cyfry, więc ich liczby nie da się policzyć. */
export interface NumberBox extends Box { digits: Box[]; decimals: number; sure: boolean }

const height = (b: Box) => b.y1 - b.y0 + 1;
const width = (b: Box) => b.x1 - b.x0 + 1;
const join = (a: Box, b: Box): Box => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });
/** Kształt jednej cyfry, a nie kilku sklejonych. */
const single = (b: Box) => width(b) <= height(b) * 1.1;
/** Część wspólna w pionie względem niższego z pól. */
const level = (a: Box, b: Box) => (Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) + 1) / Math.min(height(a), height(b));

/** Próg Otsu: najlepszy podział na jasne i ciemne piksele. */
function threshold(gray: Uint8ClampedArray): number {
  const hist = new Uint32Array(256);
  let sum = 0;
  for (const v of gray) { hist[v]++; sum += v; }
  let best = 0, at = 127, n = 0, part = 0;
  for (let t = 0; t < 255; t++) {
    n += hist[t]; part += t * hist[t];
    if (!n || n === gray.length) continue;
    const between = n * (gray.length - n) * (part / n - (sum - part) / (gray.length - n)) ** 2;
    if (between > best) { best = between; at = t; }
  }
  return at;
}

/** Spójne plamy pikseli, w których `ink` = 1. */
function blobs(ink: Uint8Array, W: number, H: number): Box[] {
  const left = ink.slice(), stack: number[] = [], out: Box[] = [];
  for (let s = 0; s < left.length; s++) {
    if (!left[s]) continue;
    const b = { x0: W, y0: H, x1: 0, y1: 0 };
    let area = 0;
    left[s] = 0; stack.push(s);
    while (stack.length) {
      const i = stack.pop()!, x = i % W, y = (i - x) / W;
      area++;
      b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y);
      for (let v = Math.max(0, y - 1); v <= Math.min(H - 1, y + 1); v++)
        for (let u = Math.max(0, x - 1); u <= Math.min(W - 1, x + 1); u++)
          if (left[v * W + u]) { left[v * W + u] = 0; stack.push(v * W + u); }
    }
    if (area >= 6) out.push(b);
  }
  return out;
}

/** Szuka największych wierszy cyfr i dzieli je na liczby. Mniejsze napisy, np. „MILLIVOLTS”, pomija. */
export function findNumbers(ink: Uint8Array, W: number, H: number): NumberBox[] {
  // Pas przy boku od góry do dołu to krawędź ekranu, nie jedynka.
  const all = blobs(ink, W, H).filter((b) => !(height(b) > H * 0.97 && (b.x0 === 0 || b.x1 === W - 1)));
  const tall = all.filter((b) => height(b) >= 14 && width(b) <= height(b) * 3 && width(b) >= height(b) * 0.06).sort((a, b) => a.x0 - b.x0);
  const rows: Box[][] = [];
  for (const b of tall) {
    // Sąsiad z lewej, nie cały wiersz: na przekrzywionym zdjęciu wiersz opada.
    const row = rows.find((r) => { const a = r.at(-1)!, k = height(a) / height(b); return k > 0.75 && k < 1.33 && level(a, b) > 0.6; });
    if (row) row.push(b); else rows.push([b]);
  }
  const size = (r: Box[]) => r.map(height).sort((a, b) => a - b)[r.length >> 1];
  const real = rows.filter((r) => r.length > 1 && r.some(single));
  const max = Math.max(0, ...real.map(size));
  const out: NumberBox[] = [];
  for (const row of real.filter((r) => size(r) > max * 0.7).sort((a, b) => a[0].y0 - b[0].y0)) {
    const h = size(row);
    // Kropka: mała plama przy dolnej krawędzi, między dwiema cyframi.
    const dotted = (a: Box, b: Box) => all.some((d) => height(d) < h * 0.3 && height(d) > h * 0.04
      && d.x0 > a.x1 - h * 0.1 && d.x1 < b.x0 + h * 0.1 && d.y0 > a.y0 + h * 0.65 && d.y1 < a.y1 + h * 0.15);
    const groups: { digits: Box[]; dot: number }[] = [];
    for (const b of row) {
      const g = groups.at(-1), a = g?.digits.at(-1);
      const gap = a ? b.x0 - a.x1 : Infinity;
      const dot = !!a && gap < h * 1.2 && dotted(a, b);
      if (g && (dot || gap < h * 0.6)) { if (dot) g.dot = g.digits.length; g.digits.push(b); } else groups.push({ digits: [b], dot: 0 });
    }
    for (const { digits, dot } of groups)
      out.push({ ...digits.reduce(join), digits, decimals: dot && digits.slice(dot).every(single) ? digits.length - dot : 0, sure: digits.every(single) });
  }
  return out;
}

/** Wycina zaznaczenie, zamienia je na ciemne cyfry na jasnym tle i znajduje w nim liczby. */
export function prepare(src: HTMLCanvasElement, r: Rect): { image: HTMLCanvasElement; numbers: NumberBox[] } {
  const scale = Math.min(4, 1000 / Math.max(r.w, r.h));
  const c = document.createElement('canvas');
  const w = c.width = Math.max(1, Math.round(r.w * scale)), h = c.height = Math.max(1, Math.round(r.h * scale));
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, w, h);
  const img = g.getImageData(0, 0, w, h), d = img.data;
  // Maksimum kanałów: kolorowe cyfry na czarnym ekranie pozostają jasne.
  const gray = new Uint8ClampedArray(w * h);
  for (let i = 0; i < gray.length; i++) gray[i] = Math.max(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
  const t = threshold(gray);
  // Jasne cyfry na ciemnym tle czy odwrotnie: wygrywa wariant, w którym widać więcej cyfr.
  const [light, dark] = [true, false].map((bright) => findNumbers(Uint8Array.from(gray, (v) => +(v > t === bright)), w, h));
  const weight = (n: NumberBox[]) => n.flatMap((x) => x.digits.filter(single)).reduce((sum, b) => sum + height(b), 0);
  const bright = weight(light) >= weight(dark);
  let lo = 0, hi = 0, nl = 0, nh = 0;
  for (const v of gray) if (v > t) { hi += v; nh++; } else { lo += v; nl++; }
  lo /= nl || 1; hi /= nh || 1;
  for (let i = 0; i < gray.length; i++) {
    // Z zapasem na szum: tło ma być czysto białe, cyfry czysto czarne.
    const v = Math.min(1, Math.max(0, ((gray[i] - lo) / (hi - lo || 1) - 0.2) / 0.6)) * 255;
    d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = bright ? 255 - v : v;
  }
  g.putImageData(img, 0, 0);
  return { image: c, numbers: bright ? light : dark };
}

/** Wycinek w stałej wysokości, z białym marginesem, taki jak lubi OCR. */
function crop(src: HTMLCanvasElement, b: Box, stretch: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const h = 48, k = h / height(b), m = 16, w = Math.round(width(b) * k * stretch);
  c.width = w + 2 * m; c.height = h + 2 * m;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, b.x0, b.y0, width(b), height(b), m, m, w, h);
  return c;
}

export async function readNumbers(src: HTMLCanvasElement, r: Rect): Promise<string[]> {
  const w = await getWorker();
  const { image, numbers } = prepare(src, r);
  const read = async (b: Box, mode: PSM, stretch: number) => {
    await w.setParameters({ tessedit_pageseg_mode: mode });
    return (await w.recognize(crop(image, b, stretch))).data.text;
  };
  const shape = (d: Box) => width(d) / height(d);
  const widest = Math.max(0, ...numbers.flatMap((n) => n.digits).filter(single).map(shape));
  // Cyfry na handsecie są bardzo wąskie i OCR myli np. 7 z 1. Czyta je więc w trzech szerokościach.
  const full = Math.min(2, Math.max(1, 0.62 / widest));
  const out: string[] = [];
  for (const n of numbers.slice(0, 12)) {
    const texts: string[] = [];
    for (const s of new Set([1, (1 + full) / 2, full])) texts.push(await read(n, PSM.SINGLE_LINE, s));
    const count = n.digits.length;
    const fits = (t: string) => (n.sure ? t.length === count : t.length > count);
    let good = texts.map((t) => t.replace(/\D/g, '')).filter(fits);
    // OCR gubi czasem wąskie jedynki. Gdy cyfr jest za każdym razem mniej lub więcej, niż widać, czyta każdą osobno.
    if (!good.length && n.sure) {
      let t = '';
      for (const d of n.digits) t += (await read(d, PSM.SINGLE_CHAR, (1 + full) / 2)).replace(/\D/g, '').slice(0, 1);
      good = [t].filter(fits);
    }
    if (!good.length) { out.push(...extractNumbers(texts[0])); continue; }
    // Każdą cyfrę wybiera większość odczytów. Cyfra dużo węższa od pozostałych to zawsze 1.
    const digits = !n.sure ? good[0] : n.digits.map((d, i) => {
      const all = good.map((t) => t[i]), wide = all.filter((v) => v !== '1');
      // W wąskim kroju cyfra pełnej szerokości nie jest jedynką, o ile choć jeden odczyt widzi co innego.
      const votes = full > 1.2 && shape(d) > widest * 0.85 && wide.length ? wide : all;
      return shape(d) < widest * 0.72 ? '1' : votes.reduce((a, b) => (votes.filter((v) => v === b).length > votes.filter((v) => v === a).length ? b : a));
    }).join('');
    // Przecinek stoi tam, gdzie widać kropkę na zdjęciu, a gdy jest rozmyta, tam, gdzie odczytał ją OCR.
    const seen = texts.flatMap(extractNumbers).find((t) => t.includes(',') && t.length === digits.length + 1);
    const decimals = n.decimals || (seen ? digits.length - seen.indexOf(',') : 0);
    out.push(decimals ? `${digits.slice(0, -decimals)},${digits.slice(-decimals)}` : digits);
  }
  return out;
}
