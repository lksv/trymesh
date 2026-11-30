// The restore of the shifted faces searches by place (B11, grid.ts): its time no longer grows with
// the square of the size of the bodies. A cylinder of 2,048 segments cut through a plate, both caps
// flush, took 7.7 s in the boolean before (the kernel alone 0.07 s) and takes about 0.35 s now. The
// bound is generous, since other sessions may load the machine, and was well beyond reach before.
import { expect, it } from 'vitest';
import { IDENTITY, circle, describe, kernel, prism, rect } from './testkit';

it('a cylinder of 2,048 segments flush through a plate: the boolean in under 3 s', () => {
  const plate = prism(IDENTITY, rect(-50, -50, 50, 50), 0, 10, { start: 1, end: 2, sides: [3, 4, 5, 6] });
  const cylinder = prism(IDENTITY, circle(0, 0, 20, 2048), 0, 10, { start: 101, end: 102, sides: Array.from({ length: 2048 }, (_, i) => 1000 + i) });
  const started = performance.now();
  const out = kernel.boolean('difference', plate, cylinder);
  const elapsed = performance.now() - started;
  const d = describe(out, IDENTITY);
  expect(d.closed && d.sound).toBe(true);
  expect(Math.abs(d.volume - (100 * 100 - 0.5 * 2048 * 400 * Math.sin((2 * Math.PI) / 2048)) * 10)).toBeLessThan(0.5);
  expect(elapsed, 'one boolean').toBeLessThan(3000);
});
