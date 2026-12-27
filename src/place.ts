/** Nazwa miejsca z położenia telefonu. Bez zgody na lokalizację zostaje wpis ręczny. */
export type PlaceResult = { place: string } | { error: string };

/** Najdokładniejsza nazwa, a po niej miasto, np. „Zakrzówek, Kraków”. */
export function placeName(r: { locality?: string; city?: string; principalSubdivision?: string }): string {
  return [...new Set([r.locality, r.city || r.principalSubdivision].map((x) => x?.trim()).filter(Boolean))].join(', ');
}

export async function findPlace(): Promise<PlaceResult> {
  let at: GeolocationPosition;
  try {
    at = await new Promise((ok, fail) => navigator.geolocation.getCurrentPosition(ok, fail, { timeout: 15000, maximumAge: 300000 }));
  } catch (e) {
    return { error: (e as GeolocationPositionError).code === 1 ? 'Brak zgody, wpisz ręcznie' : 'Nie ustalono, wpisz ręcznie' };
  }
  // Trzy miejsca po przecinku, czyli około 100 m: do nazwy wystarczy, a dokładnego położenia nie wysyłamy.
  const lat = at.coords.latitude.toFixed(3), lon = at.coords.longitude.toFixed(3);
  try {
    const r = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=pl`, { signal: AbortSignal.timeout(8000), referrerPolicy: 'no-referrer' });
    const place = r.ok ? placeName(await r.json()) : '';
    if (place) return { place };
  } catch { /* offline albo serwis nie działa */ }
  return { place: `${lat}, ${lon}` };
}
