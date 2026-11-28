// The boolean of bodies, the subtraction with a clearance and the split (D56) against the real
// adapters (docs/d36/3d-body-boolean/design.md, "Tests the implementation owes").
import { type Command, type CommandResult, type Engine, type Id, type EngineState, type FaceName, emptySketch, faceKey, storedMesh } from '@trymesh/engine';
import { describe, expect, it } from 'vitest';
import { booleanOfBodies } from '../../engine/src/recompute/body-boolean';
import { isMoveProblem, movedOutwards } from '../../engine/src/recompute/moved-body';
import { FLUSH_RIM_ADVICE } from '../../engine/src/recompute/services';
import { pieceSolids } from '../../engine/src/solid';
import { batch, box, codeOf, combine, cylinder, faceNumber, hasFace, infosOf, onFace, plane, prism, sketchOn, solidOf, split, surfaceOf, volumeOf } from './combine-kit';
import { faceBox, newEngine, run, status } from './kit';
import { chamfer, edge } from './blend-kit';
import { createManifoldKernel } from '@trymesh/kernel-manifold';

const port = await createManifoldKernel();

const done = (result: CommandResult): EngineState => {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
  return result.state;
};
const built = (...commands: Parameters<typeof batch>): { engine: Engine; state: EngineState } => {
  const engine = newEngine();
  return { engine, state: run(engine, batch(...commands)) };
};
const TOP: FaceName = { feature: 'A', role: 'endCap' };

describe('combine: a boolean of finished bodies', () => {
  it('a union of two boxes: one body under the target, faces under their names, the tool used up', () => {
    const { engine, state: before } = built(...box('A', 0, 0, 20, 10, 0, 10), ...box('B', 10, 0, 30, 10, 0, 10));
    const state = run(engine, combine('K', { operation: 'union', target: 'A', tools: ['B'], keepTools: false }));
    expect(state.evaluation.features.K).toMatchObject({ status: 'ok', bodies: [] });
    expect(volumeOf(state, 'A')).toBeCloseTo(3000, 6);
    expect('B' in state.evaluation.bodies).toBe(false);
    expect('B' in before.evaluation.bodies).toBe(true);
    expect(hasFace(state, 'A', { feature: 'B', role: 'side', curve: 'BL1' }) && hasFace(state, 'A', { feature: 'A', role: 'side', curve: 'AL3' })).toBe(true);
    // a later feature that names the used-up tool is a broken reference, the command is valid
    expect(codeOf(done(engine.preview(batch(...cylinder('late', 25, 5, 1, -1, 11, 'cut', ['B'])))), 'late')).toBe('brokenReference');
    engine.undo();
    expect('B' in engine.getState().evaluation.bodies).toBe(true);
  });

  it('a difference with a kept tool: the faces it leaves carry its names, one face on two bodies', () => {
    const { engine } = built(...box('A', 0, 0, 20, 20, 0, 10), ...cylinder('pin', 10, 10, 3, -5, 15));
    const state = run(engine, combine('K', { operation: 'difference', target: 'A', tools: ['pin'], keepTools: true }));
    const wall: FaceName = { feature: 'pin', role: 'side', curve: 'pinCircle' };
    expect(hasFace(state, 'A', wall) && hasFace(state, 'pin', wall)).toBe(true);
    expect(volumeOf(state, 'A')).toBeCloseTo(4000 - volumeOf(state, 'pin') / 2, 1);
  });

  it('an intersection; several tools one after another; a tool that misses; a target used up whole', () => {
    const { engine } = built(...box('A', 0, 0, 20, 20, 0, 10), ...box('B', 10, 10, 30, 30, 5, 15), ...box('C', 100, 0, 110, 10, 0, 10), ...box('D', -5, -5, 25, 25, -5, 15));
    expect(volumeOf(done(engine.preview(combine('K', { operation: 'intersection', target: 'A', tools: ['B'], keepTools: true }))), 'A')).toBeCloseTo(500, 6);
    const two = done(engine.preview(combine('K', { operation: 'difference', target: 'A', tools: ['B', 'C'], keepTools: true })));
    expect(volumeOf(two, 'A')).toBeCloseTo(3500, 6);
    expect(two.evaluation.features.K).toMatchObject({ status: 'warning', warnings: [{ code: 'noEffect', refs: ['C'] }] });
    expect(two.evaluation.features.K.warnings[0].message).toMatch(/only the tools in refs/);
    // a tool that misses leaves the model all the same when it is used up
    const missed = done(engine.preview(combine('K', { operation: 'difference', target: 'A', tools: ['C'], keepTools: false })));
    expect(missed.evaluation.features.K.warnings[0]).toMatchObject({ code: 'noEffect', refs: ['C'] });
    expect('C' in missed.evaluation.bodies).toBe(false);
    // nothing of the target left; an intersection with nothing shared
    expect(codeOf(done(engine.preview(combine('K', { operation: 'difference', target: 'A', tools: ['D'], keepTools: true }))), 'K')).toBe('emptyResult');
    const none = done(engine.preview(combine('K', { operation: 'intersection', target: 'A', tools: ['C'], keepTools: false })));
    expect(codeOf(none, 'K')).toBe('emptyResult');
    // in error the feature changes nothing: the tool did not leave
    expect('C' in none.evaluation.bodies).toBe(true);
  });

  it('bodies that share face numbers: the two parts of a split joined again, a kept tool subtracted twice', () => {
    const { engine } = built(...box('A', 0, 0, 20, 20, 0, 10), plane('mid', 'YZ', 7), split('S', { body: 'A', plane: { kind: 'plane', feature: 'mid' }, side: 'forward' }), ...cylinder('pin', 10, 10, 3, -5, 15));
    // the adapter refuses operands that share a number; the engine gives the tool its own for the call
    const joined = run(engine, combine('J', { operation: 'union', target: 'A', tools: ['S'], keepTools: false }));
    expect(joined.evaluation.features.J.status).toBe('ok');
    expect(volumeOf(joined, 'A')).toBeCloseTo(4000, 3);
    const once = run(engine, combine('K1', { operation: 'difference', target: 'A', tools: ['pin'], keepTools: true }));
    const twice = run(engine, combine('K2', { operation: 'difference', target: 'A', tools: ['pin'], keepTools: true }));
    expect(twice.evaluation.features.K2).toMatchObject({ status: 'warning', warnings: [{ code: 'noEffect', refs: ['pin'] }] });
    expect(volumeOf(twice, 'A')).toBe(volumeOf(once, 'A'));
  });

  it('the patch of the operation drops the clearance; undo of a combine is one step', () => {
    const { engine } = built(...box('A', 0, 0, 20, 20, 0, 10), ...box('B', 5, 5, 15, 15, 5, 15));
    run(engine, combine('K', { operation: 'difference', target: 'A', tools: ['B'], keepTools: true, clearance: 0.5 }));
    const union = run(engine, { type: 'updateFeature', id: 'K', patch: { operation: 'union' } });
    expect(union.document.features.find((f) => f.id === 'K')).not.toHaveProperty('clearance');
    engine.undo();
    expect(engine.getState().document.features.find((f) => f.id === 'K')).toMatchObject({ operation: 'difference', clearance: 0.5 });
  });
});

describe('the clearance: every face of a tool moved outwards along its own surface', () => {
  it('a box in a block: the pocket is the box grown by the clearance, its faces exact and tagged, a sketch on its floor', () => {
    const { engine } = built(...box('A', 0, 0, 40, 30, 0, 20), ...box('B', 10, 10, 20, 20, 10, 25));
    const state = run(engine, combine('K', { operation: 'difference', target: 'A', tools: ['B'], keepTools: true, clearance: 0.5 }));
    const floor: FaceName = { feature: 'B', role: 'startCap', copy: [{ pattern: 'K', index: 1 }] };
    const wall: FaceName = { feature: 'B', role: 'side', curve: 'BL1', copy: [{ pattern: 'K', index: 1 }] };
    expect(surfaceOf(state, floor)).toMatchObject({ kind: 'plane', normal: [0, 0, 1] });
    expect((surfaceOf(state, floor) as { origin: number[] }).origin[2]).toBeCloseTo(9.5, 12);
    expect((surfaceOf(state, wall) as { origin: number[] }).origin[0]).toBeCloseTo(20.5, 12);
    expect(volumeOf(state, 'A')).toBeCloseTo(24000 - 11 * 11 * 10.5, 6);
    // the box itself is not changed
    expect(volumeOf(state, 'B')).toBeCloseTo(1500, 6);
    const onFloor = done(engine.preview(batch(...sketchOn('F', onFace('A', floor)))));
    expect(onFloor.evaluation.features.F.plane?.origin[2]).toBeCloseTo(9.5, 9);
    // a measure between the box and the pocket is the clearance, exactly
    const measured = engine.query('measure', { from: { kind: 'face', body: 'B', face: { feature: 'B', role: 'startCap' } }, to: { kind: 'face', body: 'A', face: floor } });
    expect(measured.ok && measured.result.distance).toBeCloseTo(0.5, 9);
  });

  it('a pin in a plate: the hole is a cylinder of the radius plus the clearance; a tool with tags already gets one more', () => {
    const { engine } = built(...box('A', 0, 0, 40, 40, 0, 10), ...cylinder('pin', 10, 10, 3, -5, 15), { type: 'addFeature', feature: { id: 'P', name: 'P', suppressed: false, type: 'pattern', source: { type: 'body', body: 'pin' }, transform: { type: 'linear', direction: { kind: 'base', axis: 'X' }, count: 2, span: { type: 'spacing', spacing: 20 } } } });
    const state = run(engine, combine('K', { operation: 'difference', target: 'A', tools: ['pin', 'P/1'], keepTools: true, clearance: 0.25 }));
    const hole: FaceName = { feature: 'pin', role: 'side', curve: 'pinCircle', copy: [{ pattern: 'P', index: 1 }, { pattern: 'K', index: 2 }] };
    expect(surfaceOf(state, hole)).toMatchObject({ kind: 'cylinder', radius: 3.25 });
    expect((surfaceOf(state, hole) as { origin: number[] }).origin[0]).toBeCloseTo(30, 9);
    expect(hasFace(state, 'A', hole)).toBe(true);
  });

  it('a tool that cannot be moved: invalidClearance with the tool and the faces, or a clearance too small', () => {
    // a C whose tips are 0.4 apart: their moved faces would meet at a clearance of 0.3
    const C: [number, number][] = [[0, 0], [10, 0], [10, 4.8], [2, 4.8], [2, 5.2], [10, 5.2], [10, 10], [0, 10]];
    const { engine } = built(...box('A', -5, -5, 20, 20, 0, 10), ...prism('c', C, 2, 8), ...cylinder('pin', 15, 15, 2, 2, 8));
    const near = done(engine.preview(combine('K', { operation: 'difference', target: 'A', tools: ['c'], keepTools: true, clearance: 0.3 }))).evaluation.features.K.error;
    expect(near?.code).toBe('invalidClearance');
    expect(near?.refs?.[0]).toBe('c');
    expect(near?.message).toMatch(/nearer than the clearance/);
    expect(done(engine.preview(combine('K', { operation: 'difference', target: 'A', tools: ['c'], keepTools: true, clearance: 0.1 }))).evaluation.features.K.status).toBe('ok');
    // not more than twice the chord tolerance (0.01) on a tool with a round face: too small, no faces
    const small = done(engine.preview(combine('K', { operation: 'difference', target: 'A', tools: ['pin'], keepTools: true, clearance: 0.015 }))).evaluation.features.K.error;
    expect(small).toMatchObject({ code: 'invalidClearance', refs: ['pin'] });
    // a tool of planar faces only has no polygons
    expect(done(engine.preview(combine('K', { operation: 'difference', target: 'A', tools: ['c'], keepTools: true, clearance: 0.015 }))).evaluation.features.K.status).toBe('ok');
  });

  it('a countersink made by hand (a cone that ends on its bore): the crescent between the two polygons has no face in the pocket', () => {
    const { state } = built(...box('A', -5, -5, 5, 5, 0, 4), ...cylinder('sink', 0, 0, 1, 2, 4.0001, 'cut', ['A'], 'deg(44.98)'), ...cylinder('bore', 0, 0, 1, -1, 5, 'cut', ['A']));
    const crescent = faceNumber(state, { feature: 'sink', role: 'startCap' });
    expect(solidOf(state, 'A').faceIds.includes(crescent)).toBe(true);
    const moved = movedOutwards(solidOf(state, 'A'), infosOf(state), state.evaluation.faceNames, 0.3, 0.01, port);
    if (isMoveProblem(moved)) throw new Error(`${moved.reason}: ${moved.detail}`);
    expect(moved.infos.has(crescent)).toBe(false);
    expect(moved.solid.faceIds.includes(crescent)).toBe(false);
    // every face the moved body has is described
    expect([...new Set(moved.solid.faceIds)].every((face) => moved.infos.has(face))).toBe(true);
  });

  it('the memo: the same tool, clearance and chord tolerance give the same moved body', () => {
    const { state } = built(...cylinder('pin', 0, 0, 3, 0, 10));
    const infos = infosOf(state);
    const first = movedOutwards(solidOf(state, 'pin'), infos, state.evaluation.faceNames, 0.2, 0.01, port);
    expect(isMoveProblem(first)).toBe(false);
    expect(movedOutwards(solidOf(state, 'pin'), infos, state.evaluation.faceNames, 0.2, 0.01, port)).toBe(first);
    expect(movedOutwards(solidOf(state, 'pin'), infos, state.evaluation.faceNames, 0.3, 0.01, port)).not.toBe(first);
  });
});

describe('split: a body cut by a plane into two', () => {
  it('both sides; one cut face on both bodies, a sketch on either; the new body takes after the body', () => {
    const { engine } = built(...box('A', 0, 0, 20, 10, 0, 10), plane('mid', 'XY', 4), { type: 'setBodyMaterial', body: 'A', material: 'PLA' });
    const state = run(engine, split('S', { body: 'A', plane: { kind: 'plane', feature: 'mid' }, side: 'forward' }));
    expect(state.evaluation.features.S.bodies).toEqual(['S']);
    expect(volumeOf(state, 'A')).toBeCloseTo(800, 6);
    expect(volumeOf(state, 'S')).toBeCloseTo(1200, 6);
    const cut: FaceName = { feature: 'S', role: 'splitFace' };
    expect(hasFace(state, 'A', cut) && hasFace(state, 'S', cut)).toBe(true);
    const sketches = done(engine.preview(batch(...sketchOn('onA', onFace('A', cut)), ...sketchOn('onS', onFace('S', cut)))));
    expect(sketches.evaluation.features.onA.plane?.normal[2]).toBeCloseTo(1, 12);
    expect(sketches.evaluation.features.onS.plane?.normal[2]).toBeCloseTo(-1, 12);
    expect(state.evaluation.bodyProperties.S).toMatchObject({ from: 'A', material: 'PLA' });
    const other = done(engine.preview({ type: 'updateFeature', id: 'S', patch: { side: 'backward' } }));
    expect([volumeOf(other, 'A'), volumeOf(other, 'S')].map((v) => Math.round(v))).toEqual([1200, 800]);
  });

  it('a face of the body as the plane; a plane beside the body; a body of two pieces with the plane between them', () => {
    const { engine } = built(...box('A', 0, 0, 20, 10, 0, 10), ...box('step', 10, -1, 21, 11, 6, 11, 'cut', ['A']), ...box('far', 40, 0, 50, 10, 0, 10, 'add', ['A']));
    // the floor of the step (z = 6), a face of A, cuts A across at that height: above it the part
    // left of the step and the upper part of the far piece
    const atStep = done(engine.preview(split('S', { body: 'A', plane: onFace('A', { feature: 'step', role: 'startCap' }), side: 'forward' })));
    expect(volumeOf(atStep, 'S')).toBeCloseTo(10 * 10 * 4 + 10 * 10 * 4, 6);
    expect(codeOf(done(engine.preview(split('S', { body: 'A', plane: { kind: 'base', plane: 'XY' }, side: 'forward' }))), 'S')).toBe('emptyResult');
    // the plane x = 30 lies between the two pieces: taken apart, without a cut face
    const apart = done(engine.preview(batch(plane('x30', 'YZ', 30), split('S', { body: 'A', plane: { kind: 'plane', feature: 'x30' }, side: 'forward' }))));
    expect(apart.evaluation.features.S.status).toBe('ok');
    expect(volumeOf(apart, 'S')).toBeCloseTo(1000, 6);
    expect(hasFace(apart, 'S', { feature: 'S', role: 'splitFace' })).toBe(false);
  });

  it('a pattern of the new body; a split put before a cut leaves the cut on the part that kept the ID', () => {
    const { engine } = built(...box('A', 0, 0, 20, 10, 0, 10), plane('mid', 'XY', 5), ...cylinder('hole', 5, 5, 1, -1, 11, 'cut', ['A']));
    const before = engine.getState().document.features.findIndex((f) => f.id === 'hole');
    const state = run(engine, split('S', { body: 'A', plane: { kind: 'plane', feature: 'mid' }, side: 'forward' }, before));
    // the hole went through the part that kept the ID only
    expect(volumeOf(state, 'S')).toBeCloseTo(20 * 10 * 5, 6);
    expect(volumeOf(state, 'A')).toBeLessThan(20 * 10 * 5);
    const copies = run(engine, { type: 'addFeature', feature: { id: 'P', name: 'P', suppressed: false, type: 'pattern', source: { type: 'body', body: 'S' }, transform: { type: 'linear', direction: { kind: 'base', axis: 'X' }, count: 2, span: { type: 'spacing', spacing: 30 } } } });
    expect(volumeOf(copies, 'P/1')).toBeCloseTo(1000, 6);
  });
});

describe('the checks of the result (booleanOfBodies)', () => {
  it('a union that changes nothing, an intersection of bodies that only touch, the numbers of the tool put back', () => {
    const { state } = built(...box('A', 0, 0, 40, 30, 0, 20), ...box('in', 5, 5, 10, 10, 5, 10), ...box('touch', 40, 0, 50, 30, 0, 20));
    const [A, inside, touch] = [solidOf(state, 'A'), solidOf(state, 'in'), solidOf(state, 'touch')];
    const first = state.evaluation.faceNames.length;
    expect(booleanOfBodies(port, 'union', A, inside, first, 0.01)).toEqual({ solid: A, changed: false });
    expect(booleanOfBodies(port, 'intersection', A, touch, first, 0.01).solid.triangles.length).toBe(0);
    const difference = booleanOfBodies(port, 'difference', A, inside, first, 0.01);
    expect(difference.changed).toBe(true);
    // the tool's numbers are put back in the result
    expect(new Set(difference.solid.faceIds).has(solidOf(state, 'in').faceIds[0])).toBe(true);
  });
});

describe('the reasons of a refusal of the move, with their faces (the rest are pinned in spikes/moved-fuzz.spike.ts)', () => {
  const move = (state: EngineState, body: string, c: number, infos = infosOf(state), solid = solidOf(state, body)) => movedOutwards(solid, infos, state.evaluation.faceNames, c, 0.01, port);
  const reasonOf = (moved: ReturnType<typeof movedOutwards>): string => (isMoveProblem(moved) ? moved.reason : 'accepted');

  it('closes: a hole no wider than the clearance, named', () => {
    const { state } = built(...box('A', 0, 0, 20, 20, 0, 10), ...cylinder('hole', 10, 10, 1, -1, 11, 'cut', ['A']));
    const moved = move(state, 'A', 1);
    expect(isMoveProblem(moved) && [moved.reason, moved.faces]).toEqual(['closes', [{ feature: 'hole', role: 'side', curve: 'holeCircle' }]]);
    expect(reasonOf(move(state, 'A', 0.5))).toBe('accepted');
  });

  it('noSurface: a face without a description; bothSides: one face number on a pin and on a hole', () => {
    const { state } = built(...box('A', 0, 0, 20, 20, 0, 10), ...cylinder('hole', 5, 5, 1, -1, 11, 'cut', ['A']), ...cylinder('pin', 15, 15, 1, 10, 14, 'add', ['A']));
    const pin = faceNumber(state, { feature: 'pin', role: 'side', curve: 'pinCircle' });
    const hole = faceNumber(state, { feature: 'hole', role: 'side', curve: 'holeCircle' });
    const infos = infosOf(state);
    const unknown = move(state, 'A', 0.2, infos.map((info, face) => (face === pin ? (undefined as never) : info)));
    expect(isMoveProblem(unknown) && [unknown.reason, unknown.faces]).toEqual(['noSurface', [{ feature: 'pin', role: 'side', curve: 'pinCircle' }]]);
    // the hole's side renumbered as the pin's: one number with material inside and outside its cylinder
    const solid = solidOf(state, 'A');
    const merged = { ...solid, faceIds: solid.faceIds.map((face) => (face === hole ? pin : face)) };
    const both = move(state, 'A', 0.2, infos.map((info, face) => (face === pin ? { ...info } : info)), merged);
    expect(reasonOf(both)).toBe('bothSides');
  });

  it('tooSmall without faces; tooNear with the two faces', () => {
    const { state } = built(...prism('c', [[0, 0], [10, 0], [10, 4.8], [2, 4.8], [2, 5.2], [10, 5.2], [10, 10], [0, 10]], 0, 5), ...cylinder('pin', 20, 20, 2, 0, 5));
    const small = move(state, 'c', 1e-5);
    expect(isMoveProblem(small) && [small.reason, small.faces]).toEqual(['tooSmall', []]);
    const near = move(state, 'c', 0.3);
    expect(isMoveProblem(near) && near.reason).toBe('tooNear');
    expect(isMoveProblem(near) && near.faces.length).toBe(2);
  });

  it('a cone moves by its apex: the pocket of a tapered pin is a cone of the same angle', () => {
    const { engine } = built(...box('A', -10, -10, 10, 10, 0, 10), ...cylinder('pin', 0, 0, 3, 2, 12, 'new', undefined, 'deg(-5)'));
    const state = run(engine, combine('K', { operation: 'difference', target: 'A', tools: ['pin'], keepTools: true, clearance: 0.4 }));
    const [tool, pocket] = [surfaceOf(state, { feature: 'pin', role: 'side', curve: 'pinCircle' }), surfaceOf(state, { feature: 'pin', role: 'side', curve: 'pinCircle', copy: [{ pattern: 'K', index: 1 }] })];
    expect(tool?.kind === 'cone' && pocket?.kind === 'cone').toBe(true);
    if (tool?.kind !== 'cone' || pocket?.kind !== 'cone') return;
    expect(pocket.halfAngle).toBeCloseTo(tool.halfAngle, 12);
    // the apex moved along the axis by c over the sine of the half angle
    expect(Math.hypot(...[0, 1, 2].map((k) => pocket.apex[k] - tool.apex[k]))).toBeCloseTo(0.4 / Math.sin(tool.halfAngle), 9);
  });
});

describe('the checks of the result: the cases the design measured', () => {
  const first = (state: EngineState): number => state.evaluation.faceNames.length;

  it('a slab 1e-4 from flush on the target: the range of the shared volume lets the right answer pass', () => {
    const { state } = built(...box('A', 0, 0, 40, 30, 0, 20), ...box('slab', 5, 5, 15, 15, 20.0001, 25), ...box('sunk', 5, 5, 15, 15, 19.9999, 25), ...box('cube', 25, 15, 30, 20, 5, 10));
    const [A, slab, sunk] = [solidOf(state, 'A'), solidOf(state, 'slab'), solidOf(state, 'sunk')];
    // a difference with a slab above the top changes nothing; a union is the two together
    expect(booleanOfBodies(port, 'difference', A, slab, first(state), 0.01).changed).toBe(false);
    // as a union the adapter leaves the band its shift opened as material (a silent defect of the
    // adapter, design "Verified", 2): the volume check turns it into a refusal
    expect(() => booleanOfBodies(port, 'union', A, slab, first(state), 0.01)).toThrow(/volume of the result of the union is off/);
    // a slab sunk 1e-4 into the top, together with a cube inside: the cube is cut, the slab a sliver within the band
    const both = { ...sunk, positions: Float32Array.from([...sunk.positions, ...solidOf(state, 'cube').positions]), triangles: Uint32Array.from([...sunk.triangles, ...Array.from(solidOf(state, 'cube').triangles, (v) => v + sunk.positions.length / 3)]), faceIds: Uint32Array.from([...sunk.faceIds, ...solidOf(state, 'cube').faceIds]) };
    const cut = booleanOfBodies(port, 'difference', A, both, first(state), 0.01);
    expect(cut.changed).toBe(true);
  });

  it('an intersection that is a slab thinner than the sheet tolerance yet holds more than 0.001 mm³ is refused, not dropped', () => {
    // 0.0002 thick, 0.24 mm³: its two large faces lie back to back (the sheet tolerance is 0.0004 here)
    const { state } = built(...box('A', 0, 0, 40, 30, 0, 10), ...box('B', 0, 0, 40, 30, 9.9998, 20));
    expect(() => booleanOfBodies(port, 'intersection', solidOf(state, 'A'), solidOf(state, 'B'), first(state), 0.01)).toThrow(/back to back|thinner than the kernel can tell/);
  });

  it('an intersection with a tool around the target changes nothing; one that trims a sliver off changes it', () => {
    const { state } = built(...box('A', 0, 0, 40, 30, 0, 10), ...box('around', -1, -1, 41, 31, -1, 11), ...box('trim', -1, -1, 39.9, 31, -1, 11));
    const A = solidOf(state, 'A');
    expect(booleanOfBodies(port, 'intersection', A, solidOf(state, 'around'), first(state), 0.01).changed).toBe(false);
    const trimmed = booleanOfBodies(port, 'intersection', A, solidOf(state, 'trim'), first(state), 0.01);
    expect(trimmed.changed).toBe(true);
  });
});

describe('what a used-up tool and a split leave behind', () => {
  it('the entry of body properties of a used-up tool stays in the document without its body', () => {
    const { engine } = built(...box('A', 0, 0, 20, 10, 0, 10), ...box('B', 10, 0, 30, 10, 0, 10), { type: 'setBodyProperties', body: 'B', patch: { name: 'Lid' } });
    const state = run(engine, combine('K', { operation: 'union', target: 'A', tools: ['B'], keepTools: false }));
    expect(state.document.bodyProperties.B).toEqual({ name: 'Lid' });
    expect('B' in state.evaluation.bodyProperties).toBe(false);
  });

  it('a face of the body named on the part that lost it is a broken reference; on the part that has it, a plane', () => {
    const { engine } = built(...box('A', 0, 0, 20, 10, 0, 10), plane('mid', 'XY', 4), split('S', { body: 'A', plane: { kind: 'plane', feature: 'mid' }, side: 'forward' }));
    const top: FaceName = { feature: 'A', role: 'endCap' };
    const state = done(engine.preview(batch(...sketchOn('lost', onFace('A', top)), ...sketchOn('kept', onFace('S', top)))));
    expect(codeOf(state, 'lost')).toBe('brokenReference');
    expect(state.evaluation.features.kept.plane?.origin[2]).toBeCloseTo(10, 9);
  });
});

// What 3b (D55) and 3d meet on (design.md, "Imported bodies"): a mesh placed as a body is refused in
// every role of a combine and as the body of a split, before anything is built or moved.
describe('an imported body as the target, a tool or the body of a split (D55)', () => {
  it('importedTarget names the imported bodies; the designed target stays as it was', () => {
    const { engine } = built(...box('A', 0, 0, 20, 10, 0, 10), ...box('cast', 5, 2, 15, 8, -1, 4));
    const mesh = solidOf(engine.getState(), 'cast');
    const before = run(
      engine,
      batch(
        { type: 'removeFeature', id: 'cast' },
        { type: 'addMesh', id: 'motor', mesh: storedMesh({ positions: mesh.positions, triangles: mesh.triangles }) },
        { type: 'addFeature', feature: { id: 'M', name: 'M', suppressed: false, type: 'mesh', mesh: 'motor', placement: { frame: { kind: 'base', plane: 'XY' } } } },
      ),
    );
    expect(volumeOf(before, 'M')).toBeCloseTo(300, 3);
    const cases: [Parameters<typeof combine>[1] | undefined, Id | undefined, Id[]][] = [
      [{ operation: 'difference', target: 'A', tools: ['M'], keepTools: true }, undefined, ['M']],
      [{ operation: 'difference', target: 'A', tools: ['M'], keepTools: true, clearance: 0.3 }, undefined, ['M']],
      [{ operation: 'union', target: 'M', tools: ['A'], keepTools: false }, undefined, ['M']],
      [undefined, 'M', ['M']],
    ];
    for (const [fields, body, refs] of cases) {
      const state = done(engine.preview(fields ? combine('K', fields) : split('K', { body: body as Id, plane: { kind: 'base', plane: 'XY' }, side: 'backward' })));
      expect(state.evaluation.features.K.error).toMatchObject({ code: 'importedTarget', refs });
      expect(state.evaluation.bodies.A.solid).toBe(before.evaluation.bodies.A.solid);
      expect(state.evaluation.bodies.M.solid).toBe(before.evaluation.bodies.M.solid);
      expect(state.evaluation.bodies.K).toBeUndefined();
    }
  });
});

// D77 (docs/gridfinity/m8-flush-union-repro.md): a plate W × 30 × 2 (z 8 to 10) with a round hole of
// the radius r, and under it, flush, a block 20 × 20 × 2 with a conical hole of 45° that ends in the
// same circle at the contact. The engine divides the circle into 24 sides in the prism of the hole
// and 40 in the tapered cut, whose largest ring has the radius r + 2: two polygons of one rim, and
// the union is refused by the adapter (packages/kernel-manifold/test/flush-rim.test.ts). Joined
// first, with the hole cut through both afterwards, it is one body.
describe('a known limit: a union at a round rim that two features divide differently (D77)', () => {
  type Form = 'P joins B' | 'B joins P' | 'add';
  const FORMS: Form[] = ['P joins B', 'B joins P', 'add'];
  // the block as one extrusion that adds to P: the square with the circle as its hole, from z 8
  // down 2 with a taper of −45° (the hole widens, the outer sides slope inwards)
  const ring = (W: number, r: number): Command[] => {
    const [s, cx] = ['JSketch', W / 2];
    const corners: [number, number][] = [[cx - 10, 5], [cx + 10, 5], [cx + 10, 25], [cx - 10, 25]];
    const fixed = (id: Id, x: number, y: number): Command[] => [
      { type: 'addPoint', sketch: s, id, x, y },
      { type: 'addConstraint', sketch: s, id: `${id}Fix`, constraint: { type: 'fixed', point: id, x, y } },
    ];
    return [
      { type: 'addFeature', feature: emptySketch(s, s, { kind: 'base', plane: 'XY' }) },
      ...corners.flatMap(([x, y], i) => fixed(`JP${i}`, x, y)),
      ...corners.map((_, i): Command => ({ type: 'addCurve', sketch: s, id: `JL${i}`, curve: { type: 'line', a: `JP${i}`, b: `JP${(i + 1) % 4}` } })),
      ...fixed('JCentre', cx, 15),
      { type: 'addCurve', sketch: s, id: 'JCircle', curve: { type: 'circle', center: 'JCentre' }, radius: r },
      { type: 'addConstraint', sketch: s, id: 'JRadius', constraint: { type: 'radius', curve: 'JCircle', value: r, driving: true } },
      {
        type: 'addFeature',
        feature: { id: 'J', name: 'J', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: s, regions: [{ outerLoop: ['JL0', 'JL1', 'JL2', 'JL3'] }] }, extent: { type: 'distance', start: 8, distance: -2, taper: 'deg(-45)' }, operation: 'add', targets: ['P'] },
      },
    ];
  };
  // the model in one form; the hole H first (cut from P) or last (cut from the joined body)
  const model = (W: number, r: number, form: Form, holeFirst: boolean): Command[] => {
    const cx = W / 2;
    const joined = form === 'B joins P' ? 'B' : 'P';
    const hole = cylinder('H', cx, 15, r, 7, 11, 'cut', [holeFirst ? 'P' : joined]);
    const join =
      form === 'add'
        ? ring(W, r)
        : [...box('B', cx - 10, 5, cx + 10, 25, 6, 8), ...cylinder('K', cx, 15, r, 8, 6, 'cut', ['B'], 'deg(45)'), combine('J', { operation: 'union', target: joined, tools: [form === 'B joins P' ? 'P' : 'B'], keepTools: false })];
    return [...box('P', 0, 0, W, 30, 8, 10), ...(holeFirst ? [...hole, ...join] : [...join, ...hole])];
  };
  const built = (W: number, r: number, form: Form, holeFirst: boolean): EngineState => run(newEngine(), batch(...model(W, r, form, holeFirst)));
  const refused = (state: EngineState): void => {
    expect(codeOf(state, 'J')).toBe('kernelFailure');
    const message = state.evaluation.features.J.error?.message ?? '';
    expect(message).toMatch(/folded triangle|back to back|not a closed surface/);
    expect(message.endsWith(`${FLUSH_RIM_ADVICE})`)).toBe(true);
  };
  const oneBody = (state: EngineState, body: Id, volume: number): void => {
    expect(Object.values(status(state)).every((s) => s === 'ok')).toBe(true);
    expect(Object.keys(state.evaluation.bodies)).toEqual([body]);
    expect(volumeOf(state, body)).toBeCloseTo(volume, 2);
    expect(pieceSolids(solidOf(state, body))).toHaveLength(1);
  };

  it.each(FORMS)('W 80, r 1.15, %s with the hole first: kernelFailure with the advice, the model as before J', (form) => {
    const state = built(80, 1.15, form, true);
    refused(state);
    expect(volumeOf(state, 'P')).toBeCloseTo(4791.785, 2);
    if (form !== 'add') expect(volumeOf(state, 'B')).toBeCloseTo(768.989, 2);
  });

  it.each(FORMS)('W 80, r 1.15, %s with the join first and the hole through both afterwards: one body', (form) => {
    oneBody(built(80, 1.15, form, false), form === 'B joins P' ? 'B' : 'P', form === 'add' ? 5411.441 : 5560.775);
  });

  it('W 40, r 1.15: the role decides with the hole first; the join first is one body in both roles', () => {
    refused(built(40, 1.15, 'B joins P', true));
    oneBody(built(40, 1.15, 'B joins P', false), 'B', 3160.775);
    // Joins only because the model lies in the identity frame: at the kernel this role (the sloped
    // face in the tool) joins in 1 of 21 positions for these counts (24 / 40).
    oneBody(built(40, 1.15, 'P joins B', true), 'P', 3160.775);
  });
});

// ---------------------------------------------------------------- every copy of a pattern as a tool (D83)

// A pattern of a body along X: `count` places (an expression or a number), `spacing` apart.
const row = (id: Id, body: Id, count: number | string, spacing: number, index?: number): Command => ({
  type: 'addFeature',
  feature: { id, name: id, suppressed: false, type: 'pattern', source: { type: 'body', body }, transform: { type: 'linear', direction: { kind: 'base', axis: 'X' }, count, span: { type: 'spacing', spacing } } },
  ...(index === undefined ? {} : { index }),
});
// A reduced model of the Gridfinity compartments: a block `length` long, one cutter box 20 × 20 that
// stands out of its top, and the row `cutters` of its copies 30 mm apart whose count is the
// parameter `divx` (3). Each place cuts a pocket of 20 × 20 × 15 = 6000 mm³.
const compartments = (more: Command[] = [], length = 130): { engine: Engine; state: EngineState } =>
  built({ type: 'setParameter', name: 'divx', expr: '3' }, ...box('bin', 0, 0, length, 30, 0, 20), ...box('cutter', 5, 5, 25, 25, 5, 25), row('cutters', 'cutter', 'divx', 30), ...more);
// The commands with every feature they add put at the place `index` of the timeline and on.
const at = (index: number, commands: Command[]): Command[] => {
  let next = index;
  return commands.map((command) => (command.type === 'addFeature' ? { ...command, index: next++ } : command));
};
const POCKETS: Parameters<typeof combine>[1] = { operation: 'difference', target: 'bin', tools: ['cutter', { copiesOf: 'cutters' }], keepTools: false };
const refsOf = (state: EngineState, feature: Id): unknown => state.evaluation.features[feature].error?.refs;
const tagged = (state: EngineState, body: Id, combineId: Id): string[] =>
  state.evaluation.bodies[body].faces.map((face) => state.evaluation.faceNames[face.id]).filter((name) => name.copy?.some((tag) => tag.pattern === combineId)).map((name) => faceKey(name)).sort();
const timesNamed = (state: EngineState, name: FaceName): number => state.evaluation.faceNames.filter((other) => faceKey(other) === faceKey(name)).length;

describe('every copy of a pattern as a tool of a combine (D83)', () => {
  it('measured first: a face a later cut gives two copies has one number and equal moved surfaces, planar and round', () => {
    // a round cut and a slot over the copies 1 and 2: their faces lie on both copies under one number
    const { state } = compartments([...cylinder('round', 60, 15, 8, 10, 30, 'cut', ['cutters/1', 'cutters/2']), ...box('slot', 30, 13, 90, 17, 15, 30, 'cut', ['cutters/1', 'cutters/2'])]);
    expect(status(state)).toMatchObject({ round: 'ok', slot: 'ok' });
    const wall: FaceName = { feature: 'round', role: 'side', curve: 'roundCircle' };
    const floor: FaceName = { feature: 'round', role: 'startCap' };
    const slotSide: FaceName = { feature: 'slot', role: 'side', curve: 'slotL0' };
    const infos = infosOf(state);
    const moved = ['cutters/1', 'cutters/2'].map((id) => movedOutwards(solidOf(state, id), infos, state.evaluation.faceNames, 0.2, 0.01, port));
    for (const face of [wall, floor, slotSide]) {
      const n = faceNumber(state, face);
      expect(hasFace(state, 'cutters/1', face) && hasFace(state, 'cutters/2', face)).toBe(true);
      const [a, b] = moved.map((m) => (isMoveProblem(m) ? undefined : m.infos.get(n)));
      expect(a).toBeDefined();
      expect(b).toEqual(a);
    }
    const [a] = moved.map((m) => (isMoveProblem(m) ? undefined : m.infos.get(faceNumber(state, wall))));
    expect(a).toMatchObject({ surface: 'cylinder', radius: 7.8 });
  });

  it('a row whose count is a parameter, stepped 3 → 4 → 1 → 3: the pockets follow, no body is left but the bin, the parts list and the mass count one part', () => {
    const { engine } = compartments([combine('pockets', POCKETS)]);
    for (const count of [3, 4, 1, 3]) {
      const state = run(engine, { type: 'setParameter', name: 'divx', expr: String(count) });
      expect(status(state)).toEqual({ bin: 'ok', binSketch: 'ok', cutter: 'ok', cutterSketch: 'ok', cutters: 'ok', pockets: 'ok' });
      expect(state.evaluation.features.cutters.bodies).toHaveLength(count - 1);
      expect(Object.keys(state.evaluation.bodies)).toEqual(['bin']);
      expect(volumeOf(state, 'bin')).toBeCloseTo(130 * 30 * 20 - 6000 * count, 3);
      const parts = engine.query('partsList', {});
      if (!parts.ok) throw new Error(parts.error.message);
      expect([...parts.result.printed, ...parts.result.bought].map((r) => [r.bodies, r.count])).toEqual([[['bin'], 1]]);
      const mass = engine.query('mass', { density: 1.24 });
      if (!mass.ok) throw new Error(mass.error.message);
      expect(mass.result.bodies.map((b) => b.body)).toEqual(['bin']);
      expect(mass.result.volume).toBeCloseTo(130 * 30 * 20 - 6000 * count, 3);
    }
  });

  it('a count of 1 and no other tool: ok, the target unchanged, for every operation', () => {
    const { engine } = compartments();
    run(engine, { type: 'setParameter', name: 'divx', expr: '1' });
    for (const operation of ['union', 'difference', 'intersection'] as const) {
      const state = done(engine.preview(combine('K', { operation, target: 'bin', tools: [{ copiesOf: 'cutters' }], keepTools: false })));
      expect(state.evaluation.features.K).toMatchObject({ status: 'ok', warnings: [] });
      expect(solidOf(state, 'bin')).toBe(solidOf(engine.getState(), 'bin'));
      expect(Object.keys(state.evaluation.bodies).sort()).toEqual(['bin', 'cutter']);
    }
  });

  it('the grid, row by row; a spoke joined with its own copies; a copy that does not touch is named by its ID (D79)', () => {
    const grid = built(...box('block', 0, 0, 70, 70, 0, 20), ...box('cutter', 5, 5, 25, 25, 5, 25), {
      type: 'addFeature',
      feature: { id: 'g', name: 'g', suppressed: false, type: 'pattern', source: { type: 'body', body: 'cutter' }, transform: { type: 'linear', direction: { kind: 'base', axis: 'X' }, count: 2, span: { type: 'spacing', spacing: 30 }, second: { direction: { kind: 'base', axis: 'Y' }, count: 2, span: { type: 'spacing', spacing: 30 } } } },
    });
    const pocketed = run(grid.engine, combine('K', { operation: 'difference', target: 'block', tools: ['cutter', { copiesOf: 'g' }], keepTools: false }));
    expect(pocketed.evaluation.features.g.bodies).toEqual(['g/1', 'g/1000', 'g/1001']);
    expect(pocketed.evaluation.features.K.status).toBe('ok');
    expect(Object.keys(pocketed.evaluation.bodies)).toEqual(['block']);
    expect(volumeOf(pocketed, 'block')).toBeCloseTo(70 * 70 * 20 - 4 * 6000, 3);

    const spokes = built(...box('spoke', 0, -2, 20, 2, 0, 5), { type: 'addFeature', feature: { id: 'spokes', name: 'spokes', suppressed: false, type: 'pattern', source: { type: 'body', body: 'spoke' }, transform: { type: 'circular', axis: { kind: 'base', axis: 'Z' }, count: 4, span: { type: 'full' } } } });
    const joined = run(spokes.engine, combine('J', { operation: 'union', target: 'spoke', tools: [{ copiesOf: 'spokes' }], keepTools: false }));
    expect(joined.evaluation.features.J.status).toBe('ok');
    expect(Object.keys(joined.evaluation.bodies)).toEqual(['spoke']);
    expect(volumeOf(joined, 'spoke')).toBeCloseTo(304 * 5, 2); // a cross of four arms 20 × 4 from the centre

    // pins along X from a post: the copy 30 mm away touches nothing
    const pins = built(...box('post', 0, 0, 10, 10, 0, 10), ...box('pin', 8, 3, 14, 7, 3, 7), row('pins', 'pin', 2, 30));
    const loose = run(pins.engine, combine('U', { operation: 'union', target: 'post', tools: ['pin', { copiesOf: 'pins' }], keepTools: false }));
    expect(loose.evaluation.features.U).toMatchObject({ status: 'warning', warnings: [{ code: 'notJoined', refs: ['pins/1'] }] });
  });

  it('brokenReference names the pattern: suppressed, in error, removed, a pattern of features now; and a copy an earlier combine used up', () => {
    // the cut `notch` before the pattern, so the pattern can be turned into a pattern of features
    const { engine } = compartments([...at(4, box('notch', 100, 0, 130, 5, 15, 25, 'cut', ['bin'])), combine('pockets', POCKETS)]);
    expect(status(engine.getState()).pockets).toBe('ok');
    const broken = (...commands: Command[]): unknown => {
      const state = done(engine.preview(batch(...commands)));
      expect(codeOf(state, 'pockets')).toBe('brokenReference');
      return refsOf(state, 'pockets');
    };
    expect(broken({ type: 'setSuppressed', id: 'cutters', suppressed: true })).toEqual(['cutters']);
    // the source of the pattern suppressed: the pattern is in error, and the cutter is missing as a tool
    expect(broken({ type: 'setSuppressed', id: 'cutter', suppressed: true })).toEqual(['cutter', 'cutters']);
    expect(broken({ type: 'removeFeature', id: 'cutters' })).toEqual(['cutters']);
    expect(broken({ type: 'updateFeature', id: 'cutters', patch: { source: { type: 'features', features: ['notch'] } } })).toEqual(['cutters']);
    // nothing was combined: the tools are still bodies
    expect(Object.keys(done(engine.preview({ type: 'setSuppressed', id: 'cutters', suppressed: true })).evaluation.bodies).sort()).toEqual(['bin', 'cutter']);
    // an earlier combine used the copy 1 up
    expect(broken(combine('first', { operation: 'difference', target: 'bin', tools: ['cutters/1'], keepTools: false }, 7))).toEqual(['cutters/1']);
    // two combines over one set: the first keeps its tools
    const kept = done(engine.preview(combine('first', { operation: 'union', target: 'cutter', tools: [{ copiesOf: 'cutters' }], keepTools: true }, 7)));
    expect(codeOf(kept, 'pockets')).toBeUndefined();
  });

  it('noEffect counts bodies: one entry of three copies, one outside the target, says "only the tools in refs"', () => {
    const { state } = compartments([combine('K', { operation: 'difference', target: 'bin', tools: [{ copiesOf: 'cutters' }], keepTools: true })], 60);
    expect(state.evaluation.features.K).toMatchObject({ status: 'warning', warnings: [{ code: 'noEffect', refs: ['cutters/2'] }] });
    expect(state.evaluation.features.K.warnings[0].message).toMatch(/only the tools in refs; the others changed the target/);
    expect(volumeOf(state, 'bin')).toBeCloseTo(60 * 30 * 20 - 6000, 3);
  });

  it('an intersection with copies that overlap has a result; with copies apart it is emptyResult', () => {
    const { engine } = compartments([row('near', 'cutter', 3, 5)]);
    const common = done(engine.preview(combine('K', { operation: 'intersection', target: 'bin', tools: [{ copiesOf: 'near' }], keepTools: false })));
    expect(common.evaluation.features.K.status).toBe('ok');
    // the bin within the copies 10..30 and 15..35 along X
    expect(volumeOf(common, 'bin')).toBeCloseTo(15 * 20 * 15, 3);
    const apart = done(engine.preview(combine('K', { operation: 'intersection', target: 'bin', tools: [{ copiesOf: 'cutters' }], keepTools: false })));
    expect(codeOf(apart, 'K')).toBe('emptyResult');
  });

  it('pinned: the source of the pattern changed to another body while the old one is listed beside the entry', () => {
    const { engine } = compartments([combine('pockets', POCKETS)]);
    // a shallower cutter before the pattern, which becomes its source; the old cutter stays a listed tool
    const state = run(engine, batch(...at(4, box('cutter2', 5, 5, 25, 25, 10, 25))), { type: 'updateFeature', id: 'cutters', patch: { source: { type: 'body', body: 'cutter2' } } });
    expect(state.evaluation.features.pockets.status).toBe('ok');
    expect(state.evaluation.features.cutters.bodies).toEqual(['cutters/1', 'cutters/2']);
    // the copies follow the new source; the old one is still subtracted; the new one stays in the model as a body, with no error
    expect(Object.keys(state.evaluation.bodies).sort()).toEqual(['bin', 'cutter2']);
    expect(volumeOf(state, 'bin')).toBeCloseTo(130 * 30 * 20 - 6000 - 2 * 20 * 20 * 10, 3);
  });

  it('a clearance: the pocket faces are tagged by the place of the entry; the names of a lower count are a subset', () => {
    const { engine } = compartments([combine('pockets', { ...POCKETS, clearance: 0.2 })]);
    const names = (count: number): string[] => {
      const state = run(engine, { type: 'setParameter', name: 'divx', expr: String(count) });
      expect(status(state).pockets).toBe('ok');
      return tagged(state, 'bin', 'pockets');
    };
    const two = names(2);
    const three = names(3);
    expect(two.length).toBeGreaterThan(0);
    expect(three.filter((key) => two.includes(key))).toEqual(two);
    expect(three.length).toBeGreaterThan(two.length);
    // the cutter is the entry 1; every copy shares the index 2 and keeps the tag of its pattern
    expect(three).toContain('cutter/side/cutterL0/@pockets:1');
    expect(three).toContain('cutter/side/cutterL0/@cutters:1/@pockets:2');
    expect(three).toContain('cutter/side/cutterL0/@cutters:2/@pockets:2');
    expect(three.filter((key) => key.endsWith('@pockets:3'))).toEqual([]);
  });

  it('a clearance and a face a later cut gave two copies: one name and one number in the pocket, planar and round', () => {
    const { state } = compartments([...cylinder('round', 60, 15, 8, 10, 30, 'cut', ['cutters/1', 'cutters/2']), ...box('slot', 30, 13, 90, 17, 15, 30, 'cut', ['cutters/1', 'cutters/2']), combine('pockets', { ...POCKETS, clearance: 0.2 })]);
    expect(status(state).pockets).toBe('ok');
    for (const face of [{ feature: 'round', role: 'side', curve: 'roundCircle' }, { feature: 'round', role: 'startCap' }, { feature: 'slot', role: 'side', curve: 'slotL0' }] as FaceName[]) {
      const moved: FaceName = { ...face, copy: [{ pattern: 'pockets', index: 2 }] };
      expect(timesNamed(state, moved)).toBe(1);
      expect(hasFace(state, 'bin', moved)).toBe(true);
    }
    // the round face lies in the pockets of both copies: on both sides of x = 60
    const wall = faceBox(state, 'bin', { feature: 'round', role: 'side', curve: 'roundCircle', copy: [{ pattern: 'pockets', index: 2 }] });
    expect(wall && [wall.min[0] < 56, wall.max[0] > 64]).toEqual([true, true]);
    expect(surfaceOf(state, { feature: 'round', role: 'side', curve: 'roundCircle', copy: [{ pattern: 'pockets', index: 2 }] })).toMatchObject({ kind: 'cylinder', radius: 7.8 });
  });

  it('copy 1 idle and copy 2 hitting, with such a shared face: the face is in the table once, with the numbers of copy 2', () => {
    // the block from x = 60: the cutter and the copy 1 miss it, the copy 2 cuts
    const idle = run(
      newEngine(),
      batch({ type: 'setParameter', name: 'divx', expr: '3' }, ...box('bin', 60, 0, 130, 30, 0, 20), ...box('cutter', 5, 5, 25, 25, 5, 25), row('cutters', 'cutter', 'divx', 30), ...cylinder('round', 60, 15, 8, 10, 30, 'cut', ['cutters/1', 'cutters/2'])),
      combine('pockets', { operation: 'difference', target: 'bin', tools: [{ copiesOf: 'cutters' }], keepTools: true, clearance: 0.2 }),
    );
    expect(idle.evaluation.features.pockets).toMatchObject({ status: 'warning', warnings: [{ code: 'noEffect', refs: ['cutters/1'] }] });
    const moved: FaceName = { feature: 'round', role: 'side', curve: 'roundCircle', copy: [{ pattern: 'pockets', index: 1 }] };
    expect(timesNamed(idle, moved)).toBe(1);
    expect(hasFace(idle, 'bin', moved)).toBe(true);
    expect(surfaceOf(idle, moved)).toMatchObject({ kind: 'cylinder', radius: 7.8 });
    // the idle copy 1 left nothing in the table: every face of the pocket is of the copy 2 or of the later cut
    const pocket = idle.evaluation.faceNames.filter((name) => name.copy?.at(-1)?.pattern === 'pockets');
    expect(pocket.length).toBeGreaterThan(0);
    expect(pocket.filter((name) => name.copy?.some((tag) => tag.pattern === 'cutters' && tag.index === 1))).toEqual([]);
  });

  it('a face two copies share with the material on opposite sides would move to two surfaces: invalidClearance with the cure; listed by IDs it is ok', () => {
    // copies 10 mm apart overlap; the copy 1 less the copy 2 has the side of the copy 2 as its own end, facing the other way
    const { engine } = compartments([row('close', 'cutter', 3, 10), combine('carve', { operation: 'difference', target: 'close/1', tools: ['close/2'], keepTools: true })]);
    const side: FaceName = { feature: 'cutter', role: 'side', curve: 'cutterL3', copy: [{ pattern: 'close', index: 2 }] };
    const state = done(engine.preview(combine('pockets', { operation: 'difference', target: 'bin', tools: [{ copiesOf: 'close' }], keepTools: false, clearance: 0.2 })));
    expect(state.evaluation.features.pockets.error).toMatchObject({ code: 'invalidClearance', refs: ['close/2', side] });
    expect(state.evaluation.features.pockets.error?.message).toMatch(/the face cutter\/side\/cutterL3\/@close:2 lies on the copies "close\/1" and "close\/2" of "close" with the material on opposite sides.*list these copies by their IDs in tools; each then has its own index/);
    expect(Object.keys(state.evaluation.bodies).sort()).toEqual(['bin', 'close/1', 'close/2', 'cutter', 'cutters/1', 'cutters/2']);
    // the same copies listed by their IDs: each has its own index, so two names for the two surfaces
    const listed = done(engine.preview(combine('pockets', { operation: 'difference', target: 'bin', tools: ['close/1', 'close/2'], keepTools: false, clearance: 0.2 })));
    expect(listed.evaluation.features.pockets.status).toBe('ok');
    // the two moved copies overlap: one pocket from x 14.8 to 45.2
    expect(volumeOf(listed, 'bin')).toBeCloseTo(130 * 30 * 20 - 30.4 * 20.4 * 15.2, 2);
  });

  // ---------------------------------------------------------------- the probes of the review of D83

  it('features on the pocket of copy 1 follow the count, with a clearance and without: ok, brokenReference at 1, ok again at 3', () => {
    for (const clearance of [undefined, 0.2]) {
      const tags = (copy: number) => [{ pattern: 'cutters', index: copy }, ...(clearance ? [{ pattern: 'pockets', index: 2 }] : [])];
      const floor: FaceName = { feature: 'cutter', role: 'startCap', copy: tags(1) };
      const wall: FaceName = { feature: 'cutter', role: 'side', curve: 'cutterL0', copy: tags(1) };
      const { engine } = compartments(
        [
          combine('pockets', { ...POCKETS, ...(clearance ? { clearance } : {}) }),
          ...sketchOn('onFloor', onFace('bin', floor)),
          // a drain hole from the floor of the pocket down by 2
          ...cylinder('drain', 45, 15, 3, 0, 1, 'cut', ['bin']).map((command) => (command.type === 'addFeature' && command.feature.id === 'drain' ? ({ ...command, feature: { ...command.feature, extent: { type: 'distance', start: 0, distance: -2, from: onFace('bin', floor) } } } as Command) : command)),
          chamfer('edgeBreak', 'bin', [edge(floor, wall)], 0.5),
        ],
        160,
      );
      const later = (state: EngineState) => [status(state).onFloor, status(state).drain, status(state).edgeBreak];
      for (const count of [3, 4, 2, 5, 1, 3]) {
        const state = run(engine, { type: 'setParameter', name: 'divx', expr: String(count) });
        expect(status(state).pockets, `count ${count}, clearance ${clearance}`).toBe('ok');
        expect(later(state), `count ${count}, clearance ${clearance}`).toEqual(count === 1 ? ['error:brokenReference', 'error:brokenReference', 'error:brokenReference'] : ['ok', 'ok', 'ok']);
      }
    }
  });

  it('a circular pattern with faces a hub cut and a slot gave two copies, and a clearance: ok, no face key twice, the volume of the copies listed by ID', () => {
    const ring = (tools: Parameters<typeof combine>[1]['tools']) =>
      done(
        newEngine().preview(
          batch(
            ...box('plate', -30, -30, 30, 30, 0, 22),
            ...box('tooth', 0, -3, 20, 3, 5, 25),
            { type: 'addFeature', feature: { id: 'ring', name: 'ring', suppressed: false, type: 'pattern', source: { type: 'body', body: 'tooth' }, transform: { type: 'circular', axis: { kind: 'base', axis: 'Z' }, count: 4, span: { type: 'full' } } } },
            ...cylinder('hub', 0, 0, 2, 0, 30, 'cut', ['ring/1', 'ring/2']),
            ...box('slot', -25, -25, 25, 25, 20, 30, 'cut', ['ring/1', 'ring/2']),
            combine('pockets', { operation: 'difference', target: 'plate', tools, keepTools: false, clearance: 0.2 }),
          ),
        ),
      );
    const set = ring(['tooth', { copiesOf: 'ring' }]);
    expect(status(set).pockets).toBe('ok');
    const keys = set.evaluation.faceNames.map((name) => faceKey(name));
    expect(new Set(keys).size).toBe(keys.length);
    expect(timesNamed(set, { feature: 'hub', role: 'side', curve: 'hubCircle', copy: [{ pattern: 'pockets', index: 2 }] })).toBe(1);
    expect(volumeOf(set, 'plate')).toBeCloseTo(volumeOf(ring(['tooth', 'ring/1', 'ring/2', 'ring/3']), 'plate'), 4);
  });

  it('a copy split before the combine: the half that kept the ID is in the set, the split half stays a body (as documented)', () => {
    const { state } = compartments([plane('x45', 'YZ', 45), split('half', { body: 'cutters/1', plane: { kind: 'plane', feature: 'x45' }, side: 'forward' }), combine('pockets', POCKETS)]);
    expect(status(state).pockets).toBe('ok');
    expect(Object.keys(state.evaluation.bodies).sort()).toEqual(['bin', 'half']);
    // the half of copy 1 beyond x = 45 is not subtracted
    expect(volumeOf(state, 'bin')).toBeCloseTo(130 * 30 * 20 - 3 * 6000 + 3000, 3);
  });

  it('an insertion with `{ copiesOf }` on the real kernel: two counts, and a host pattern with the same ID stays its own', () => {
    const shop = newEngine();
    run(shop, batch({ type: 'setParameter', name: 'n', expr: '3' }, ...box('bin', 0, 0, 130, 30, 0, 20), ...box('cutter', 5, 5, 25, 25, 5, 25), row('p', 'cutter', 'n', 30), combine('K', { operation: 'difference', target: 'bin', tools: ['cutter', { copiesOf: 'p' }], keepTools: false })));
    const kit = JSON.parse(shop.save());
    const insertion = (id: Id, n: number): Command => ({ type: 'addFeature', feature: { id, name: id, suppressed: false, type: 'insert', document: 'kit', placement: { frame: { kind: 'base', plane: 'XY' } }, parameters: { n } } as never });
    const state = run(newEngine(), batch(...box('peg', 0, 0, 5, 5, 30, 35), row('p', 'peg', 3, 10), { type: 'addDocument', id: 'kit', document: kit }, insertion('a', 2), insertion('b', 4)));
    expect(status(state)).toMatchObject({ p: 'ok', a: 'ok', b: 'ok' });
    expect(Object.keys(state.evaluation.bodies).sort()).toEqual(['a/bin', 'b/bin', 'p/1', 'p/2', 'peg']);
    expect(volumeOf(state, 'a/bin')).toBeCloseTo(130 * 30 * 20 - 2 * 6000, 3);
    expect(volumeOf(state, 'b/bin')).toBeCloseTo(130 * 30 * 20 - 4 * 6000, 3);
  });
});
