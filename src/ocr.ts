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
    await w.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE, tessedit_char_whitelist: '0123456789.,' });
    return w;
  })();
  worker.catch(() => { worker = null; });
  return worker;
}

export interface Rect { x: number; y: number; w: number; h: number }

/** Wycina zaznaczenie i zamienia je na ciemny tekst na jasnym tle. */
export function prepare(src: HTMLCanvasElement, r: Rect): HTMLCanvasElement {
  const scale = Math.min(4, 1000 / Math.max(r.w, r.h));
  const pad = 24;
  const c = document.createElement('canvas');
  const w = Math.max(1, Math.round(r.w * scale)), h = Math.max(1, Math.round(r.h * scale));
  c.width = w + 2 * pad; c.height = h + 2 * pad;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, r.x, r.y, r.w, r.h, pad, pad, w, h);
  const img = g.getImageData(pad, pad, w, h);
  const d = img.data;
  const gray = new Uint8ClampedArray(w * h);
  const hist = new Uint32Array(256);
  // Maksimum kanałów: kolorowe cyfry na czarnym ekranie pozostają jasne.
  for (let i = 0; i < gray.length; i++) hist[(gray[i] = Math.max(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]))]++;
  const pct = (p: number) => { let n = 0; for (let v = 0; v < 256; v++) if ((n += hist[v]) >= p * gray.length) return v; return 255; };
  const lo = pct(0.02), hi = Math.max(lo + 1, pct(0.98));
  const dark = pct(0.5) < (lo + hi) / 2;
  for (let i = 0; i < gray.length; i++) {
    let v = ((gray[i] - lo) / (hi - lo)) * 255;
    if (dark) v = 255 - v;
    d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
  }
  g.putImageData(img, pad, pad);
  return c;
}

/** Dzieli obraz na osobne liczby. Bez tego OCR potrafi skleić sąsiednie, np. „10,2 11,3” w „10,211”. */
export function split(c: HTMLCanvasElement): Rect[] {
  const { width: W, height: H } = c;
  const d = c.getContext('2d')!.getImageData(0, 0, W, H).data;
  const ink = (x: number, y: number) => d[(y * W + x) * 4] < 110;
  /** Odcinki z tuszem wzdłuż osi, rozdzielone przerwą co najmniej `gap`. */
  const runs = (r: Rect, vertical: boolean, gap: number) => {
    const [n, m] = vertical ? [r.h, r.w] : [r.w, r.h];
    const out: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      let count = 0;
      for (let j = 0; j < m; j++) if (vertical ? ink(r.x + j, r.y + i) : ink(r.x + i, r.y + j)) count++;
      if (count < 2) continue;
      const last = out.at(-1);
      if (last && i - last[1] <= gap) last[1] = i; else out.push([i, i]);
    }
    return out;
  };
  const parts: Rect[] = [];
  for (const [y0, y1] of runs({ x: 0, y: 0, w: W, h: H }, true, 3)) {
    const row = { x: 0, y: y0, w: W, h: y1 - y0 + 1 };
    if (row.h < 12) continue;
    for (const [x0, x1] of runs(row, false, row.h * 0.4)) if (x1 - x0 > 3) parts.push({ x: x0, y: y0, w: x1 - x0 + 1, h: row.h });
  }
  return parts;
}

export async function readNumbers(src: HTMLCanvasElement, r: Rect): Promise<string[]> {
  const w = await getWorker();
  const ready = prepare(src, r);
  const out: string[] = [];
  for (const p of split(ready).slice(0, 12)) {
    const c = document.createElement('canvas');
    const h = 48, k = h / p.h, m = 16;
    c.width = Math.round(p.w * k) + 2 * m; c.height = h + 2 * m;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(ready, p.x, p.y, p.w, p.h, m, m, Math.round(p.w * k), h);
    const { data } = await w.recognize(c);
    out.push(...extractNumbers(data.text));
  }
  return out;
}
