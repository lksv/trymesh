// Regressions from reviews of the MCP package.
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Command, type Engine, MAX_UNDO_STEPS, type SketchFeature, type SketchResult, emptySketch, storedMesh } from '@trymesh/engine';
import { apiLookup, commandTypes, engineTypes } from '../src/api';
import { startBridge } from '../src/bridge';
import { type BridgeStatus, connectBridge } from '../src/bridge-client';
import { writeExport, writeWhole } from '../src/export-writer';
import { getSelection } from '../src/get-selection';
import { type Host, callHostOperation } from '../src/host';
import { BACKGROUND, type PictureModel, type Pose, pictureModel, rasterPicture, serverView } from '../src/picture';
import { DOCUMENT_REPLACED, callTool, changesDocument, openEndAdvice, round } from '../src/tools';
import type { ImageRequest } from '../src/view-image';
import { connect, newEngine } from './kit';
import { pictureModelBefore } from './picture-model-before';

// The disk of the tests of the files of the server (the last block): a write or a read of a path
// can be held until the test lets it go, and a write into a folder can fail after its first bytes.
// Left alone, the disk is the real one.
const disk = vi.hoisted(() => ({
  held: undefined as ((path: string, what: 'write' | 'read') => Promise<void> | undefined) | undefined,
  full: undefined as string | undefined, // the folder whose writes fail after 12 bytes
}));
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>();
  return {
    ...real,
    writeFile: async (...args: Parameters<typeof real.writeFile>) => {
      const path = String(args[0]);
      await disk.held?.(path, 'write');
      if (disk.full !== undefined && path.startsWith(disk.full)) {
        await real.writeFile(path, String(args[1]).slice(0, 12));
        throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' });
      }
      return real.writeFile(...args);
    },
    readFile: async (...args: Parameters<typeof real.readFile>) => {
      await disk.held?.(String(args[0]), 'read');
      return real.readFile(...args);
    },
  };
});

describe('regressions from reviews', () => {
  // D64, the review of 6a part 5: the description for the AI keeps everything after the ports, so
  // the result of a sketch with its curves that are not own is in it (a note had said it was not).
  it('describe_api shows ResultCurve and the curves of a sketch result', () => {
    const types = engineTypes();
    expect(types).toContain('export interface ResultCurve');
    expect(types).toContain('curves: Record<Id, ResultCurve>;');
  });
});

// The review of the implementation of 6c (D68).
describe('get_sketch of a mirror or pattern: the review of 6c', () => {
  const ok = (engine: Engine, name: string, args: Record<string, unknown> = {}): any => {
    const outcome = callTool(engine, name, args);
    if (!outcome.ok) throw new Error(outcome.error);
    return outcome.result;
  };
  const run = (engine: Engine, ...commands: Command[]) => ok(engine, 'execute', { command: { type: 'batch', commands } });
  const point = (id: string, x: number, y: number): Command => ({ type: 'addPoint', sketch: 's', id, x, y });
  const line = (id: string, a: string, b: string): Command => ({ type: 'addCurve', sketch: 's', id, curve: { type: 'line', a, b } });
  const sketch: Command = { type: 'addFeature', feature: emptySketch('s', 's', { kind: 'base', plane: 'XY' }) };

  // M5: a row of open marks got the advice of a mirror (a constraint on the axis)
  it('the advice of open ends follows the transform: a row may be open on purpose, a ring takes a count or an angle', () => {
    const engine = newEngine();
    run(engine, sketch, point('p1', 0, 0), point('p2', 0, 5), line('mk', 'p1', 'p2'));
    run(engine, { type: 'addExternal', sketch: 's', id: 'r', ref: { type: 'pattern', sources: ['mk'], transform: { type: 'linear', direction: 'origin/x', count: 3, span: { type: 'spacing', spacing: 6 } } } });
    const row = ok(engine, 'get_sketch', { sketch: 's' }).advice.find((text: string) => text.includes('open (`openEnds`'));
    expect(row).toMatch(/^4 ends of copies of `r` are open/);
    expect(row).toContain('or leave them open if that is meant');
    expect(row).not.toContain('axis');
    run(engine, { type: 'updateExternal', sketch: 's', id: 'r', ref: { type: 'pattern', sources: ['mk'], transform: { type: 'circular', center: 'origin', count: 3, span: { type: 'full' } } } });
    const ring = ok(engine, 'get_sketch', { sketch: 's' }).advice.find((text: string) => text.includes('open (`openEnds`'));
    expect(ring).toContain('choose a count or an angle that brings the copies together');
  });

  // round 2, nit 4: the open ends of a projection that forms regions were called ends of copies
  it('the advice of open ends calls the ends of a projection its own, and names copies as copies', () => {
    const feature = { ...emptySketch('s', 's', { kind: 'base', plane: 'XY' }), external: { e1: { type: 'edge', body: 'b', edge: { a: { feature: 'x', role: 'endCap' }, b: { feature: 'x', role: 'side', curve: 'k' } }, kind: 'line' }, m: { type: 'pattern', sources: ['l'], transform: { type: 'mirror', axis: 'origin/y' } } } } as SketchFeature;
    const result = (ends: string[]) => ({ openEnds: { count: ends.length, ends: ends.map((end) => ({ end, reason: 'apart', near: [], distance: 1 })) } }) as unknown as SketchResult;
    const projected = openEndAdvice(feature, result(['e1/a']));
    expect(projected).toMatch(/^1 end of `e1` is open/);
    expect(projected).toContain('Projected curves close with what lies at their ends within 1e-6 mm: end an own curve at it, or project the edge that continues it.');
    expect(projected).not.toContain('copies');
    expect(openEndAdvice(feature, result(['m/1/a', 'e1/b']))).toMatch(/^2 ends of copies of `m` and of `e1` are open/);
  });

  // nit: a grid whose first count is 1 had no shift of its first direction (copy 1 is not made)
  it('the step of a grid whose first count is 1 is read from the transform', () => {
    const engine = newEngine();
    run(engine, sketch, point('p1', 0, 0), point('p2', 0, 5), line('mk', 'p1', 'p2'));
    run(engine, { type: 'addExternal', sketch: 's', id: 'g', ref: { type: 'pattern', sources: ['mk'], transform: { type: 'linear', direction: 'origin/x', count: 1, span: { type: 'spacing', spacing: 6 }, second: { direction: 'origin/y', count: 3, span: { type: 'spacing', spacing: 10 } } } } });
    expect(ok(engine, 'get_sketch', { sketch: 's' }).external[0].step).toEqual({ shift: [6, 0], second: [0, 10] });
  });
});

// The review of the implementation of 6f (D72): the tool import_outline and the row of get_sketch.
describe('import_outline and get_sketch of an outline: the review of 6f', () => {
  const SKETCH = { type: 'addFeature', feature: { ...emptySketch('s', 's', { kind: 'base', plane: 'XY' }) } } as Command;
  const dxf = (...entities: (string | number)[][]): string => ['0', 'SECTION', '2', 'ENTITIES', ...entities.flat().map(String), '0', 'ENDSEC', '0', 'EOF'].join('\n');
  const line = (a: number[], b: number[]) => ['0', 'LINE', '8', '0', '10', a[0], '20', a[1], '11', b[0], '21', b[1]];
  const arc = (c: number[], r: number, from: number, to: number) => ['0', 'ARC', '8', '0', '10', c[0], '20', c[1], '40', r, '50', from, '51', to];
  const circle = (c: number[], r: number) => ['0', 'CIRCLE', '8', '0', '10', c[0], '20', c[1], '40', r];
  const file = (name: string, text: string) => ({ name, base64: Buffer.from(text).toString('base64') });
  const engineWithSketch = (): Engine => {
    const engine = newEngine();
    expect(callTool(engine, 'execute', { command: SKETCH }).ok).toBe(true);
    return engine;
  };
  const ok = (engine: Engine, name: string, args: Record<string, unknown>): any => {
    const outcome = callTool(engine, name, args);
    if (!outcome.ok) throw new Error(outcome.error);
    return outcome.result;
  };
  const row = (engine: Engine, id: string) => ok(engine, 'get_sketch', { sketch: 's' }).external.find((entry: { id: string }) => entry.id === id);

  // S1: the box was grown from the points of the entry, so the bulge of an arc and the curve of a
  // spline were not in it
  it('S1: the box of the row is the curves at their places: an arc that bulges, two half arcs, a spline', () => {
    const engine = engineWithSketch();
    const r = Math.hypot(50, 50);
    ok(engine, '_outline', { file: file('dome.dxf', dxf(line([0, 0], [100, 0]), line([100, 0], [100, 50]), arc([50, 0], r, 45, 135), line([0, 50], [0, 0]))), sketch: 's', id: 'd' });
    expect(row(engine, 'd').box).toEqual([0, 0, 100, Math.round(r * 1e6) / 1e6]);
    ok(engine, '_outline', { file: file('ring.dxf', dxf(arc([0, 0], 5, 0, 180), arc([0, 0], 5, 180, 360))), sketch: 's', id: 'h', x: 200 });
    expect(row(engine, 'h').box).toEqual([195, -5, 205, 5]);
    ok(engine, '_outline', { file: file('c.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="20mm" height="20mm" viewBox="0 0 20 20"><path d="M0 0 C0 20 10 20 10 0 Z"/></svg>'), sketch: 's', id: 'c', y: -100 });
    expect(row(engine, 'c').box).toEqual([0, -115, 10, -100]);
  });

  // M1: the advice of a revision came with every refusal, a placement under a taken ID among them
  it('M1: a refused placement has no advice of a revision; a refused replacement names the constraints to remove (hold)', () => {
    const engine = engineWithSketch();
    const board = file('b.dxf', dxf(line([0, 0], [10, 0]), line([10, 0], [10, 10]), line([10, 10], [0, 10]), line([0, 10], [0, 0]), circle([5, 5], 1)));
    for (const args of [{ id: 's' }, { x: 'nope + 1' }, { id: 'a/b' }]) {
      const answer = ok(engine, '_outline', { file: board, sketch: 's', ...args });
      expect(answer.refused).toBeTruthy();
      expect(answer.next).not.toMatch(/remove/);
    }
    ok(engine, '_outline', { file: board, sketch: 's', id: 'b' });
    ok(engine, 'execute', { command: { type: 'batch', commands: [{ type: 'addPoint', sketch: 's', id: 'p', x: 1, y: 1 }, { type: 'addConstraint', sketch: 's', id: 'k', constraint: { type: 'coincident', a: 'p', b: 'b/c1/center' } }] } });
    const holeless = file('b.dxf', dxf(line([0, 0], [10, 0]), line([10, 0], [10, 10]), line([10, 10], [0, 10]), line([0, 10], [0, 0])));
    const refused = ok(engine, '_outline', { file: holeless, sketch: 's', id: 'b', replace: true });
    expect(refused.refused).toMatch(/b\/c1/);
    expect(refused.hold).toEqual([{ constraint: 'k', entities: ['b/c1/center'] }]);
    expect(refused.next).toContain('remove: ["k"]');
    expect(ok(engine, '_outline', { file: holeless, sketch: 's', id: 'b', replace: true, remove: ['k'] }).refused).toBeUndefined();
  });

  // M2: the advice after a placement named `<id>/l1`, which an outline of circles does not have
  it('M2: the advice after a placement names the first curve the file gave', () => {
    const engine = engineWithSketch();
    const placed = ok(engine, '_outline', { file: file('holes.dxf', dxf(circle([0, 0], 1), circle([5, 0], 1))), sketch: 's', id: 'h' });
    expect(placed.next).toContain('curve: "h/c1"');
    expect(placed.next).not.toContain('h/l1');
  });

  // the second round, nit 7: the example of the points of each kind was the last curve of the kind
  it('the advice after a placement gives the first curve of each kind as the example of its points', () => {
    const engine = engineWithSketch();
    const placed = ok(engine, '_outline', { file: file('two.dxf', dxf(line([0, 0], [10, 0]), line([10, 0], [10, 10]), circle([20, 0], 1), circle([30, 0], 1))), sketch: 's', id: 't' });
    expect(placed.next).toContain('`t/l1/a`, `t/c1/center`');
    expect(placed.next).not.toMatch(/t\/l2\/a|t\/c2\/center/);
  });

  // M5: the `more` of the row starts where the query's next page does
  it('M5: the row of a large outline points entryCurves at the next page', () => {
    const engine = engineWithSketch();
    const circles = Array.from({ length: 60 }, (_, i) => circle([3 * i, 0], 1));
    ok(engine, '_outline', { file: file('many.dxf', dxf(...circles)), sketch: 's', id: 'm' });
    const shown = row(engine, 'm');
    expect(shown.listed).toBe(50);
    expect(shown.more).toContain('from: 50');
  });
});

// The review of the implementation of D73 (MCP and API ergonomics).
describe('the review of D73', () => {
  const ok = (engine: Engine, name: string, args: Record<string, unknown> = {}): any => {
    const outcome = callTool(engine, name, args);
    if (!outcome.ok) throw new Error(outcome.error);
    return outcome.result;
  };

  // finding B2: the facts were of the features whose object the command replaced, so a change that
  // reached a feature only through the recompute said nothing, and a rename repeated the facts
  it('the facts in the answer are of the features whose result changed, whatever the command touched', () => {
    const engine = newEngine();
    const built = ok(engine, 'execute', {
      command: {
        type: 'batch',
        commands: [
          { type: 'setParameter', name: 'x', expr: '20' },
          { type: 'setParameter', name: 'ang', expr: 'deg(90)' },
          { type: 'addFeature', feature: { id: 's', type: 'sketch', plane: { kind: 'base', plane: 'XY' } } },
          { type: 'addPoint', sketch: 's', id: 'c', x: 20, y: 0 },
          { type: 'addPoint', sketch: 's', id: 'q2', x: 0, y: 10 },
          { type: 'addCurve', sketch: 's', id: 'ax', curve: { type: 'line', a: 'origin', b: 'q2' } },
          { type: 'addConstraint', sketch: 's', id: 'v', constraint: { type: 'vertical', line: 'ax' } },
          { type: 'addCurve', sketch: 's', id: 'k', curve: { type: 'circle', center: 'c' }, radius: 5 },
          { type: 'addConstraint', sketch: 's', id: 'dx', constraint: { type: 'horizontalDistance', a: 'origin', b: 'c', value: 'x', driving: true } },
          { type: 'addFeature', feature: { id: 'rv', type: 'revolve', profile: { type: 'regions', sketch: 's', regions: [{ outerLoop: ['k'] }] }, axis: { kind: 'sketchLine', sketch: 's', line: 'ax' }, extent: { type: 'angle', start: 0, angle: 'ang' }, operation: 'new' } },
        ],
      },
    });
    expect(Object.keys(built.facts)).toEqual(['rv']);
    // a parameter of the sketch: the command replaces the sketch, not the revolve, and the recompute
    // moves the circle away from the axis, so the revolve takes more steps (by the old identity of
    // the feature objects the answer had no facts)
    const moved = ok(engine, 'execute', { command: { type: 'setParameter', name: 'x', expr: '30' } });
    expect(Object.keys(moved.facts ?? {})).toEqual(['rv']);
    expect(moved.facts.rv.steps).toBeGreaterThan(built.facts.rv.steps);
    // a rename changes no fact, a parameter nothing uses changes none either
    expect(ok(engine, 'execute', { command: { type: 'renameFeature', id: 'rv', name: 'Ring' } })).not.toHaveProperty('facts');
    expect(ok(engine, 'execute', { command: { type: 'setParameter', name: 'unused', expr: '1' } })).not.toHaveProperty('facts');
    // a change of the status says the facts again (suppressed: no result facts; back: the facts)
    expect(ok(engine, 'execute', { command: { type: 'setSuppressed', id: 'rv', suppressed: true } })).not.toHaveProperty('facts');
    expect(Object.keys(ok(engine, 'execute', { command: { type: 'setSuppressed', id: 'rv', suppressed: false } }).facts)).toEqual(['rv']);
  });

  // finding B3: the comment of another command came with a command below it in its group
  it('describe_api { command }: the comment that leads a command is its own, its group header, or one that names it', () => {
    const text = (command: string): string => {
      const found = apiLookup({ command });
      if (!found.ok) throw new Error(found.error);
      return found.text;
    };
    expect(text('addConstraint')).not.toContain('One point of an own curve is replaced');
    expect(text('removeConstraint')).not.toContain('setCurvePoint');
    expect(text('dragPoint')).not.toContain('Switching to a reference dimension');
    expect(text('setCurvePoint')).toContain('One point of an own curve is replaced');
    expect(text('removeLink')).toContain('removeLink is refused while a joint names the link');
    expect(text('setCheck')).toContain('Only a syntax error');
    expect(text('updateExternal')).toContain('An\n  // update (updateExternal) replaces the whole entry');
    expect(text('addPoint')).toContain('// sketch');
  });

  // finding B4: the types a lookup lists came from its comments as well
  it('describe_api: the types a lookup names are those of its code and of backticks in its comments, not of the rest of its comments', () => {
    const named = (args: { command?: string; type?: string }): string => {
      const found = apiLookup(args);
      if (!found.ok) throw new Error(found.error);
      return /Types it names[^:]*: (.*)$/m.exec(found.text)?.[1] ?? '';
    };
    expect(named({ type: 'Input' }).split(', ')).not.toContain('Command');
    // second round, finding 4: a type a comment names in backticks is named on purpose
    expect(named({ command: 'removeLink' }).split(', ')).toContain('Mechanism');
    expect(named({ command: 'removeJoint' }).split(', ')).toContain('Mechanism');
    expect(named({ command: 'addExternal' }).split(', ')).toContain('SketchOutline');
    expect(named({ command: 'addConstraint' }).split(', ')).toEqual(expect.arrayContaining(['Constraint', 'FixedInput']));
  });

  // finding B8: a feature asked for twice was named twice in the error; one thing discarded was "them"
  it('get_model names a missing feature once; new_document says "it" of one thing', () => {
    const engine = newEngine();
    expect(callTool(engine, 'get_model', { features: ['x', 'x'] })).toEqual({ ok: false, error: 'argument "features": the state has no feature "x"; it has none' });
    ok(engine, 'execute', { command: { type: 'setParameter', name: 'w', expr: '1' } });
    expect(ok(engine, 'new_document', { discard: true }).note).toBe('Discarded 1 parameter; undo brings it back.');
  });
});

// The external reviews read on 2026-11-30 (codex 01, 04, 15, 16, 17 and 33): the file of a
// document, saves and imports that ran through each other, and a save that failed on the way.
describe('the reviews of 2026-11-30: the files of the server', () => {
  let dir: string;
  beforeAll(async () => {
    // the real path: a file is written beside the file its path leads to
    dir = await realpath(await mkdtemp(join(tmpdir(), 'trymesh-review-files-')));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  const folder = (name: string) => mkdtemp(join(dir, `${name}-`));
  const parameter = (name: string, expr: string) => ({ command: { type: 'setParameter', name, expr } });
  const names = (json: string): string[] => (JSON.parse(json).parameters as { name: string; expr: string }[]).map((p) => `${p.name}=${p.expr}`);
  const inFile = async (file: string) => names(await readFile(file, 'utf8'));
  afterEach(() => {
    disk.held = undefined;
    disk.full = undefined;
  });
  // Holds the first write or read of `path` until `release` is called; `reached` settles when the
  // tool has come to it. A file is written beside its target first, so a write of any file of
  // the folder of `path` is held.
  const hold = (path: string, what: 'write' | 'read'): { release: () => void; reached: Promise<void> } => {
    let release = (): void => undefined;
    let arrived = (): void => undefined;
    const gate = new Promise<void>((done) => (release = done));
    const reached = new Promise<void>((done) => (arrived = done));
    disk.held = (at, how) => {
      if (how !== what || (at !== path && !(what === 'write' && at.startsWith(`${join(path, '..')}/.trymesh-`)))) return undefined;
      disk.held = undefined;
      arrived();
      return gate;
    };
    return { release, reached };
  };
  // The calls sent so far have reached the server and wait for their turn: the list of tools is
  // answered outside the turn, after the handler of every request sent before it was started.
  const sent = (s: { client: { listTools(): Promise<unknown> } }) => s.client.listTools();

  // codex 17: one record of the last emptying; after two new documents an undo brought the first
  // document back under the file of the second, and a save without a path wrote it there
  it('the file follows the document through undo and redo over any number of new documents', async () => {
    const at = await folder('history');
    const [A, B] = [join(at, 'A.json'), join(at, 'B.json')];
    const s = await connect();
    const file = async () => (await s.call('session_status')).file;
    await s.call('execute', parameter('a', '1'));
    await s.call('save_document', { path: A });
    await s.call('new_document', { discard: true });
    expect(await file()).toBe(null);
    await s.call('execute', parameter('b', '2'));
    await s.call('save_document', { path: B });
    await s.call('new_document', { discard: true });
    expect(await file()).toBe(null);
    // back: the second document with its file, the same document before its parameter, then the first
    await s.call('undo');
    expect([names(s.engine.save()), await file()]).toEqual([['b=2'], B]);
    await s.call('undo');
    expect([names(s.engine.save()), await file()]).toEqual([[], B]);
    await s.call('undo');
    expect([names(s.engine.save()), await file()]).toEqual([['a=1'], A]);
    expect(await s.call('save_document')).toMatchObject({ file: A });
    expect([await inFile(A), await inFile(B)]).toEqual([['a=1'], ['b=2']]);
    // forward again: each document under its own file, the emptied ones under none
    await s.call('redo');
    await s.call('redo');
    expect([names(s.engine.save()), await file()]).toEqual([['b=2'], B]);
    await s.call('redo');
    expect([names(s.engine.save()), await file()]).toEqual([[], null]);
    expect(await s.call('save_document')).toEqual({ error: 'the document has no file; give "path"' });
    await s.close();
  });

  // codex 04: the file of an emptied document was forgotten after every tool while it stayed empty
  it('an emptied document keeps the file it is saved to, and an undo still brings the file of the one before', async () => {
    const at = await folder('emptied');
    const [A, B] = [join(at, 'A.json'), join(at, 'B.json')];
    const s = await connect();
    await s.call('execute', parameter('a', '1'));
    await s.call('save_document', { path: A });
    await s.call('new_document', { discard: true });
    expect(await s.call('save_document', { path: B })).toMatchObject({ file: B });
    expect((await s.call('session_status')).file).toBe(B);
    expect(await s.call('save_document')).toMatchObject({ file: B });
    expect(await inFile(B)).toEqual([]);
    await s.call('undo');
    expect((await s.call('session_status')).file).toBe(A);
    await s.call('redo');
    expect((await s.call('session_status')).file).toBe(B);
    await s.close();
  });

  // the review of D93, finding 1: the file was forgotten only when new_document discarded content,
  // so after a reset of the settings alone a save without a path wrote the empty document with the
  // default tolerance over the file of the fine one; in the server's own engine and in the app
  it('a new_document that resets only the settings forgets the file, in the server and in the app', async () => {
    const at = await folder('settings');
    const T = join(at, 'template.json');
    const fine = { command: { type: 'setSettings', chordTolerance: 0.001 } };
    const tolerance = async (file: string) => JSON.parse(await readFile(file, 'utf8')).settings.chordTolerance;
    const bridge = await startBridge(0);
    const s = await connect({ bridge });
    const file = async () => (await s.call('session_status')).file;
    try {
      // the server's own engine
      await s.call('execute', fine);
      await s.call('save_document', { path: T });
      expect(await s.call('open_document', { path: T })).toMatchObject({ file: T, model: { settings: { chordTolerance: 0.001 } } });
      expect(await file()).toBe(T);
      expect(await s.call('new_document')).toMatchObject({ ok: true, discarded: {}, reset: ['chordTolerance'] });
      expect(await file()).toBe(null);
      expect(await s.call('save_document')).toEqual({ error: 'the document has no file; give "path"' });
      expect(await tolerance(T)).toBe(0.001);
      // the undo brings the document of the file back with its file
      await s.call('undo');
      expect(await file()).toBe(T);
      // a call that changes nothing keeps the file
      await s.call('redo');
      await s.call('save_document', { path: T });
      expect(await s.call('new_document')).toEqual({ ok: true, discarded: {}, note: 'The document is empty already; nothing changed.' });
      expect(await file()).toBe(T);
      expect(await tolerance(T)).toBe(0.01);
      // the app's document
      const app = newEngine();
      let status: BridgeStatus = 'off';
      const connection = connectBridge(app, { url: `http://127.0.0.1:${bridge.port}`, retryMs: 20, onStatus: (next) => (status = next) });
      try {
        await vi.waitFor(() => expect(status === 'connected' && bridge.connected()).toBe(true));
        await s.call('execute', fine);
        expect(await s.call('save_document', { path: T })).toMatchObject({ file: T });
        expect(await file()).toBe(T);
        expect(await s.call('new_document')).toMatchObject({ ok: true, discarded: {}, reset: ['chordTolerance'] });
        expect(app.getState().document.settings.chordTolerance).toBe(0.01);
        expect(await file()).toBe(null);
        expect(await s.call('save_document')).toEqual({ error: 'the document has no file; give "path"' });
        expect(await tolerance(T)).toBe(0.001);
      } finally {
        connection.stop();
        await vi.waitFor(() => expect(bridge.connected()).toBe(false));
      }
    } finally {
      await s.close();
      await bridge.close();
    }
  });

  // B11: the undo stack holds MAX_UNDO_STEPS steps. A document that falls out of it is no longer
  // held by the engine, so its slot goes with it; the documents still in the history keep theirs.
  it('past the limit of undo: the oldest documents and their files are gone, the rest keep their file', async () => {
    const at = await folder('limit');
    const [A, B] = [join(at, 'A.json'), join(at, 'B.json')];
    const s = await connect();
    const file = async () => (await s.call('session_status')).file;
    await s.call('execute', parameter('a', '1'));
    await s.call('save_document', { path: A });
    await s.call('new_document', { discard: true });
    await s.call('save_document', { path: B });
    const extra = 5;
    for (let i = 1; i <= MAX_UNDO_STEPS + extra; i++) await s.call('execute', parameter('b', String(i)));
    let undos = 0;
    while (s.engine.getState().canUndo) {
      await s.call('undo');
      undos += 1;
    }
    expect(undos).toBe(MAX_UNDO_STEPS);
    // the document of A and the emptied one are out of reach; this one is B's
    expect([names(s.engine.save()), await file()]).toEqual([[`b=${extra}`], B]);
    expect(await s.call('undo')).toEqual({ error: 'there is nothing to undo' });
    expect(await s.call('save_document')).toMatchObject({ file: B });
    expect([await inFile(A), await inFile(B)]).toEqual([['a=1'], [`b=${extra}`]]);
    await s.call('redo');
    expect([names(s.engine.save()), await file()]).toEqual([[`b=${extra + 1}`], B]);
    await s.close();
  });

  // codex 01 and 33: the tools ran through each other where one of them waited for the disk
  it('tools sent at once run in turn: a save that waits for the disk is done before the next tool starts', async () => {
    const at = await folder('turn');
    const [A, B] = [join(at, 'A.json'), join(at, 'B.json')];
    const other = newEngine();
    other.execute({ type: 'setParameter', name: 'b', expr: '2' });
    await writeFile(B, other.save());
    const s = await connect();
    await s.call('execute', parameter('a', '1'));
    // a save of A held on the disk, then the opening of B sent before it is done
    let held = hold(A, 'write');
    const saving = s.call('save_document', { path: A });
    await held.reached;
    const opening = s.call('open_document', { path: B });
    await sent(s);
    expect(names(s.engine.save())).toEqual(['a=1']); // the opening waits for the save
    held.release();
    expect(await saving).toMatchObject({ file: A });
    expect(await opening).toMatchObject({ file: B });
    expect((await s.call('session_status')).file).toBe(B);
    await s.call('save_document');
    expect([await inFile(A), await inFile(B)]).toEqual([['a=1'], ['b=2']]);
    // two saves of one file: the later one lands last
    await s.call('execute', parameter('version', '1'));
    held = hold(B, 'write');
    const first = s.call('save_document');
    await held.reached;
    const changing = s.call('execute', parameter('version', '2'));
    const second = s.call('save_document');
    await sent(s);
    held.release();
    await Promise.all([first, changing, second]);
    expect(await inFile(B)).toEqual(['b=2', 'version=2']);
    await s.close();
  });

  // codex 16: an outline read for the sketch of one document was placed in the sketch of that ID of the next
  it('an import that waits for its file is placed in the document it was sent for', async () => {
    const at = await folder('import');
    const [svg, B] = [join(at, 'board.svg'), join(at, 'B.json')];
    await writeFile(svg, '<svg xmlns="http://www.w3.org/2000/svg" width="10mm" height="10mm" viewBox="0 0 10 10"><rect width="10" height="5"/></svg>');
    const sketch = emptySketch('s', 's', { kind: 'base', plane: 'XY' });
    const other = newEngine();
    other.execute({ type: 'addFeature', feature: sketch });
    await writeFile(B, other.save());
    const s = await connect();
    await s.call('execute', { command: { type: 'addFeature', feature: sketch } });
    const held = hold(svg, 'read');
    const importing = s.call('import_outline', { path: svg, sketch: 's' });
    await held.reached;
    const opening = s.call('open_document', { path: B });
    await sent(s);
    held.release();
    expect(await importing).toMatchObject({ entry: { id: 'board', sketch: 's' } });
    await opening;
    // the document opened afterwards is as its file has it
    expect(Object.keys((s.engine.getState().document.features[0] as SketchFeature).external)).toEqual([]);
    await s.close();
  });

  // codex 16 with the app: the user presses New or Open in the app while the file is read
  it('an import is refused when the document of the app was replaced while its file was read', async () => {
    const at = await folder('app');
    const svg = join(at, 'board.svg');
    await writeFile(svg, '<svg xmlns="http://www.w3.org/2000/svg" width="10mm" height="10mm" viewBox="0 0 10 10"><rect width="10" height="5"/></svg>');
    const stl = join(at, 'part.stl');
    const facet = (...v: number[][]) => `facet normal 0 0 0\nouter loop\n${v.map((p) => `vertex ${p.join(' ')}`).join('\n')}\nendloop\nendfacet\n`;
    const [o, x, y, z] = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]];
    await writeFile(stl, `solid part\n${facet(o, y, x)}${facet(o, x, z)}${facet(o, z, y)}${facet(x, y, z)}endsolid part\n`);
    const bridge = await startBridge(0);
    const s = await connect({ bridge });
    const app = newEngine();
    let status: BridgeStatus = 'off';
    const connection = connectBridge(app, { url: `http://127.0.0.1:${bridge.port}`, retryMs: 20, onStatus: (next) => (status = next) });
    try {
      await vi.waitFor(() => expect(status === 'connected' && bridge.connected()).toBe(true));
      const sketch = emptySketch('s', 's', { kind: 'base', plane: 'XY' });
      await s.call('execute', { command: { type: 'addFeature', feature: sketch } });
      for (const [tool, path, args] of [
        ['import_outline', svg, { sketch: 's' }],
        ['import_mesh', stl, {}],
        ['insert_document', join(at, 'B.json'), {}],
      ] as const) {
        if (tool === 'insert_document') await writeFile(path, newEngine().save());
        const held = hold(path, 'read');
        const importing = s.call(tool, { path, ...args });
        await held.reached; // the tool has asked the app for the number of its document
        // the user opens another document with a sketch of the same ID
        expect(app.load(JSON.stringify({ ...app.getState().document })).ok).toBe(true);
        connection.documentReplaced();
        held.release();
        expect(await importing, tool).toEqual({ error: DOCUMENT_REPLACED });
        const document = app.getState().document;
        expect([Object.keys((document.features[0] as SketchFeature).external), Object.keys(document.meshes), Object.keys(document.documents)], tool).toEqual([[], [], []]);
      }
      // with the document left alone the same calls are placed
      expect(await s.call('import_outline', { path: svg, sketch: 's' })).toMatchObject({ entry: { id: 'board', sketch: 's' } });
      expect(await s.call('import_mesh', { path: stl })).toMatchObject({ mesh: 'part' });
      // a look at a file changes nothing and is answered whatever the app does meanwhile
      const held = hold(svg, 'read');
      const looking = s.call('import_outline', { path: svg });
      await held.reached;
      connection.documentReplaced();
      held.release();
      expect(await looking).toMatchObject({ report: { curves: 4 } });
      // the app gone while the file is read: said as that
      const gone = hold(svg, 'read');
      const late = s.call('import_outline', { path: svg, sketch: 's', id: 'again' });
      await gone.reached;
      connection.stop();
      await vi.waitFor(() => expect(bridge.connected()).toBe(false));
      gone.release();
      expect(await late).toEqual({ error: 'the app disconnected during the tool' });
    } finally {
      connection.stop();
      await s.close();
      await bridge.close();
    }
  });

  // codex 15: the file was written in place, so a write that failed on the way left its start
  it('a save that fails on the way leaves the file as it was, and nothing beside it', async () => {
    const at = await folder('whole');
    const A = join(at, 'A.json');
    const s = await connect();
    await s.call('execute', parameter('a', '1'));
    await s.call('save_document', { path: A });
    const before = await readFile(A, 'utf8');
    await s.call('execute', parameter('b', '2'));
    disk.full = at;
    expect(await s.call('save_document')).toEqual({ error: 'the tool save_document failed: ENOSPC: no space left on device, write' });
    // an export of one file is written the same way
    const wording = { tooLong: () => '', sameName: () => '' };
    await expect(writeExport(A, 'file', [{ name: '', subject: 'A', base64: Buffer.from('a file of an export').toString('base64'), about: {} }], false, wording)).rejects.toThrow('the export failed: ENOSPC');
    disk.full = undefined;
    expect(await readFile(A, 'utf8')).toBe(before);
    expect(await readdir(at)).toEqual(['A.json']);
    // a file reached through a link is written through the link, which stays a link
    const link = join(at, 'link.json');
    await symlink(A, link);
    expect(await s.call('save_document', { path: link })).toMatchObject({ file: link });
    expect(await inFile(A)).toEqual(['a=1', 'b=2']);
    expect((await readdir(at)).sort()).toEqual(['A.json', 'link.json']);
    expect(await inFile(link)).toEqual(['a=1', 'b=2']);
    await s.close();
  });

  // the review of the fix: what a write in place did and the first writer beside the target did not
  it('the writer keeps the permission bits, makes the file a link leads to, and writes in place where no file can be made beside', async () => {
    const at = await folder('writer');
    // the bits of the file replaced, whatever the mask of the process
    const open = join(at, 'open.json');
    await writeFile(open, 'old');
    await chmod(open, 0o666);
    await writeWhole(open, 'new');
    expect([(await stat(open)).mode & 0o777, await readFile(open, 'utf8')]).toEqual([0o666, 'new']);
    // a link to a file that is not there yet: the file is made, the link stays
    const [link, missing] = [join(at, 'link.json'), join(at, 'missing.json')];
    await symlink('missing.json', link);
    await writeWhole(link, 'through');
    expect([(await lstat(link)).isSymbolicLink(), await readFile(missing, 'utf8')]).toEqual([true, 'through']);
    // a folder that takes no new file: its file is written in place
    const closed = join(at, 'closed');
    await mkdir(closed);
    const inside = join(closed, 'file.json');
    await writeFile(inside, 'old');
    await chmod(closed, 0o555);
    try {
      await writeWhole(inside, 'in place');
      expect(await readFile(inside, 'utf8')).toBe('in place');
    } finally {
      await chmod(closed, 0o755);
    }
    // a folder is no file to write
    await expect(writeWhole(closed, 'x')).rejects.toThrow(`${closed} is a directory, not a file`);
    // the second review: a file made read-only is refused as a write in place refuses it (a move
    // over it needs only the folder)
    const kept = join(at, 'kept.json');
    await writeFile(kept, 'mine');
    await chmod(kept, 0o444);
    await expect(writeWhole(kept, 'new')).rejects.toMatchObject({ code: 'EACCES' });
    expect([await readFile(kept, 'utf8'), (await stat(kept)).mode & 0o777]).toEqual(['mine', 0o444]);
    // links in a ring stay links, and the refusal says what they are
    const [ringA, ringB] = [join(at, 'ring-a.json'), join(at, 'ring-b.json')];
    await symlink('ring-b.json', ringA);
    await symlink('ring-a.json', ringB);
    await expect(writeWhole(ringA, 'x')).rejects.toThrow(`${ringA} is a link that leads back to itself`);
    expect((await lstat(ringA)).isSymbolicLink()).toBe(true);
    // a folder that is not there: the error names the target, not the file of the call
    const nowhere = join(at, 'gone', 'file.json');
    const refusal = await writeWhole(nowhere, 'x').then(
      () => undefined,
      (error: NodeJS.ErrnoException) => error,
    );
    expect([refusal?.code, refusal?.message.includes(nowhere), refusal?.message.includes('.trymesh-')]).toEqual(['ENOENT', true, false]);
    expect((await readdir(at)).sort()).toEqual(['closed', 'kept.json', 'link.json', 'missing.json', 'open.json', 'ring-a.json', 'ring-b.json']);
  });

  // the second review: a call given up by the client while it waited for its turn
  it('a call cancelled while it waited for its turn is not run', async () => {
    const at = await folder('cancel');
    const A = join(at, 'A.json');
    const s = await connect();
    try {
      await s.call('execute', parameter('a', '1'));
      const held = hold(A, 'write');
      const saving = s.call('save_document', { path: A });
      await held.reached;
      const given = new AbortController();
      const waiting = s.client.callTool({ name: 'execute', arguments: parameter('late', '2') }, undefined, { signal: given.signal }).then(
        () => 'answered',
        () => 'given up',
      );
      await sent(s);
      given.abort();
      await sent(s); // the notice of the cancellation is with the server
      held.release();
      expect(await saving).toMatchObject({ file: A });
      expect(await waiting).toBe('given up');
      // a call after it runs on what the save left: the cancelled one changed nothing
      expect(await s.call('execute', parameter('b', '3'))).toMatchObject({ ok: true });
      expect(names(s.engine.save())).toEqual(['a=1', 'b=3']);
    } finally {
      await s.close();
    }
  });
});

describe('the reviews of 2026-11-30: MCP and the interface for the AI', () => {
  // codex 39: a number was rounded by multiplying it by a million first; from about 1.8e302 the
  // product was Infinity, which JSON writes as null
  it('a number too large to round is given as it is, not as null', async () => {
    const engine = newEngine();
    expect(callTool(engine, 'execute', { command: { type: 'setParameter', name: 'big', expr: '1e305' } }).ok).toBe(true);
    const answer = (name: string): any => JSON.parse(JSON.stringify((callTool(engine, name) as { result: unknown }).result));
    expect(answer('get_model').parameters).toEqual({ big: 1e305 });
    expect(answer('get_parameters').parameters).toMatchObject([{ name: 'big', expr: '1e305', value: 1e305 }]);
    // the one function of the tools, which the report of import_mesh is rounded by as well
    expect([round(1e305), round(-1e305), round(1.23456789), round(-1e-9)]).toEqual([1e305, -1e305, 1.234568, 0]);
    expect(Object.is(round(-1e-9), 0)).toBe(true);
    // from 2^53 / 1e6 on there are no millionths to cut: multiplying and dividing changed the last bit
    expect([round(24921627181.829174), round(-24921627181.829174), round(9e9 + 0.1234567)]).toEqual([24921627181.829174, -24921627181.829174, 9000000000.123457]);
    // get_selection rounds the answer of the app the same way
    const selection = { mode: { kind: 'model' }, click: { point: [1e305, 0.1234567, 24921627181.829174] } };
    const outcome = await getSelection.run({ selection: { selection: () => selection } } as never, {} as never, engine.getState(), [] as never);
    expect(outcome).toEqual({ ok: true, result: { kind: 'data', data: { mode: { kind: 'model' }, click: { point: [1e305, 0.123457, 24921627181.829174] } } } });
  });

  // carbon 15: the line of insert said its bodies were `<id>/<number>` after its summary said `<feature>/<its ID there>`
  it('describe_api says what a body made by a feature is called without contradicting the summary', () => {
    const text = apiLookup({ section: 'features' });
    if (!text.ok) throw new Error(text.error);
    const line = (type: string): string => text.text.split('\n').find((row) => row.startsWith(`- ${type} (`)) ?? '';
    expect(line('insert')).toContain('A body is `<feature>/<its ID there>`');
    expect(line('insert')).not.toContain('<number>');
    expect(line('insert')).toContain('May create bodies with the IDs `<id>/<local name>`, the local name as its summary says.');
    expect(line('pattern')).toContain('the copies are new bodies `<pattern>/<number>`');
    expect(line('pattern')).toContain('May create bodies with the IDs `<id>/<local name>`');
  });

  // review P3.2: the union Command was read up to `batch`, so a command added after it was missing
  // from describe_api { command }; the table is typed, so a command without its row does not compile
  it('describe_api finds every command of the union, also one after batch', async () => {
    const ALL: { [K in Command['type']]: true } = {
      addFeature: true, removeFeature: true, moveFeature: true, renameFeature: true, setSuppressed: true, updateFeature: true, setField: true,
      setParameter: true, renameParameter: true, removeParameter: true, setCheck: true, renameCheck: true, removeCheck: true, setSettings: true, setSketchPlane: true,
      addPoint: true, addCurve: true, removeEntity: true, setConstruction: true, setCurvePoint: true, addConstraint: true, removeConstraint: true,
      setConstraintValue: true, dragPoint: true, addExternal: true, updateExternal: true, removeExternal: true, setBodyProperties: true,
      setBodyMaterial: true, removeBodyProperties: true, setLink: true, removeLink: true, setJoint: true, removeJoint: true, setPose: true,
      addMesh: true, removeMesh: true, addDocument: true, replaceDocument: true, removeDocument: true, batch: true,
    };
    expect([...commandTypes()].sort()).toEqual(Object.keys(ALL).sort());
    // the same types with batch no longer the last member: the union is read up to its end
    const end = "  | { type: 'removeDocument'; id: Id }\n  // composite\n  | { type: 'batch'; commands: Command[] };";
    expect(engineTypes()).toContain(end);
    const moved = engineTypes().replace(end, "  // composite\n  | { type: 'batch'; commands: Command[] }\n  | { type: 'removeDocument'; id: Id };");
    vi.resetModules();
    vi.doMock('../../engine/src/types.ts?raw', () => ({ default: moved }));
    try {
      const api = await import('../src/api');
      expect(api.commandTypes().sort()).toEqual(Object.keys(ALL).sort());
      expect(api.apiLookup({ command: 'removeDocument' })).toMatchObject({ ok: true, text: expect.stringContaining("{ type: 'removeDocument'; id: Id };") });
    } finally {
      vi.doUnmock('../../engine/src/types.ts?raw');
      vi.resetModules();
    }
  });

  // codex 37: an addMesh with an empty mesh was counted as a change, and the app ended its form for
  // a command the engine then refused
  it('changesDocument judges a bare addMesh by the checks the engine makes before it decodes the mesh', () => {
    // a tetrahedron, each face turned outwards: a closed solid the engine takes
    const tetra = storedMesh({ positions: new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10]), triangles: new Uint32Array([0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3]) });
    const mesh = { positions: tetra.positions, triangles: tetra.triangles };
    // the same data cut short: texts of base64 the engine refuses only once it has decoded them
    const broken = { positions: tetra.positions.slice(0, 8), triangles: tetra.triangles };
    // Each row on a fresh engine (with the stored mesh `taken`): what changesDocument answers before
    // the call against what execute then does. They may differ only where the engine refuses data
    // once decoded (`decoded`), which changesDocument does not decode on purpose: it would check
    // megabytes once more before the command does. Any other difference is a rule of the engine
    // that addMeshShape no longer mirrors; one where changesDocument says false and the command
    // changes the document is the worse kind (the app would keep a form open over a changed model).
    const ROWS: { row: string; command: Record<string, unknown>; decoded?: true }[] = [
      { row: 'a valid mesh', command: { id: 'm', mesh } },
      { row: 'the name undefined', command: { id: 'm', mesh: { ...mesh, name: undefined } } },
      { row: "the name 'ok'", command: { id: 'm', mesh: { ...mesh, name: 'ok' } } },
      { row: "the name ' x'", command: { id: 'm', mesh: { ...mesh, name: ' x' } } },
      { row: 'the name empty', command: { id: 'm', mesh: { ...mesh, name: '' } } },
      { row: 'a name of 200 characters', command: { id: 'm', mesh: { ...mesh, name: 'n'.repeat(200) } } },
      { row: 'a name of 201 characters', command: { id: 'm', mesh: { ...mesh, name: 'n'.repeat(201) } } },
      { row: 'the name null', command: { id: 'm', mesh: { ...mesh, name: null } } },
      { row: 'the name a number', command: { id: 'm', mesh: { ...mesh, name: 3 } } },
      { row: 'an extra key of the command, undefined', command: { id: 'm', mesh, extra: undefined } },
      { row: 'an extra key of the command', command: { id: 'm', mesh, extra: 1 } },
      { row: 'an extra key of the mesh, undefined', command: { id: 'm', mesh: { ...mesh, colour: undefined } } },
      { row: 'an extra key of the mesh', command: { id: 'm', mesh: { ...mesh, colour: 'red' } } },
      { row: 'the ID constructor', command: { id: 'constructor', mesh } },
      { row: 'the ID __proto__', command: { id: '__proto__', mesh } },
      { row: 'the ID origin', command: { id: 'origin', mesh } },
      { row: 'the ID a/b', command: { id: 'a/b', mesh } },
      { row: 'the ID empty', command: { id: '', mesh } },
      { row: 'the ID a number', command: { id: 3, mesh } },
      { row: 'the ID taken', command: { id: 'taken', mesh } },
      { row: 'the mesh empty', command: { id: 'm', mesh: {} } },
      { row: 'the positions empty', command: { id: 'm', mesh: { ...mesh, positions: '' } } },
      { row: 'the triangles empty', command: { id: 'm', mesh: { ...mesh, triangles: '' } } },
      { row: 'the positions missing', command: { id: 'm', mesh: { triangles: mesh.triangles } } },
      { row: 'the mesh a list', command: { id: 'm', mesh: [] } },
      { row: 'the data cut short', command: { id: 'm', mesh: broken }, decoded: true },
    ];
    const seen = ROWS.map(({ row, command, decoded }) => {
      const fresh = (): Engine => {
        const engine = newEngine();
        expect(engine.execute({ type: 'addMesh', id: 'taken', mesh }).ok).toBe(true);
        return engine;
      };
      const full = { type: 'addMesh', ...command } as unknown as Command;
      const said = changesDocument(fresh(), 'execute', { command: full });
      const done = fresh().execute(full).ok;
      return { row, said, done: decoded ? !done : done };
    });
    expect(seen.filter((r) => r.said !== r.done)).toEqual([]);
    // the rows counted as a change: those that change the document, and the data refused once
    // decoded, the known limit
    expect(seen.filter((r) => r.said).map((r) => r.row)).toEqual(['a valid mesh', 'the name undefined', "the name 'ok'", 'a name of 200 characters', 'an extra key of the command, undefined', 'an extra key of the mesh, undefined', 'the data cut short']);
  });

  // carbon 27: import_mesh stored the mesh under the name given, but the feature of `next` was named by the file
  it('import_mesh names the feature of next by the name given, else by the stem of the file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'trymesh-review-mesh-'));
    const s = await connect();
    try {
      const maker = newEngine();
      const box = maker.execute({
        type: 'batch',
        commands: [
          { type: 'addFeature', feature: { ...emptySketch('s', 's', { kind: 'base', plane: 'XY' }) } },
          { type: 'addCurve', sketch: 's', id: 'k', curve: { type: 'circle', center: 'origin' }, radius: 5 },
          { type: 'addFeature', feature: { id: 'd', name: 'd', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [{ outerLoop: ['k'] }] }, extent: { type: 'distance', start: 0, distance: 10 }, operation: 'new' } },
        ],
      });
      expect(box.ok).toBe(true);
      const file = join(dir, 'raw_vendor_export_rev9.stl');
      await writeFile(file, maker.exportMesh('stl', ['d']));
      const named = await s.call('import_mesh', { path: file, name: 'NEMA 17 Stepper' });
      expect(named.error).toBeUndefined();
      expect(s.engine.getState().document.meshes[named.mesh].name).toBe('NEMA 17 Stepper');
      expect(named.next.command.commands[0].feature).toMatchObject({ id: 'raw_vendor_export_rev9', name: 'NEMA 17 Stepper' });
      const plain = await s.call('import_mesh', { path: file });
      expect(plain.next.command.commands[0].feature).toMatchObject({ id: 'raw_vendor_export_rev9_2', name: 'raw_vendor_export_rev9' });
      // a name with spaces at its ends is trimmed, as the name of a file is, for the stored mesh and the feature alike
      const padded = await s.call('import_mesh', { path: file, name: '  Motor ' });
      expect(padded.error).toBeUndefined();
      expect([s.engine.getState().document.meshes[padded.mesh].name, padded.next.command.commands[0].feature.name]).toEqual(['Motor', 'Motor']);
      // one that is empty without them is an error of the call, and nothing is stored
      const meshes = Object.keys(s.engine.getState().document.meshes).length;
      expect(await s.call('import_mesh', { path: file, name: '   ' })).toEqual({ error: expect.stringMatching(/argument "name": the name is empty/) });
      expect(Object.keys(s.engine.getState().document.meshes).length).toBe(meshes);
    } finally {
      await s.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('the reviews of 2026-11-30: imports of outlines and meshes', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'trymesh-review-imports-'));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  const svg = (body: string): string => `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100">${body}</svg>`;

  // C18, X11, X42 through the tool: the server reads the bytes of the file and the engine decodes
  // them, as for a file picked in the app
  it('import_outline: a file in windows-1250, a file named constructor.svg, the parents of nested layers', async () => {
    const s = await connect();
    try {
      expect((await s.call('execute', { command: { type: 'addFeature', feature: emptySketch('s', 's', { kind: 'base', plane: 'XY' }) } })).error).toBeUndefined();
      // C18: two layers whose names differ in a letter of windows-1250 stay two
      const text = `<?xml version="1.0" encoding="windows-1250"?>${svg('<g id="Vrstva_X"><rect width="1" height="1"/></g><g id="Vrstva_Y"><circle r="1"/></g>')}`;
      const raw = new TextEncoder().encode(text);
      raw[text.indexOf('Vrstva_X') + 7] = 0xe8;
      raw[text.indexOf('Vrstva_Y') + 7] = 0xf8;
      await writeFile(join(dir, 'layers.svg'), raw);
      const look = await s.call('import_outline', { path: join(dir, 'layers.svg') });
      expect(Object.keys(look.report.about.layers)).toEqual(['Vrstva_č', 'Vrstva_ř']);
      await writeFile(join(dir, 'bare.svg'), raw.slice(text.indexOf('<svg')));
      expect(JSON.stringify(await s.call('import_outline', { path: join(dir, 'bare.svg') }))).toContain('the file is not UTF-8');
      // X11: the default ID of the entry is one the validator takes
      await writeFile(join(dir, 'constructor.svg'), svg('<rect width="10" height="8"/>'));
      const placed = await s.call('import_outline', { path: join(dir, 'constructor.svg'), sketch: 's' });
      expect(placed.error).toBeUndefined();
      expect(placed.entry).toMatchObject({ sketch: 's', id: 'constructor_2' });
      expect(Object.keys((s.engine.getState().document.features[0] as SketchFeature).external)).toEqual(['constructor_2']);
      // X42: the report says which group a nested layer lies in
      await writeFile(join(dir, 'nested.svg'), svg('<g id="Parent"><line x2="10"/><g id="Child"><circle r="5"/></g></g>'));
      expect((await s.call('import_outline', { path: join(dir, 'nested.svg') })).report.about.parents).toEqual({ Child: ['Parent'] });
    } finally {
      await s.close();
    }
  });
});

describe('the reviews of 2026-11-30: queries and exports', () => {
  // X12, second round: get_sketch summed the area of a region about the origin with its own copy
  // of the sum, so a square of 1 mm at 1e8 mm had the area 0 there and 1 in the query sketchRegions
  it('get_sketch gives a region far from the origin the area the query sketchRegions gives', () => {
    for (const [x0, side] of [[0, 1], [1e8, 1], [1e6, 0.01]]) {
      const engine = newEngine();
      const fixed = (id: string, x: number, y: number): Command[] => [
        { type: 'addPoint', sketch: 's', id, x, y },
        { type: 'addConstraint', sketch: 's', id: `f_${id}`, constraint: { type: 'fixed', point: id, x, y } as never },
      ];
      const edge = (id: string, a: string, b: string): Command => ({ type: 'addCurve', sketch: 's', id, curve: { type: 'line', a, b } });
      const commands: Command[] = [
        { type: 'addFeature', feature: emptySketch('s', 's', { kind: 'base', plane: 'XY' }) },
        ...fixed('p1', x0, x0),
        ...fixed('p2', x0 + side, x0),
        ...fixed('p3', x0 + side, x0 + side),
        ...fixed('p4', x0, x0 + side),
        edge('a', 'p1', 'p2'),
        edge('b', 'p2', 'p3'),
        edge('c', 'p3', 'p4'),
        edge('d', 'p4', 'p1'),
      ];
      expect(callTool(engine, 'execute', { command: { type: 'batch', commands } }).ok).toBe(true);
      const sketch = callTool(engine, 'get_sketch', { sketch: 's' });
      if (!sketch.ok) throw new Error(sketch.error);
      const regions = (sketch.result as { regions: { area: number }[] }).regions;
      expect(regions.length, `a square of ${side} at ${x0}`).toBe(1);
      expect(regions[0].area / (side * side), `a square of ${side} at ${x0}`).toBeCloseTo(1, 4);
    }
  });
});

describe('the reviews of 2026-11-30: the picture of the model', () => {
  const FRONT = { from: [0, -1, 0] as [number, number, number], up: [0, 0, 1] as [number, number, number] };
  const stateOf = (bodies: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ evaluation: { bodies, threads: [], ...extra } }) as unknown as ImageRequest['state'];
  // a body of the evaluation from its points and triangles, with its box from the points
  const bodyOf = (points: number[], triangles: number[], edges: number[] = []) => {
    const min = [0, 1, 2].map((k) => Math.min(...points.filter((_, i) => i % 3 === k)));
    const max = [0, 1, 2].map((k) => Math.max(...points.filter((_, i) => i % 3 === k)));
    const solid = { positions: new Float32Array(points), triangles: new Uint32Array(triangles), faceIds: new Uint32Array(triangles.length / 3) };
    return { solid, bounds: { min, max }, edges: edges.length ? [{ name: {}, kind: 'line', segments: new Float64Array(edges) }] : [] };
  };
  // A wedge: the triangle (3, 10), (13, 10), (13, 0) in x and z, 1 mm along y. It fills only the
  // half of its box where x + z >= 13; the corner of its box at x = 3, z = 0 is far from it.
  const wedge = () => {
    const points: number[] = [];
    for (const y of [0, 1]) for (const [x, z] of [[3, 10], [13, 10], [13, 0]]) points.push(x, y, z);
    return bodyOf(points, [0, 2, 1, 3, 4, 5, 0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4, 2, 0, 3, 2, 3, 5]);
  };
  // a box from `low` to `high`, closed, with one edge
  const block = (low: number[], high: number[]) => {
    const points: number[] = [];
    for (const x of [low[0], high[0]]) for (const y of [low[1], high[1]]) for (const z of [low[2], high[2]]) points.push(x, y, z);
    const quads = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]];
    return bodyOf(points, quads.flatMap(([a, b, c, d]) => [a, b, c, a, c, d]), [low[0], low[1], low[2], high[0], low[1], low[2]]);
  };
  // the half-space normal · p > normal · origin is cut away; `normal` need not be a unit vector
  const cutBy = (normal: number[], origin: number[]): ImageRequest['cut'] => {
    const length = Math.hypot(normal[0], normal[1], normal[2]);
    const n = normal.map((x) => x / length) as [number, number, number];
    const x = (Math.abs(n[1]) < 0.9 ? [n[2], 0, -n[0]] : [1, 0, 0]) as [number, number, number];
    return { frame: { origin: origin as [number, number, number], normal: n, x, y: [n[1] * x[2] - n[2] * x[1], n[2] * x[0] - n[0] * x[2], n[0] * x[1] - n[1] * x[0]] }, regions: [] };
  };
  const request = (bodies: Record<string, unknown>, cut: ImageRequest['cut'], camera: ImageRequest['camera'] = FRONT): ImageRequest => ({ state: stateOf(bodies), camera, cut, width: 200, height: 200 });
  // the samples the rasteriser colours of a model, from the front
  const painted = (model: PictureModel): number => {
    const { rgb } = rasterPicture(model, FRONT, 200, 200);
    const back = [(BACKGROUND >> 16) & 255, (BACKGROUND >> 8) & 255, BACKGROUND & 255];
    let count = 0;
    for (let i = 0; i < rgb.length; i += 3) if (rgb[i] !== back[0] || rgb[i + 1] !== back[1] || rgb[i + 2] !== back[2]) count++;
    return count;
  };
  // what the rasteriser draws of a body under a cut when it is given the body whatever
  // `pictureModel` says of it
  const drawnOf = (body: ReturnType<typeof bodyOf>, cut: NonNullable<ImageRequest['cut']>, transform?: { matrix: number[][]; translation: number[] }): number =>
    painted({ bodies: [{ solid: body.solid, color: 0x4e79a7, ...(transform ? { transform: transform as never } : {}) }], lines: [], fills: [], clip: { origin: cut.frame.origin, normal: cut.frame.normal } });

  // C12: `cutAway` went by the box of a body, so a body askew to the plane whose box reached over
  // the plane was listed as drawn, with nothing of it in the picture or in the section
  it('C12: a body is cut away by its mesh where the plane passes through its box', () => {
    const body = wedge();
    // x + z > 12 is cut away: every vertex of the wedge, not the corner of its box at [3, 0, 0]
    const across = cutBy([1, 0, 1], [6, 0, 6]);
    expect(drawnOf(body, across!)).toBe(0);
    expect(pictureModel(request({ wedge: body }, across))).toMatchObject({ bodies: [], cutAway: ['wedge'], model: { bodies: [] } });
    // x + 2z > 13 touches the wedge along its edge at x = 13, z = 0 and cuts away the rest: the
    // rasteriser draws nothing of it (a vertex in the plane is on neither side), and it is gone,
    // as it is by its box when the box touches the plane
    const touching = cutBy([1, 0, 2], [13, 0, 0]);
    expect(drawnOf(body, touching!)).toBe(0);
    expect(pictureModel(request({ wedge: body }, touching))).toMatchObject({ bodies: [], cutAway: ['wedge'] });
    // x + z > 13.5 leaves a sliver of it about that edge, drawn and listed
    const sliver = cutBy([1, 0, 1], [6.75, 0, 6.75]);
    expect(drawnOf(body, sliver!)).toBeGreaterThan(0);
    expect(pictureModel(request({ wedge: body }, sliver))).toMatchObject({ bodies: [{ body: 'wedge' }], cutAway: [] });
    // the box decides alone where it lies whole on one side: a block beside the wedge, kept
    expect(pictureModel(request({ wedge: body, block: block([-10, 0, 0], [-9, 1, 1]) }, across))).toMatchObject({ bodies: [{ body: 'block' }], cutAway: ['wedge'] });
  });

  it('C12: the vertices are read where the pose puts the body', () => {
    const body = wedge();
    const moved = { matrix: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], translation: [10, 0, 0] };
    const pose: Pose = (id) => (id === 'wedge' ? { transform: moved as never } : {});
    // moved by 10 along x the wedge lies where x + z >= 23: x + z > 22 cuts it away whole there,
    // while as modelled it would keep most of it
    const cut = cutBy([1, 0, 1], [11, 0, 11]);
    expect(drawnOf(body, cut!, moved)).toBe(0);
    expect(pictureModel(request({ wedge: body }, cut), pose)).toMatchObject({ bodies: [], cutAway: ['wedge'] });
    expect(pictureModel(request({ wedge: body }, cut))).toMatchObject({ bodies: [{ body: 'wedge' }], cutAway: [] });
  });

  it('C12: a body cut away whole by its mesh is listed in cutAway of a detail whose frame reaches it', () => {
    const bodies = { wedge: wedge(), block: block([-10, 0, 0], [-9, 1, 1]) };
    const cut = cutBy([1, 0, 1], [6, 0, 6]);
    const at = (point: number[], span: number) => ({ ...FRONT, detail: { at: point as [number, number, number], span } });
    expect(pictureModel(request(bodies, cut, at([8, 0, 5], 4)))).toMatchObject({ bodies: [], cutAway: ['wedge'] });
    expect(pictureModel(request(bodies, cut, at([-9.5, 0, 0.5], 2)))).toMatchObject({ bodies: [{ body: 'block' }], cutAway: [] });
  });

  // Through the operation, on a wedge of the kernel, with the plane of its sloped face: the
  // section and the picture agree on which side keeps something
  it('C12: view_image of a body askew to its section lists it as cut away where the section has none of it', async () => {
    const engine = newEngine();
    const point = (id: string, x: number, y: number): Command => ({ type: 'addPoint', sketch: 's', id, x, y });
    const line = (id: string, a: string, b: string): Command => ({ type: 'addCurve', sketch: 's', id, curve: { type: 'line', a, b } });
    const done = engine.execute({
      type: 'batch',
      commands: [
        { type: 'addFeature', feature: emptySketch('s', 's', { kind: 'base', plane: 'XY' }) },
        point('a', 3, 10),
        point('b', 13, 10),
        point('c', 13, 0),
        line('ab', 'a', 'b'),
        line('bc', 'b', 'c'),
        line('ca', 'c', 'a'),
        { type: 'addFeature', feature: { id: 'w', name: 'w', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [{ outerLoop: ['ab', 'bc', 'ca'] }] }, extent: { type: 'distance', start: 0, distance: 1 }, operation: 'new' } },
      ],
    });
    if (!done.ok) throw new Error(done.error.message);
    const host: Host = { engine, view: serverView({ deflater: { deflate: (bytes) => deflateRawSync(bytes) } }) };
    const slope = { kind: 'face', body: 'w', face: { feature: 'w', role: 'side', curve: 'ca' } };
    const about = async (offset: number) => {
      const outcome = await callHostOperation(host, 'view_image', { view: 'top', section: { plane: slope, offset, flip: true }, width: 200, height: 200 });
      if (!outcome.ok) throw new Error(outcome.error);
      return (outcome.result as { about: { bodies: { body: string }[]; section: unknown } }).about;
    };
    // flipped, what lies beyond the plane of the slope is cut away: moved 1 mm out of the wedge,
    // all of it; in the plane, all of it too (the section is taken just inside the side kept);
    // moved 1 mm into it, a part
    for (const offset of [1, 0]) {
      const seen = await about(offset);
      expect(seen.bodies, `offset ${offset}`).toEqual([]);
      expect(seen.section, `offset ${offset}`).toEqual({ cut: [], cutAway: ['w'] });
    }
    const inside = await about(-1);
    expect(inside.bodies.map((entry) => entry.body)).toEqual(['w']);
    expect(inside.section).toEqual({ cut: ['w'], cutAway: [] });
  });

  // X29: the legend searched the list of bodies at each comparison of colours and walked every
  // body listed for each body, twice: 160, 320 and 640 bodies took 11, 76 and 573 ms
  it('X29: the legend of 1280 bodies of one mesh is quick', () => {
    const one = block([0, 0, 0], [1, 1, 1]);
    const bodies: Record<string, unknown> = {};
    for (let i = 0; i < 1280; i++) bodies[`b${i}`] = { ...one, bounds: { min: [2 * i, 0, 0], max: [2 * i + 1, 1, 1] }, edges: [] };
    const started = performance.now();
    const { bodies: legend } = pictureModel(request(bodies, undefined));
    // about 4 ms alone, against 4.6 s before (1280 bodies, where 640 took 0.6 s): the bound leaves
    // room for a loaded machine and still fails the code before on a machine many times faster
    expect(performance.now() - started).toBeLessThan(200);
    expect(legend).toHaveLength(1280);
    expect(legend[0]).toEqual({ body: 'b0', color: '#4e79a7', colorName: 'blue', sharedWith: Array.from({ length: 127 }, (_, k) => `b${10 * (k + 1)}`) });
  });

  // X29: the answer of every request is the one of the function before, member for member and in
  // its order. Blocks only, so that a box decides what is cut away as the mesh does (C12).
  it('X29: the model, the legend and cutAway of varied requests are those of the function before', () => {
    let seed = 29;
    // mulberry32: the same rounds on every run
    const random = (): number => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
    const COLORS = ['#ff0000', '#fe0101', '#4e79a7', '#00ff00', '#123456', '#f28e2b', '#bab0ac'];
    let compared = 0;
    for (let round = 0; round < 300; round++) {
      const count = 1 + Math.floor(random() * 30);
      const ids = Array.from({ length: count }, (_, i) => pick(['p', 'body', 'x']) + i);
      const bodies: Record<string, unknown> = {};
      const properties: Record<string, { color?: string }> = {};
      for (const id of ids) {
        const low = [random() * 40 - 20, random() * 40 - 20, random() * 40 - 20];
        bodies[id] = block(low, low.map((x) => x + 0.5 + random() * 5));
        if (random() < 0.5) properties[id] = { color: pick(COLORS) };
      }
      const threads =
        random() < 0.3
          ? [{ modelled: false, origin: [0, 0, 0], axis: [0, 0, 1], zero: [1, 0, 0], radius: 3, internal: false, pitch: 1, starts: 1, hand: 'right', from: 0, to: 5, bodies: [pick(ids)], walls: [{ from: 0, to: 5 }] }]
          : [];
      const asked = random() < 0.5 ? undefined : [...ids.filter(() => random() < 0.6), ...(random() < 0.3 ? ['nobody'] : [])].sort(() => random() - 0.5);
      const normal = random() < 0.5 ? pick([[1, 0, 0], [0, -1, 0], [0, 0, 1]]) : [random() - 0.5, random() - 0.5, random() - 0.5];
      const cut = random() < 0.6 ? cutBy(normal, [random() * 20 - 10, random() * 20 - 10, random() * 20 - 10]) : undefined;
      if (cut) cut.regions = ids.filter(() => random() < 0.3).map((body) => ({ body, loops: [[0, 0, 1, 0, 1, 1]] }));
      const camera = random() < 0.4 ? { ...FRONT, detail: { at: [random() * 40 - 20, 0, random() * 40 - 20] as [number, number, number], span: 2 + random() * 20 } } : random() < 0.5 ? FRONT : { from: [1, -1, 1] as [number, number, number], up: [0, 0, 1] as [number, number, number] };
      const shifted = new Set(ids.filter(() => random() < 0.2));
      const turn = { matrix: [[0, -1, 0], [1, 0, 0], [0, 0, 1]], translation: [1, 2, 3] };
      const pose: Pose = (id) => (shifted.has(id) ? { transform: turn as never } : {});
      const asking: ImageRequest = {
        state: stateOf(bodies, { bodyProperties: properties, threads }),
        ...(asked ? { bodies: asked } : {}),
        camera,
        ...(cut ? { cut } : {}),
        ...(random() < 0.5 ? { colors: 'model' as const } : {}),
        width: 320,
        height: 240,
      };
      const now = pictureModel(asking, pose);
      expect(now, `round ${round}`).toEqual(pictureModelBefore(asking, pose));
      if (now.bodies.some((entry) => entry.sharedWith) && now.cutAway.length) compared++;
    }
    // the rounds reach what the change is about: shared colours beside bodies cut away
    expect(compared).toBeGreaterThan(10);
  });
});
