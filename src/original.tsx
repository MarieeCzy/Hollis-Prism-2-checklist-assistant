import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

/** Strona PDF jako obraz: plik PDF otwarty z ekranu początkowego iPhone'a nie ma przycisku powrotu. */
function Viewer({ onClose }: { onClose: () => void }) {
  const [zoom, setZoom] = useState(1);
  const box = useRef<HTMLDivElement>(null);
  const last = useRef(1);
  useEffect(() => {
    document.body.classList.add('modal');
    return () => document.body.classList.remove('modal');
  }, []);
  // Środek widoku zostaje w miejscu. Pierwsze powiększenie zaczyna od góry lewej kolumny.
  useLayoutEffect(() => {
    const b = box.current!, k = zoom / last.current;
    b.scrollTo(last.current === 1 ? 0 : (b.scrollLeft + b.clientWidth / 2) * k - b.clientWidth / 2, last.current === 1 ? b.scrollTop * k : (b.scrollTop + b.clientHeight / 2) * k - b.clientHeight / 2);
    last.current = zoom;
  }, [zoom]);
  return <div class="sheet original" role="dialog" aria-modal="true" aria-label="Oryginalna lista z PDF">
    <nav class="top"><button onClick={onClose}>Zamknij</button><span>Oryginał, s. 87</span>
      <button aria-label="Pomniejsz" disabled={zoom === 1} onClick={() => setZoom(zoom - 1)}>−</button>
      <button aria-label="Powiększ" disabled={zoom === 4} onClick={() => setZoom(zoom + 1)}>+</button></nav>
    <div ref={box} tabIndex={0}><img src="./oryginal.png" alt="Strona 87 instrukcji: lista kontrolna, poziom 2" width="1819" height="2573" style={{ width: `${zoom * 100}%` }} /></div>
  </div>;
}

export function OriginalButton({ class: cls }: { class?: string }) {
  const [open, setOpen] = useState(false);
  return <><button class={cls} onClick={() => setOpen(true)}>Oryginalna lista (PDF)</button>{open && <Viewer onClose={() => setOpen(false)} />}</>;
}
