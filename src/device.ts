import { useEffect, useLayoutEffect, useState } from 'preact/hooks';

/** Ekran włączony, dopóki `on`. Zwraca, czy system faktycznie przyznał blokadę. */
export function useWakeLock(on: boolean): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!on) return;
    let lock: WakeLockSentinel | null = null;
    let alive = true;
    const get = async () => {
      if (!alive || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      try {
        const l = await navigator.wakeLock.request('screen');
        if (!alive) { void l.release(); return; }
        lock = l;
        setHeld(true);
        l.addEventListener('release', () => setHeld(false));
      } catch { setHeld(false); }
    };
    void get();
    // System zwalnia blokadę po przejściu w tło; dotknięcie ponawia próbę, jeśli wymaga gestu.
    document.addEventListener('visibilitychange', get);
    document.addEventListener('pointerup', get);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', get);
      document.removeEventListener('pointerup', get);
      void lock?.release();
      setHeld(false);
    };
  }, [on]);
  return held;
}

/** Domyślnie ciemny układ (tak samo w index.html, żeby nie było jasnego błysku przy starcie). */
export function useTheme(choice: 'light' | 'dark' = 'dark') {
  useLayoutEffect(() => { document.documentElement.dataset.theme = choice; }, [choice]);
  return choice;
}

let audio: AudioContext | null = null;
/** Przeglądarka pozwala na dźwięk dopiero po dotknięciu, a po przejściu w tło może go znów wstrzymać. */
export function initSound() {
  const wake = () => {
    try {
      if (!audio) {
        // Nie przerywaj muzyki grającej w innej aplikacji.
        const session = (navigator as { audioSession?: { type: string } }).audioSession;
        if (session) session.type = 'ambient';
        audio = new AudioContext();
      }
      if (audio.state !== 'running') audio.resume().catch(() => {});
    } catch { /* brak dźwięku */ }
  };
  for (const type of ['click', 'touchend']) document.addEventListener(type, wake, { capture: true, passive: true });
}
export function beep() {
  navigator.vibrate?.([200, 100, 200]);
  if (!audio) return;
  for (const at of [0, 0.25, 0.5]) {
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = 880; g.gain.value = 0.3;
    o.connect(g).connect(audio.destination);
    o.start(audio.currentTime + at); o.stop(audio.currentTime + at + 0.15);
  }
}

/** Ciche dwa tony potwierdzenia, coraz wyższe. */
export function checkSound() {
  if (!audio) return;
  const at = audio.currentTime;
  for (const [i, hz] of [660, 990].entries()) {
    const t = at + i * 0.07, o = audio.createOscillator(), g = audio.createGain();
    o.type = 'sine'; o.frequency.value = hz;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.08, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.connect(g).connect(audio.destination);
    o.start(t); o.stop(t + 0.13);
  }
}

let clicked = 0;
/** Cichy klik rolki. Przy szybkim obrocie nie częściej niż co 25 ms. */
function clickSound() {
  if (audio?.state !== 'running' || audio.currentTime - clicked < 0.025) return;
  const t = clicked = audio.currentTime;
  const o = audio.createOscillator(), g = audio.createGain();
  o.frequency.value = 1800;
  g.gain.setValueAtTime(0.06, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.015);
  o.connect(g).connect(audio.destination);
  o.start(t); o.stop(t + 0.02);
}

let haptic: HTMLLabelElement | null = null;
/**
 * Klik i krótkie drgnięcie rolki. Android ma do tego API. iPhone nie ma, ale do iOS 26.4 drga po
 * programowym przełączeniu natywnego przełącznika. Od iOS 26.5 Apple to zablokowało i nic się nie dzieje.
 */
export function tick() {
  clickSound();
  if ('vibrate' in navigator) { navigator.vibrate(8); return; }
  if (!haptic) {
    haptic = document.createElement('label');
    haptic.className = 'haptic';
    haptic.ariaHidden = 'true';
    const input = document.createElement('input');
    input.type = 'checkbox'; input.tabIndex = -1; input.setAttribute('switch', '');
    haptic.append(input);
    document.body.append(haptic);
  }
  haptic.click();
}

export type Offline = 'checking' | 'ready' | 'unavailable';
let waiting: ServiceWorker | null = null;
export function useOffline(): { offline: Offline; update: boolean; applyUpdate: () => void } {
  const [offline, setOffline] = useState<Offline>('checking');
  const [update, setUpdate] = useState(false);
  useEffect(() => {
    if (!('serviceWorker' in navigator) || !location.protocol.startsWith('http') || import.meta.env.DEV) {
      setOffline('unavailable');
      return;
    }
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      const check = () => { if (reg.waiting && reg.active) { waiting = reg.waiting; setUpdate(true); } };
      check();
      reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', check));
      void navigator.serviceWorker.ready.then((r) => { setOffline('ready'); r.active?.postMessage('ocr'); });
    }).catch(() => setOffline(navigator.serviceWorker.controller ? 'ready' : 'unavailable'));
  }, []);
  const applyUpdate = () => {
    navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
    waiting?.postMessage('update');
  };
  return { offline, update, applyUpdate };
}
