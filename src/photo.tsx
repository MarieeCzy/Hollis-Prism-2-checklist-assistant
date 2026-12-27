import { useEffect, useRef, useState } from 'preact/hooks';
import { ValueInput } from './app';
import type { Field } from './checklist';
import { checkSound } from './device';
import { checkValue } from './numbers';
import { readNumbers, type Rect } from './ocr';

const MAX_SIDE = 2000;

/** Zdjęcie → zaznaczenie → propozycje → potwierdzenie każdej wartości. Zdjęcie nie jest zapisywane. */
export function PhotoReader({ fields, onSave, onClose }: { fields: Field[]; onSave: (v: Record<string, string>) => void; onClose: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const image = useRef<HTMLCanvasElement | null>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [rect, setRect] = useState<Rect | null>(null);
  const [state, setState] = useState<'idle' | 'reading' | 'done' | 'error'>('idle');
  const [found, setFound] = useState<string[]>([]);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [ok, setOk] = useState<Record<string, boolean>>({});
  const [focus, setFocus] = useState(fields[0].key);

  useEffect(() => {
    document.body.classList.add('modal');
    return () => document.body.classList.remove('modal');
  }, []);

  const load = async (file?: File) => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const s = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      image.current = c;
      setRect(null); setFound([]); setVals({}); setOk({}); setState('idle'); setLoaded(true);
    } catch { setState('error'); } finally { URL.revokeObjectURL(url); }
  };

  useEffect(() => {
    const c = canvas.current, src = image.current;
    if (!c || !src) return;
    if (c.width !== src.width || c.height !== src.height) { c.width = src.width; c.height = src.height; }
    const g = c.getContext('2d')!;
    g.drawImage(src, 0, 0);
    if (!rect) return;
    g.fillStyle = 'rgba(0,0,0,.55)';
    g.fillRect(0, 0, c.width, c.height);
    if (rect.w && rect.h) g.drawImage(src, rect.x, rect.y, rect.w, rect.h, rect.x, rect.y, rect.w, rect.h);
    g.strokeStyle = '#ffd400'; g.lineWidth = Math.max(3, c.width / 200);
    g.strokeRect(rect.x, rect.y, rect.w, rect.h);
  });

  const at = (e: PointerEvent) => {
    const c = canvas.current!, b = c.getBoundingClientRect();
    const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v));
    return { x: clamp((e.clientX - b.left) * c.width / b.width, c.width), y: clamp((e.clientY - b.top) * c.height / b.height, c.height) };
  };
  const usable = !!rect && rect.w > 15 && rect.h > 15;

  const read = async () => {
    setState('reading');
    try {
      const nums = await readNumbers(image.current!, rect!);
      setFound(nums);
      // Wartości trafiają do pól same tylko wtedy, gdy ich liczba się zgadza.
      if (nums.length === fields.length) setVals(Object.fromEntries(fields.map((f, i) => [f.key, nums[i]])));
      setOk({});
      setState('done');
    } catch { setState('error'); }
  };
  const set = (k: string, v: string) => { setVals((o) => ({ ...o, [k]: v })); setOk((o) => ({ ...o, [k]: false })); };
  const chosen = fields.filter((f) => ok[f.key]);

  return <div class="sheet" role="dialog" aria-modal="true" aria-label="Odczyt ze zdjęcia"><div>
    <h1>Odczyt ze zdjęcia</h1>
    <label class={`button ${loaded ? '' : 'primary'}`}>{loaded ? 'Zrób nowe zdjęcie' : 'Zrób zdjęcie'}
      <input type="file" accept="image/*" capture="environment" onChange={(e) => { void load(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} />
    </label>
    {loaded && <>
      <p>Zaznacz palcem same liczby, najlepiej jeden wiersz.</p>
      <canvas ref={canvas}
        onPointerDown={(e) => { canvas.current!.setPointerCapture(e.pointerId); drag.current = at(e); setRect({ ...drag.current, w: 0, h: 0 }); }}
        onPointerMove={(e) => {
          const a = drag.current; if (!a) return;
          const b = at(e);
          setRect({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
        }}
        onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} />
      <button class="primary" disabled={!usable || state === 'reading'} onClick={read}>{state === 'reading' ? 'Odczytuję…' : 'Odczytaj liczby'}</button>
    </>}
    {state === 'error' && <p class="alert" role="alert">Nie udało się odczytać zdjęcia. Wpisz wartości ręcznie.</p>}
    {state === 'done' && <>
      <p class="gap"><b>Porównaj każdą liczbę z wyświetlaczem.</b> Odczyt może zgubić przecinek lub pomylić cyfrę. Zapiszą się tylko wartości, które zaznaczysz jako zgodne.</p>
      {found.length === 0 ? <p>Nie znaleziono liczb. Zaznacz mniejszy fragment albo wpisz je ręcznie.</p>
        : found.length !== fields.length && <><p>Znalezione liczby. Wybierz pole, potem liczbę:</p>
          <div class="chips">{found.map((n, i) => <button key={i} onClick={() => set(focus, n)}>{n}</button>)}</div></>}
      {fields.map((f) => <div key={f.key} class={`review ${focus === f.key ? 'focus' : ''}`}>
        <ValueInput field={f} value={vals[f.key] ?? ''} onInput={(v) => set(f.key, v)} onFocus={() => setFocus(f.key)} />
        <label class="agree"><input type="checkbox" checked={!!ok[f.key]} disabled={['empty', 'invalid'].includes(checkValue(f, vals[f.key]))}
          onChange={(e) => { const c = e.currentTarget.checked; if (c) checkSound(); setOk((o) => ({ ...o, [f.key]: c })); }} /> Zgadza się</label>
      </div>)}
      <button class="primary" disabled={!chosen.length} onClick={() => onSave(Object.fromEntries(chosen.map((f) => [f.key, vals[f.key].trim()])))}>
        Zapisz zgodne ({chosen.length})
      </button>
    </>}
    <button class="quiet" onClick={onClose}>Anuluj</button>
  </div></div>;
}
