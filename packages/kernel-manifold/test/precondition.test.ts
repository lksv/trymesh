// The precondition of the port for a union and a difference (D56): the operands share no face
// number. The band of guarantee 3 the engine's checks of a boolean of bodies rely on (faces within
// 1e-5 D are one plane), and guarantee 5 the chamfer and the fillet of edges rely on (operands whose
// boxes are more than 1e-4 D apart are left side by side), pinned.
import { describe as suite, expect, it } from 'vitest';
import { tolerances } from '../src/geometry';
import type { Solid } from '@trymesh/engine';
import { IDENTITY, circle, describe, idsOf, inspect, kernel, prism, rect, sorted } from './testkit';

const block = prism(IDENTITY, rect(0, 0, 40, 30), 0, 10, { start: 1, end: 2, sides: [3, 4, 5, 6] });
const own = { start: 11, end: 12, sides: [13, 14, 15, 16] };

suite('the precondition: no face number in both operands of a union or a difference', () => {
  it('a union and a difference whose operands share a number throw, naming the number', () => {
    const tool = prism(IDENTITY, rect(10, 10, 20, 20), 5, 15, { ...own, end: 2 });
    expect(() => kernel.boolean('union', block, tool)).toThrow(/share the face number 2/);
    expect(() => kernel.boolean('difference', block, tool)).toThrow(/share the face number 2/);
  });

  it('a body with itself is refused too (every number shared)', () => {
    expect(() => kernel.boolean('union', block, block)).toThrow(/share the face number/);
  });

  it('an intersection takes shared numbers (the collisions ask it so)', () => {
    const tool = prism(IDENTITY, rect(10, 10, 20, 20), 5, 15, { ...own, end: 2 });
    const out = kernel.boolean('intersection', block, tool);
    expect(describe(out, IDENTITY).volume).toBeCloseTo(500, 3);
  });

  it('operands with numbers of their own pass', () => {
    const tool = prism(IDENTITY, rect(10, 10, 20, 20), 5, 15, own);
    expect(describe(kernel.boolean('union', block, tool), IDENTITY).volume).toBeCloseTo(12000 + 500, 3);
    expect(describe(kernel.boolean('difference', block, tool), IDENTITY).volume).toBeCloseTo(12000 - 500, 3);
  });
});

suite('the band of guarantee 3, which the checks of a boolean of bodies take as given', () => {
  it('is 1e-5 of D, the diagonal of the box of both solids but at least twice their largest coordinate', () => {
    const tool = prism(IDENTITY, rect(10, 10, 20, 20), 10, 15, own);
    expect(tolerances(block, tool).tol).toBeCloseTo(1e-5 * Math.max(Math.hypot(40, 30, 15), 2 * 40), 12);
    const far = prism({ ...IDENTITY, o: [1000, 0, 0] }, rect(0, 0, 1, 1), 0, 1, own);
    expect(tolerances(far).tol).toBeCloseTo(1e-5 * 2 * 1001, 12);
    const large = prism(IDENTITY, rect(0, 0, 400, 300), 0, 10, own);
    expect(tolerances(large).tol).toBeCloseTo(1e-5 * Math.max(Math.hypot(400, 300, 10), 800), 12);
  });

  // Within the band a box above or into the top is joined without a gap or a wall between, but the
  // volume is not exact: the band the adapter's shift opened is left as material (D56, "Verified",
  // 2: a silent defect of the union, up to the shift times the area of the contact, which the
  // volume check of `booleanOfBodies` turns into a refusal).
  for (const fraction of [0.5, -0.5]) {
    it(`a box ${fraction > 0 ? 'half a band above' : 'half a band into'} the top of the block is joined to it, closed, with no wall left`, () => {
      const probe = prism(IDENTITY, rect(10, 10, 20, 20), 10, 15, own);
      const t = tolerances(block, probe);
      const gap = fraction * t.tol;
      const tool = prism(IDENTITY, rect(10, 10, 20, 20), 10 + gap, 15, own);
      const result = kernel.boolean('union', block, tool);
      const out = describe(result, IDENTITY);
      expect(out.closed).toBe(true);
      expect(result.faceIds.includes(11)).toBe(false); // the bottom of the box is gone
      expect(Math.abs(out.volume - (12000 + 500))).toBeLessThanOrEqual(100 * t.overlap);
    });
  }
});

// Guarantee 5 of the port: two operands whose boxes are apart by more than 1e-4 D give the two
// solids side by side. The chamfer and the fillet of edges join tools apart without the kernel on
// it (docs/architecture/edge-blend.md, step 10).
suite('guarantee 5: operands whose boxes are more than 1e-4 D apart are left side by side', () => {
  it('the reach of the adapter across a gap stays under 1e-4 D: the gap of flush faces, the face behind a shrunk tool, the weld', () => {
    const t = tolerances(block);
    const D = t.tol / 1e-5;
    expect(2 * t.overlap).toBeCloseTo(8e-5 * D, 12);
    expect(t.overlap + t.tol).toBeCloseTo(5e-5 * D, 12);
    expect(t.weld).toBeCloseTo(1e-6 * D, 12);
    for (const reach of [2 * t.overlap, t.overlap + t.tol, t.weld]) expect(reach).toBeLessThan(1e-4 * D);
  });

  // the vertices of a mesh as a set of their exact coordinates
  const vertices = (s: Solid): Set<string> => new Set([...s.triangles].map((i) => `${s.positions[3 * i]},${s.positions[3 * i + 1]},${s.positions[3 * i + 2]}`));
  const boxGap = (a: Solid, b: Solid): number => {
    const bounds = (s: Solid) => [0, 1, 2].map((k) => [Math.min(...s.positions.filter((_, i) => i % 3 === k)), Math.max(...s.positions.filter((_, i) => i % 3 === k))]);
    const [p, q] = [bounds(a), bounds(b)];
    return Math.max(...[0, 1, 2].map((k) => Math.max(q[k][0] - p[k][1], p[k][0] - q[k][1])));
  };
  for (const [where, o] of [
    ['near the origin', [0, 0, 0]],
    ['1 000 mm from the origin', [1000, 1000, 0]],
  ] as const)
    for (const [shape, loop] of [
      ['a box', (x: number) => rect(x, 0, x + 20, 30)],
      ['a cylinder', (x: number) => circle(x + 10, 15, 10)],
    ] as const)
      it(`a block and ${shape} beside it, ${where}, their caps in one plane: the union is the two side by side, every vertex to the bit`, () => {
        const frame = { ...IDENTITY, o: [...o] as [number, number, number] };
        const make = (gap: number): [Solid, Solid] => [prism(frame, rect(0, 0, 40, 30), 0, 10, { start: 1, end: 2, sides: [3, 4, 5, 6] }), prism(frame, loop(40 + gap), 0, 10, { start: 11, end: 12, sides: loop(0).map((_, i) => 13 + i) })];
        // just over the promise: 1.5e-4 of D
        const gap = 1.5e-4 * (tolerances(...make(0)).tol / 1e-5);
        const [a, b] = make(gap);
        expect(boxGap(a, b)).toBeGreaterThan(1e-4 * (tolerances(a, b).tol / 1e-5));
        const result = kernel.boolean('union', a, b);
        const [out, da, db] = [describe(result, frame), describe(a, frame), describe(b, frame)];
        expect(out.closed).toBe(true);
        expect(out.volume).toBeCloseTo(da.volume + db.volume, 6);
        expect(out.area).toBeCloseTo(da.area + db.area, 6);
        expect(inspect(result).components).toBe(2);
        expect(vertices(result)).toEqual(new Set([...vertices(a), ...vertices(b)]));
        expect(sorted(idsOf(result))).toEqual(sorted([...idsOf(a), ...idsOf(b)]));
      });
});
