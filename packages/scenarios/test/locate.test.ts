// The query `locate` (D92): what of the bodies is at a point.
import type { Engine, FaceName, Located, QueryArgs, Vec3 } from '@trymesh/engine';
import { describe, expect, it } from 'vitest';
import { nearestOnSurface } from '../../engine/src/solid';
import { XY, addExtrude, addSketch, cap, circle, newEngine, onFace, rectLoop, rectangle, run, side } from './kit';

const key = (name: FaceName): string => JSON.stringify(name);
function locate(engine: Engine, args: QueryArgs<'locate'>, at?: string): Located {
  const answer = engine.query('locate', args, at === undefined ? {} : { at });
  if (!answer.ok) throw new Error(answer.error.message);
  return answer.result;
}
const close = (values: number[], digits = 6) => values.map((value) => expect.closeTo(value, digits));

// A plate 40 × 30 × 10 with a hole of radius 4 at (10, 10) and a pin of radius 3, 5 high, on its
// top at (30, 20) (the body `E1`), and beside it a block 10 × 10 × 10 from (50, 0, 0) (the body `B`).
function model(): Engine {
  const engine = newEngine();
  run(
    engine,
    addSketch('S1', XY),
    rectangle('S1', 'r', 0, 0, 40, 30),
    circle('S1', 'h', 10, 10, 4),
    addExtrude('E1', 'S1', [rectLoop('r')], 10),
    addSketch('S2', onFace('E1', cap('E1'))),
    circle('S2', 'k', 30, 20, 3),
    addExtrude('PIN', 'S2', [['k']], 5, 'add', 'E1'),
    addSketch('S3', XY),
    rectangle('S3', 'b', 50, 0, 10, 10, null),
    addExtrude('B', 'S3', [rectLoop('b')], 10),
  );
  return engine;
}
// Whether a point is in the material of the plate with its hole and its pin, by its shapes.
const inPlate = ([x, y, z]: Vec3): boolean => (x > 0 && x < 40 && y > 0 && y < 30 && z > 0 && z < 10 && Math.hypot(x - 10, y - 10) > 4) || (z >= 10 && z < 15 && Math.hypot(x - 30, y - 20) < 3);

describe('the query locate', () => {
  it('a point in a face: the face with its name, its normal out of the body, and the others by distance', () => {
    const found = locate(model(), { point: [20, 5, 10] });
    expect(found.faces).toHaveLength(3);
    expect(found.faces[0]).toMatchObject({ body: 'E1', face: cap('E1'), surface: 'plane', distance: expect.closeTo(0, 9), nearest: close([20, 5, 10]), normal: close([0, 0, 1]) });
    // the front wall, 5 away at its upper edge, then the wall of the hole
    expect(found.faces[1]).toMatchObject({ body: 'E1', face: side('E1', 'ra'), distance: expect.closeTo(5, 6), nearest: close([20, 0, 10]), normal: close([0, -1, 0]) });
    expect(found.faces[2]).toMatchObject({ face: side('E1', 'h'), surface: 'cylinder' });
    expect(found.faces[2].distance).toBeGreaterThan(Math.hypot(10, 5) - 4 - 1e-9);
    expect(found.faces[2].distance).toBeLessThan(Math.hypot(10, 5) - 4 + 0.011);
    expect(found.tied).toEqual({ faces: 1, edges: 1 });
    expect(found.edges[0]).toMatchObject({ body: 'E1', kind: 'line', distance: expect.closeTo(5, 6), nearest: close([20, 0, 10]) });
    expect([key(found.edges[0].edge.a), key(found.edges[0].edge.b)].sort()).toEqual([key(cap('E1')), key(side('E1', 'ra'))].sort());
    expect(found.on).toEqual(['E1']);
    expect(found.inside).toEqual([]);
    expect(found.point).toEqual([20, 5, 10]);
  });

  it('a point on an edge or a corner: every face of the tie is listed, none is chosen', () => {
    const engine = model();
    const edge = locate(engine, { point: [20, 0, 10] });
    expect(edge.tied).toEqual({ faces: 2, edges: 1 });
    expect(edge.faces.slice(0, 2).map((face) => key(face.face)).sort()).toEqual([key(cap('E1')), key(side('E1', 'ra'))].sort());
    expect(edge.edges[0].distance).toBeCloseTo(0, 9);
    // a limit of one does not cut the tie
    const corner = locate(engine, { point: [0, 0, 0], limit: 1 });
    expect(corner.tied).toEqual({ faces: 3, edges: 3 });
    expect(corner.faces.map((face) => key(face.face)).sort()).toEqual([key(cap('E1', 'startCap')), key(side('E1', 'ra')), key(side('E1', 'rd'))].sort());
    expect(corner.edges).toHaveLength(3);
    for (const entry of [...corner.faces, ...corner.edges]) expect(entry.distance).toBeCloseTo(0, 9);
    // without a tie the limit is the length of the lists
    expect(locate(engine, { point: [20, 5, 10], limit: 1 })).toMatchObject({ faces: [{ face: cap('E1') }], tied: { faces: 1, edges: 1 } });
    expect(locate(engine, { point: [20, 5, 10], limit: 1 }).faces).toHaveLength(1);
    expect(locate(engine, { point: [20, 5, 10], limit: 1 }).edges).toHaveLength(1);
    expect(locate(engine, { point: [20, 5, 10], limit: 50 }).faces).toHaveLength(9 + 6);
  });

  it('inside, on and outside: the material, a hole, a pin, and a round wall within the chord tolerance', () => {
    const engine = model();
    // in the material, 3 above the bottom
    const deep = locate(engine, { point: [25, 12, 3] });
    expect(deep).toMatchObject({ inside: ['E1'], on: [] });
    expect(deep.faces[0]).toMatchObject({ face: cap('E1', 'startCap'), distance: expect.closeTo(3, 6), normal: close([0, 0, -1]) });
    // on the axis of the hole: in the box of the body, not in its material
    const hole = locate(engine, { point: [10, 10, 5] });
    expect(hole).toMatchObject({ inside: [], on: [] });
    expect(hole.faces[0]).toMatchObject({ face: side('E1', 'h'), surface: 'cylinder' });
    expect(hole.faces[0].distance).toBeGreaterThan(4 - 0.011);
    expect(hole.faces[0].distance).toBeLessThan(4 + 1e-6);
    // on the exact wall of the hole, between two vertices of its polygon
    const wall = locate(engine, { point: [10 + 4 * Math.cos(0.3), 10 + 4 * Math.sin(0.3), 5] });
    expect(wall.accuracy).toBeGreaterThanOrEqual(0.01);
    expect(wall.accuracy).toBeLessThan(0.0101);
    expect(wall).toMatchObject({ inside: [], on: ['E1'], tied: { faces: 1 } });
    expect(wall.faces[0]).toMatchObject({ face: side('E1', 'h') });
    // the pin is material of the same body; above it is air
    expect(locate(engine, { point: [30, 20, 12] })).toMatchObject({ inside: ['E1'], on: [] });
    const above = locate(engine, { point: [30, 20, 20] });
    expect(above).toMatchObject({ inside: [], on: [] });
    expect(above.faces[0]).toMatchObject({ face: cap('PIN'), distance: expect.closeTo(5, 6) });
    // far from everything
    const far = locate(engine, { point: [-100, 15, 5] });
    expect(far).toMatchObject({ inside: [], on: [] });
    expect(far.faces[0]).toMatchObject({ face: side('E1', 'rd'), distance: expect.closeTo(100, 6) });
  });

  it('several bodies: the lists run over all of them, `bodies` narrows them, a body named twice counts once', () => {
    const engine = model();
    const inBlock = locate(engine, { point: [55, 5, 4] });
    expect(inBlock.inside).toEqual(['B']);
    expect(inBlock.faces[0]).toMatchObject({ body: 'B', face: cap('B', 'startCap'), distance: expect.closeTo(4, 6) });
    // between the two bodies, nearer to the block
    const between = locate(engine, { point: [46, 5, 5], limit: 2 });
    expect(between.faces.map((face) => [face.body, key(face.face)])).toEqual([
      ['B', key(side('B', 'bd'))],
      ['E1', key(side('E1', 'rb'))],
    ]);
    expect(between.faces.map((face) => face.distance)).toEqual(close([4, 6]));
    expect(between).toMatchObject({ inside: [], on: [], tied: { faces: 1 } });
    const narrowed = locate(engine, { point: [55, 5, 4], bodies: ['E1', 'E1'] });
    expect(narrowed.inside).toEqual([]);
    expect(new Set(narrowed.faces.map((face) => face.body))).toEqual(new Set(['E1']));
    expect(narrowed.faces[0]).toMatchObject({ face: side('E1', 'rb'), distance: expect.closeTo(15, 6) });
    // only bodies with planar faces: the accuracy is the precision of the coordinates
    expect(locate(engine, { point: [55, 5, 4], bodies: ['B'] }).accuracy).toBeLessThan(1e-3);
  });

  it('the state asked about: before the pin there is no material where it will be', () => {
    const engine = model();
    const before = locate(engine, { point: [30, 20, 12] }, 'E1');
    expect(before).toMatchObject({ inside: [], on: [] });
    expect(before.faces[0]).toMatchObject({ face: cap('E1'), distance: expect.closeTo(2, 6) });
    expect(locate(engine, { point: [30, 20, 12] }, 'PIN').inside).toEqual(['E1']);
  });

  it('a pose: the bodies are where the mechanism puts them, and as modelled when asked so', () => {
    const engine = model();
    // the block turned a quarter about Z: from x 50 to 60, y 0 to 10 it goes to x -10 to 0, y 50 to 60
    run(engine, { type: 'setLink', id: 'a', bodies: ['E1'] }, { type: 'setLink', id: 'b', bodies: ['B'] }, { type: 'setJoint', id: 'turn', joint: { type: 'continuous', parent: 'a', child: 'b', axis: { kind: 'base', axis: 'Z' }, value: Math.PI / 2 } });
    const posed = locate(engine, { point: [-5, 55, 4] });
    expect(posed.inside).toEqual(['B']);
    expect(posed.faces[0]).toMatchObject({ body: 'B', face: cap('B', 'startCap'), distance: expect.closeTo(4, 5), nearest: close([-5, 55, 0], 4), normal: close([0, 0, -1], 5) });
    // the wall that looked along -x looks along -y now
    expect(locate(engine, { point: [-5, 48, 5], bodies: ['B'], limit: 1 }).faces[0]).toMatchObject({ face: side('B', 'bd'), distance: expect.closeTo(2, 5), normal: close([0, -1, 0], 5) });
    expect(locate(engine, { point: [55, 5, 4] }).inside).toEqual([]);
    const modelled = engine.query('locate', { point: [55, 5, 4] }, { geometry: 'modelled' });
    expect(modelled.ok && modelled.result.inside).toEqual(['B']);
  });

  it('agrees with the search of the nearest triangle and with the shapes, at points all over', () => {
    const engine = model();
    const solid = engine.getState().evaluation.bodies.E1.solid;
    const { nearest } = nearestOnSurface(solid);
    const names = engine.getState().evaluation.faceNames;
    let seed = 20261203;
    const random = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    let [judged, alone] = [0, 0];
    for (let i = 0; i < 400; i++) {
      const point: Vec3 = [-5 + 50 * random(), -5 + 40 * random(), -5 + 25 * random()];
      const found = locate(engine, { point, bodies: ['E1'], limit: 1 });
      const other = nearest(point);
      expect(found.faces[0].distance).toBeCloseTo(other.distance, 9);
      if (found.tied.faces === 1) {
        alone++;
        expect(key(found.faces[0].face)).toBe(key(names[other.face]));
      }
      // away from the surface the answer is that of the shapes
      if (other.distance > 0.05) {
        judged++;
        expect(found.on).toEqual([]);
        expect(found.inside, JSON.stringify(point)).toEqual(inPlate(point) ? ['E1'] : []);
      }
      expect(found.on).toEqual(other.distance <= found.accuracy ? ['E1'] : []);
    }
    expect(judged).toBeGreaterThan(300);
    // a point outside whose nearest point of the body lies on an edge is as near to both its faces
    expect(alone).toBeGreaterThan(200);
  });

  it('a document without bodies answers with empty lists, and bad arguments are refused', () => {
    const empty = newEngine();
    expect(locate(empty, { point: [1, 2, 3] })).toEqual({ point: [1, 2, 3], inside: [], on: [], faces: [], edges: [], tied: { faces: 0, edges: 0 }, accuracy: expect.closeTo(3e-6, 9) });
    const engine = model();
    expect(engine.query('locate', { point: [1, 2] as unknown as Vec3 })).toMatchObject({ ok: false, error: { code: 'invalidArguments', arg: ['point'] } });
    expect(engine.query('locate', { point: [1, 2, 3], bodies: ['nothing'] })).toMatchObject({ ok: false, error: { arg: ['bodies', 0] } });
    expect(engine.query('locate', { point: [1, 2, 3], limit: 0 })).toMatchObject({ ok: false, error: { code: 'invalidArguments', arg: ['limit'] } });
  });
});
