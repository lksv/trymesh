// The sweep of the sketch tool `offset` (D80; docs/gridfinity/m6-sketch-offset-tool.md, section 7):
// 16 shapes, both sides, their base distances and from each base one large step of the outline, of
// the distance, or of both, judged against the truth (the same step of the outline in 16 parts
// without the copy). The requirement: after a step the copy is right, or the sketch says that it is
// not (a conflict, an invalid profile). The one class left silent is case 20: the distance raised
// so far in one step that a fillet of the outline itself turns over. The whole sweep takes about
// 12 s alone, so it runs by default.
import { describe, expect, it } from 'vitest';
import { SHAPES } from './offset-kit';
import { type Trial, type Verdict, sweepShape, trialName } from './offset-sweep';

const trials: Trial[] = [];
const counts = (list: Trial[]): Record<Verdict, number> => {
  const out: Record<Verdict, number> = { right: 0, noCopy: 0, sourceFails: 0, notFollowed: 0, silent: 0, silentOfCase20: 0 };
  for (const trial of list) out[trial.verdict]++;
  return out;
};

// The counts by shape as measured (right, no copy exists, the source alone fails, not followed,
// silent, silent of case 20). They need not stay these to the trial: the path of the solver
// depends on the order of the entities; a change shows here.
const MEASURED: Record<string, [number, number, number, number, number, number]> = {
  rectangle: [142, 4, 0, 0, 0, 0],
  'rounded rectangle': [115, 10, 28, 3, 0, 2],
  'two round corners': [122, 14, 2, 15, 0, 1],
  bin: [66, 6, 0, 0, 0, 0],
  'bin from 3': [66, 0, 0, 0, 0, 0],
  'rounded bin': [51, 15, 0, 4, 0, 2],
  'rounded bin from 3': [48, 15, 0, 2, 0, 1],
  L: [145, 9, 0, 0, 0, 0],
  hexagon: [70, 4, 20, 0, 0, 0],
  'hexagon with a side held': [46, 4, 16, 0, 0, 0],
  triangle: [98, 6, 0, 6, 0, 0],
  'quad of tilted lines': [85, 6, 0, 7, 0, 0],
  'triangle with round corners': [48, 6, 12, 6, 0, 3],
  slot: [41, 12, 12, 4, 0, 0],
  'tilted slot': [43, 12, 12, 8, 0, 0],
  circle: [85, 9, 0, 0, 0, 0],
};

describe('the sweep of the offset: nothing silent but the turned fillet of case 20', () => {
  for (const shape of Object.keys(SHAPES)) {
    it(shape, () => {
      const found = sweepShape(shape);
      trials.push(...found);
      // no trial is valid, ok and wrong, but in the named class
      expect(found.filter((trial) => trial.verdict === 'silent').map(trialName)).toEqual([]);
      const [right, noCopy, sourceFails, notFollowed, silent, silentOfCase20] = MEASURED[shape];
      expect(counts(found)).toEqual({ right, noCopy, sourceFails, notFollowed, silent, silentOfCase20 });
    }, 120_000);
  }

  it('the silent trials are all of case 20, the distance raised to 25 or 50 outside an outline with fillets', () => {
    expect(trials.filter((trial) => trial.verdict === 'silentOfCase20').map(trialName)).toEqual([
      'rounded rectangle, outside at 1: d → 50',
      'rounded rectangle, outside at 5: d → 50',
      'two round corners, outside at 1: d → 25',
      'rounded bin, outside at 0.95: d → 50',
      'rounded bin, outside at 2: d → 50',
      'rounded bin from 3, outside at 2: d → 50',
      'triangle with round corners, outside at 1: d → 25',
      'triangle with round corners, outside at 1: d → 50',
      'triangle with round corners, outside at 5: d → 50',
    ]);
  });

  it('the cases the review found silent with the first hold are right', () => {
    const verdictOf = (name: string): Verdict | undefined => trials.find((trial) => trialName(trial) === name)?.verdict;
    const cases = [
      'hexagon, outside at 1: s → 100',
      'triangle, outside at 1: w → 90',
      ...['outside', 'inside'].flatMap((side) => [0.95, 1.2, 2].flatMap((wall) => [2, 3, 5].map((u) => `bin, ${side} at ${wall}: u → ${u}`))),
      ...['outside', 'inside'].flatMap((side) => [0.95, 1.2, 2].map((wall) => `bin from 3, ${side} at ${wall}: u → 4`)),
      ...['outside', 'inside'].flatMap((side) => [1, 5].map((d) => `circle, ${side} at ${d}: mx → 30`)),
      'rectangle, outside at 1: mx → 5',
    ];
    expect(Object.fromEntries(cases.map((name) => [name, verdictOf(name)]))).toEqual(Object.fromEntries(cases.map((name) => [name, 'right'])));
  });

  it('the totals, both sides together: 1 569 trials as in the design', () => {
    expect(trials).toHaveLength(1569);
    expect(counts(trials)).toEqual({ right: 1271, noCopy: 132, sourceFails: 102, notFollowed: 55, silent: 0, silentOfCase20: 9 });
  });
});
