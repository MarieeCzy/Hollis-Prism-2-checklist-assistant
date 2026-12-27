import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { fmtNum, hm } from './numbers';

export const HOLD_MS = 1500;

/** Działa dopiero po nieprzerwanym przytrzymaniu. Puszczenie wcześniej niczego nie zmienia. */
export function HoldButton({ class: cls = '', onDone, children }: { class?: string; onDone: () => void; children: ComponentChildren }) {
  const [down, setDown] = useState(false);
  const timer = useRef<number | null>(null);
  const done = useRef(onDone);
  done.current = onDone;
  const stop = () => {
    if (timer.current != null) clearTimeout(timer.current);
    timer.current = null;
    setDown(false);
  };
  const start = () => {
    if (timer.current != null) return;
    setDown(true);
    timer.current = window.setTimeout(() => { stop(); done.current(); }, HOLD_MS);
  };
  useEffect(() => {
    document.addEventListener('visibilitychange', stop);
    return () => { document.removeEventListener('visibilitychange', stop); if (timer.current != null) clearTimeout(timer.current); };
  }, []);
  const isKey = (e: KeyboardEvent) => e.key === ' ' || e.key === 'Enter';
  return <button class={`primary hold ${cls} ${down ? 'down' : ''}`} style={{ '--hold': `${HOLD_MS}ms` }}
    onPointerDown={(e) => { if (e.isPrimary && e.button === 0) start(); }} onPointerUp={stop} onPointerCancel={stop} onPointerLeave={stop}
    onKeyDown={(e) => { if (isKey(e)) { e.preventDefault(); if (!e.repeat) start(); } }} onKeyUp={(e) => { if (isKey(e)) stop(); }} onBlur={stop}
    onContextMenu={(e) => e.preventDefault()}>
    <span>{children}<small>{down ? 'trzymaj…' : `przytrzymaj ${fmtNum(HOLD_MS / 1000)} s`}</small></span>
  </button>;
}

const ROW = 40;

function Wheel({ label, unit, count, value, onPick }: { label: string; unit: string; count: number; value: number; onPick: (n: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const settle = useRef(0);
  useLayoutEffect(() => { box.current!.scrollTop = value * ROW; }, []);
  useEffect(() => () => clearTimeout(settle.current), []);
  const at = () => Math.min(count - 1, Math.max(0, Math.round(box.current!.scrollTop / ROW)));
  const to = (n: number) => box.current!.scrollTo({ top: Math.min(count - 1, Math.max(0, n)) * ROW, behavior: 'smooth' });
  return <div class="wheel">
    <div ref={box} tabIndex={0} role="spinbutton" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={count - 1} aria-valuetext={`${value} ${unit}`}
      onScroll={() => { const n = at(); if (n !== value) onPick(n); clearTimeout(settle.current); settle.current = window.setTimeout(() => { if (box.current) onPick(at()); }, 120); }}
      onKeyDown={(e) => { const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (d) { e.preventDefault(); to(value + d); } }}>
      {Array.from({ length: count }, (_, n) => <div key={n} class={n === value ? 'on' : ''} onClick={() => to(n)}>{n}</div>)}
    </div>
    <span>{unit}</span>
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

/** Pole czasu, które zamiast klawiatury otwiera rolki. */
export function TimeField({ label, value, onChange }: { label: string; value: number | null; onChange: (min: number | null) => void }) {
  const [draft, setDraft] = useState<number | null>(null);
  const close = () => setDraft(null);
  return <div class="field">{label}
    <button class="value" aria-label={`${label}: ${value == null ? 'wybierz' : hm(value)}`} onClick={() => setDraft(value ?? 0)}>{value == null ? 'Wybierz' : hm(value)}</button>
    {draft != null && <div class="overlay" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div class="dialog" role="dialog" aria-modal="true" aria-label={label}>
        <h2>{label}</h2>
        <TimeWheels value={draft} onChange={setDraft} />
        <button class="primary" onClick={() => { onChange(draft); close(); }}>Zapisz: {hm(draft)}</button>
        <div class="pair"><button onClick={close}>Anuluj</button>{value != null && <button onClick={() => { onChange(null); close(); }}>Wyczyść</button>}</div>
      </div>
    </div>}
  </div>;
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
