import { expect, test } from 'vitest';
import { placeName } from '../src/place';

test('nazwa miejsca nie powtarza miasta i radzi sobie z brakami', () => {
  expect(placeName({ locality: 'Zakrzówek', city: 'Kraków', principalSubdivision: 'Małopolskie' })).toBe('Zakrzówek, Kraków');
  expect(placeName({ locality: 'Hel', city: 'Hel' })).toBe('Hel');
  expect(placeName({ locality: 'Honoratka', city: '', principalSubdivision: 'Wielkopolskie' })).toBe('Honoratka, Wielkopolskie');
  expect(placeName({})).toBe('');
});
