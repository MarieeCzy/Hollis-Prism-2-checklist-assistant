import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { checkSound, tick } from './device';
import { hm } from './numbers';

const FILL_MS = 380;
/** Drugie z szybkich stuknięć nie może potwierdzić kolejnego punktu. */
const GUARD_MS = 300;

/** Zwykłe dotknięcie: przycisk szybko wypełnia się zielenią i dopiero wtedy działa. */
export function DoneButton({ class: cls = '', blocked, onDone, children }: { class?: string; blocked?: string; onDone: () => void; children: ComponentChildren }) {
  const [going, setGoing] = useState(false);
  const timer = useRef(0);
  const born = useRef(Date.now());
  useEffect(() => () => clearTimeout(timer.current), []);
  const go = () => {
    if (going || Date.now() - born.current < GUARD_MS) return;
    setGoing(true);
    checkSound();
    timer.current = window.setTimeout(onDone, FILL_MS);
  };
  return <button class={`primary done ${cls} ${going ? 'going' : ''}`} style={{ '--fill': `${FILL_MS}ms` }} disabled={!!blocked} onClick={go}>
    <span>{children}{blocked && <small>{blocked}</small>}</span>
  </button>;
}

const ROW = 40;

function Wheel({ label, unit, count, value, onPick }: { label: string; unit: string; count: number; value: number; onPick: (n: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const settle = useRef(0);
  const last = useRef(value);
  useLayoutEffect(() => { box.current!.scrollTop = value * ROW; }, []);
  useEffect(() => () => clearTimeout(settle.current), []);
  const at = () => Math.min(count - 1, Math.max(0, Math.round(box.current!.scrollTop / ROW)));
  const to = (n: number) => box.current!.scrollTo({ top: Math.min(count - 1, Math.max(0, n)) * ROW, behavior: 'smooth' });
  return <div class="wheel">
    <div ref={box} tabIndex={0} role="spinbutton" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={count - 1} aria-valuetext={`${value} ${unit}`}
      onScroll={() => { const n = at(); if (n !== last.current) { last.current = n; tick(); onPick(n); } clearTimeout(settle.current); settle.current = window.setTimeout(() => { if (box.current) onPick(at()); }, 120); }}
      onKeyDown={(e) => { const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (d) { e.preventDefault(); to(value + d); } }}>
      {Array.from({ length: count }, (_, n) => <div key={n} class={n === value ? 'on' : ''} onClick={() => to(n)}>{n}</div>)}
    </div>
    {unit && <span>{unit}</span>}
  </div>;
}

/** Czas w minutach wybierany dwiema rolkami. */
export function TimeWheels({ value, onChange }: { value: number; onChange: (min: number) => void }) {
  const cur = useRef({ h: Math.floor(value / 60), m: value % 60 });
  const pick = (part: Partial<{ h: number; m: number }>) => { Object.assign(cur.current, part); onChange(cur.current.h * 60 + cur.current.m); };
  return <div class="wheels">
    <Wheel label="Godziny" unit="h" count={13} value={cur.current.h} onPick={(h) => pick({ h })} />
    <Wheel label="Minuty" unit="min" count={60} value={cur.current.m} onPick={(m) => pick({ m })} />
  </div>;
}

/** Ciśnienie 0–399 bar, osobna rolka na każdą cyfrę. */
export function BarWheels({ value, onChange }: { value: number; onChange: (bar: number) => void }) {
  const cur = useRef([Math.floor(value / 100), Math.floor(value / 10) % 10, value % 10]);
  const pick = (i: number, n: number) => { cur.current[i] = n; const [a, b, c] = cur.current; onChange(a * 100 + b * 10 + c); };
  return <div class="wheels bar">
    {['Setki', 'Dziesiątki', 'Jedności'].map((label, i) => <Wheel key={label} label={label} unit={i === 2 ? 'bar' : ''} count={i ? 10 : 4} value={cur.current[i]} onPick={(n) => pick(i, n)} />)}
  </div>;
}

/** Pole, które zamiast klawiatury otwiera rolki. */
export function WheelField({ kind, label, value, start = 0, disabled, onChange }: {
  kind: 'time' | 'bar'; label: string; value: number | null; start?: number; disabled?: boolean; onChange: (n: number | null) => void;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  const show = kind === 'time' ? hm : (n: number) => `${n} bar`;
  const Wheels = kind === 'time' ? TimeWheels : BarWheels;
  const close = () => setDraft(null);
  return <div class="field">{label}
    <button class="value" disabled={disabled} aria-label={`${label}: ${value == null ? 'wybierz' : show(value)}`} onClick={() => setDraft(value ?? start)}>{value == null ? 'Wybierz' : show(value)}</button>
    {draft != null && <div class="overlay" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div class="dialog" role="dialog" aria-modal="true" aria-label={label}>
        <h2>{label}</h2>
        <Wheels value={draft} onChange={setDraft} />
        <button class="primary" onClick={() => { onChange(draft); close(); }}>Zapisz: {show(draft)}</button>
        <div class="pair"><button onClick={close}>Anuluj</button>{value != null && <button onClick={() => { onChange(null); close(); }}>Wyczyść</button>}</div>
      </div>
    </div>}
  </div>;
}

export function Mark({ checked, disabled, onChange, children }: { checked: boolean; disabled?: boolean; onChange: (on: boolean) => void; children: ComponentChildren }) {
  return <label class="mark-row"><input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => { if (e.currentTarget.checked) checkSound(); onChange(e.currentTarget.checked); }} /><span>{children}</span></label>;
}

const OPEN = -84;

/** Wiersz przesuwany w lewo, który odsłania przycisk usuwania. */
export function SwipeRow({ onDelete, deleteLabel, icon, children }: { onDelete: () => void; deleteLabel: string; icon: ComponentChildren; children: ComponentChildren }) {
  const [x, setX] = useState(0);
  const [drag, setDrag] = useState(false);
  const from = useRef<{ x: number; y: number; base: number } | null>(null);
  const moved = useRef(false);
  const end = () => { from.current = null; if (drag) { setDrag(false); setX(x < OPEN / 2 ? OPEN : 0); } };
  return <div class="swipe">
    <button class="trash" aria-label={deleteLabel} onFocus={() => setX(OPEN)} onBlur={() => setX(0)} onClick={onDelete}>{icon}</button>
    <div class={drag ? 'front drag' : 'front'} style={{ transform: `translateX(${x}px)` }}
      onPointerDown={(e) => { from.current = { x: e.clientX, y: e.clientY, base: x }; moved.current = false; }}
      onPointerMove={(e) => {
        const f = from.current;
        if (!f) return;
        const dx = e.clientX - f.x;
        if (!drag) {
          if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(e.clientY - f.y)) return;
          setDrag(true); moved.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
        }
        setX(Math.min(0, Math.max(OPEN, f.base + dx)));
      }}
      onPointerUp={end} onPointerCancel={end}
      onClickCapture={(e) => { if (moved.current || x) { e.stopPropagation(); e.preventDefault(); if (!moved.current) setX(0); moved.current = false; } }}>
      {children}
    </div>
  </div>;
}
