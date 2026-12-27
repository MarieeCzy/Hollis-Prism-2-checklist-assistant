import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  HEADER_FIELDS, POINT_BY_ID, SECURE, SOURCE, STEPS, posName, type Field, type Point,
} from './checklist';
import { beep, unlockSound, useOffline, useTheme, useWakeLock } from './device';
import { checkValue, clock, dateTime, duration, isoDate, limitText, time } from './numbers';
import { PhotoReader } from './photo';
import {
  HISTORY_LIMIT, confirm, decide, finish, goTo, isComplete, missing, move, newRun, openPause, outOfRange, pause,
  recordedValues, resume, sequence, startTimer, stopTimer, toConfirm, type Run,
} from './run';
import { db, markSeen, saveFailed, update } from './store';

type View = { name: 'home' | 'resume' | 'run' | 'list' | 'history' } | { name: 'entry'; id: string };

/** Krótkie zniknięcia aplikacji nie są pauzą. Próg dotyczy tylko ekranu, nie procedury. */
const AWAY_MS = 60_000;

export function App() {
  const [view, setView] = useState<View>({ name: 'home' });
  const [away, setAway] = useState<number | null>(null);
  const inRun = view.name === 'run' || view.name === 'list';
  const keepAwake = db.settings.keepAwake !== false;
  const awake = useWakeLock(keepAwake);
  const theme = useTheme(db.settings.theme);
  const toggles = { theme, keepAwake, awake };
  const run = db.active;

  useEffect(() => {
    let hiddenAt = 0;
    const onVis = () => {
      const now = Date.now();
      if (document.visibilityState === 'hidden') { hiddenAt = now; markSeen(); return; }
      if (!hiddenAt || !inRun) return;
      const from = hiddenAt;
      hiddenAt = 0;
      update((d) => {
        if (!d.active) return;
        for (const t of Object.values(d.active.timers)) if (t.elapsed == null) t.background = true;
        if (now - from >= AWAY_MS) { pause(d.active, from); resume(d.active, now); setAway(now - from); }
      });
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [inRun]);

  const key = view.name === 'run' ? `run:${run?.pos}` : view.name;
  useEffect(() => { scrollTo(0, 0); }, [key]);

  const home = () => setView({ name: 'home' });
  const pauseNow = () => { update((d) => d.active && pause(d.active, Date.now())); setAway(null); home(); };

  let screen: ComponentChildren;
  if (view.name === 'resume' && run) {
    screen = <Resume run={run} onBack={home} onGo={(to) => {
      update((d) => resume(d.active!, Date.now()));
      setView({ name: to });
    }} />;
  } else if (inRun && run) {
    screen = view.name === 'list'
      ? <Overview run={run} onClose={() => setView({ name: 'run' })} />
      : <RunScreen run={run} toggles={toggles} away={away} clearAway={() => setAway(null)} onPause={pauseNow}
          onList={() => setView({ name: 'list' })} onFinished={(id) => { setAway(null); setView({ name: 'entry', id }); }} />;
  } else if (view.name === 'history') {
    screen = <History onBack={home} open={(id) => setView({ name: 'entry', id })} />;
  } else if (view.name === 'entry') {
    const entry = db.history.find((r) => r.id === view.id);
    screen = entry ? <Entry run={entry} onBack={() => setView({ name: 'history' })} /> : <History onBack={home} open={(id) => setView({ name: 'entry', id })} />;
  } else {
    screen = <Home open={setView} toggles={toggles} />;
  }
  return <>
    {saveFailed && <p class="alert" role="alert">Nie udało się zapisać postępu na urządzeniu. Nie zamykaj aplikacji i zwolnij miejsce w pamięci.</p>}
    {screen}
  </>;
}

/* ---------- Przełączniki ---------- */

interface Toggles { theme: 'light' | 'dark'; keepAwake: boolean; awake: boolean }

const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={d} /></svg>;
const SUN = 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4';
const MOON = 'M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a7 7 0 0 0 11 11z';
const PHONE = 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2M11 18h2';

/** Ikona pokazuje układ, na który przełączy dotknięcie. */
function ThemeButton({ theme }: Toggles) {
  const next = theme === 'dark' ? 'light' : 'dark';
  return <button class="icon" aria-label={next === 'dark' ? 'Włącz ciemny układ' : 'Włącz jasny układ'}
    onClick={() => update((d) => { d.settings.theme = next; })}><Icon d={next === 'dark' ? MOON : SUN} /></button>;
}
const setAwake = (on: boolean) => update((d) => { d.settings.keepAwake = on; });
function AwakeButton({ keepAwake }: Toggles) {
  return <button class="icon" aria-label="Nie wygaszaj ekranu" aria-pressed={keepAwake} onClick={() => setAwake(!keepAwake)}>
    <Icon d={keepAwake ? PHONE : `${PHONE}M3 3l18 18`} /></button>;
}
/** Tylko wtedy, gdy blokada jest włączona, a system jej nie przyznał. */
const AwakeWarning = ({ keepAwake, awake }: Toggles) => keepAwake && !awake
  ? <p class="wake">System nie zablokował wygaszania. Ustaw w iPhonie: Ustawienia, Ekran i jasność, Autoblokada, Nigdy.</p> : null;

/* ---------- Ekran główny ---------- */

function Home({ open, toggles }: { open: (v: View) => void; toggles: Toggles }) {
  const run = db.active;
  const [asking, setAsking] = useState(false);
  const { offline, update: hasUpdate, applyUpdate } = useOffline();
  const start = () => {
    const now = Date.now();
    update((d) => { finish(d, now); d.active = newRun(now, isoDate(now), d.settings); });
    open({ name: 'run' });
  };
  return <main class="page home">
    <header>
      <div><h1>Prism 2</h1>
        <p class="sub">Lista kontrolna, poziom 2</p></div>
      <ThemeButton {...toggles} />
    </header>
    {run && <section class="panel">
      <h2>Wstrzymana lista</h2>
      <p>{dateTime(run.startedAt)}<br />Ostatnie miejsce: <b>{posName(run.pos)}</b></p>
      <button class="primary" onClick={() => open({ name: 'resume' })}>Wznów</button>
    </section>}
    {asking
      ? <section class="panel" role="alertdialog" aria-label="Nowa lista">
          <p>Wstrzymana lista zostanie zakończona jako niepełna i trafi do historii.</p>
          <button class="primary" onClick={start}>Zakończ ją i zacznij nową</button>
          <button onClick={() => setAsking(false)}>Anuluj</button>
        </section>
      : <button class={run ? '' : 'primary'} onClick={() => (run ? setAsking(true) : start())}>Nowa lista</button>}
    <button onClick={() => open({ name: 'history' })}>Historia ({db.history.length})</button>
    <label class="row">Liczba czujników tlenu
      <select value={db.settings.sensors} onChange={(e) => { const n = Number(e.currentTarget.value); update((d) => { d.settings.sensors = n; if (d.active) d.active.sensors = n; }); }}>
        {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
    </label>
    <label class="row">Nie wygaszaj ekranu
      <input class="switch" type="checkbox" role="switch" checked={toggles.keepAwake} onChange={(e) => setAwake(e.currentTarget.checked)} />
    </label>
    <AwakeWarning {...toggles} />
    {hasUpdate && <button onClick={applyUpdate}>Zainstaluj nową wersję aplikacji</button>}
    <footer>
      <p>{{ checking: 'Przygotowuję tryb offline…', ready: 'Działa offline.', unavailable: 'Tryb offline jest tu niedostępny.' }[offline]}</p>
      <p>Aplikacja pokazuje treść jednej strony instrukcji (s. 87). Nie zastępuje instrukcji ani szkolenia i nie ocenia, czy można nurkować.</p>
    </footer>
  </main>;
}

function Resume({ run, onBack, onGo }: { run: Run; onBack: () => void; onGo: (to: 'run' | 'list') => void }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const p = openPause(run);
  const cut = Object.entries(run.timers).filter(([id, t]) => t.interrupted && id === run.pos);
  return <main class="page">
    <h1>Wznowienie listy</h1>
    {p && <p class="big">Przerwa trwa <b>{duration(now - p.from)}</b><br /><small>od {dateTime(p.from)}</small></p>}
    <Gap>Lista nie podaje, które testy powtórzyć po przerwie. Aplikacja tego nie podpowie, decyzja należy do Ciebie.</Gap>
    {cut.map(([id, t]) => <p key={id}>Stoper ({posName(id)}) został przerwany po {clock(t.elapsed ?? 0)}.</p>)}
    <button class="primary" onClick={() => onGo('run')}>Wznów: {posName(run.pos)}</button>
    <button onClick={() => onGo('list')}>Wybierz inny punkt</button>
    <button class="quiet" onClick={onBack}>Wróć</button>
  </main>;
}

/* ---------- Karty listy ---------- */

function RunScreen({ run, toggles, away, clearAway, onPause, onList, onFinished }: {
  run: Run; toggles: Toggles; away: number | null; clearAway: () => void;
  onPause: () => void; onList: () => void; onFinished: (id: string) => void;
}) {
  const ids = toConfirm(run);
  const done = ids.filter((id) => run.checks[id]).length;
  const heading = useRef<HTMLDivElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [run.pos]);
  const go = (by: 1 | -1) => update((d) => move(d.active!, by, Date.now()));
  const entry = POINT_BY_ID.get(run.pos);

  return <div class="run">
    <nav class="top">
      <button onClick={onPause}>Pauza</button>
      <span>{entry ? `Krok ${entry.step.n} z ${STEPS.length}` : posName(run.pos)}</span>
      <button onClick={onList}>Lista</button>
    </nav>
    <div class="status">
      <progress max={ids.length} value={done} aria-label={`Potwierdzono ${done} z ${ids.length}`} />
      <AwakeButton {...toggles} />
      <ThemeButton {...toggles} />
    </div>
    {away != null && <p class="alert">Aplikacja była w tle przez {duration(away)}. Lista nie podaje, co powtórzyć po przerwie. <button onClick={clearAway}>OK</button></p>}
    <main class="card" tabIndex={-1} ref={heading} key={run.pos}>
      {run.pos === 'header' ? <HeaderCard run={run} />
        : run.pos === 'decision' ? <DecisionCard run={run} />
        : run.pos === SECURE ? <><p class="step">{SOURCE.laterIf}</p><h1>{SOURCE.laterDo}</h1></>
        : run.pos === 'summary' ? <Summary run={run} onPause={onPause} onFinished={onFinished} />
        : entry && <PointCard run={run} />}
      <AwakeWarning {...toggles} />
    </main>
    <Actions run={run} go={go} />
  </div>;
}

function Actions({ run, go }: { run: Run; go: (by: 1 | -1) => void }) {
  const [override, setOverride] = useState(false);
  useEffect(() => setOverride(false), [run.pos, JSON.stringify(run.values)]);
  const back = run.pos !== 'header' && <button onClick={() => go(-1)}>Wstecz</button>;
  const isPoint = run.pos === SECURE || POINT_BY_ID.has(run.pos);
  if (run.pos === 'header') return <div class="actions"><button class="primary" onClick={() => go(1)}>Dalej</button></div>;
  if (!isPoint) return <div class="actions">{back}</div>;
  const check = run.checks[run.pos];
  if (check) return <div class="actions">
    <p class="confirmed">Potwierdzono o {time(check.at)}{check.outOfRange && ', wartość poza zakresem'}</p>
    <button class="primary" onClick={() => go(1)}>Dalej</button>
    <div class="pair">{back}<button onClick={() => update((d) => { delete d.active!.checks[run.pos]; })}>Cofnij potwierdzenie</button></div>
  </div>;
  const bad = outOfRange(run, run.pos);
  return <div class="actions">
    {bad && override && <p class="warn">Wpisana wartość jest poza zakresem z listy. Potwierdzić mimo to?</p>}
    <button class={bad ? 'primary danger' : 'primary'} onClick={() => (bad && !override ? setOverride(true) : update((d) => confirm(d.active!, Date.now())))}>
      {bad && override ? 'Potwierdź mimo to' : 'Wykonane'}
    </button>
    <div class="pair">{back}<button onClick={() => go(1)}>Pomiń na razie</button></div>
  </div>;
}

const chem = (s: string) => s.split(/(?<=O)(2)(?![\d.,])/).map((x, i) => (i % 2 ? <sub>{x}</sub> : x));

function Gap({ children }: { children: ComponentChildren }) {
  return <p class="gap"><b>Nieokreślone w źródle.</b> {children}</p>;
}

function PointCard({ run }: { run: Run }) {
  const { step, point } = POINT_BY_ID.get(run.pos)!;
  const title = `${step.n}. ${step.title}`;
  return <>
    {step.final && <p class="section">{SOURCE.finalTitle}</p>}
    {point.letter
      ? <>
          <p class="step">{chem(title)} {step.hint && <span>{step.hint}</span>}</p>
          {point.label && <p class="label">{point.label}</p>}
          <h1><span class="letter">{point.letter}.</span> {chem(point.text)}</h1>
        </>
      : <h1>{title}</h1>}
    {point.timer && <Timer run={run} point={point} />}
    {point.gap && <Gap>{point.gap}</Gap>}
    {point.appNote && <p class="note">{point.appNote}</p>}
    {point.fields && <Fields run={run} fields={point.fields(run.sensors)} />}
    <Note run={run} id={point.id} />
  </>;
}

function Note({ run, id }: { run: Run; id: string }) {
  const [open, setOpen] = useState(!!run.notes[id]);
  if (!open) return <button class="link" onClick={() => setOpen(true)}>Dodaj notatkę</button>;
  return <label class="field wide">Notatka
    <textarea rows={2} value={run.notes[id] ?? ''} onInput={(e) => { const v = e.currentTarget.value; update((d) => { d.active!.notes[id] = v; }); }} />
  </label>;
}

function Timer({ run, point }: { run: Run; point: Point }) {
  const t = run.timers[point.id];
  const running = !!t && t.elapsed == null;
  const min = point.timer!.min == null ? null : point.timer!.min * 1000;
  const [now, setNow] = useState(Date.now());
  const beeped = useRef(false);
  useEffect(() => {
    if (!running) return;
    const i = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(i);
  }, [running]);
  const elapsed = !t ? 0 : (t.elapsed ?? Math.max(0, now - t.startedAt));
  const reached = min != null && elapsed >= min;
  useEffect(() => {
    if (running && reached && !beeped.current) { beeped.current = true; beep(); }
  }, [running, reached]);
  const start = () => {
    unlockSound(); beeped.current = false;
    const at = Date.now(); setNow(at);
    update((d) => startTimer(d.active!, point.id, at));
  };
  return <section class={`timer ${reached ? 'reached' : ''}`}>
    <output>{clock(elapsed)}</output>
    <p>{min == null ? 'bez limitu' : reached ? `Minęło ${clock(min)}` : `z minimum ${clock(min)}`}
      {t?.interrupted && ', przerwany'}{t?.background && ', aplikacja była w tle'}</p>
    {running
      ? <button onClick={() => update((d) => stopTimer(d.active!, point.id, Date.now()))}>Stop</button>
      : <button onClick={start}>{t ? 'Od nowa' : 'Start'}</button>}
  </section>;
}

function Fields({ run, fields }: { run: Run; fields: Field[] }) {
  const [photo, setPhoto] = useState(false);
  return <section class="fields">
    <h2>Wartości <small>(opcjonalnie)</small></h2>
    <div class="grid">{fields.map((f) => <ValueInput key={f.key} field={f} value={run.values[f.key]?.v ?? ''}
      onInput={(v) => update((d) => { d.active!.values[f.key] = { v }; })} />)}</div>
    <button onClick={() => setPhoto(true)}>Odczytaj ze zdjęcia</button>
    {photo && <PhotoReader fields={fields} onClose={() => setPhoto(false)} onSave={(vals) => {
      update((d) => { for (const [k, v] of Object.entries(vals)) d.active!.values[k] = { v, photo: true }; });
      setPhoto(false);
    }} />}
  </section>;
}

export function ValueInput({ field, value, onInput, onFocus }: { field: Field; value: string; onInput: (v: string) => void; onFocus?: () => void }) {
  const state = checkValue(field, value);
  const limits = limitText(field);
  return <label class={`field ${state}`}>{field.label}, {field.unit}
    <input type="text" inputMode="decimal" autoComplete="off" value={value} onFocus={onFocus} onInput={(e) => onInput(e.currentTarget.value)} />
    {state === 'out' ? <small role="alert">Poza zakresem {limits}</small>
      : state === 'invalid' ? <small role="alert">To nie jest liczba</small>
      : limits && <small>{limits}</small>}
  </label>;
}

function Choice<T extends string>({ label, value, options, onPick }: { label: string; value?: T; options: [T, string][]; onPick: (v?: T) => void }) {
  return <fieldset><legend>{label}</legend><div class="pair">
    {options.map(([v, text]) => <button key={v} type="button" aria-pressed={value === v} onClick={() => onPick(value === v ? undefined : v)}>{text}</button>)}
  </div></fieldset>;
}

function HeaderCard({ run }: { run: Run }) {
  const set = (h: Partial<Run['header']>) => update((d) => { Object.assign(d.active!.header, h); if (h.name != null) d.settings.name = h.name; });
  return <>
    <h1>Dane listy</h1>
    <p class="note">Wszystkie pola są opcjonalne.</p>
    <label class="field wide">{SOURCE.name.replace(':', '')}<input value={run.header.name} autoComplete="name" onInput={(e) => set({ name: e.currentTarget.value })} /></label>
    <label class="field wide">{SOURCE.date.replace(':', '')}<input type="date" value={run.header.date} onInput={(e) => set({ date: e.currentTarget.value })} /></label>
    <Choice label={SOURCE.before} value={run.header.before} options={[['no', SOURCE.no], ['yes', SOURCE.yes]]} onPick={(before) => set({ before })} />
    <Choice label={SOURCE.scrubber} value={run.header.scrubber} options={[['new', SOURCE.scrubberNew], ['used', SOURCE.scrubberUsed]]} onPick={(scrubber) => set({ scrubber })} />
    <Fields run={run} fields={HEADER_FIELDS} />
    <Gap>Lista nie podaje limitu czasu scrubbera.</Gap>
  </>;
}

function DecisionCard({ run }: { run: Run }) {
  const pick = (v: 'now' | 'later') => update((d) => decide(d.active!, v, Date.now()));
  return <>
    <h1>Czy nurkowanie odbędzie się od razu?</h1>
    <section class="panel"><p><b>{SOURCE.nowIf}</b><br />{SOURCE.nowDo}</p>
      <button class={run.dive === 'later' ? '' : 'primary'} onClick={() => pick('now')}>Tak, od razu</button></section>
    <section class="panel"><p><b>{SOURCE.laterIf}</b><br />{SOURCE.laterDo}</p>
      <button class={run.dive === 'later' ? 'primary' : ''} onClick={() => pick('later')}>Nie, później</button></section>
    {run.header.before && <p class="note">W danych listy zaznaczono: {SOURCE.before} {run.header.before === 'yes' ? SOURCE.yes : SOURCE.no}.</p>}
  </>;
}

function Summary({ run, onPause, onFinished }: { run: Run; onPause: () => void; onFinished: (id: string) => void }) {
  const left = missing(run);
  const total = toConfirm(run).length;
  return <>
    <h1>{left.length ? 'Lista niepełna' : run.dive === 'later' ? 'Urządzenie zabezpieczone' : 'Wszystkie punkty potwierdzone'}</h1>
    <p>Potwierdzono {total - left.length} z {total}.</p>
    {left.length > 0 && <><p>Bez potwierdzenia:</p><div class="chips">
      {left.map((id) => <button key={id} onClick={() => update((d) => goTo(d.active!, id, Date.now()))}>{posName(id)}</button>)}
    </div></>}
    <Issues run={run} />
    {run.dive === 'later' && <>
      <Gap>Lista nie podaje, które testy powtórzyć, jeśli nurkowanie odbędzie się później.</Gap>
      <button onClick={onPause}>Wstrzymaj do czasu nurkowania</button>
      <button onClick={() => update((d) => decide(d.active!, 'now', Date.now()))}>Nurkuję teraz, przejdź do kroku 15</button>
    </>}
    <button class={left.length ? '' : 'primary'} onClick={() => { const id = run.id; update((d) => finish(d, Date.now())); onFinished(id); }}>
      {left.length ? 'Zakończ jako niepełną' : 'Zakończ i zapisz w historii'}
    </button>
  </>;
}

/** Fakty warte uwagi: wartości poza zakresem i stopery krótsze niż minimum. */
function issues(run: Run): string[] {
  const out: string[] = [];
  for (const { where, field } of recordedValues(run)) {
    const c = checkValue(field, run.values[field.key].v);
    if (c === 'out') out.push(`${where}, ${field.label}: ${run.values[field.key].v} ${field.unit} (poza zakresem ${limitText(field)})`);
    if (c === 'invalid') out.push(`${where}, ${field.label}: „${run.values[field.key].v}” to nie jest liczba`);
  }
  for (const id of sequence(run)) {
    const min = POINT_BY_ID.get(id)?.point.timer?.min;
    if (!min || !run.checks[id]) continue;
    const t = run.timers[id];
    if (!t) out.push(`${posName(id)}: potwierdzono bez stopera`);
    else if ((t.elapsed ?? 0) < min * 1000) out.push(`${posName(id)}: stoper zatrzymany po ${clock(t.elapsed ?? 0)} (minimum ${clock(min * 1000)})`);
  }
  return out;
}
function Issues({ run }: { run: Run }) {
  const list = issues(run);
  return list.length ? <section class="warnbox"><h2>Do sprawdzenia</h2><ul>{list.map((x) => <li key={x}>{x}</li>)}</ul></section> : null;
}

function Overview({ run, onClose }: { run: Run; onClose: () => void }) {
  const seq = sequence(run);
  const go = (id: string) => { update((d) => goTo(d.active!, id, Date.now())); onClose(); };
  const Item = ({ id, text }: { id: string; text: ComponentChildren }) => <li>
    <button disabled={!seq.includes(id)} aria-current={run.pos === id ? 'step' : undefined} onClick={() => go(id)}>
      <span class="tick" aria-label={run.checks[id] ? 'potwierdzone' : ''}>{run.checks[id] ? '✓' : ''}</span><span>{text}</span>
    </button></li>;
  const block = (final: boolean) => STEPS.filter((s) => !!s.final === final).map((s) => s.points[0].letter
    ? <li key={s.n}><h2>{s.n}. {s.title}</h2><ul>{s.points.map((p) => <Item key={p.id} id={p.id} text={<><b>{p.letter}.</b> {chem(p.text)}</>} />)}</ul></li>
    : <Item key={s.n} id={s.points[0].id} text={<b>{s.n}. {s.title}</b>} />);
  return <div class="run">
    <nav class="top"><button onClick={onClose}>Zamknij</button><span>Wszystkie punkty</span><i /></nav>
    <main class="overview"><ul>
      <Item id="header" text="Dane listy" />
      {block(false)}
      <Item id="decision" text="Decyzja o nurkowaniu" />
      {run.dive === 'later' && <Item id={SECURE} text="Zabezpieczenie urządzenia" />}
      <li><h2>{SOURCE.finalTitle}</h2>{run.dive !== 'now' && <p class="note">Dostępne po wyborze „Tak, od razu”.</p>}</li>
      {block(true)}
      {run.dive && <Item id="summary" text="Podsumowanie" />}
    </ul></main>
  </div>;
}

/* ---------- Historia ---------- */

const status = (r: Run) => !isComplete(r) ? 'Niepełna' : r.dive === 'later' ? 'Pełna, bez nurkowania od razu' : 'Pełna';

function History({ onBack, open }: { onBack: () => void; open: (id: string) => void }) {
  return <main class="page">
    <h1>Historia</h1>
    <p class="note">Ostatnie {HISTORY_LIMIT} list, zapisane tylko na tym urządzeniu.</p>
    {db.history.length === 0 && <p>Nie ma jeszcze zakończonych list.</p>}
    {db.history.map((r) => <button key={r.id} class="entry" onClick={() => open(r.id)}>
      <b>{dateTime(r.startedAt)}</b><span>{status(r)}{issues(r).length > 0 && `, uwagi: ${issues(r).length}`}</span>
    </button>)}
    <button class="quiet" onClick={onBack}>Wróć</button>
  </main>;
}

function Entry({ run, onBack }: { run: Run; onBack: () => void }) {
  const left = missing(run);
  const notes = Object.entries(run.notes).filter(([, n]) => n.trim());
  const Row = ({ k, children }: { k: string; children: ComponentChildren }) => <><dt>{k}</dt><dd>{children}</dd></>;
  return <main class="page">
    <h1>{status(run)}</h1>
    <dl>
      <Row k="Początek">{dateTime(run.startedAt)}</Row>
      <Row k="Koniec">{run.endedAt ? dateTime(run.endedAt) : ''}</Row>
      {run.header.name && <Row k="Imię i nazwisko">{run.header.name}</Row>}
      {run.header.date && <Row k="Data">{run.header.date}</Row>}
      {run.header.before && <Row k="Bezpośrednio przed nurkowaniem">{run.header.before === 'yes' ? SOURCE.yes : SOURCE.no}</Row>}
      {run.header.scrubber && <Row k="Scrubber">{run.header.scrubber === 'new' ? SOURCE.scrubberNew : SOURCE.scrubberUsed}</Row>}
      <Row k="Potwierdzono">{toConfirm(run).length - left.length} z {toConfirm(run).length}</Row>
    </dl>
    {left.length > 0 && <p>Bez potwierdzenia: {left.map(posName).join(', ')}{!run.dive && '. Decyzja o nurkowaniu nie została podjęta, kroków 15–20 nie rozpoczęto'}.</p>}
    <Issues run={run} />
    {recordedValues(run).length > 0 && <><h2>Wartości</h2><dl>{recordedValues(run).map(({ where, field }) =>
      <Row key={field.key} k={`${where}, ${field.label}`}>{run.values[field.key].v} {field.unit}{run.values[field.key].photo && ' (ze zdjęcia)'}</Row>)}</dl></>}
    {Object.keys(run.timers).length > 0 && <><h2>Stopery</h2><dl>{Object.entries(run.timers).map(([id, t]) =>
      <Row key={id} k={posName(id)}>{clock(t.elapsed ?? 0)}{t.interrupted && ', przerwany'}{t.background && ', aplikacja była w tle'}</Row>)}</dl></>}
    {run.pauses.length > 0 && <><h2>Przerwy</h2><dl>{run.pauses.map((p) =>
      <Row key={p.from} k={dateTime(p.from)}>{duration((p.to ?? p.from) - p.from)}, {posName(p.pos)}</Row>)}</dl></>}
    {notes.length > 0 && <><h2>Notatki</h2><dl>{notes.map(([id, n]) => <Row key={id} k={posName(id)}>{n}</Row>)}</dl></>}
    <button class="quiet" onClick={onBack}>Wróć do historii</button>
  </main>;
}
