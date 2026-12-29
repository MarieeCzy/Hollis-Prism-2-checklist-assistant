import { POINTS, POINT_BY_ID, SECURE, allFields } from './checklist';
import { checkValue, parseNum } from './numbers';

export const HISTORY_LIMIT = 20;

export interface TimerRec {
  startedAt: number;
  elapsed?: number; // ustawione po zatrzymaniu
  interrupted?: boolean; // zatrzymany przez pauzę lub zamknięcie aplikacji
  background?: boolean; // aplikacja była w tle podczas pomiaru
}
export interface Pause { from: number; to?: number; pos: string }
export interface Run {
  id: string;
  startedAt: number;
  endedAt?: number;
  outcome?: 'finished' | 'aborted';
  pos: string;
  sensors: number;
  /** Brak `place` = aplikacja jeszcze nie próbowała ustalić miejsca. */
  header: { name: string; date: string; place?: string; before?: 'yes' | 'no'; scrubber?: 'new' | 'used' };
  /** now = kroki 15–20, end = zakończenie po kroku 14. later zostało tylko w listach ze starszej wersji. */
  dive?: 'now' | 'end' | 'later';
  checks: Record<string, { at: number; outOfRange?: boolean }>;
  /** Punkty minięte bez potwierdzenia. Brak pola w listach ze starszej wersji. */
  skipped?: Record<string, true>;
  values: Record<string, { v: string; photo?: boolean }>;
  /** Znaczniki aplikacji: `${punkt}:${klucz}`. Brak pola w listach ze starszej wersji. */
  marks?: Record<string, true>;
  notes: Record<string, string>;
  /** Kroki, których okienko z podpunktami już się pokazało. Brak pola w listach ze starszej wersji. */
  seen?: Record<number, true>;
  /** Lista była już w historii i została z niej wznowiona. */
  reopened?: true;
  timers: Record<string, TimerRec>;
  pauses: Pause[];
}
export interface DB { v: 1; active: Run | null; history: Run[]; settings: Settings }
export interface Settings {
  sensors: number;
  name: string;
  /** Brak wyboru = ciemny. */
  theme?: 'light' | 'dark';
  /** Brak wyboru = blokada wygaszania włączona. */
  keepAwake?: boolean;
  /** Maksymalny czas scrubbera w minutach, podany przez nurka. Brak = aplikacja musi o niego zapytać. */
  scrubberMax?: number;
  /** Ulubione lokalizacje, alfabetycznie. */
  places?: string[];
}

export const emptyDB = (): DB => ({ v: 1, active: null, history: [], settings: { sensors: 3, name: '' } });

export function newRun(now: number, date: string, settings: DB['settings']): Run {
  return {
    id: `${now}`, startedAt: now, pos: 'header', sensors: settings.sensors,
    header: { name: settings.name, date }, checks: {},
    values: settings.scrubberMax ? { scrubTotal: { v: String(settings.scrubberMax) } } : {}, notes: {}, timers: {}, pauses: [],
  };
}

const MAIN = POINTS.filter((p) => !p.step.final).map((p) => p.point.id);
const FINAL = POINTS.filter((p) => p.step.final).map((p) => p.point.id);

/** Kolejne ekrany. Kroki 15–20 są opcjonalne, wybór jest po kroku 14. */
export function sequence(run: Run): string[] {
  const base = ['header', ...MAIN, 'decision'];
  if (run.dive === 'now') return [...base, ...FINAL, 'summary'];
  if (run.dive === 'end') return [...base, 'summary'];
  if (run.dive === 'later') return [...base, SECURE, 'summary'];
  return base;
}
export const toConfirm = (run: Run) => sequence(run).filter((id) => id === SECURE || POINT_BY_ID.has(id));
export const missing = (run: Run) => toConfirm(run).filter((id) => !run.checks[id]);
export const wasSkipped = (run: Run, id: string) => !!run.skipped?.[id] && !run.checks[id];
export const skipped = (run: Run) => toConfirm(run).filter((id) => wasSkipped(run, id));
/** Świadomie pominięte kroki 15–20 nie czynią listy niepełną. */
export const withoutFinal = (run: Run) => run.dive === 'end' || run.dive === 'later';
export const isComplete = (run: Run) => !!run.dive && missing(run).length === 0;

export function goTo(run: Run, pos: string, now: number) {
  const seq = sequence(run);
  if (!seq.includes(pos)) return;
  // Przejście w przód (także skokiem z listy) oznacza wszystkie minięte, niepotwierdzone punkty.
  const here = seq.indexOf(run.pos);
  for (const id of here < 0 ? [] : seq.slice(here, seq.indexOf(pos)))
    if ((id === SECURE || POINT_BY_ID.has(id)) && !run.checks[id]) (run.skipped ??= {})[id] = true;
  if (pos !== run.pos) stopTimer(run, run.pos, now);
  run.pos = pos;
}
export function move(run: Run, by: 1 | -1, now: number) {
  const seq = sequence(run);
  const next = seq[seq.indexOf(run.pos) + by];
  if (next) goTo(run, next, now);
}
export function outOfRange(run: Run, id: string): boolean {
  return (POINT_BY_ID.get(id)?.point.fields?.(run.sensors) ?? []).some((f) => checkValue(f, run.values[f.key]?.v) === 'out');
}
export const OK = 'ok';
export const marked = (run: Run, id: string, key: string) => !!run.marks?.[`${id}:${key}`];
/** Czego brakuje do potwierdzenia punktu; null, gdy można potwierdzić. */
export function blocker(run: Run, id: string): string | null {
  const p = POINT_BY_ID.get(id)?.point;
  if (p?.marks && !p.marks.every((m) => marked(run, id, m.key))) return p.marks.length > 1 ? 'zaznacz oba pola' : 'najpierw zaznacz pole';
  if (p?.okMark && !marked(run, id, OK)
    && !p.fields!(run.sensors).every((f) => ['ok', 'out'].includes(checkValue(f, run.values[f.key]?.v)))) return 'zaznacz pole lub podaj wszystkie wartości';
  return null;
}
/** Po zmianie danych potwierdzenie zostaje tylko wtedy, gdy nadal jest nimi poparte. */
function recheck(run: Run, id: string) {
  const c = run.checks[id];
  if (c && (blocker(run, id) || outOfRange(run, id) !== !!c.outOfRange)) delete run.checks[id];
}
export function setMark(run: Run, id: string, key: string, on: boolean) {
  if (on) (run.marks ??= {})[`${id}:${key}`] = true; else delete run.marks?.[`${id}:${key}`];
  recheck(run, id);
}
export function setValue(run: Run, key: string, v: string | null, photo = false) {
  if (v == null) delete run.values[key]; else run.values[key] = { v, ...(photo && { photo }) };
  recheck(run, run.pos);
}
/** Nowy scrubber zaczyna od zera. Zmiana na używany usuwa to automatyczne zero. */
export function setScrubber(run: Run, kind?: 'new' | 'used') {
  run.header.scrubber = kind;
  if (kind === 'new') run.values.scrubUsed = { v: '0' };
  else if (run.values.scrubUsed?.v === '0') delete run.values.scrubUsed;
}

export function confirm(run: Run, now: number) {
  if (blocker(run, run.pos)) return;
  run.checks[run.pos] = { at: now, ...(outOfRange(run, run.pos) && { outOfRange: true }) };
  move(run, 1, now);
}
export function decide(run: Run, dive: 'now' | 'end', now: number) {
  if (run.dive !== dive) {
    // Wcześniejsze potwierdzenia kroków 15–20 mogą być nieaktualne, więc zaczyna się je od nowa.
    if (dive === 'now') for (const id of FINAL) { delete run.checks[id]; delete run.timers[id]; delete run.skipped?.[id]; }
    run.dive = dive;
  }
  goTo(run, dive === 'now' ? FINAL[0] : 'summary', now);
}

export function startTimer(run: Run, id: string, now: number) { run.timers[id] = { startedAt: now }; }
export function stopTimer(run: Run, id: string, now: number, interrupted = false) {
  const t = run.timers[id];
  if (!t || t.elapsed != null) return;
  t.elapsed = Math.max(0, now - t.startedAt);
  if (interrupted) t.interrupted = true;
}

/** Czego brakuje stoperowi do drukowanego minimum; null, gdy niczego albo gdy minimum nie ma. */
export function timerGap(run: Run, id: string, now: number): { state: 'none' | 'running' | 'short'; elapsed: number; min: number } | null {
  const sec = POINT_BY_ID.get(id)?.point.timer?.min;
  if (!sec) return null;
  const t = run.timers[id], min = sec * 1000;
  const elapsed = !t ? 0 : t.elapsed ?? Math.max(0, now - t.startedAt);
  return elapsed >= min ? null : { state: !t ? 'none' : t.elapsed == null ? 'running' : 'short', elapsed, min };
}

/** Po krótszej przerwie „Wznów” wraca prosto do punktu. */
export const SHORT_PAUSE_MS = 60_000;
export function shortPause(run: Run, now: number): boolean {
  const p = openPause(run);
  return !!p && now >= p.from && now - p.from < SHORT_PAUSE_MS;
}
export const openPause = (run: Run) => run.pauses.find((p) => p.to == null);
export function pause(run: Run, from: number) {
  if (openPause(run)) return;
  for (const id in run.timers) stopTimer(run, id, from, true);
  run.pauses.push({ from, pos: run.pos });
}
export function resume(run: Run, now: number) {
  const p = openPause(run);
  if (p) p.to = now;
}

export function finish(db: DB, now: number) {
  const run = db.active;
  if (!run) return;
  for (const id in run.timers) stopTimer(run, id, now);
  resume(run, now);
  run.endedAt = now;
  run.outcome = isComplete(run) ? 'finished' : 'aborted';
  db.history = [run, ...db.history].slice(0, HISTORY_LIMIT);
  db.active = null;
}

/** Wstrzymana lista znika na stałe, bez wpisu w historii. */
export function discard(db: DB) { db.active = null; }
/** Zakończona lista wraca z historii jako wstrzymana, z przerwą liczoną od jej zakończenia.
 *  Lista, która była wstrzymana, trafia na jej miejsce jako niepełna. */
export function reopen(db: DB, id: string, now: number) {
  const run = db.history.find((r) => r.id === id);
  if (!run) return;
  removeEntry(db, id);
  finish(db, now);
  run.pauses.push({ from: Math.min(run.endedAt ?? now, now), pos: run.pos });
  delete run.endedAt; delete run.outcome;
  run.reopened = true;
  db.active = run;
}
/** Okienko z podpunktami pokazuje się samo raz na listę, przy wejściu do kroku, który je ma. */
export function introDue(run: Run): boolean {
  const e = POINT_BY_ID.get(run.pos);
  return !!e?.point.letter && !run.seen?.[e.step.n];
}
export function introSeen(run: Run) {
  const e = POINT_BY_ID.get(run.pos);
  if (e) (run.seen ??= {})[e.step.n] = true;
}

/** Czas wykorzystany i pozostały względem limitu nurka, w minutach. */
export function scrubber(run: Run) {
  const total = parseNum(run.values.scrubTotal?.v ?? '');
  const used = parseNum(run.values.scrubUsed?.v ?? '');
  return { total, used, left: total != null && used != null ? total - used : null };
}
export function setScrubberMax(db: DB, min: number) {
  db.settings.scrubberMax = min;
  if (db.active) db.active.values.scrubTotal = { v: String(min) };
}
export function addPlace(db: DB, name: string) {
  const place = name.trim(), all = db.settings.places ?? [];
  if (!place || all.some((p) => p.toLowerCase() === place.toLowerCase())) return;
  db.settings.places = [...all, place].sort((a, b) => a.localeCompare(b, 'pl'));
}
export function removePlace(db: DB, name: string) { db.settings.places = db.settings.places?.filter((p) => p !== name); }
export function removeEntry(db: DB, id: string) { db.history = db.history.filter((r) => r.id !== id); }

export function recordedValues(run: Run) {
  return allFields(run.sensors).filter(({ field }) => run.values[field.key]?.v.trim());
}
