// The sweep of the sketch tool `offset` (D80; docs/gridfinity/m6-sketch-offset-tool.md, section 7):
// 16 shapes, both sides, their base distances and from each base one large step of the outline, of
// the distance, or of both, judged against the truth (the same step of the outline in 16 parts
// without the copy). The requirement: after a step the copy is right, or the sketch says that it is
// not (a conflict, an invalid profile). The one class left silent is case 20: the distance raised
// so far in one step that a fillet of the outline itself turns over (its sweep changes by more
// than π against the truth). The whole sweep takes about 12 s alone, so it runs by default.
//
// What a failure of each assertion means:
// - `silent` not empty: a trial ended valid, ok and wrong without an arc of the source turned
//   over. That is the fault D80 exists to prevent; it is a bug of the hold, never a count to update.
// - fewer `right` than pinned, or more visible ones: the path of the solver changed (it depends on
//   the order of the entities and commands). Look at the trials that moved; a right trial that now
//   ends in a conflict is a loss, though not a silent one.
// - the list of case 20 changed: a trial joined or left the named class, or the copy follows the
//   turned source in other trials than before. A new member is to be judged by hand: is it the
//   mechanism of case 20 and nothing else?
// - the review's cases not right: a regression of the first hold's silent faults.
// - the number of trials changed: the shapes or the steps of offset-kit.ts changed.
import { describe, expect, it } from 'vitest';
import { SHAPES } from './offset-kit';
import { type Trial, type Verdict, sweepShape, trialName } from './offset-sweep';

const trials: Trial[] = [];
const counts = (list: Trial[]): Record<Verdict, number> => {
  const out: Record<Verdict, number> = { right: 0, noCopy: 0, sourceFails: 0, notFollowed: 0, silent: 0, silentOfCase20: 0 };
  for (const trial of list) out[trial.verdict]++;
  return out;
};

// The counts by shape as measured: the right trials and the visible ones (no copy exists, the source
// alone fails, not followed). A trial counts as standing when the status of the sketch is `ok` and its
// profile is valid. The path of the solver depends on the order of the entities, so the test holds
// only a floor of the right trials and the sum of the visible ones it allows; a change shows here.
const MEASURED: Record<string, { right: number; visible: number }> = {
  rectangle: { right: 142, visible: 4 },
  'rounded rectangle': { right: 115, visible: 41 },
  'two round corners': { right: 122, visible: 31 },
  bin: { right: 66, visible: 6 },
  'bin from 3': { right: 66, visible: 0 },
  'rounded bin': { right: 51, visible: 19 },
  'rounded bin from 3': { right: 48, visible: 17 },
  L: { right: 145, visible: 9 },
  hexagon: { right: 70, visible: 24 },
  'hexagon with a side held': { right: 46, visible: 20 },
  triangle: { right: 98, visible: 12 },
  'quad of tilted lines': { right: 85, visible: 13 },
  'triangle with round corners': { right: 48, visible: 24 },
  slot: { right: 41, visible: 28 },
  'tilted slot': { right: 43, visible: 32 },
  circle: { right: 85, visible: 9 },
};

describe('the sweep of the offset: nothing silent but the turned fillet of case 20', () => {
  for (const shape of Object.keys(SHAPES)) {
    it(shape, () => {
      const found = sweepShape(shape);
      trials.push(...found);
      // no trial is valid, ok and wrong, but in the named class
      expect(found.filter((trial) => trial.verdict === 'silent').map(trialName)).toEqual([]);
      const tally = counts(found);
      expect(tally.right).toBeGreaterThanOrEqual(MEASURED[shape].right);
      expect(tally.noCopy + tally.sourceFails + tally.notFollowed).toBeLessThanOrEqual(MEASURED[shape].visible);
    }, 120_000);
  }

  it('the silent trials are all of case 20, the distance raised to 25 or 50 outside an outline with fillets; the copy does not follow the turned fillets', () => {
    expect(trials.filter((trial) => trial.verdict === 'silentOfCase20').map((trial) => `${trialName(trial)}; the copy ${trial.copyFollows ? 'follows' : 'does not follow'}`)).toEqual([
      'rounded rectangle, outside at 1: d → 50; the copy does not follow',
      'rounded rectangle, outside at 5: d → 50; the copy does not follow',
      'two round corners, outside at 1: d → 25; the copy does not follow',
      'rounded bin, outside at 0.95: d → 50; the copy does not follow',
      'rounded bin, outside at 2: d → 50; the copy does not follow',
      'rounded bin from 3, outside at 2: d → 50; the copy does not follow',
      'triangle with round corners, outside at 1: d → 25; the copy does not follow',
      'triangle with round corners, outside at 1: d → 50; the copy does not follow',
      'triangle with round corners, outside at 5: d → 50; the copy does not follow',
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
    const total = counts(trials);
    expect(total.silent).toBe(0);
    expect(total.silentOfCase20).toBe(9);
    expect(total.right).toBeGreaterThanOrEqual(1271);
  });
});
