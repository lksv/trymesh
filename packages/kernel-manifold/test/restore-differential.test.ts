// The restore of the shifted faces searches by place (grid.ts) and must give what the pass over every
// item gave, to the bit (B11). Every call of `restoreShifted` made by `boolean` in this file is made
// again by the old function (restore-reference.ts) with the same arguments, and the two are compared:
// the positions before the cleaning byte for byte, and the cleaned meshes (positions, triangles and
// face numbers). The booleans come from the generators of the fuzz sets, from the tests of the
// adapter (run here once more), from bodies far from the origin and from large inputs. The number of
// cases, and the long run with the large inputs and the scenarios of the engine:
//   RESTORE_DIFF_COUNT=10000 RESTORE_DIFF_LONG=1 npx vitest run packages/kernel-manifold/test/restore-differential.test.ts
import type { Solid } from '@trymesh/engine';
import { afterAll, afterEach, beforeEach, describe as suite, expect, it, vi } from 'vitest';

const diff = vi.hoisted(() => ({
  raw: false, // `clean` returns its input: the positions the restore computed are compared before the cleaning
  source: 'none',
  calls: new Map<string, number>(),
  mismatches: [] as string[], // of the current test
  differ: 0, // all of them
}));

vi.mock('../src/clean', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/clean')>();
  return { ...actual, clean: (s: Solid, eps: number): Solid => (diff.raw ? s : actual.clean(s, eps)) };
});

vi.mock('../src/coplanar', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/coplanar')>();
  const { restoreShiftedReference } = await import('./restore-reference');
  const { clean } = await import('../src/clean');
  const bytes = (a: Float32Array | Uint32Array) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  const same = (a: Float32Array | Uint32Array, b: Float32Array | Uint32Array) => {
    const [x, y] = [bytes(a), bytes(b)];
    if (x.length !== y.length) return false;
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
    return true;
  };
  const attempt = (f: () => Solid): { solid?: Solid; error?: string } => {
    try {
      return { solid: f() };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  };
  const restoreShifted: typeof actual.restoreShifted = (...args) => {
    diff.calls.set(diff.source, (diff.calls.get(diff.source) ?? 0) + 1);
    const call = diff.calls.get(diff.source);
    const weld = args[5].weld;
    diff.raw = true;
    const now = attempt(() => actual.restoreShifted(...args));
    const was = attempt(() => restoreShiftedReference(...args));
    diff.raw = false;
    const problems: string[] = [];
    if (now.error !== was.error) problems.push(`threw ${now.error} against ${was.error}`);
    if (now.solid && was.solid) {
      if (!same(now.solid.positions, was.solid.positions)) problems.push('positions before the cleaning differ');
      const [a, b] = [clean(now.solid, weld), clean(was.solid, weld)];
      if (!same(a.positions, b.positions) || !same(a.triangles, b.triangles) || !same(a.faceIds, b.faceIds)) problems.push('the cleaned meshes differ');
      if (!problems.length) return a;
    }
    if (problems.length) {
      diff.mismatches.push(`${diff.source} #${call}: ${problems.join('; ')}`);
      diff.differ++;
    }
    if (now.error !== undefined) throw new Error(now.error);
    return clean(now.solid as Solid, weld);
  };
  return { ...actual, restoreShifted };
});

const { generate, run, randomFrame, rng } = await import('./fuzz');
const { buildSliver, generateSliver } = await import('./sliver-fuzz');
const { generateTapered, runTapered } = await import('./taper-fuzz');
const { IDENTITY, circle, kernel, prism, rect, rotated } = await import('./testkit');
const { CRAFTED, makeCase, makeRidge } = await import('./restore-crafted');
const { restoreShifted: restoreByPlace } = await vi.importActual<typeof import('../src/coplanar')>('../src/coplanar');
const { restoreShiftedReference } = await import('./restore-reference');
type TestFrame = import('./testkit').TestFrame;

const COUNT = Number(process.env.RESTORE_DIFF_COUNT ?? 150);
const LONG = process.env.RESTORE_DIFF_LONG === '1';

afterEach(() => {
  expect(diff.mismatches.splice(0).slice(0, 10)).toEqual([]);
});
afterAll(() => {
  console.log(`restore compared with the reference: ${[...diff.calls].map(([source, n]) => `${source} ${n}`).join(', ')}; ${diff.differ} differ`);
});

// Runs `each` for every case and counts the calls of the restore under `source`. A refusal of the
// adapter is fine: the restore ran and was compared before the checks of `boolean`. The loop gives
// way every second, so that a long run does not keep vitest's worker from answering its runner.
async function cases(source: string, count: number, each: (i: number) => unknown): Promise<void> {
  diff.source = source;
  let since = performance.now();
  for (let i = 0; i < count; i++) {
    try {
      each(i);
    } catch {
      // the comparison of the restore is all this file asks
    }
    if (performance.now() - since > 1000) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      since = performance.now();
    }
  }
  expect(diff.calls.get(source) ?? 0, `the cases of ${source} reach the restore`).toBeGreaterThan(0);
}

// A frame moved far from the origin, where the precision of float32 is coarser.
const far = (frame: TestFrame, by: number): TestFrame => ({ ...frame, o: [frame.o[0] + by, frame.o[1] - by / 3, frame.o[2] + by / 2] });

// The meshes of several closed solids as one solid (disjoint parts of one tool).
function joined(solids: Solid[]): Solid {
  const vertices = solids.reduce((n, s) => n + s.positions.length / 3, 0);
  const positions = new Float32Array(3 * vertices);
  const triangles = new Uint32Array(solids.reduce((n, s) => n + s.triangles.length, 0));
  const faceIds = new Uint32Array(solids.reduce((n, s) => n + s.faceIds.length, 0));
  let [v, t, f] = [0, 0, 0];
  for (const s of solids) {
    positions.set(s.positions, 3 * v);
    for (let i = 0; i < s.triangles.length; i++) triangles[t + i] = s.triangles[i] + v;
    faceIds.set(s.faceIds, f);
    v += s.positions.length / 3;
    t += s.triangles.length;
    f += s.faceIds.length;
  }
  return { positions, triangles, faceIds };
}

// A plate with a grid of round holes (or pins on it), every one a part of one tool: the bottom of a
// hole flush with the bottom of the plate, with its top flush too or standing out.
function perforated(frame: TestFrame, nx: number, ny: number, sides: number, op: 'difference' | 'union', flushTop: boolean): Solid {
  const plate = prism(frame, rect(0, 0, 10 * nx, 10 * ny), 0, 10, { start: 1, end: 2, sides: [3, 4, 5, 6] });
  const parts: Solid[] = [];
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      const id = 100 + 4 * (i * ny + j);
      const [z0, z1] = op === 'difference' ? [0, flushTop ? 10 : 12] : [10, 14];
      parts.push(prism(frame, circle(5 + 10 * i, 5 + 10 * j, 2, sides), z0, z1, { start: id, end: id + 1, sides: Array(sides).fill(id + 2) }));
    }
  }
  return kernel.boolean(op, plate, joined(parts));
}

// A cylinder of `sides` segments through a plate, both caps flush with its faces (the case of the
// measurement in ports.md).
function cylinderThrough(frame: TestFrame, sides: number): Solid {
  const plate = prism(frame, rect(-50, -50, 50, 50), 0, 10, { start: 1, end: 2, sides: [3, 4, 5, 6] });
  const cylinder = prism(frame, circle(0, 0, 20, sides), 0, 10, { start: 101, end: 102, sides: Array.from({ length: sides }, (_, i) => 1000 + i) });
  return kernel.boolean('difference', plate, cylinder);
}

suite('the restore by place gives what the pass over every item gave, to the bit', () => {
  it(`fuzz.ts: ${COUNT} sequences of booleans`, { timeout: 60_000 + COUNT * 100 }, async () => {
    await cases('fuzz', COUNT, (i) => {
      const c = generate(i + 1);
      run(c.ops, c.frame);
    });
  });

  it(`fuzz.ts far from the origin: ${Math.ceil(COUNT / 3)} sequences 450 to 5,000 mm away`, { timeout: 60_000 + COUNT * 100 }, async () => {
    await cases('fuzz far', Math.ceil(COUNT / 3), (i) => {
      const c = generate(100_000 + i);
      run(c.ops, far(c.frame, [450, 2000, 5000][i % 3]));
    });
  });

  it(`sliver-fuzz.ts: ${Math.ceil(COUNT / 5)} plates with a hole and a pin with its flush plate`, { timeout: 60_000 + COUNT * 500 }, async () => {
    await cases('sliver', Math.ceil(COUNT / 5), (i) => buildSliver(generateSliver(i + 1)));
  });

  it(`taper-fuzz.ts: ${COUNT} booleans with tapered tools`, { timeout: 60_000 + COUNT * 200 }, async () => {
    await cases('taper', COUNT, (i) => runTapered(generateTapered(i + 1)));
  });

  it('large inputs: plates with many holes or pins, a cylinder of many segments', { timeout: LONG ? 3_600_000 : 60_000 }, async () => {
    const frames = LONG ? [IDENTITY, rotated(), far(randomFrame(rng(7)), 1300)] : [IDENTITY, far(randomFrame(rng(7)), 1300)];
    const inputs: ((frame: TestFrame) => Solid)[] = LONG
      ? [
          ...(['difference', 'union'] as const).map((op) => (f: TestFrame) => perforated(f, 6, 5, 24, op, op === 'difference')),
          (f) => perforated(f, 6, 5, 24, 'difference', false),
          (f) => perforated(f, 10, 10, 32, 'difference', false), // a hole of 100 points
          (f) => perforated(f, 16, 12, 24, 'difference', true), // 192 holes, as measured for D35
          (f) => perforated(f, 16, 12, 24, 'union', false),
          ...[512, 2048, 4096].map((sides) => (f: TestFrame) => cylinderThrough(f, sides)),
        ]
      : [...(['difference', 'union'] as const).map((op) => (f: TestFrame) => perforated(f, 4, 3, 24, op, op === 'difference')), (f) => cylinderThrough(f, 128)];
    await cases('large', frames.length * inputs.length, (i) => inputs[i % inputs.length](frames[Math.floor(i / inputs.length)]));
  });
});

// Arguments no boolean makes, with ties under every rule of choice (restore-crafted.ts): without them
// no case here would see the order of the candidates change. Compared before the cleaning only, as
// the meshes are not solids.
suite('crafted arguments with ties: the same to the bit', () => {
  for (const [name, options] of CRAFTED) {
    // the two large sets cost seconds a case against the reference: one case of the long segments
    // by default, both in the long run
    const count = options.nTool > 500 ? (LONG ? 5 : name.startsWith('many long') ? 1 : 0) : Math.max(1, Math.round((40 * COUNT) / 150));
    it.skipIf(count === 0)(`${name}: ${count} cases`, { timeout: 60_000 + count * 2000 }, async () => {
      diff.source = `crafted ${name}`;
      for (let seed = 1; seed <= count; seed++) {
        const c = makeCase(seed * 7919 + name.length, options);
        const args = [c.out, c.shifts, c.original, c.shifted, c.body, c.t] as const;
        diff.raw = true;
        try {
          const now = restoreByPlace(...args);
          const was = restoreShiftedReference(...args);
          const [x, y] = [now, was].map((m) => new Uint8Array(m.positions.buffer, m.positions.byteOffset, m.positions.byteLength));
          if (x.length !== y.length || x.some((byte, i) => byte !== y[i])) diff.mismatches.push(`crafted ${name}, seed ${seed}: the positions differ`);
        } finally {
          diff.raw = false;
        }
        diff.calls.set(diff.source, (diff.calls.get(diff.source) ?? 0) + 1);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      diff.differ += diff.mismatches.length;
    });
  }
  it('a ridge of two mirrored triangles: the tie of the most transverse plane', () => {
    diff.source = 'crafted ridge';
    for (let seed = 1; seed <= 16; seed++) {
      for (const sameFace of [true, false]) {
        for (const against of [false, true]) {
          const c = makeRidge(seed, sameFace, against);
          const args = [c.out, c.shifts, c.original, c.shifted, c.body, c.t] as const;
          diff.raw = true;
          try {
            const [now, was] = [restoreByPlace(...args), restoreShiftedReference(...args)];
            if (!now.positions.every((x, i) => Object.is(x, was.positions[i]))) diff.mismatches.push(`ridge ${seed}, ${sameFace ? 'one face' : 'two faces'}${against ? ', against' : ''}: the positions differ`);
          } finally {
            diff.raw = false;
          }
          diff.calls.set(diff.source, (diff.calls.get(diff.source) ?? 0) + 1);
        }
      }
    }
    diff.differ += diff.mismatches.length;
  });
});

// The tests of the adapter once more, every restore they make compared; the slowest of them (the
// round rims of D77) in the long run only.
for (const [source, load] of [
  ['coplanar.test.ts', () => import('./coplanar.test')],
  ['review.test.ts', () => import('./review.test')],
  ...(LONG ? ([['flush-rim.test.ts', () => import('./flush-rim.test')]] as const) : []),
  // the scenarios of the engine: the booleans of real features
  ...(LONG
    ? ([
        ['scenario12.test.ts', () => import('../../scenarios/test/scenario12.test')],
        ['hole.test.ts', () => import('../../scenarios/test/hole.test')],
        ['combine.test.ts', () => import('../../scenarios/test/combine.test')],
      ] as const)
    : []),
] as const) {
  suite(source, async () => {
    beforeEach(() => {
      diff.source = source;
    });
    // a mock or an import that stopped applying would compare nothing and pass
    afterAll(() => {
      expect(diff.calls.get(source) ?? 0, `the restores of ${source} compared`).toBeGreaterThan(0);
    });
    diff.source = source; // some files make booleans when they are loaded
    await load();
  });
}
