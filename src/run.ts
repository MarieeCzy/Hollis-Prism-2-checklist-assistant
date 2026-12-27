import { POINTS, POINT_BY_ID, SECURE, allFields } from './checklist';
import { checkValue } from './numbers';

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
  header: { name: string; date: string; before?: 'yes' | 'no'; scrubber?: 'new' | 'used' };
  dive?: 'now' | 'later';
  checks: Record<string, { at: number; outOfRange?: boolean }>;
  values: Record<string, { v: string; photo?: boolean }>;
  notes: Record<string, string>;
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
}

export const emptyDB = (): DB => ({ v: 1, active: null, history: [], settings: { sensors: 3, name: '' } });

export function newRun(now: number, date: string, settings: DB['settings']): Run {
  return {
    id: `${now}`, startedAt: now, pos: 'header', sensors: settings.sensors,
    header: { name: settings.name, date }, checks: {}, values: {}, notes: {}, timers: {}, pauses: [],
  };
}

const MAIN = POINTS.filter((p) => !p.step.final).map((p) => p.point.id);
const FINAL = POINTS.filter((p) => p.step.final).map((p) => p.point.id);

/** Kolejne ekrany. Dalszy ciąg zależy od decyzji po kroku 14. */
export function sequence(run: Run): string[] {
  const base = ['header', ...MAIN, 'decision'];
  if (run.dive === 'now') return [...base, ...FINAL, 'summary'];
  if (run.dive === 'later') return [...base, SECURE, 'summary'];
  return base;
}
export const toConfirm = (run: Run) => sequence(run).filter((id) => id === SECURE || POINT_BY_ID.has(id));
export const missing = (run: Run) => toConfirm(run).filter((id) => !run.checks[id]);
export const isComplete = (run: Run) => !!run.dive && missing(run).length === 0;

export function goTo(run: Run, pos: string, now: number) {
  if (!sequence(run).includes(pos)) return;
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
export function confirm(run: Run, now: number) {
  run.checks[run.pos] = { at: now, ...(outOfRange(run, run.pos) && { outOfRange: true }) };
  move(run, 1, now);
}
export function decide(run: Run, dive: 'now' | 'later', now: number) {
  if (run.dive !== dive) {
    // Zmiana decyzji: potwierdzenia z tej gałęzi mogą być nieaktualne, więc zaczyna się ją od nowa.
    for (const id of dive === 'now' ? FINAL : [SECURE]) { delete run.checks[id]; delete run.timers[id]; }
    run.dive = dive;
  }
  goTo(run, dive === 'now' ? FINAL[0] : SECURE, now);
}

export function startTimer(run: Run, id: string, now: number) { run.timers[id] = { startedAt: now }; }
export function stopTimer(run: Run, id: string, now: number, interrupted = false) {
  const t = run.timers[id];
  if (!t || t.elapsed != null) return;
  t.elapsed = Math.max(0, now - t.startedAt);
  if (interrupted) t.interrupted = true;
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

export function recordedValues(run: Run) {
  return allFields(run.sensors).filter(({ field }) => run.values[field.key]?.v.trim());
}
