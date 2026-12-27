// Treść listy: dosłownie z PDF (s. 87). Nie poprawiać ani nie uzupełniać z głowy.
// `npm run verify-source -- <pdf>` porównuje ten plik ze źródłem.
// Pole `gap` to dopisek aplikacji i tak jest pokazywane.

export interface Field { key: string; label: string; unit: string; min?: number; max?: number }
export interface Point {
  id: string;
  letter?: string;
  text: string;
  /** Podtytuł drukowany nad punktem (krok 9). */
  label?: string;
  gap?: string;
  /** min: drukowany minimalny czas w s; null = stoper bez limitu, bo źródło go nie podaje.
   *  wholeStep: źródło podaje czas dla całego kroku, a miejsce stopera wybrała aplikacja. */
  timer?: { min: number | null; wholeStep?: true };
  fields?: (sensors: number) => Field[];
  /** Znaczniki aplikacji (nie z PDF). Wszystkie są potrzebne do potwierdzenia punktu. */
  marks?: { key: string; label: string }[];
  /** Znacznik aplikacji zastępujący wpisanie wartości: potrzebny jest on albo komplet wartości. */
  okMark?: string;
}
export interface Step { n: number; title: string; hint?: string; points: Point[]; final?: boolean }

const sensorFields = (prefix: string, min: number, max: number) => (count: number): Field[] =>
  Array.from({ length: count }, (_, i) => ({
    key: `${prefix}${i + 1}`, label: `Czujnik ${i + 1}`, unit: 'mV', min, max,
  }));

const pressure = (prefix: string) => (): Field[] => [
  { key: `${prefix}Start`, label: 'Manometr: początek', unit: 'bar' },
  { key: `${prefix}End`, label: 'Manometr: koniec', unit: 'bar' },
];

const DROP_GAP = 'Lista nie podaje dopuszczalnego spadku ciśnienia.';

type P = [letter: string, text: string, extra?: Partial<Point>];
const step = (n: number, title: string, points: P[] = [], extra: Partial<Step> = {}, single: Partial<Point> = {}): Step => ({
  n, title, ...extra,
  points: points.length
    ? points.map(([letter, text, more]) => ({ id: `${n}${letter}`, letter, text, ...more }))
    : [{ id: `${n}`, text: '', ...single }],
});

export const SOURCE = {
  title: 'LISTA KONTROLNA POD KĄTEM DZIAŁANIA POSZCZEGÓLNYCH ELEMENTÓW',
  level: 'POZIOM 2',
  name: 'Imię i nazwisko:', date: 'Data:', dateBlank: '/__/__',
  before: 'Bezpośrednio przed nurkowaniem:', no: 'Nie', yes: 'Tak',
  scrubber: 'Scrubber:', scrubberNew: 'Nowy', scrubberUsed: 'Używany',
  total: 'Czas całkowity', used: 'Czas wykorzystany scrubbera:',
  nowIf: 'Jeśli nurkowanie będzie miało miejsce od razu:',
  nowDo: 'Należy przejść do „Czynności kontrole przed rozpoczęciem nurkowania”',
  laterIf: 'Jeśli nurkowanie nie będzie miało miejsca od razu:',
  laterDo: 'Należy zakręcić zawory butli z tlenem i diluentem, spuścić ciśnienie z węży, wyłączyć układy elektroniczne i zabezpieczyć urządzenie.',
  finalTitle: 'Czynności kontrolne przed rozpoczęciem nurkowania:',
};

export const HEADER_FIELDS: Field[] = [
  { key: 'scrubTotal', label: SOURCE.total, unit: 'min' },
  { key: 'scrubUsed', label: 'Czas wykorzystany', unit: 'min' },
];

export const STEPS: Step[] = [
  step(1, 'Lista kontrolna w zakresie montażu wykonana', [], {}, {
    gap: 'Lista montażowa nie jest częścią tego dokumentu ani aplikacji. Tutaj potwierdzasz tylko, że została wykonana.',
  }),
  step(2, 'Zamontowanie zanalizowanych i oznaczonych butli z gazem', [], {}, {
    marks: [{ key: 'o2', label: 'Butla tlenowa: zanalizowano i oznaczono' }, { key: 'dil', label: 'Butla z diluentem: zanalizowano i oznaczono' }],
  }),
  step(3, 'Włączenie handsetu.', [
    ['A', 'Sprawdzenie odczytów czujnika tlenu mV dla powietrza – 3 naciśnięcia prawego przycisku (zakres dopuszczalny: 8,5 mV do 14 mV – zmienić w razie potrzeby)', { fields: sensorFields('air', 8.5, 14), okMark: 'Wskazania w zakresie' }],
    ['B', 'Zmienić na wartość zadaną 0,19'],
  ]),
  step(4, 'Włączenie wyświetlacza przeziernego (HUD) – kontrola stanu baterii', [], {}, {
    gap: 'Lista nie podaje dopuszczalnego stanu baterii HUD.',
    marks: [{ key: 'hud', label: 'Bateria w normie' }],
  }),
  step(5, 'Test szczelności układu tlenu', [
    ['A', 'Powoli otworzyć zawór tlenu, podnosząc ciśnienie w przewodach, zamknąć zawór'],
    ['B', 'Obserwować manometr tlenu pod kątem spadku ciśnienia', { timer: { min: 30, wholeStep: true }, fields: pressure('o2p'), okMark: 'Wartości w normie', gap: DROP_GAP }],
    ['C', 'Powoli otworzyć zawór tlenu'],
  ], { hint: '(przytrzymać przez co najmniej 30 sekund)' }),
  step(6, 'Test podciśnienia', [
    ['A', 'Otworzyć DSV'],
    ['B', 'Wziąć wdech z DSV w trybie obiegu zamkniętego, wydychając nosem, aż przeciwpłuca całkowicie się zapadną'],
    ['C', 'Zamknąć DSV'],
    ['D', 'Pozostawić na jedną minutę; sprawdzić pod kątem oznak nieszczelności.', { timer: { min: 60 } }],
  ], { hint: '(przytrzymać przez co najmniej 1 minutę)' }),
  step(7, 'Test nadciśnienia', [
    ['A', 'Zamknąć zawór nadciśnieniowy'],
    ['B', 'Napełnić pętlę tlenem całkowicie za pomocą ręcznego zaworu dodawania tlenu do momentu, aż z zaworu nadciśnieniowego zacznie uchodzić gaz'],
    ['C', 'Odczekać minutę, sprawdzając pod kątem oznak nieszczelności', { timer: { min: 60 } }],
    ['D', 'Otworzyć DSV, opróżnić zawartość pętli'],
  ], { hint: '(przytrzymać przez co najmniej 1 minutę)' }),
  step(8, 'Przepłukanie pętli (2 razy)', [
    ['A', 'Zamknąć DSV'],
    ['B', 'Napełnić pętlę tlenem do momentu, aż z zaworu nadciśnieniowego zacznie uchodzić gaz'],
    ['C', 'Całkowicie opróżnić pętlę'],
    ['D', 'Powtórzyć kroki A. i B.', { gap: 'Tytuł kroku mówi „2 razy”, ale ten punkt powtarza tylko A i B. Lista nie wyjaśnia, czy powtórzyć też C (opróżnienie pętli).' }],
    ['E', 'Otworzyć DSV, aby wyrównać ciśnienie do ciśnienia otoczenia. Zamknąć DSV.'],
  ]),
  step(9, 'Kalibracja handsetu i wyświetlacza HUD:', [
    ['A', 'Menu – kalibracja (2 x „menu” – lewy przycisk)', { label: 'Komputer nadgarstkowy handset:' }],
    ['B', 'Nacisnąć dwukrotnie prawy przycisk „select” („wybierz”), aby przeprowadzić kalibrację', { label: 'Komputer nadgarstkowy handset:' }],
    ['C', 'Sprawdzić odczyty mV w O2 (zakres dopuszczalny: 40,6 mV – 66,9 mV)', { label: 'Komputer nadgarstkowy handset:', fields: sensorFields('oxy', 40.6, 66.9), okMark: 'Wskazania w zakresie' }],
    ['D', '2 naciśnięcia na przełącznik HUD – nacisnąć i przytrzymać, aby potwierdzić', { label: 'HUD:' }],
  ]),
  step(10, 'Kontrola baterii handsetu i solenoidu', [
    ['A', 'Górna wartość zadana (>1,1)'],
    ['B', 'Uruchomienie solenoidu, weryfikacja wtrysku O2'],
    ['C', 'Zmiana wartości zadanej na 0,19'],
    ['D', 'Sprawdzenie baterii handsetu i solenoidu [wartość dopuszczalna: Ext V V ≥ 7 / Int V ≥ 3,18] (8 X „select” („wybierz”) – prawy przycisk)', {
      okMark: 'Wartości w normie',
      fields: () => [
        { key: 'ext', label: 'Ext V', unit: 'V', min: 7 },
        { key: 'int', label: 'Int V', unit: 'V', min: 3.18 },
      ],
    }],
  ]),
  step(11, 'Zamontowanie pokrywy'),
  step(12, 'Test szczelności układu diluentu', [
    ['A', 'Otworzyć zawór diluentu – podnieść ciśnienie w przewodach – zamknąć zawór'],
    ['B', 'Obserwować manometr diluentu pod kątem spadku ciśnienia', { timer: { min: 30, wholeStep: true }, fields: pressure('dilp'), okMark: 'Wartości w normie', gap: DROP_GAP }],
    ['C', 'Otworzyć butlę z diluentem'],
  ], { hint: '(przytrzymać przez co najmniej 30 sekund)' }),
  step(13, 'Kontrola ADV i BCD', [
    ['A', 'Otworzyć DSV, wziąć wdech z pętli, aż uruchomi się ADV, spadek PO2 pętli'],
    ['B', 'Mechanizm dodawania i spuszczania gazu w BCD / utrzymywanie powietrza'],
  ]),
  step(14, 'Próba oddychania', [
    ['A', 'Zmienić ustawienie handsetu na dolną wartość zadaną', { gap: 'Lista nie podaje, ile wynosi dolna wartość zadana.' }],
    ['B', 'Zatkać nos i rozpocząć oddychanie z rebreathera PRISM 2 (siedząc w bezpiecznym miejscu)'],
    ['C', 'Obserwować, czy wartość zadana jest utrzymana', { timer: { min: null }, gap: 'Lista nie podaje czasu trwania próby. Stoper tylko mierzy czas.' }],
  ]),
  step(15, 'Balast', [], { final: true }),
  step(16, 'Włączenie wyświetlacza HUD i handsetu', [], { final: true }),
  step(17, 'Sprawdzenie, czy zawory butli są otwarte', [], { final: true }),
  step(18, 'Weryfikacja wartości zadanej i zawartości pętli', [], { final: true }, {
    gap: 'Lista nie podaje, jakie wartości są tu oczekiwane.',
  }),
  step(19, 'Nałożenie na siebie rebreathera Prism 2', [], { final: true }),
  step(20, 'Przed wskokiem do wody', [
    ['A', 'Uruchomić układ oddechowy', { gap: 'Lista odsyła do przywieszki na rebreatherze. Jej treści nie ma w tym dokumencie ani w aplikacji.' }],
    ['B', 'Skontrolować: ADV, Dodaw. O2, Dodaw. diluentu; BCD'],
    ['C', 'Sprawdzić manometry: O2, Dil; obieg otwarty'],
    ['D', 'Obserwować, czy wartość zadana jest utrzymana'],
    ['E', 'Należy zawsze znać PPO2. Dobrej zabawy!'],
  ], { hint: '(Patrz przywieszka na rebreatherze)', final: true }),
];

export const SECURE = 'secure';
export const POINTS = STEPS.flatMap((s) => s.points.map((p) => ({ step: s, point: p })));
export const POINT_BY_ID = new Map(POINTS.map((x) => [x.point.id, x]));

/** „5 B”, „11”, a dla ekranów spoza listy ich nazwa. */
export function posName(pos: string): string {
  const p = POINT_BY_ID.get(pos);
  if (p) return `Krok ${p.step.n}${p.point.letter ? ` ${p.point.letter}` : ''}`;
  return { header: 'Dane listy', decision: 'Decyzja o nurkowaniu', secure: 'Zabezpieczenie urządzenia', summary: 'Podsumowanie' }[pos] ?? pos;
}

export function allFields(sensors: number): { where: string; field: Field }[] {
  return [
    ...HEADER_FIELDS.map((field) => ({ where: 'Scrubber', field })),
    ...POINTS.flatMap(({ point }) => (point.fields?.(sensors) ?? []).map((field) => ({ where: posName(point.id), field }))),
  ];
}
