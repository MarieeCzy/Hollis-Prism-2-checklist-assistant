import type { Field } from './checklist';

/** Przyjmuje przecinek lub kropkę. Zwraca null, gdy to nie jest liczba. */
export function parseNum(s: string): number | null {
  const t = s.trim();
  return /^\d+([.,]\d+)?$/.test(t) ? Number(t.replace(',', '.')) : null;
}
export const fmtNum = (n: number) => String(n).replace('.', ',');

export function limitText(f: Field): string {
  if (f.min != null && f.max != null) return `${fmtNum(f.min)}–${fmtNum(f.max)} ${f.unit}`;
  if (f.min != null) return `≥ ${fmtNum(f.min)} ${f.unit}`;
  return '';
}
export type Check = 'empty' | 'invalid' | 'out' | 'ok';
export function checkValue(f: Field, s: string | undefined): Check {
  if (!s?.trim()) return 'empty';
  const n = parseNum(s);
  if (n == null) return 'invalid';
  if ((f.min != null && n < f.min) || (f.max != null && n > f.max)) return 'out';
  return 'ok';
}
/** Liczby z tekstu OCR, bez zgadywania zgubionych przecinków. */
export const extractNumbers = (text: string) =>
  (text.match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => n.replace('.', ','));

export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
export function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24, m = Math.floor(s / 60) % 60;
  if (d) return `${d} d ${h} h`;
  if (h) return `${h} h ${m} min`;
  if (m) return `${m} min ${s % 60} s`;
  return `${s} s`;
}
/** Minuty jako „4 h 30 min”. */
export const hm = (min: number) => [min >= 60 && `${Math.floor(min / 60)} h`, (min % 60 || min < 60) && `${min % 60} min`].filter(Boolean).join(' ');
/** Wartość z jednostką do pokazania. Czas jest zapisany w minutach. */
export function showValue(f: Field, v: string): string {
  const n = parseNum(v);
  return f.unit === 'min' && n != null ? hm(n) : `${v} ${f.unit}`;
}
const two = (n: number) => String(n).padStart(2, '0');
export const time = (t: number) => { const d = new Date(t); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
export const isoDate = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
export const dateTime = (t: number) => { const d = new Date(t); return `${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()}, ${time(t)}`; };
