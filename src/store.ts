import { emptyDB, pause, type DB } from './run';

const KEY = 'prism2.db';
const SEEN = 'prism2.lastSeen';

export let db: DB = emptyDB();
export let saveFailed = false;
let listener = () => {};
export const onChange = (fn: () => void) => { listener = fn; };

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
    saveFailed = false;
  } catch {
    saveFailed = true;
  }
}
/** Każda zmiana jest od razu zapisywana na urządzeniu. */
export function update(fn: (db: DB) => void) {
  fn(db);
  save();
  markSeen();
  listener();
}
/** Nieodwracalne: usuwa listy, historię i ustawienia, także kopie nieczytelnych danych. */
export function resetAll() {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith('prism2.')) localStorage.removeItem(k); } catch { /* zgłasza save() */ }
  db = emptyDB();
  update(() => {});
}
export function markSeen() {
  try { localStorage.setItem(SEEN, String(Date.now())); } catch { /* zgłasza save() */ }
}

export function load() {
  const raw = localStorage.getItem(KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as DB;
      if (parsed.v !== 1) throw new Error('version');
      db = parsed;
    } catch {
      // Nie nadpisujemy nieczytelnych danych bez kopii.
      localStorage.setItem(`${KEY}.uszkodzone.${Date.now()}`, raw);
    }
  }
  // Aplikacja została zamknięta bez pauzy: liczymy ją od ostatniego śladu życia.
  if (db.active) {
    const seen = Number(localStorage.getItem(SEEN)) || Date.now();
    pause(db.active, Math.min(seen, Date.now()));
    save();
  }
}
