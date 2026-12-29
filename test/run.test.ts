import { describe, expect, it } from 'vitest';
import { HEADER_FIELDS, POINTS, POINT_BY_ID } from '../src/checklist';
import { checkValue, extractNumbers, hm, parseNum } from '../src/numbers';
import { OK, addPlace, blocker, confirm, decide, discard, emptyDB, finish, goTo, introDue, introSeen, isComplete, missing, move, newRun, openPause, pause, removeEntry, removePlace, reopen, resume, scrubber, sequence, setMark, setScrubber, setScrubberMax, setValue, skipped, shortPause, startTimer, stopTimer, timerGap, withoutFinal, type Run } from '../src/run';

const fresh = () => newRun(0, '2026-12-27', { sensors: 3, name: '' });
const field = (id: string, i = 0) => POINT_BY_ID.get(id)!.point.fields!(3)[i];

describe('limity z PDF', () => {
  it.each([
    [field('3A'), ['8,4', 'out'], ['8,5', 'ok'], ['14', 'ok'], ['14,1', 'out']],
    [field('9C'), ['40,5', 'out'], ['40.6', 'ok'], ['66,9', 'ok'], ['67', 'out']],
    [field('10D', 0), ['6,99', 'out'], ['7', 'ok']],
    [field('10D', 1), ['3,17', 'out'], ['3,18', 'ok']],
  ])('%o', (f, ...cases) => { for (const [v, r] of cases) expect(checkValue(f, v)).toBe(r); });
  it('nie ocenia wartości, dla których lista nie ma limitu', () => {
    for (const f of [...HEADER_FIELDS, ...POINT_BY_ID.get('5B')!.point.fields!(3)]) expect(checkValue(f, '99999')).toBe('ok');
  });
  it('czyta przecinek i kropkę, odrzuca resztę', () => {
    expect(parseNum('11,3')).toBe(11.3); expect(parseNum(' 11.3 ')).toBe(11.3);
    for (const s of ['', '1,2,3', '-1', 'abc', '1e3']) expect(parseNum(s)).toBeNull();
    expect(extractNumbers('10.2  11,3\n113.')).toEqual(['10,2', '11,3', '113']);
  });
});

/** Spełnia wymagania punktu, żeby dało się go potwierdzić. */
const done = (r: Run, now: number) => {
  const p = POINT_BY_ID.get(r.pos)?.point;
  for (const m of p?.marks ?? []) setMark(r, r.pos, m.key, true);
  if (p?.okMark) setMark(r, r.pos, OK, true);
  confirm(r, now);
};

describe('przebieg', () => {
  it('punkt 2 wymaga obu butli, a 4 znacznika baterii', () => {
    const r = fresh(); goTo(r, '2', 0); confirm(r, 1); expect(r.pos).toBe('2');
    setMark(r, '2', 'o2', true); confirm(r, 1); expect(r.pos).toBe('2');
    setMark(r, '2', 'dil', true); confirm(r, 1); expect(r.pos).toBe('3A');
    goTo(r, '4', 1); expect(blocker(r, '4')).toBeTruthy(); setMark(r, '4', 'hud', true); expect(blocker(r, '4')).toBeNull();
  });
  it.each(['3A', '5B', '9C', '10D', '12B'])('%s wymaga znacznika albo kompletu wartości', (id) => {
    const r = fresh(); goTo(r, id, 0); expect(blocker(r, id)).toBeTruthy();
    setMark(r, id, OK, true); expect(blocker(r, id)).toBeNull(); setMark(r, id, OK, false);
    const f = POINT_BY_ID.get(id)!.point.fields!(3);
    f.forEach((x, i) => { expect(blocker(r, id)).toBeTruthy(); setValue(r, x.key, String(x.min ?? 100 + i)); });
    expect(blocker(r, id)).toBeNull();
  });
  it('każdy punkt z wartościami ma znacznik zastępczy', () => {
    for (const { point } of POINTS) expect(!!point.fields).toBe(!!point.okMark);
  });
  it('cofnięcie znacznika lub zmiana wartości unieważnia potwierdzenie', () => {
    const r = fresh(); goTo(r, '3A', 0); setMark(r, '3A', OK, true); confirm(r, 1); goTo(r, '3A', 2);
    setMark(r, '3A', OK, false); expect(r.checks['3A']).toBeUndefined();
    for (const k of ['air1', 'air2', 'air3']) setValue(r, k, '10');
    confirm(r, 3); goTo(r, '3A', 4); setValue(r, 'air1', '5'); expect(r.checks['3A']).toBeUndefined();
  });
  it('nowy scrubber ustawia czas wykorzystany na 0', () => {
    const r = fresh(); setValue(r, 'scrubUsed', '50'); setScrubber(r, 'new'); expect(r.values.scrubUsed.v).toBe('0');
    setScrubber(r, 'used'); expect(r.values.scrubUsed).toBeUndefined();
  });
  it('bez decyzji nie ma kroków 15–20', () => {
    const r = fresh();
    expect(sequence(r)).not.toContain('15');
    goTo(r, '15', 1); expect(r.pos).toBe('header');
  });
  it('przechodzi całą listę w kolejności PDF', () => {
    const r = fresh(); goTo(r, '1', 1);
    while (r.pos !== 'summary') r.pos === 'decision' ? decide(r, 'now', 1) : done(r, 1);
    expect(Object.keys(r.checks).sort()).toEqual(POINTS.map((p) => p.point.id).sort());
    expect(isComplete(r)).toBe(true);
  });
  it('kroki 15–20 są opcjonalne, a po powrocie do nich trzeba je potwierdzić od nowa', () => {
    const r = fresh(); decide(r, 'now', 1); confirm(r, 1); expect(r.checks['15']).toBeTruthy();
    decide(r, 'end', 2); expect(r.pos).toBe('summary'); expect(missing(r)).not.toContain('15');
    decide(r, 'now', 3);
    expect(r.checks['15']).toBeUndefined(); expect(missing(r)).toContain('15'); expect(r.pos).toBe('15');
  });
  it('lista zakończona po kroku 14 jest kompletna', () => {
    const r = fresh(); goTo(r, '1', 1);
    while (r.pos !== 'decision') done(r, 1);
    expect(isComplete(r)).toBe(false);
    decide(r, 'end', 2);
    expect(isComplete(r)).toBe(true); expect(skipped(r)).toEqual([]); expect(withoutFinal(r)).toBe(true);
  });
  it('otwarta lista ze starszej wersji nadal ma punkt zabezpieczenia', () => {
    const r = fresh(); r.dive = 'later'; r.pos = 'secure'; confirm(r, 1);
    expect(r.pos).toBe('summary'); expect(r.checks.secure).toBeTruthy();
  });
  it('ulubione lokalizacje: bez pustych i powtórzeń, alfabetycznie', () => {
    const db = emptyDB();
    for (const p of [' Zakrzówek ', 'Hel', 'hel', ' ', 'Łeba']) addPlace(db, p);
    expect(db.settings.places).toEqual(['Hel', 'Łeba', 'Zakrzówek']);
    removePlace(db, 'Łeba'); expect(db.settings.places).toEqual(['Hel', 'Zakrzówek']);
  });
  it('mówi, czego brakuje stoperowi', () => {
    const r = fresh(); goTo(r, '6D', 0);
    expect(timerGap(r, '6D', 0)?.state).toBe('none');
    startTimer(r, '6D', 1000);
    expect(timerGap(r, '6D', 11000)).toEqual({ state: 'running', elapsed: 10000, min: 60000 });
    expect(timerGap(r, '6D', 61000)).toBeNull();
    stopTimer(r, '6D', 13000); expect(timerGap(r, '6D', 99999)?.state).toBe('short');
    expect(timerGap(r, '14C', 0)).toBeNull(); expect(timerGap(r, '1', 0)).toBeNull();
  });
  it('krótka przerwa to mniej niż minuta', () => {
    const r = fresh(); expect(shortPause(r, 0)).toBe(false);
    pause(r, 1000); expect(shortPause(r, 60000)).toBe(true); expect(shortPause(r, 61000)).toBe(false); expect(shortPause(r, 0)).toBe(false);
  });
  it('stoper nie blokuje przejścia, ale zapisuje krótszy czas', () => {
    const r = fresh(); goTo(r, '6D', 0); startTimer(r, '6D', 1000); confirm(r, 13000);
    expect(r.pos).toBe('7A'); expect(r.timers['6D'].elapsed).toBe(12000);
  });
  it('pauza przerywa stoper i zachowuje miejsce', () => {
    const r = fresh(); goTo(r, '7C', 0); startTimer(r, '7C', 0); pause(r, 5000); pause(r, 9000);
    expect(r.pauses).toEqual([{ from: 5000, pos: '7C' }]);
    expect(r.timers['7C']).toMatchObject({ elapsed: 5000, interrupted: true });
    resume(r, 65000); expect(openPause(r)).toBeUndefined(); expect(r.pos).toBe('7C');
    stopTimer(r, '7C', 99999); expect(r.timers['7C'].elapsed).toBe(5000);
  });
  it('oznacza potwierdzenie z wartością poza zakresem', () => {
    const r = fresh(); goTo(r, '3A', 0); for (const [k, v] of [['air1', '10'], ['air2', '7,9'], ['air3', '11']]) setValue(r, k, v); confirm(r, 1);
    expect(r.checks['3A'].outOfRange).toBe(true);
  });
  it('maks. czas scrubbera z ustawień trafia do nowej i trwającej listy', () => {
    const db = emptyDB(); setScrubberMax(db, 270); db.active = newRun(1, '', db.settings);
    expect(scrubber(db.active)).toEqual({ total: 270, used: null, left: null });
    db.active.values.scrubUsed = { v: '200' }; expect(scrubber(db.active).left).toBe(70);
    setScrubberMax(db, 180); expect(scrubber(db.active).left).toBe(-20);
    expect([270, 240, 45, 0].map(hm)).toEqual(['4 h 30 min', '4 h', '45 min', '0 min']);
  });
  it('oznacza punkty minięte w przód, a nie przy cofaniu', () => {
    const r = fresh(); goTo(r, '1', 1); move(r, 1, 1); done(r, 1); expect(r.pos).toBe('3A');
    expect(skipped(r)).toEqual(['1']);
    move(r, -1, 1); goTo(r, '5A', 1); expect(skipped(r)).toEqual(['1', '3A', '3B', '4']);
    goTo(r, '1', 1); expect(skipped(r)).toHaveLength(4); confirm(r, 1); expect(skipped(r)).toEqual(['3A', '3B', '4']);
  });
  it('usuwa tylko wskazany wpis historii', () => {
    const db = emptyDB(); for (const i of [1, 2, 3]) { db.active = newRun(i, '', db.settings); finish(db, i); }
    removeEntry(db, '2'); expect(db.history.map((r) => r.id)).toEqual(['3', '1']);
  });
  it('historia trzyma 20 ostatnich', () => {
    const db = emptyDB();
    for (let i = 1; i <= 23; i++) { db.active = newRun(i, '', db.settings); finish(db, i); }
    expect(db.history.length).toBe(20); expect(db.history[0].id).toBe('23'); expect(db.history[19].id).toBe('4');
  });
});

describe('usuwanie i wznawianie z historii', () => {
  it('usunięta wstrzymana lista nie trafia do historii', () => {
    const db = emptyDB(); db.active = fresh();
    discard(db);
    expect(db.active).toBeNull(); expect(db.history).toEqual([]);
  });
  it('zakończona lista wraca z potwierdzeniami i przerwą od zakończenia', () => {
    const db = emptyDB(); db.active = fresh();
    move(db.active, 1, 1); confirm(db.active, 2); goTo(db.active, '3A', 3);
    finish(db, 100); reopen(db, '0', 500);
    const r = db.active!;
    expect(db.history).toEqual([]);
    expect(r).toMatchObject({ pos: '3A', reopened: true, checks: { 1: { at: 2 } } });
    expect(r.endedAt).toBeUndefined(); expect(r.outcome).toBeUndefined();
    expect(openPause(r)).toEqual({ from: 100, pos: '3A' });
    resume(r, 600); finish(db, 700);
    expect(db.history.map((x) => [x.id, x.endedAt])).toEqual([['0', 700]]);
  });
  it('dotychczas wstrzymana lista trafia do historii i nic z niej nie wypada', () => {
    const db = emptyDB();
    db.history = Array.from({ length: 20 }, (_, i) => ({ ...fresh(), id: `h${i}`, endedAt: 1 }));
    db.active = { ...fresh(), id: 'x' };
    reopen(db, 'h19', 5);
    expect(db.active!.id).toBe('h19'); expect(db.history).toHaveLength(20);
    expect(db.history[0]).toMatchObject({ id: 'x', outcome: 'aborted' });
    reopen(db, 'brak', 6); expect(db.active!.id).toBe('h19');
  });
});

it('okienko kroku pokazuje się raz i tylko dla kroków z podpunktami', () => {
  const r = fresh();
  expect(introDue(r)).toBe(false);
  goTo(r, '2', 1); expect(introDue(r)).toBe(false);
  goTo(r, '3A', 1); expect(introDue(r)).toBe(true);
  introSeen(r); expect(introDue(r)).toBe(false);
  goTo(r, '3B', 1); expect(introDue(r)).toBe(false);
  goTo(r, '5A', 1); expect(introDue(r)).toBe(true);
});
