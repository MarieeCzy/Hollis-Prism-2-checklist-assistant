import { expect, test } from 'vitest';
import { findNumbers } from '../src/ocr';

const W = 420, H = 110;
/** Prostokąty zamiast cyfr, w proporcjach wyświetlacza: [x, y, szerokość, wysokość]. */
const draw = (boxes: number[][]) => {
  const ink = new Uint8Array(W * H);
  for (const [x, y, w, h] of boxes) for (let v = y; v < y + h; v++) ink.fill(1, v * W + x, v * W + x + w);
  return ink;
};
const row = [[10, 45, 9, 50], [26, 45, 18, 50], [55, 90, 5, 5], [71, 45, 18, 50], [134, 45, 9, 50], [151, 45, 18, 50], [180, 90, 5, 5], [196, 45, 18, 50]];
const shape = (boxes: number[][]) => findNumbers(draw(boxes), W, H).map((n) => [n.digits.length, n.decimals]);

test('sąsiednie liczby nie są sklejane, a kropka zostaje na swoim miejscu', () => {
  expect(shape(row)).toEqual([[3, 1], [3, 1]]);
});
test('mniejszy napis nad liczbami i krawędź ekranu są pomijane', () => {
  const label = Array.from({ length: 8 }, (_, i) => [10 + i * 18, 8, 12, 24]);
  expect(shape([...label, ...row, [0, 0, 6, H]])).toEqual([[3, 1], [3, 1]]);
});
test('wiersz na przekrzywionym zdjęciu pozostaje w całości', () => {
  expect(shape(row.map(([x, y, w, h]) => [x, y - Math.round(x * 0.07), w, h]))).toEqual([[3, 1], [3, 1]]);
});
