import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import {
  POINTS, POINT_BY_ID, SECURE, SOURCE, STEPS, posName, type Field, type Point, type Step,
} from './checklist';
import { DoneButton, Mark, SwipeRow, TimeWheels, WheelField } from './controls';
import { beep, useOffline, useTheme, useWakeLock } from './device';
import { checkValue, clock, dateTime, duration, hm, isoDate, limitText, parseNum, showValue, time } from './numbers';
import { OriginalButton } from './original';
import { PhotoReader } from './photo';
import { findPlace } from './place';
import {
  HISTORY_LIMIT, OK, addPlace, blocker, confirm, decide, discard, finish, goTo, introDue, introSeen, isComplete, marked, missing, move, newRun, openPause, outOfRange, pause,
  recordedValues, removeEntry, removePlace, reopen, resume, scrubber, sequence, setMark, setScrubber, setScrubberMax, setValue, skipped, shortPause, startTimer, stopTimer, timerGap, toConfirm, wasSkipped, withoutFinal, type Run,
} from './run';
import { db, markSeen, saveFailed, update, resetAll } from './store';

type View = { name: 'home' | 'resume' | 'run' | 'list' | 'history' | 'settings' } | { name: 'entry'; id: string };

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
  // Lista sama przewija się do bieżącego punktu.
  useEffect(() => { if (key !== 'list') scrollTo(0, 0); }, [key]);

  const home = () => setView({ name: 'home' });
  const pauseNow = () => { update((d) => d.active && pause(d.active, Date.now())); setAway(null); home(); };

  const goOn = (to: 'run' | 'list') => { update((d) => resume(d.active!, Date.now())); setView({ name: to }); };

  let screen: ComponentChildren;
  if (!db.settings.scrubberMax) {
    screen = <Setup />;
  } else if (view.name === 'settings') {
    screen = <Settings onBack={home} onReset={() => { resetAll(); home(); }} toggles={toggles} />;
  } else if (view.name === 'resume' && run) {
    screen = <Resume run={run} onBack={home} onGo={goOn} />;
  } else if (inRun && run) {
    screen = view.name === 'list'
      ? <Overview run={run} onClose={() => setView({ name: 'run' })} />
      : <RunScreen run={run} toggles={toggles} away={away} clearAway={() => setAway(null)} onPause={pauseNow}
          onList={() => setView({ name: 'list' })} onFinished={(id) => { setAway(null); setView({ name: 'entry', id }); }} />;
  } else if (view.name === 'history') {
    screen = <History onBack={home} open={(id) => setView({ name: 'entry', id })} />;
  } else if (view.name === 'entry') {
    const entry = db.history.find((r) => r.id === view.id);
    screen = entry ? <Entry run={entry} onBack={() => setView({ name: 'history' })}
      onReopen={() => { update((d) => reopen(d, entry.id, Date.now())); setView({ name: 'resume' }); }} /> : <History onBack={home} open={(id) => setView({ name: 'entry', id })} />;
  } else {
    screen = <Home open={setView} onResume={() => (shortPause(run!, Date.now()) ? goOn('run') : setView({ name: 'resume' }))} toggles={toggles} />;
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
const GEAR = 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0-1.2-2.9H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 2.9-1.2V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9h.1a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.6 1.1z';
const TRASH = 'M4 7h16M10 11v6M14 11v6M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3';
const PIN = 'M12 21s7-6.3 7-11.5a7 7 0 1 0-14 0C5 14.7 12 21 12 21M12 7a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5';
const DOWN = 'M6 9l6 6 6-6';
const PHONE = 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2M11 18h2';

/** Ikona pokazuje układ, na który przełączy dotknięcie. */
function ThemeButton({ theme }: Toggles) {
  const next = theme === 'dark' ? 'light' : 'dark';
  return <button class="icon" aria-label={next === 'dark' ? 'Włącz ciemny układ' : 'Włącz jasny układ'}
    onClick={() => update((d) => { d.settings.theme = next; })}><Icon d={next === 'dark' ? MOON : SUN} /></button>;
}
const setAwake = (on: boolean) => update((d) => { d.settings.keepAwake = on; });
/** Bursztynowa ikona: opcja jest włączona, ale system nie przyznał blokady. */
function AwakeButton({ keepAwake, awake }: Toggles) {
  return <button class={keepAwake && !awake ? 'icon refused' : 'icon'} aria-label="Nie wygaszaj ekranu" aria-pressed={keepAwake} onClick={() => setAwake(!keepAwake)}>
    <Icon d={keepAwake ? PHONE : `${PHONE}M3 3l18 18`} /></button>;
}
/* ---------- Ekran główny ---------- */

function Home({ open, onResume, toggles }: { open: (v: View) => void; onResume: () => void; toggles: Toggles }) {
  const run = db.active;
  const [asking, setAsking] = useState(false);
  const { offline, update: hasUpdate, applyUpdate } = useOffline();
  const [deleting, setDeleting] = useState(false);
  const start = (keep: boolean) => {
    const now = Date.now();
    update((d) => { if (keep) finish(d, now); else discard(d); d.active = newRun(now, isoDate(now), d.settings); });
    open({ name: 'run' });
  };
  return <main class="page home">
    <header>
      <img src="./icons/logo.png" alt="Hollis Rebreathers" width="720" height="270" />
      <span class="icons"><ThemeButton {...toggles} />
        <button class="icon" aria-label="Ustawienia" onClick={() => open({ name: 'settings' })}><Icon d={GEAR} /></button></span>
      <div><h1>Hollis Prism 2</h1>
        <p class="sub">Lista kontrolna, poziom 2</p></div>
    </header>
    {run && deleting && <section class="panel paused" role="alertdialog" aria-label="Usuwanie listy">
      <h2>Usunąć tę listę?</h2>
      <p>{run.reopened ? 'Wznowiono ją z historii, więc zniknie także stamtąd.' : 'Nie trafi do historii.'} Tego nie da się cofnąć.</p>
      <div class="pair"><button onClick={() => setDeleting(false)}>Anuluj</button>
        <button class="primary" onClick={() => { update(discard); setDeleting(false); }}>Usuń</button></div>
    </section>}
    {run && !deleting && !asking && <section class="panel paused">
      <h2>Wstrzymana lista</h2>
      <p>{dateTime(run.startedAt)}<br />Ostatnie miejsce: <b>{posName(run.pos)}</b></p>
      <div class="resume"><button aria-label="Usuń wstrzymaną listę" onClick={() => { setAsking(false); setDeleting(true); }}><Icon d={TRASH} /></button>
        <button class="primary" onClick={onResume}>Wznów</button></div>
    </section>}
    {asking
      ? <section class="panel" role="alertdialog" aria-label="Nowa lista">
          <p>Co zrobić ze wstrzymaną listą z {dateTime(run!.startedAt)}?</p>
          <button class="primary" onClick={() => start(true)}>Zapisz w historii i zacznij nową</button>
          <button onClick={() => start(false)}>Usuń na stałe i zacznij nową</button>
          <button onClick={() => setAsking(false)}>Anuluj</button>
        </section>
      : <button class={run ? '' : 'primary'} onClick={() => (run ? (setDeleting(false), setAsking(true)) : start(true))}>Nowa lista</button>}
    <button onClick={() => open({ name: 'history' })}>Historia ({db.history.length})</button>
    <OriginalButton />
    {hasUpdate && <button onClick={applyUpdate}>Zainstaluj nową wersję aplikacji</button>}
    <footer>
      <p>{{ checking: 'Przygotowuję tryb offline…', ready: 'Działa offline.', unavailable: 'Tryb offline jest tu niedostępny.' }[offline]}</p>
      <p>Aplikacja pokazuje treść jednej strony instrukcji (s. 87). Nie zastępuje instrukcji ani szkolenia i nie ocenia, czy można nurkować.</p>
    </footer>
  </main>;
}

/* ---------- Ustawienia ---------- */

function ScrubberMax({ save, children }: { save: string; children?: ComponentChildren }) {
  const saved = db.settings.scrubberMax ?? 0;
  const [min, setMin] = useState(saved);
  return <section class="panel">
    <h2>Maks. czas scrubbera</h2>
    {children}
    <TimeWheels value={saved} onChange={setMin} />
    <button class="primary" disabled={!min || min === saved} onClick={() => update((d) => setScrubberMax(d, min))}>
      {!min ? 'Wybierz czas' : min === saved ? `Zapisano: ${hm(min)}` : `${save}: ${hm(min)}`}
    </button>
  </section>;
}

/** Pierwsze uruchomienie. Rolki startują od zera, żeby aplikacja nie podpowiadała limitu. */
function Setup() {
  return <main class="page">
    <h1>Zanim zaczniesz</h1>
    <ScrubberMax save="Zapisz i przejdź dalej"><p>Ustaw maksymalny czas pracy swojego scrubbera. Lista kontrolna go nie podaje, więc weź go z instrukcji lub od instruktora.</p></ScrubberMax>
    <p class="note">Możesz go później zmienić w ustawieniach, pod ikoną koła zębatego.</p>
  </main>;
}

function Favourites() {
  const [name, setName] = useState('');
  const places = db.settings.places ?? [];
  return <section class="panel">
    <h2>Ulubione lokalizacje</h2>
    {places.length === 0 && <p class="note">Zapisane miejsca wybierzesz z listy w danych listy.</p>}
    {places.map((p) => <div class="row" key={p}><span class="name">{p}</span>
      <button type="button" class="icon" aria-label={`Usuń lokalizację ${p}`} onClick={() => update((d) => removePlace(d, p))}><Icon d={TRASH} /></button></div>)}
    <form class="add" onSubmit={(e) => { e.preventDefault(); update((d) => addPlace(d, name)); setName(''); }}>
      <div class="field"><input aria-label="Nowa ulubiona lokalizacja" placeholder="Nazwa miejsca" value={name} autoComplete="off" onInput={(e) => setName(e.currentTarget.value)} /></div>
      <button disabled={!name.trim()}>Dodaj</button>
    </form>
  </section>;
}

function Reset({ onReset }: { onReset: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button onClick={() => setAsking(true)}>Zresetuj do ustawień początkowych</button>;
  return <section class="panel" role="alertdialog" aria-label="Reset aplikacji">
    <h2>Usunąć wszystkie dane?</h2>
    <p>Znikną wszystkie listy{db.active && ', także wstrzymana'} i cała historia, maks. czas scrubbera, imię, ulubione lokalizacje i pozostałe ustawienia. Tego nie da się cofnąć.</p>
    <button class="primary danger" onClick={onReset}>Usuń wszystko</button>
    <button onClick={() => setAsking(false)}>Anuluj</button>
  </section>;
}

function Settings({ onBack, onReset, toggles }: { onBack: () => void; onReset: () => void; toggles: Toggles }) {
  return <main class="page">
    <h1>Ustawienia</h1>
    <ScrubberMax save="Zapisz" />
    <label class="row">Liczba czujników tlenu
      <select value={db.settings.sensors} onChange={(e) => { const n = Number(e.currentTarget.value); update((d) => { d.settings.sensors = n; if (d.active) d.active.sensors = n; }); }}>
        {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
    </label>
    <label class="row">Nie wygaszaj ekranu
      <input class="switch" type="checkbox" role="switch" checked={toggles.keepAwake} onChange={(e) => setAwake(e.currentTarget.checked)} />
    </label>
    <Favourites />
    <p class="note">Nazwę lokalizacji podaje serwis BigDataCloud. Aplikacja wysyła mu tylko przybliżone położenie, z dokładnością do około 100 m.</p>
    <Reset onReset={onReset} />
    <button class="quiet" onClick={onBack}>Wróć</button>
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
  const [info, setInfo] = useState(false);
  const letters = !!entry?.point.letter;
  const closeInfo = () => { update((d) => introSeen(d.active!)); setInfo(false); heading.current?.focus({ preventScroll: true }); };

  return <div class={letters ? 'run lettered' : 'run'}>
    <nav class="top">
      <button onClick={onPause}>Pauza</button>
      <span>{entry ? `Krok ${entry.step.n} z ${STEPS.length}` : { header: 'Dane', decision: 'Decyzja', summary: 'Koniec' }[run.pos] ?? 'Później'}</span>
      <AwakeButton {...toggles} />
      <ThemeButton {...toggles} />
      <button class="list" aria-label={skipped(run).length ? `Lista, pominięte punkty: ${skipped(run).length}` : 'Lista'} onClick={onList}>Lista{skipped(run).length > 0 && <span class="mark">!</span>}</button>
    </nav>
    <progress max={ids.length} value={done} aria-label={`Potwierdzono ${done} z ${ids.length}`} />
    {away != null && <p class="alert">Aplikacja była w tle przez {duration(away)}. Lista nie podaje, co powtórzyć po przerwie. <button onClick={clearAway}>OK</button></p>}
    <main class="card" tabIndex={-1} ref={heading} key={run.pos}>
      {run.pos === 'header' ? <HeaderCard run={run} />
        : run.pos === 'decision' ? <DecisionCard run={run} />
        : run.pos === SECURE ? <><p class="step">{SOURCE.laterIf}</p><h1>{SOURCE.laterDo}</h1></>
        : run.pos === 'summary' ? <Summary run={run} onPause={onPause} />
        : entry && <PointCard run={run} />}
      </main>
    <Actions run={run} go={go} onFinished={onFinished}>
      {letters && <button class="info" aria-label={`Wszystkie podpunkty kroku ${entry!.step.n}`} onClick={() => setInfo(true)}>i</button>}
    </Actions>
    {letters && (info || introDue(run)) && <StepSheet key={entry!.step.n} step={entry!.step} onClose={closeInfo} />}
  </div>;
}

/** Cały krok w układzie z oryginalnej strony: tytuł, dopisek i podpunkty jeden pod drugim. */
function StepSheet({ step, onClose }: { step: Step; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const opened = useRef(Date.now());
  useEffect(() => {
    document.body.classList.add('modal');
    // Po fokusie karty, który ustawia ekran listy.
    const t = setTimeout(() => box.current?.focus({ preventScroll: true }));
    return () => { clearTimeout(t); document.body.classList.remove('modal'); };
  }, []);
  // Okienko otwiera się pod palcem po „Wykonane”, więc drugie stuknięcie nie może go od razu zamknąć.
  const close = () => { if (Date.now() - opened.current > 300) onClose(); };
  return <div class="overlay center" onClick={(e) => { if (e.target === e.currentTarget) close(); }} onKeyDown={(e) => { if (e.key === 'Escape') close(); }}>
    <div class="dialog source" role="dialog" aria-modal="true" aria-label={`Krok ${step.n}, wszystkie podpunkty`} tabIndex={-1} ref={box}>
      <div class="paper">
        {step.final && <p class="section">{SOURCE.finalTitle}</p>}
        <h2><i aria-hidden="true" />{step.n}. {chem(step.title)}</h2>
        {step.hint && <p class="hint">{step.hint}</p>}
        <ul>{step.points.map((p, i) => <li key={p.id}>
          {p.label && p.label !== step.points[i - 1]?.label && <p class="label">{p.label}</p>}
          <p class="item"><b>{p.letter}.</b><span>{chem(p.text)}</span></p></li>)}</ul>
      </div>
      <button class="primary" onClick={close}>Zamknij</button>
    </div>
  </div>;
}

function Actions({ run, go, onFinished, children }: { children?: ComponentChildren; run: Run; go: (by: 1 | -1) => void; onFinished: (id: string) => void }) {
  const [override, setOverride] = useState(false);
  useEffect(() => setOverride(false), [run.pos, JSON.stringify(run.values)]);
  const gap = timerGap(run, run.pos, Date.now());
  const [, redraw] = useState(0);
  // Informacja o stoperze znika w chwili, gdy mija minimum.
  useEffect(() => {
    if (gap?.state !== 'running') return;
    const t = setTimeout(() => redraw((n) => n + 1), gap.min - gap.elapsed + 50);
    return () => clearTimeout(t);
  });
  const back = run.pos !== 'header' && <button onClick={() => go(-1)}>Wstecz</button>;
  const isPoint = run.pos === SECURE || POINT_BY_ID.has(run.pos);
  if (run.pos === 'header') return <div class="actions"><button key="header" class="primary" onClick={() => go(1)}>Dalej</button></div>;
  if (run.pos === 'summary') {
    const whole = missing(run).length === 0;
    return <div class="actions">
      <DoneButton key="finish" class={whole ? '' : 'danger'} onDone={() => { const id = run.id; update((d) => finish(d, Date.now())); onFinished(id); }}>
        {whole ? 'Zakończ i zapisz w historii' : 'Zakończ jako niepełną'}</DoneButton>
      {back}
    </div>;
  }
  if (!isPoint) return <div class="actions">{back}</div>;
  const check = run.checks[run.pos];
  if (check) return <div class="actions">{children}
    <button key={`${run.pos}:next`} class={`primary ${check.outOfRange ? 'danger' : 'confirmed'}`} aria-label="Dalej" onClick={() => go(1)}>Dalej
      <small>potwierdzono o {time(check.at)}{check.outOfRange && ', wartość poza zakresem'}</small></button>
    <div class="pair">{back}<button onClick={() => update((d) => { delete d.active!.checks[run.pos]; })} aria-label="Cofnij potwierdzenie">Cofnij</button></div>
  </div>;
  const bad = outOfRange(run, run.pos);
  const stop = blocker(run, run.pos) ?? undefined;
  const note = gap && !stop && { none: 'bez stopera', running: 'stoper jeszcze odlicza', short: `stoper ${clock(gap.elapsed)} z ${clock(gap.min)}` }[gap.state];
  return <div class="actions">{children}
    {bad && override && <p class="warn">Wpisana wartość jest poza zakresem z listy. Potwierdzić mimo to?</p>}
    {bad && !override
      ? <button key={`${run.pos}:warn`} class="primary danger" onClick={() => setOverride(true)}>Wykonane</button>
      : <DoneButton key={`${run.pos}:done`} class={bad ? 'danger' : ''} blocked={stop} onDone={() => update((d) => confirm(d.active!, Date.now()))}>{bad ? 'Potwierdź mimo to' : 'Wykonane'}{note && <small>{note}</small>}</DoneButton>}
    <div class="pair">{back}<button onClick={() => go(1)}>Pomiń na razie</button></div>
  </div>;
}

const chem = (s: string) => s.split(/(?<=O)(2)(?!\d|[.,]\d)/).map((x, i) => (i % 2 ? <sub>{x}</sub> : x));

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
    {point.marks?.map((m) => <Mark key={m.key} checked={marked(run, point.id, m.key)} onChange={(on) => update((d) => setMark(d.active!, point.id, m.key, on))}>{m.label}</Mark>)}
    {point.fields && <Fields run={run} point={point} fields={point.fields(run.sensors)} />}
    <Note key={point.id} run={run} id={point.id} />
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
  // Odliczanie w dół; w górę, aby 0:00 pojawiło się dokładnie wtedy, gdy mija minimum.
  const left = Math.ceil(Math.max(0, (min ?? 0) - elapsed) / 1000) * 1000;
  useEffect(() => {
    if (running && reached && !beeped.current) { beeped.current = true; beep(); }
  }, [running, reached]);
  const start = () => {
    beeped.current = false;
    const at = Date.now(); setNow(at);
    update((d) => startTimer(d.active!, point.id, at));
  };
  return <section class={`timer ${reached ? 'reached' : ''}`}>
    <output>{clock(min == null ? elapsed : left)}</output>
    <p>{min == null ? 'bez limitu' : reached ? `Minęło ${clock(min)}, łącznie ${clock(elapsed)}`
      : t && !running ? `zatrzymany po ${clock(elapsed)}` : `minimum${point.timer!.wholeStep ? ' dla całego kroku' : ''}`}
      {t?.interrupted && ', przerwany'}{t?.background && ', aplikacja była w tle'}</p>
    {running
      ? <button onClick={() => update((d) => stopTimer(d.active!, point.id, Date.now()))}>Stop</button>
      : <button onClick={start}>{t ? 'Reset' : 'Start'}</button>}
  </section>;
}

function Fields({ run, point, fields }: { run: Run; point: Point; fields: Field[] }) {
  const [photo, setPhoto] = useState(false);
  const ok = marked(run, point.id, OK);
  const bar = fields[0].unit === 'bar';
  const num = (f?: Field) => (f ? parseNum(run.values[f.key]?.v ?? '') : null);
  const set = (key: string, v: string | null) => update((d) => setValue(d.active!, key, v));
  return <section class="fields">
    {/* Wpisana wartość poza zakresem i znacznik „w zakresie” wykluczają się. */}
    <Mark checked={ok} disabled={!ok && outOfRange(run, point.id)} onChange={(on) => update((d) => setMark(d.active!, point.id, OK, on))}>{point.okMark}</Mark>
    <div class="row"><h2>lub podaj wartości</h2>
      {!bar && <button class="small" disabled={ok} onClick={() => setPhoto(true)}>Ze zdjęcia</button>}</div>
    <div class={ok ? 'grid off' : 'grid'}>{fields.map((f, i) => bar
      ? <WheelField key={f.key} kind="bar" label={f.label} value={num(f)} start={num(fields[i - 1]) ?? 0} disabled={ok} onChange={(v) => set(f.key, v == null ? null : String(v))} />
      : <ValueInput key={f.key} field={f} value={run.values[f.key]?.v ?? ''} disabled={ok} onInput={(v) => set(f.key, v)} />)}</div>
    {photo && <PhotoReader fields={fields} onClose={() => setPhoto(false)} onSave={(vals) => {
      update((d) => { for (const [k, v] of Object.entries(vals)) setValue(d.active!, k, v, true); });
      setPhoto(false);
    }} />}
  </section>;
}

export function ValueInput({ field, value, disabled, onInput, onFocus }: { field: Field; value: string; disabled?: boolean; onInput: (v: string) => void; onFocus?: () => void }) {
  const state = checkValue(field, value);
  const limits = limitText(field);
  return <label class={`field ${state}`}>{field.label}, {field.unit}
    <input type="text" inputMode="decimal" autoComplete="off" value={value} disabled={disabled} onFocus={onFocus} onInput={(e) => onInput(e.currentTarget.value)} />
    {state === 'out' ? <small role="alert">Poza {limits}</small>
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
    <h1>Dane listy <small>(opcjonalnie)</small></h1>
    <div class="grid two">
    <label class="field wide">Imię<input value={run.header.name} autoComplete="given-name" onInput={(e) => set({ name: e.currentTarget.value })} /></label>
    <label class="field wide">{SOURCE.date.replace(':', '')}<input type="date" value={run.header.date} onInput={(e) => set({ date: e.currentTarget.value })} /></label>
    <PlaceField run={run} />
    </div>
    <Choice label={SOURCE.before} value={run.header.before} options={[['no', SOURCE.no], ['yes', SOURCE.yes]]} onPick={(before) => set({ before })} />
    <Choice label={SOURCE.scrubber} value={run.header.scrubber} options={[['new', SOURCE.scrubberNew], ['used', SOURCE.scrubberUsed]]} onPick={(kind) => update((d) => setScrubber(d.active!, kind))} />
    <ScrubberTimes run={run} />
  </>;
}

/** Miejsce ustala się samo raz na listę. Tego, co wpisał nurek, nic nie nadpisuje. */
function PlaceField({ run }: { run: Run }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const id = run.id;
  const set = (place: string) => update((d) => { if (d.active?.id === id) d.active.header.place = place; });
  const locate = async () => {
    const before = db.active?.header.place ?? '';
    set(before); setBusy(true); setError('');
    const r = await findPlace();
    if ('place' in r && db.active?.id === id && db.active.header.place === before) set(r.place);
    setError('error' in r ? r.error : ''); setBusy(false);
  };
  useEffect(() => { if (run.header.place == null) void locate(); }, []);
  const places = db.settings.places ?? [];
  return <div class="field wide place"><label for="place">Lokalizacja</label>
    <div class={places.length ? 'pick' : ''}><input id="place" value={run.header.place ?? ''} placeholder={busy ? 'Ustalam miejsce…' : error || 'Wpisz miejsce'} autoComplete="off" onInput={(e) => set(e.currentTarget.value)} />
      <button type="button" class="icon" aria-label="Ustal lokalizację" disabled={busy} onClick={locate}><Icon d={PIN} /></button>
      {/* Systemowa lista wyboru, położona na ikonie. */}
      {places.length > 0 && <span class="button icon drop"><Icon d={DOWN} />
        <select aria-label="Wybierz ulubioną lokalizację" value="" onChange={(e) => { if (e.currentTarget.value) set(e.currentTarget.value); e.currentTarget.value = ''; }}>
          <option value="" disabled>Ulubione lokalizacje</option>
          {places.map((p) => <option key={p} value={p}>{p}</option>)}
        </select></span>}</div>
  </div>;
}

function ScrubberTimes({ run }: { run: Run }) {
  const { total, used, left } = scrubber(run);
  const fresh = run.header.scrubber === 'new' && used === 0;
  return <>
    <div class="grid two even">
      <div class="field">{SOURCE.total}<output class="value">{total == null ? 'brak' : hm(total)}</output></div>
      <WheelField kind="time" label="Czas wykorzystany" value={used} disabled={fresh} onChange={(v) => update((d) => setValue(d.active!, 'scrubUsed', v == null ? null : String(v)))} />
    </div>
    {left != null && (left < 0
      ? <p class="warn">Czas wykorzystany przekracza Twój maksymalny o {hm(-left)}.</p>
      : <p>Pozostało <b>{hm(left)}</b>.</p>)}
    <p class="note">Czas całkowity pochodzi z Twoich ustawień, lista go nie podaje.</p>
  </>;
}

function DecisionCard({ run }: { run: Run }) {
  const pick = (v: 'now' | 'end') => update((d) => decide(d.active!, v, Date.now()));
  return <>
    <h1>Co dalej?</h1>
    <section class="panel"><p><b>{SOURCE.nowIf}</b><br />{SOURCE.nowDo}</p>
      <button class="primary" onClick={() => pick('now')}>Przejdź do czynności kontrolnych <small>opcjonalne, kroki 15–20</small></button></section>
    <section class="panel"><p><b>{SOURCE.laterIf}</b><br />{SOURCE.laterDo}</p>
      <button onClick={() => pick('end')}>Zakończ checklistę <small>bez kroków 15–20</small></button></section>
    {run.header.before && <p class="note">W danych listy zaznaczono: {SOURCE.before} {run.header.before === 'yes' ? SOURCE.yes : SOURCE.no}.</p>}
  </>;
}

function Summary({ run, onPause }: { run: Run; onPause: () => void }) {
  const left = missing(run);
  const total = toConfirm(run).length;
  return <>
    <h1>{left.length ? 'Lista niepełna' : 'Lista kompletna'}</h1>
    <p>Potwierdzono {total - left.length} z {total}.</p>
    {left.length > 0 && <><p>Bez potwierdzenia:</p><div class="chips">
      {left.map((id) => <button key={id} onClick={() => update((d) => goTo(d.active!, id, Date.now()))}>{posName(id)}</button>)}
    </div></>}
    <Issues run={run} />
    {withoutFinal(run) && <>
      <p class="note"><b>Pominięto kroki 15–20:</b> czynności kontrolne przed rozpoczęciem nurkowania.</p>
      <Gap>Lista nie podaje, które testy powtórzyć, jeśli nurkowanie odbędzie się później.</Gap>
      <button onClick={onPause}>Wstrzymaj do czasu nurkowania</button>
      <button onClick={() => update((d) => decide(d.active!, 'now', Date.now()))}>Przejdź jednak do kroków 15–20</button>
    </>}
  </>;
}

/** Fakty warte uwagi: wartości poza zakresem i stopery krótsze niż minimum. */
function issues(run: Run): string[] {
  const out: string[] = [];
  const { total, used, left } = scrubber(run);
  if (left != null && left < 0) out.push(`Scrubber: czas wykorzystany ${hm(used!)} przekracza maksymalny ${hm(total!)}`);
  for (const { where, field } of recordedValues(run)) {
    const c = checkValue(field, run.values[field.key].v);
    if (c === 'out') out.push(`${where}, ${field.label}: ${run.values[field.key].v} ${field.unit} (poza zakresem ${limitText(field)})`);
    if (c === 'invalid') out.push(`${where}, ${field.label}: „${run.values[field.key].v}” to nie jest liczba`);
  }
  for (const id of sequence(run)) {
    const gap = run.checks[id] && timerGap(run, id, Date.now());
    if (!gap) continue;
    out.push(gap.state === 'none' ? `${posName(id)}: potwierdzono bez stopera` : `${posName(id)}: stoper zatrzymany po ${clock(gap.elapsed)} (minimum ${clock(gap.min)})`);
  }
  return out;
}
function Issues({ run }: { run: Run }) {
  const list = issues(run);
  return list.length ? <section class="warnbox"><h2>Do sprawdzenia</h2><ul>{list.map((x) => <li key={x}>{x}</li>)}</ul></section> : null;
}

function Overview({ run, onClose }: { run: Run; onClose: () => void }) {
  const seq = sequence(run);
  const list = useRef<HTMLElement>(null);
  useLayoutEffect(() => { list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' }); }, []);
  const go = (id: string) => { update((d) => goTo(d.active!, id, Date.now())); onClose(); };
  const Item = ({ id, text }: { id: string; text: ComponentChildren }) => <li>
    <button disabled={!seq.includes(id)} aria-current={run.pos === id ? 'step' : undefined} onClick={() => go(id)}>
      {run.checks[id] ? <span class="tick" role="img" aria-label="potwierdzone">✓</span>
        : wasSkipped(run, id) ? <span class="mark" aria-hidden="true">!</span> : <span />}
      <span>{text}{wasSkipped(run, id) && <em class="skipped">Pominięty</em>}</span>
    </button></li>;
  const block = (final: boolean) => STEPS.filter((s) => !!s.final === final).map((s) => s.points[0].letter
    ? <li key={s.n}><h2>{s.n}. {s.title}</h2><ul>{s.points.map((p) => <Item key={p.id} id={p.id} text={<><b>{p.letter}.</b> {chem(p.text)}</>} />)}</ul></li>
    : <Item key={s.n} id={s.points[0].id} text={<b>{s.n}. {s.title}</b>} />);
  return <div class="run">
    <nav class="top"><button onClick={onClose}>Zamknij</button><span>Wszystkie punkty{skipped(run).length > 0 && <small>pominięte: {skipped(run).length}</small>}</span></nav>
    <main class="overview" ref={list}>
      <OriginalButton class="original-link" />
      {skipped(run).length > 0 && <p class="warn">Pominięte punkty: {skipped(run).length}. Stuknij punkt, aby do niego wrócić.</p>}
      <ul>
      <Item id="header" text="Dane listy" />
      {block(false)}
      <Item id="decision" text="Zakończenie lub kroki 15–20" />
      {run.dive === 'later' && <Item id={SECURE} text="Zabezpieczenie urządzenia" />}
      <li><h2>{SOURCE.finalTitle}</h2>{run.dive !== 'now' && <p class="note">Opcjonalne. Wybierzesz je po kroku 14.</p>}</li>
      {block(true)}
      {run.dive && <Item id="summary" text="Podsumowanie" />}
    </ul></main>
  </div>;
}

/* ---------- Historia ---------- */

const status = (r: Run) => !isComplete(r) ? 'Niepełna' : withoutFinal(r) ? 'Pełna, bez kroków 15–20' : 'Pełna';

function History({ onBack, open }: { onBack: () => void; open: (id: string) => void }) {
  return <main class="page">
    <h1>Historia</h1>
    <p class="note">Ostatnie {HISTORY_LIMIT} list, zapisane tylko na tym urządzeniu.</p>
    {db.history.length === 0 && <p>Nie ma jeszcze zakończonych list.</p>}
    {db.history.length > 0 && <p class="note">Przesuń wpis w lewo, aby go usunąć.</p>}
    {db.history.map((r) => <SwipeRow key={r.id} icon={<Icon d={TRASH} />} deleteLabel={`Usuń wpis ${dateTime(r.startedAt)}`} onDelete={() => update((d) => removeEntry(d, r.id))}>
      <button class="entry" onClick={() => open(r.id)}>
        {isComplete(r) && !issues(r).length ? <i class="tick" aria-hidden="true">✓</i> : <i class="mark" aria-hidden="true">!</i>}
        <b>{dateTime(r.startedAt)}{r.header.place && `, ${r.header.place}`}</b><span>{status(r)}{issues(r).length > 0 && `, uwagi: ${issues(r).length}`}</span>
      </button>
    </SwipeRow>)}
    <button class="quiet" onClick={onBack}>Wróć</button>
  </main>;
}

function Entry({ run, onBack, onReopen }: { run: Run; onBack: () => void; onReopen: () => void }) {
  const [asking, setAsking] = useState(false);
  const left = missing(run);
  const notes = Object.entries(run.notes).filter(([, n]) => n.trim());
  const marks = POINTS.flatMap(({ point: p }) => [...(p.marks ?? []), ...(p.okMark ? [{ key: OK, label: p.okMark }] : [])]
    .filter((m) => marked(run, p.id, m.key)).map((m) => [p.id, m.label]));
  const Row = ({ k, children }: { k: string; children: ComponentChildren }) => <><dt>{k}</dt><dd>{children}</dd></>;
  return <main class="page">
    <h1>{status(run)}</h1>
    <dl>
      <Row k="Początek">{dateTime(run.startedAt)}</Row>
      <Row k="Koniec">{run.endedAt ? dateTime(run.endedAt) : ''}</Row>
      {run.header.name && <Row k="Imię">{run.header.name}</Row>}
      {run.header.date && <Row k="Data">{run.header.date}</Row>}
      {run.header.place && <Row k="Lokalizacja">{run.header.place}</Row>}
      {run.header.before && <Row k="Bezpośrednio przed nurkowaniem">{run.header.before === 'yes' ? SOURCE.yes : SOURCE.no}</Row>}
      {run.header.scrubber && <Row k="Scrubber">{run.header.scrubber === 'new' ? SOURCE.scrubberNew : SOURCE.scrubberUsed}</Row>}
      <Row k="Potwierdzono">{toConfirm(run).length - left.length} z {toConfirm(run).length}</Row>
    </dl>
    {asking
      ? <section class="panel" role="alertdialog" aria-label="Wznowienie z historii">
          <p>Masz już wstrzymaną listę. Trafi do historii jako niepełna, a ta zajmie jej miejsce.</p>
          <button class="primary" onClick={onReopen}>Wznów tę listę</button>
          <button onClick={() => setAsking(false)}>Anuluj</button>
        </section>
      : <button onClick={() => (db.active ? setAsking(true) : onReopen())}>Wznów tę listę</button>}
    {left.length > 0 && <p>Bez potwierdzenia: {left.map(posName).join(', ')}{!run.dive && '. Listę przerwano przed wyborem po kroku 14, kroków 15–20 nie rozpoczęto'}.</p>}
    {withoutFinal(run) && <p>Pominięto kroki 15–20: czynności kontrolne przed rozpoczęciem nurkowania.</p>}
    <Issues run={run} />
    {recordedValues(run).length > 0 && <><h2>Wartości</h2><dl>{recordedValues(run).map(({ where, field }) =>
      <Row key={field.key} k={`${where}, ${field.label}`}>{showValue(field, run.values[field.key].v)}{run.values[field.key].photo && ' (ze zdjęcia)'}</Row>)}</dl></>}
    {marks.length > 0 && <><h2>Znaczniki</h2><dl>{marks.map(([id, label]) => <Row key={id + label} k={posName(id)}>{label}</Row>)}</dl></>}
    {Object.keys(run.timers).length > 0 && <><h2>Stopery</h2><dl>{Object.entries(run.timers).map(([id, t]) =>
      <Row key={id} k={posName(id)}>{clock(t.elapsed ?? 0)}{t.interrupted && ', przerwany'}{t.background && ', aplikacja była w tle'}</Row>)}</dl></>}
    {run.pauses.length > 0 && <><h2>Przerwy</h2><dl>{run.pauses.map((p) =>
      <Row key={p.from} k={dateTime(p.from)}>{duration((p.to ?? p.from) - p.from)}, {posName(p.pos)}</Row>)}</dl></>}
    {notes.length > 0 && <><h2>Notatki</h2><dl>{notes.map(([id, n]) => <Row key={id} k={posName(id)}>{n}</Row>)}</dl></>}
    <button class="quiet" onClick={onBack}>Wróć do historii</button>
  </main>;
}
