import { describe, expect, it } from 'vitest';
import { HEADER_FIELDS, POINTS, POINT_BY_ID } from '../src/checklist';
import { checkValue, extractNumbers, hm, parseNum } from '../src/numbers';
import { confirm, decide, emptyDB, finish, goTo, isComplete, missing, move, newRun, openPause, pause, removeEntry, resume, scrubber, sequence, setScrubberMax, skipped, startTimer, stopTimer } from '../src/run';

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

describe('przebieg', () => {
  it('bez decyzji nie ma kroków 15–20', () => {
    const r = fresh();
    expect(sequence(r)).not.toContain('15');
    goTo(r, '15', 1); expect(r.pos).toBe('header');
  });
  it('przechodzi całą listę w kolejności PDF', () => {
    const r = fresh(); goTo(r, '1', 1);
    while (r.pos !== 'summary') r.pos === 'decision' ? decide(r, 'now', 1) : confirm(r, 1);
    expect(Object.keys(r.checks).sort()).toEqual(POINTS.map((p) => p.point.id).sort());
    expect(isComplete(r)).toBe(true);
  });
  it('po odłożeniu nurkowania kroki 15–20 trzeba potwierdzić od nowa', () => {
    const r = fresh(); decide(r, 'now', 1); confirm(r, 1); expect(r.checks['15']).toBeTruthy();
    decide(r, 'later', 2); confirm(r, 2); expect(r.pos).toBe('summary');
    decide(r, 'now', 3);
    expect(r.checks['15']).toBeUndefined(); expect(missing(r)).toContain('15'); expect(r.pos).toBe('15');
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
    const r = fresh(); goTo(r, '3A', 0); r.values.air2 = { v: '7,9' }; confirm(r, 1);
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
    const r = fresh(); goTo(r, '1', 1); move(r, 1, 1); confirm(r, 1); expect(r.pos).toBe('3A');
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
