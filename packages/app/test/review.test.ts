// Regressions from reviews of the app that no driven form of `app.test.ts` reaches.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startBridge } from '../../mcp/src/bridge';
import { readDocumentFile } from '../src/features/insert';
import { importFile } from '../src/features/mesh';
import { openOutline } from '../src/panels/outline-draft';
import type { SketchHost, SketchMode } from '../src/sketch-mode';
import { FIRST_DIRECTION, SECOND_DIRECTION, axisFaceText, axisRows } from '../src/axis-picker';
import { entryEntities, unlistedLabel } from '../src/references';
import { fullTurn } from '../src/sketch-tools/pattern';
import { selected } from '../src/panels/args';
import { axisText } from '../src/sketch-commands';
import { jointPicksFace, takeMechanismSelection, type MechanismPanel } from '../src/panels/mechanism';
import { CONTROLS, type Form } from '../src/queries/controls';
import { FEATURE_UI } from '../src/features/index';
import type { DraftMode } from '../src/features/draft';
import type { Command, EngineState, FaceName, PatternFeature, SketchFeature, SketchOutline, Vec3 } from '@trymesh/engine';
import type { AppSelection } from '@trymesh/mcp/get-selection';
import { callTool } from '@trymesh/mcp';
import { type SpotHost, namesFeature, spotAt } from '../src/selection';
import type { SketchContext } from '../src/sketch-mode';
import type { PanelHost } from '../src/host';
import { PATTERN_COUNT, emptyDocument, emptySketch, entryInput } from '@trymesh/engine';
import { planeText } from '../src/features/plane';
import { expressionProblem, fieldProblem, fieldText, parseField } from '../src/fields';
import { COLOR } from '../src/draw';
import { faceLabel } from '../src/issue-text';
import { SKETCH_TOOL_UI, type SketchPlaceTool } from '../src/sketch-tools';
import { type Harness, client, outside, startApp } from './app-kit';

// The app connects to the bridge of the MCP server at its usual address; a test that needs the AI
// points it at a bridge of its own (as app.test.ts does).
const bridgeUrl = vi.hoisted(() => ({ value: '' }));
vi.mock('@trymesh/mcp/bridge-client', async (original) => {
  const real = await original<typeof import('@trymesh/mcp/bridge-client')>();
  return { ...real, connectBridge: ((engine, options = {}) => real.connectBridge(engine, { ...options, url: bridgeUrl.value, retryMs: 20 })) as typeof real.connectBridge };
});

let harness: Harness | undefined;
afterEach(() => {
  harness?.close();
  harness = undefined;
});

describe('the grid: the review of D53', () => {
  // the hint that there is no sketch was shown by both pickers of a grid
  it('a picker with an empty hint shows none; with a hint it shows it', async () => {
    harness = await startApp();
    const host = {} as PanelHost; // a base axis reads nothing of the host
    const X = { kind: 'base', axis: 'X' } as const;
    const hints = (rows: HTMLElement[]): string[] => rows.filter((row) => row.className === 'hint').map((row) => row.textContent ?? '');
    expect(hints(axisRows(host, X, [], () => undefined, 'Needs a sketch.', FIRST_DIRECTION))).toEqual(['Needs a sketch.']);
    expect(hints(axisRows(host, X, [], () => undefined, '', SECOND_DIRECTION))).toEqual([]);
  });
});

describe('the inserted document: the review of D62', () => {
  // a disc of the height `H` and a pin, as a document file holds it
  const part = {
    ...emptyDocument(),
    parameters: [{ name: 'H', expr: '5' }],
    features: [
      { ...emptySketch('s', 'Disc', { kind: 'base', plane: 'XY' }), curves: { c: { type: 'circle', center: 'origin' } }, radii: { c: 5 } },
      { id: 'disc', name: 'Disc', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [{ outerLoop: ['c'] }] }, extent: { type: 'distance', start: 0, distance: 5 }, operation: 'new', expressions: { 'extent/distance': 'H' } },
      { id: 'pin', name: 'Pin', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [{ outerLoop: ['c'] }] }, extent: { type: 'distance', start: 20, distance: 2 }, operation: 'new' },
    ],
  };
  const start = async (): Promise<Harness> => {
    const h = (harness = await startApp());
    const done = h.engine.execute({
      type: 'batch',
      commands: [
        { type: 'addDocument', id: 'a', document: part as never },
        { type: 'addDocument', id: 'b', document: part as never },
        { type: 'addFeature', feature: { id: 'i1', name: 'Part 1', suppressed: false, type: 'insert', document: 'a', placement: { frame: { kind: 'base', plane: 'XY' } }, parameters: { H: 8 }, bodies: ['disc'] } },
      ],
    });
    expect(done.ok).toBe(true);
    h.row('Part 1').dispatchEvent(new (h.document.defaultView as unknown as { MouseEvent: typeof MouseEvent }).MouseEvent('dblclick'));
    return h;
  };

  // an edit that chose another stored document kept the values (merged key by key) and the list
  it('another stored document in the edit removes the values the feature had and its list of bodies', async () => {
    const h = await start();
    h.choose('Stored document', 'b');
    h.timers();
    h.press('panel', 'OK');
    expect(h.engine.getState().document.features[0]).toEqual({ id: 'i1', name: 'Part 1', suppressed: false, type: 'insert', document: 'b', placement: { frame: { kind: 'base', plane: 'XY' } } });
    expect(h.engine.getState().evaluation.features.i1.bodies).toEqual(['i1/disc', 'i1/pin']);
  });

  // the boxes of the bodies were kept by the place of the ID, not by the stored entry
  it('a revision of the stored document while the form is open lists its bodies again', async () => {
    const h = await start();
    const boxes = (): string[] => Array.from(h.document.querySelectorAll<HTMLElement>('#panel label.check')).map((label) => label.textContent ?? '');
    expect(boxes()).toEqual(['disc', 'pin']);
    const third = { ...part, features: [...part.features, { ...part.features[2], id: 'cap', name: 'Cap', extent: { type: 'distance', start: 30, distance: 2 } }] };
    expect(h.engine.execute({ type: 'replaceDocument', id: 'a', document: third as never }).ok).toBe(true);
    expect(h.document.querySelector('#panel h2')?.textContent).toBe('Edit: Part 1');
    expect(boxes()).toEqual(['disc', 'pin', 'cap']);
  });

  // a value of a parameter the stored document no longer has could not be emptied in the form
  it('a value the stored document does not have has its field and can be emptied', async () => {
    const h = await start();
    expect(h.engine.execute({ type: 'replaceDocument', id: 'a', document: { ...part, parameters: [], features: part.features.map((f) => (f.id === 'disc' ? { ...f, expressions: undefined } : f)) } as never }).ok).toBe(true);
    h.row('Part 1').dispatchEvent(new (h.document.defaultView as unknown as { MouseEvent: typeof MouseEvent }).MouseEvent('dblclick'));
    h.type(h.field('H (not in the stored document)'), '');
    h.timers();
    h.press('panel', 'OK');
    expect(h.engine.getState().document.features[0]).not.toHaveProperty('parameters');
  });
});

describe('the axis of a round face in the app (D60)', () => {
  const featureNames = (id: string): string | undefined => ({ e: 'Boss' })[id];
  const host = { featureNames, faceLabel: (name: FaceName) => faceLabel(name, featureNames), bodyName: (id: string) => `body ${id}`, nameOf: (id: string) => id } as unknown as PanelHost;
  const options = (rows: HTMLElement[]): string[] => Array.from(rows[0].querySelectorAll('option')).map((option) => option.value);
  const PIN = { kind: 'face', body: 'b', face: { feature: 'e', role: 'side', curve: 'k' } } as const;

  it('the picker offers the kind where a form can pick a face, and shows a face the axis has; choosing the kind arms the pick', async () => {
    harness = await startApp();
    const X = { kind: 'base', axis: 'X' } as const;
    expect(options(axisRows(host, X, [], () => undefined, ''))).not.toContain('face');
    let armed = 0;
    const pick = { armed: false, arm: () => void armed++ };
    const rows = axisRows(host, X, [], () => undefined, '', undefined, pick);
    expect(options(rows)).toContain('face');
    const select = rows[0].querySelector('select') as HTMLSelectElement;
    select.value = 'face';
    select.dispatchEvent(new (harness.document.defaultView as unknown as typeof globalThis).Event('change'));
    expect(armed).toBe(1);
    // armed: the kind shows as chosen and the hint says what to click
    const waiting = axisRows(host, X, [], () => undefined, '', undefined, { armed: true, arm: () => undefined });
    expect((waiting[0].querySelector('option[selected]') as HTMLOptionElement | null)?.value ?? (waiting[0].querySelector('select') as HTMLSelectElement).value).toBe('face');
    expect(waiting.map((row) => row.textContent)).toContain('Click a cylinder, a cone or a torus in the view: its axis.');
    // an axis of a face without a pick (the revolve form) is still shown
    const shown = axisRows(host, PIN, [], () => undefined, '');
    expect(options(shown)).toContain('face');
    expect(shown.map((row) => row.textContent)).toContain('Face: Boss – side (body b)');
  });

  it('the text of the axis, and a pick of the view for the axis argument of a query', () => {
    expect(axisText(PIN, (id) => id, (body, face) => `${face.feature} of ${body}`)).toBe('the axis of e of b');
    const spec = { kind: 'axis' } as const;
    expect(selected(spec, { kind: 'face', body: 'b', faceId: 3, name: PIN.face, planar: false })).toEqual(PIN);
    expect(selected(spec, { kind: 'face', body: 'b', faceId: 4, name: { feature: 'e', role: 'endCap' }, planar: true })).toBeUndefined();
  });
});

describe('the axis of a round face in the app: the review of D60', () => {
  const PIN_FACE = { feature: 'e', role: 'side', curve: 'k' } as const;
  const roundPick = { kind: 'face', body: 'b', faceId: 0, name: PIN_FACE, planar: false } as const;
  const flatPick = { kind: 'face', body: 'b', faceId: 1, name: { feature: 'e', role: 'endCap' }, planar: false } as const;
  // a host whose view has a cylinder as face 0 and a sphere as face 1
  const said: string[] = [];
  const host = {
    view: () => ({ evaluation: { faceSurfaces: [{ kind: 'cylinder' }, { kind: 'sphere' }], bodies: {} } }),
    say: (text: string) => void said.push(text),
    featureNames: (id: string) => ({ e: 'Boss', n: 'Pins' })[id],
    faceLabel: (name: FaceName) => faceLabel(name, (id) => ({ e: 'Boss', n: 'Pins' })[id]),
    bodyName: (id: string) => `body ${id}`,
    nameOf: (id: string) => id,
  } as unknown as PanelHost;
  const jointForm = (type: 'revolute' | 'fixed'): MechanismPanel => ({ form: { kind: 'joint', editing: false, id: 'j', name: '', type, parent: 'a', child: 'c', axis: { kind: 'base', axis: 'Z' }, numbers: {}, picking: true } });

  // a pick armed and the kind changed to fixed kept taking every click of the view
  it('the form of a joint: a fixed joint picks nothing; a face without an axis is refused and the pick stays; a round face is taken', () => {
    const fixed = jointForm('fixed');
    expect(jointPicksFace(fixed)).toBe(false);
    expect(takeMechanismSelection(host, fixed, roundPick)).toBe(false);
    const panel = jointForm('revolute');
    expect(jointPicksFace(panel)).toBe(true);
    expect(takeMechanismSelection(host, panel, flatPick)).toBe(true);
    expect(panel.form).toMatchObject({ picking: true, axis: { kind: 'base' } });
    expect(said.at(-1)).toMatch(/a cylinder, a cone or a torus/);
    expect(takeMechanismSelection(host, panel, roundPick)).toBe(true);
    expect(panel.form).toMatchObject({ picking: false, axis: { kind: 'face', body: 'b', face: PIN_FACE } });
    expect(jointPicksFace(panel)).toBe(false);
  });

  // choosing another kind left the pick armed, and the next click on a round face replaced it
  it('the axis control of a query: another kind stops the pick armed for the face', async () => {
    harness = await startApp();
    let armed: unknown = ['about'];
    const form = { host, armed, arm: (path: unknown) => void (armed = path), set: () => undefined, get: () => undefined, title: (_spec: unknown, name: string) => name } as unknown as Form;
    const select = CONTROLS.axis({ kind: 'axis' }, { kind: 'face' }, ['about'], form, {})[0] as HTMLSelectElement;
    select.value = 'X';
    select.dispatchEvent(new (harness.document.defaultView as unknown as typeof globalThis).Event('change'));
    expect(armed).toBeUndefined();
    select.value = 'face';
    select.dispatchEvent(new (harness.document.defaultView as unknown as typeof globalThis).Event('change'));
    expect(armed).toEqual(['about']);
  });

  // the summary of a pattern has branches of its own for a face, which no snapshot reached for a direction
  it('the summary of a pattern names the face of its axis and of each direction', () => {
    const linear = { id: 'n', name: 'Pins', suppressed: false, type: 'pattern', source: { type: 'body', body: 'b' }, transform: { type: 'linear', direction: { kind: 'face', body: 'b', face: PIN_FACE }, count: 2, span: { type: 'spacing', spacing: 5 }, second: { direction: { kind: 'face', body: 'c', face: PIN_FACE }, count: 2, span: { type: 'spacing', spacing: 5 } } } } as PatternFeature;
    const text = FEATURE_UI.pattern.summary(host, linear as never, undefined)[0].textContent;
    expect(text).toContain('along the axis of the face Boss – side of body b, spacing 5 mm, and along the axis of the face Boss – side of body c');
  });

  // a face of the copies the previewed pattern makes is refused as its axis, as for the plane of a mirror
  it('the pattern form refuses the axis of a face of its own copies', () => {
    const form = FEATURE_UI.pattern.form as NonNullable<typeof FEATURE_UI.pattern.form>;
    const draft = { id: 'n', name: 'Pattern 1', suppressed: false, type: 'pattern', source: { type: 'body', body: 'b' }, transform: { type: 'circular', axis: { kind: 'base', axis: 'Z' }, count: 3, span: { type: 'full' } } } as const;
    const m = { kind: 'draft', form, editing: false, index: 0, draft, extra: { pickingAxis: 'first' } } as unknown as DraftMode<PatternFeature, unknown>;
    const formHost = { ...host, doc: { features: [] }, stateBefore: () => ({ evaluation: { bodies: { b: {} } } }), feature: () => undefined } as unknown as PanelHost;
    form.click?.(m as never, {} as PointerEvent, { ...roundPick, body: 'n/1', name: { ...PIN_FACE, copy: [{ pattern: 'n', index: 1 }] } }, formHost);
    expect(said.at(-1)).toMatch(/a face the pattern itself makes/);
    expect((m.draft as PatternFeature).transform).toMatchObject({ axis: { kind: 'base', axis: 'Z' } });
  });
});

describe('the edge picker on an inserted body (D62 with D63)', () => {
  // a disc of the radius 5 and the height 5 as a stored document, inserted, its top edge chamfered
  const part = {
    ...emptyDocument(),
    features: [
      { ...emptySketch('s', 'Disc', { kind: 'base', plane: 'XY' }), curves: { c: { type: 'circle', center: 'origin' } }, radii: { c: 5 } },
      { id: 'disc', name: 'Disc', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [{ outerLoop: ['c'] }] }, extent: { type: 'distance', start: 0, distance: 5 }, operation: 'new' },
    ],
  };
  it('lists the edge by the insertion and the names there, of its kind on the body, and the chamfer is computed', async () => {
    const h = (harness = await startApp());
    const edge = { a: { feature: 'i1/disc', role: 'endCap' }, b: { feature: 'i1/disc', role: 'side', curve: 'c' } };
    const done = h.engine.execute({
      type: 'batch',
      commands: [
        { type: 'addDocument', id: 'a', document: part as never },
        { type: 'addFeature', feature: { id: 'i1', name: 'Part 1', suppressed: false, type: 'insert', document: 'a', placement: { frame: { kind: 'base', plane: 'XY' } } } },
        { type: 'addFeature', feature: { id: 'k', name: 'Chamfer 1', suppressed: false, type: 'chamfer', body: 'i1/disc', edges: [edge as never], distance: 1 } },
      ],
    });
    expect(done.ok).toBe(true);
    expect(h.engine.getState().evaluation.features.k.status).toBe('ok');
    h.row('Chamfer 1').dispatchEvent(new (h.document.defaultView as unknown as { MouseEvent: typeof MouseEvent }).MouseEvent('dblclick'));
    const item = Array.from(h.document.querySelectorAll<HTMLElement>('#panel li')).map((li) => li.textContent ?? '');
    expect(item).toHaveLength(1);
    expect(item[0]).toContain('Part 1 › Disc');
    expect(item[0]).not.toContain('not on the body');
  });
});


describe('the sketch mode: the review of the implementation of 6a (D64)', () => {
  // Enter that a tool takes is not also a click of the button in focus; Enter it does not take is left to the page
  it('Enter finishing the places of a tool is kept from the element in focus', async () => {
    const h = (harness = await startApp());
    const finished: number[] = [];
    const collect: SketchPlaceTool<undefined> = { label: 'Collect', hint: 'Collect', click: (_host, _m, places) => places, finish: (_host, _m, places) => void finished.push(places.length) };
    const table = SKETCH_TOOL_UI as Record<string, unknown>;
    table.collect = collect;
    try {
      h.press('toolbar', 'Sketch');
      h.press('panel', 'XY');
      h.press('toolbar', 'Collect');
      const enter = (): boolean => {
        const event = new (window as unknown as { KeyboardEvent: typeof KeyboardEvent }).KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
        h.button('toolbar', 'Collect').dispatchEvent(event);
        return event.defaultPrevented;
      };
      expect(enter()).toBe(false); // nothing kept
      h.click(client([30, 25, 0]));
      h.click(client([40, 25, 0]));
      expect(enter()).toBe(true);
      expect(finished).toEqual([2]);
    } finally {
      delete table.collect;
    }
  });
});

describe('mirror and pattern in the app: the review of the implementation of 6c (D68)', () => {
  const at = (x: number, y: number) => client([x, y, 0]);
  const run = (h: Harness, ...commands: Command[]): void => {
    const result = h.engine.execute({ type: 'batch', commands });
    if (!result.ok) throw new Error(result.error.message);
  };
  const pt = (id: string, x: number, y: number): Command => ({ type: 'addPoint', sketch: 's', id, x, y });
  const ln = (id: string, a: string, b: string, construction = false): Command => ({ type: 'addCurve', sketch: 's', id, curve: { ...(construction ? { construction: true } : {}), type: 'line', a, b } });
  const fixed = (id: string, x: number, y: number): Command[] => [pt(id, x, y), { type: 'addConstraint', sketch: 's', id: `${id}f`, constraint: { type: 'fixed', point: id, x, y } }];
  const status = (h: Harness): string => h.document.getElementById('status')?.textContent ?? '';
  const sketchOf = (h: Harness): SketchFeature => h.engine.getState().document.features.find((f) => f.id === 's') as SketchFeature;
  const open = (h: Harness): void => void h.row('Skica 1').dispatchEvent(new (h.document.defaultView as unknown as typeof globalThis).MouseEvent('dblclick'));
  const sketch = (): Command => ({ type: 'addFeature', feature: emptySketch('s', 'Skica 1', { kind: 'base', plane: 'XY' }) });
  const line = (h: Harness, x: number, y: number): Command[] => [...fixed(`${x}a`, x, y), ...fixed(`${x}b`, x + 20, y), ln(`l${x}`, `${x}a`, `${x}b`)];
  const rowOf = (h: Harness, title: string): HTMLElement | undefined => Array.from(h.document.querySelectorAll<HTMLElement>('#panel .constraint')).find((row) => row.textContent?.startsWith(title));

  // M1: the copy of a construction line was drawn as an outline outside the sketch mode
  it('the copy of a construction curve is dashed outside the sketch mode, and thinner inside it', async () => {
    const h = (harness = await startApp());
    run(h, sketch(), pt('k1', 5, 0), pt('k2', 5, 30), ln('cl', 'k1', 'k2', true));
    const solid = () => (h.view.scene?.lines ?? []).filter((set) => !set.dashed).reduce((sum, set) => sum + set.segments.length, 0);
    const before = solid();
    run(h, { type: 'addExternal', sketch: 's', id: 'm', ref: { type: 'pattern', sources: ['cl'], transform: { type: 'mirror', axis: 'origin/y' } } });
    expect(solid()).toBe(before);
    open(h);
    expect(h.view.scene?.lines.some((set) => set.dashed && set.width === 1 && set.segments.length === 6)).toBe(true);
  });

  // M2, M7: Delete on a copy said the text of projections; the row of the copy's entry was not marked
  it('a selected copy marks the row of its entry; Delete says that a copy goes with its entry; with an own line selected too, the line goes', async () => {
    const h = (harness = await startApp());
    run(h, sketch(), ...line(h, 5, 5));
    run(h, { type: 'addExternal', sketch: 's', id: 'm', ref: { type: 'pattern', sources: ['l5'], transform: { type: 'mirror', axis: 'origin/y' } } });
    open(h);
    h.press('toolbar', 'Select');
    h.click(at(-15, 5));
    expect(rowOf(h, 'Mirror')?.classList.contains('selected')).toBe(true);
    h.key('Delete');
    expect(status(h)).toBe('"m/1/l5" is a copy of the mirror or pattern "m" and is not deleted by itself: remove "m" by ✕ in its row, or change its sources in its form.');
    expect(sketchOf(h).curves.l5).toBeDefined();
    // a mixed selection: no dimension or constraint is offered; Delete removes the own line only
    h.click(at(15, 5), { shiftKey: true });
    expect(h.button('panel', 'Dimension').disabled).toBe(true);
    expect(h.button('panel', 'Horizontal').disabled).toBe(true);
    h.key('Delete');
    expect(sketchOf(h).curves.l5).toBeUndefined();
    expect(status(h)).toMatch(/^Deleted the own entities of the selection; "m\/1\/l5" is a copy/);
  });

  // M3: the row said "bez geometrie", and the heading named projections alone
  it('the list of entries has an English heading and an English state', async () => {
    const h = (harness = await startApp());
    run(h, sketch(), ...line(h, 5, 5), pt('k1', -20, -50), pt('k2', -20, 50), ln('ax', 'k1', 'k2', true));
    run(h, { type: 'addExternal', sketch: 's', id: 'm', ref: { type: 'pattern', sources: ['l5'], transform: { type: 'mirror', axis: 'ax' } } });
    open(h);
    run(h, { type: 'removeEntity', sketch: 's', id: 'ax' });
    expect(Array.from(h.document.querySelectorAll('#panel h2')).map((e) => e.textContent)).toContain('Projections, mirrors and patterns (1)');
    expect(rowOf(h, 'Mirror')?.textContent).toContain('· no geometry');
  });

  // M4: a copy beyond the 100 a picker lists was labelled missing, and a direction offered a false repair
  // (D72: a picker lists the first 100 of the kind it asks for, so the count is 160 lines of copies)
  it('a picker names a copy it does not list as a copy, says how many it left out, and offers no repair', () => {
    const s = emptySketch('s', 's', { kind: 'base', plane: 'XY' });
    const feature: SketchFeature = { ...s, points: { a: { x: 0, y: 0 }, b: { x: 1, y: 0 } }, curves: { l: { type: 'line', a: 'a', b: 'b' } }, external: { r: { type: 'pattern', sources: ['l'], transform: { type: 'linear', direction: 'origin/y', count: 160, span: { type: 'spacing', spacing: 3 } } } } };
    expect(entryEntities(feature).some((e) => e.id === 'r/140/l')).toBe(false);
    expect(unlistedLabel(feature, 'r/140/l')).toBe('r/140/l (copy)');
    expect(unlistedLabel(feature, 'r/200/l')).toBe('r/200/l (missing)');
    const host = { feature: (id: string) => (id === 's' ? feature : undefined), nameOf: (id: string) => id } as unknown as PanelHost;
    const texts = (rows: HTMLElement[]): string[] => rows.flatMap((row) => Array.from(row.querySelectorAll('option')).map((o) => `${o.textContent}${o.disabled ? ' [disabled]' : ''}`));
    const lineRows = texts(axisRows(host, { kind: 'sketchLine', sketch: 's', line: 'r/140/l' }, ['s'], () => undefined, ''));
    expect(lineRows).toContain('r/140/l (copy)');
    expect(lineRows).toContain('… 59 more copies of r, not listed [disabled]');
    const direction = axisRows(host, { kind: 'sketchPoint', sketch: 's', point: 'r/140/a' }, ['s'], () => undefined, '', FIRST_DIRECTION);
    expect(direction.some((row) => row.textContent?.includes('is no longer in the sketch'))).toBe(false);
    const gone = axisRows(host, { kind: 'sketchPoint', sketch: 's', point: 'r/200/a' }, ['s'], () => undefined, '', FIRST_DIRECTION);
    expect(gone.some((row) => row.textContent?.includes('is no longer in the sketch'))).toBe(true);
    // round 2, finding 4: the line of an axis argument of a query did not say how many it left out
    const form = { host, state: { document: { features: [feature] }, evaluation: { features: { s: {} }, bodies: {} } }, armed: undefined, arm: () => undefined, set: () => undefined, get: () => undefined, title: (_spec: unknown, name: string) => name } as unknown as Form;
    const queryLines = texts(CONTROLS.axis({ kind: 'axis' }, { kind: 'sketchLine', sketch: 's', line: 'r/140/l' }, ['about'], form, {}));
    expect(queryLines).toContain('r/140/l (copy)');
    expect(queryLines).toContain('… 59 more copies of r, not listed [disabled]');
  });

  // M6: a full turn given as an expression was sent as an angle, the last copy on the source
  it('the circular tool takes 2 * pi and deg(360) as a full turn, and another angle as an angle; undo removes the entry; an angle over a parameter follows it', async () => {
    const h = (harness = await startApp());
    run(h, sketch(), ...line(h, 5, 5));
    open(h);
    const added = (): unknown[] => Object.values(sketchOf(h).external).map((ref) => (ref.type === 'pattern' ? ref.transform : undefined));
    for (const [angle, span] of [
      ['2 * pi', { type: 'full' }],
      ['deg(360)', { type: 'full' }],
      ['90', { type: 'angle', angle: Math.PI / 2 }],
    ] as const) {
      h.press('toolbar', 'Select');
      h.click(at(15, 5));
      h.press('toolbar', 'Circular pattern');
      h.type(h.field('Angle'), angle, true);
      h.click(at(0.2, 0.1));
      const transform = added().at(-1) as { span: unknown };
      expect(transform.span).toEqual(span);
    }
    expect(fullTurn('2 * pi', [])).toBe(true);
    expect(fullTurn('deg(-360)', [])).toBe(true);
    expect(fullTurn('deg(359)', [])).toBe(false);
    // undo after the tool: the last entry goes
    const count = added().length;
    h.key('z', { ctrlKey: true });
    expect(added()).toHaveLength(count - 1);
    // round 2, nit 3: an angle that names a parameter was made `full`, and lost the parameter; it is
    // the angle it is, and the pattern follows the parameter
    expect(fullTurn('turn', [{ name: 'turn', expr: '2 * pi' }])).toBe(false);
    run(h, { type: 'setParameter', name: 'sweep', expr: '2 * pi' });
    h.press('toolbar', 'Select');
    h.click(at(15, 5));
    h.press('toolbar', 'Circular pattern');
    h.type(h.field('Angle'), 'sweep', true);
    h.click(at(0.2, 0.1));
    const entry = Object.keys(sketchOf(h).external).at(-1) as string;
    expect((entryInput(sketchOf(h), entry) as { transform: unknown }).transform).toMatchObject({ type: 'circular', span: { type: 'angle', angle: 'sweep' } });
    run(h, { type: 'setParameter', name: 'sweep', expr: 'pi' });
    expect((sketchOf(h).external[entry] as { transform: { span: { angle: number } } }).transform.span.angle).toBeCloseTo(Math.PI, 12);
  });

  // a form change the engine refuses is said with the engine's message
  it('a refused change of the form says the message of the engine', async () => {
    const h = (harness = await startApp());
    run(h, sketch(), ...line(h, 5, 5));
    run(h, { type: 'addExternal', sketch: 's', id: 'p', ref: { type: 'pattern', sources: ['l5'], transform: { type: 'linear', direction: 'origin/x', count: 3, span: { type: 'spacing', spacing: 30 } } } });
    open(h);
    rowOf(h, 'Linear pattern')?.querySelector<HTMLElement>('.name')?.click();
    h.type(h.field('Count'), '201', true);
    expect(status(h)).toMatch(/count/);
    expect((sketchOf(h).external.p as { transform: { count: number } }).transform.count).toBe(3);
  });
});

describe('the import of an outline in the app: the review of the implementation of 6f (D72)', () => {
  const status = (h: Harness): string => h.document.getElementById('status')?.textContent ?? '';
  const panel = (h: Harness): string => h.document.getElementById('panel')?.textContent ?? '';
  const sketchOf = (h: Harness): SketchFeature => h.engine.getState().document.features.find((f) => f.id === 's') as SketchFeature;
  const until = async (condition: () => boolean, what: string): Promise<void> => {
    for (let i = 0; i < 200 && !condition(); i++) await new Promise((done) => setTimeout(done, 5));
    if (!condition()) throw new Error(`waited in vain for ${what}`);
  };
  const choose = async (h: Harness, id: string, name: string, text: string): Promise<void> => {
    const input = h.document.getElementById(id) as HTMLInputElement;
    const FileOf = (h.document.defaultView as unknown as { File: typeof File }).File;
    Object.defineProperty(input, 'files', { value: [new FileOf([text], name)], configurable: true });
    const before = panel(h);
    h.type(input, '', true);
    await until(() => panel(h) !== before, 'the file to be read');
  };
  const sketch = async (): Promise<Harness> => {
    const h = (harness = await startApp());
    h.engine.execute({ type: 'addFeature', feature: emptySketch('s', 'Skica 1', { kind: 'base', plane: 'XY' }) } as Command);
    h.row('Skica 1').dispatchEvent(new (h.document.defaultView as unknown as typeof globalThis).MouseEvent('dblclick'));
    return h;
  };
  const svg = (body: string): string => `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100">${body}</svg>`;

  // M6: the checkbox read only the curves that go, so a control point of a spline with fewer points
  // and an arc read as a circle were not offered and Replace was refused by the engine
  it('M6: Replace file… offers the constraints on a control point that goes and on an entity that changes its kind', async () => {
    const h = await sketch();
    await choose(h, 'outline-file', 'part.svg', svg('<path d="M0 0 C0 10 10 10 10 0 S20 -10 20 0"/><path d="M50 0 A5 5 0 0 1 60 0"/>'));
    h.press('panel', 'Place');
    expect(Object.keys((sketchOf(h).external.part as SketchOutline).curves)).toEqual(['s1', 's2', 'a1']);
    h.engine.execute({ type: 'batch', commands: [{ type: 'addPoint', sketch: 's', id: 'p', x: 0, y: 0 }, { type: 'addPoint', sketch: 's', id: 'q', x: 1, y: 1 }, { type: 'addConstraint', sketch: 's', id: 'k1', constraint: { type: 'coincident', a: 'p', b: 'part/s2/3' } }, { type: 'addConstraint', sketch: 's', id: 'k2', constraint: { type: 'pointOnCurve', point: 'q', curve: 'part/a1' } }] } as Command);
    // the revised file: the second spline is a quadratic of three points, and the arc nearly a whole
    // turn, its gap under the weld, read as a circle that keeps the ID `a1`
    await choose(h, 'outline-file-part', 'part.svg', svg('<path d="M0 0 C0 10 10 10 10 0 Q15 -10 20 0"/><path d="M50 0 A5 5 0 1 1 50.001 0"/>'));
    expect(panel(h)).toContain('1 circle');
    expect(panel(h)).toContain('Remove the constraints that hold what goes (k1, k2)');
  });

  // M7: the weld field showed 0.01 by a literal and kept a value it did not take
  it('M7: a weld out of its range is said, and the field shows the weld the file is read with', async () => {
    const h = await sketch();
    await choose(h, 'outline-file', 'sq.svg', svg('<rect width="10" height="10"/>'));
    const weld = Array.from(h.document.querySelectorAll<HTMLInputElement>('#panel input.value')).find((input) => input.title.startsWith('mm: an open end'));
    if (!weld) throw new Error('no weld field');
    expect(weld.value).toBe('0.01');
    h.type(weld, '5', true);
    expect(status(h)).toContain('The weld is a number of 0 to 1 mm');
    const after = Array.from(h.document.querySelectorAll<HTMLInputElement>('#panel input.value')).find((input) => input.title.startsWith('mm: an open end'));
    expect(after?.value).toBe('0.01');
  });

  // the picker limit: the centres of the circles and arcs of an outline come before its other points
  it('a point picker over an outline of many lines lists its circle and arc centres first', () => {
    const s = emptySketch('s', 's', { kind: 'base', plane: 'XY' });
    const curves: Record<string, unknown> = {};
    for (let i = 1; i <= 150; i++) curves[`l${i}`] = { type: 'line', a: [i * 3, 0], b: [i * 3 + 1, 0] };
    curves.a1 = { type: 'arc', center: [0, 50], start: [5, 50], end: [0, 55] };
    for (let i = 1; i <= 3; i++) curves[`c${i}`] = { type: 'circle', center: [i * 10, 20], radius: 1 };
    const feature = { ...s, external: { o: { type: 'outline', curves, x: 0, y: 0, turn: 0, anchor: 'origin', regions: true } } } as unknown as SketchFeature;
    const points = entryEntities(feature, (kind) => kind === 'point').map((entity) => entity.id);
    expect(points.slice(0, 4)).toEqual(['o/a1/center', 'o/c1/center', 'o/c2/center', 'o/c3/center']);
    expect(points).toHaveLength(100);
  });
});

describe('the selection for the AI: the review of D74', () => {
  const DISTANCE = 'Distance (mm or an expression; negative = against the normal)';
  const at = (x: number, y: number, z = 0) => client([x, y, z]);
  // the selection as the operation get_selection gets it from the app, rounded as it rounds
  const selection = (h: Harness): AppSelection => JSON.parse(JSON.stringify((h.app as { selection(): AppSelection }).selection(), (_, value) => (typeof value === 'number' ? Math.round(value * 1e6) / 1e6 + 0 : value)));
  // a plate 40 × 30 × 10 (e1), a pin r5 × 10 at (90, 15) (e2), a block 30..60 × 10..25 × 8 (e3)
  const threeBodies = async (): Promise<Harness> => {
    const h = (harness = await startApp());
    h.press('toolbar', 'Sketch');
    h.press('panel', 'XY');
    h.press('toolbar', 'Rectangle');
    h.click(at(0, 0));
    h.click(at(40, 30));
    h.press('toolbar', 'Circle');
    h.click(at(90, 15));
    h.click(at(95, 15));
    h.press('toolbar', 'Finish sketch');
    h.press('toolbar', 'Extrude');
    h.click(at(20, 15));
    h.press('panel', 'OK');
    h.press('toolbar', 'Extrude');
    h.click(at(90, 15));
    h.press('panel', 'OK');
    h.press('toolbar', 'Sketch');
    h.press('panel', 'XY');
    h.press('toolbar', 'Rectangle');
    h.click(at(30, 10));
    h.click(at(60, 25));
    h.press('toolbar', 'Finish sketch');
    h.press('toolbar', 'Extrude');
    h.type(h.field(DISTANCE), '8');
    h.press('panel', 'OK');
    return h;
  };
  const TOP = { body: 'e1', face: { feature: 'e1', role: 'endCap' }, planar: true, normal: [0, 0, 1] };

  // the click named the edge the full pick finds, while the click took the face (a plane was awaited)
  it('the hit of a click is what the click selected: no edge while a feature waits for its plane', async () => {
    const h = await threeBodies();
    h.press('toolbar', 'Sketch');
    h.click(at(20, 1, 10)); // the top of the plate, 1 mm from its front edge
    const s = selection(h);
    expect(s.mode).toMatchObject({ kind: 'sketch' });
    expect(s.click).toEqual({ point: [20, 1, 10], hit: TOP });
  });

  // the click kept naming a body an undo had taken away, and its mark stayed
  it('a click on what is gone is stale: only its point, and the mark leaves the view', async () => {
    const h = await threeBodies();
    h.click(at(92, 15, 10)); // the rim of the top of the pin
    expect(selection(h).click?.hit).toMatchObject({ body: 'e2', kind: 'circle' });
    const point = selection(h).click?.point;
    for (let i = 0; i < 5; i++) h.key('z', { ctrlKey: true });
    expect(h.engine.getState().document.features.map((f) => f.id)).toEqual(['s1']);
    expect(selection(h).click).toEqual({ point, stale: true });
    expect(h.view.marked).toBeUndefined();
    // a redo does not bring it back: the click was read as gone
    h.key('z', { ctrlKey: true, shiftKey: true });
    expect(selection(h).click).toEqual({ point, stale: true });
  });

  // the AI's new_document is a command, not a load: the click is stale then (the bridge removes it, app.test.ts)
  it('a document emptied by a command past the app: the click is stale', async () => {
    const h = await threeBodies();
    h.click(at(20, 15, 10));
    expect(callTool(h.engine, 'new_document', { discard: true }).ok).toBe(true);
    expect(selection(h).click).toEqual({ point: [20, 15, 10], stale: true });
    expect(h.view.marked).toBeUndefined();
  });

  // the point and the normal were only where the view drew them; a pose about X turns the normal
  it('under a pose the point and the normal of a face and the point of an edge are given as modelled too', async () => {
    const h = await threeBodies();
    outside(h, {
      type: 'batch',
      commands: [
        { type: 'setLink', id: 'base', bodies: ['e1'] },
        { type: 'setLink', id: 'arm', bodies: ['e3'] },
        { type: 'setJoint', id: 'hinge', joint: { type: 'revolute', parent: 'base', child: 'arm', axis: { kind: 'base', axis: 'X' }, lower: -Math.PI, upper: Math.PI, value: Math.PI / 4 } as never },
      ],
    });
    // an eighth of a turn about X takes (y, z) to (y − z, y + z) / √2: the top of the block (z = 8) faces (0, −1, 1) / √2
    const turned = (x: number, y: number, z: number) => at(x, (y - z) * Math.SQRT1_2, (y + z) * Math.SQRT1_2);
    const c = Math.round(Math.SQRT1_2 * 1e6) / 1e6;
    h.click(turned(45, 17.5, 8));
    const face = selection(h).click;
    expect(face).toMatchObject({ hit: { body: 'e3', face: { feature: 'e3', role: 'endCap' }, planar: true, normal: [0, -c, c] }, pose: { hinge: 0.785398 }, modelled: { point: [45, 17.5, 8], normal: [0, 0, 1] } });
    expect(face?.point).toEqual([45, Math.round(9.5 * Math.SQRT1_2 * 1e6) / 1e6, Math.round(25.5 * Math.SQRT1_2 * 1e6) / 1e6]);
    // the edge of that face at x = 30
    h.click(turned(30, 17.5, 8));
    const edge = selection(h).click;
    expect(edge?.hit).toMatchObject({ body: 'e3', kind: 'line' });
    expect(edge?.modelled).toEqual({ point: [30, 17.5, 8] });
    // a plane is not posed: no note
    h.click({ x: -20, y: 4 });
    expect(selection(h).click).toEqual({ point: [-23, 0, 10], hit: { plane: { kind: 'base', plane: 'XZ' }, normal: [0, -1, 0] } });
  });

  // a click in a form named a body of its preview as if the document had it
  it('a click on the preview of a form says so, and is stale once the form is cancelled', async () => {
    const h = await threeBodies();
    h.press('toolbar', 'Extrude'); // the region of the block's sketch, which the form takes at once
    h.type(h.field(DISTANCE), '30');
    h.timers();
    h.click(at(45, 17, 30)); // the top of the preview
    const s = selection(h);
    expect(s.mode).toMatchObject({ kind: 'form', type: 'extrude', editing: false });
    expect(s.click).toMatchObject({ point: [45, 17, 30], hit: { body: 'e4', face: { feature: 'e4', role: 'endCap' } }, preview: true });
    h.press('panel', 'Cancel');
    expect(selection(h).click).toEqual({ point: [45, 17, 30], stale: true });
  });

  // second round: a click in the form of a feature being edited was called a preview, and a click
  // on a preview turned stale after OK
  it('a click on the preview is an ordinary hit once the form is confirmed, and editing a feature is no preview', async () => {
    const h = await threeBodies();
    h.press('toolbar', 'Extrude');
    h.type(h.field(DISTANCE), '30');
    h.timers();
    h.click(at(45, 17, 30));
    expect(selection(h).click).toMatchObject({ preview: true });
    h.press('panel', 'OK');
    const after = selection(h).click;
    expect(after).toMatchObject({ point: [45, 17, 30], hit: { body: 'e4', face: { feature: 'e4', role: 'endCap' } } });
    expect(after?.preview).toBeUndefined();
    expect(after?.stale).toBeUndefined();
    // the same feature opened again: its body is in the document
    const name = (h.engine.getState().document.features.find((feature) => feature.id === 'e4') as { name: string }).name;
    h.row(name).dispatchEvent(new (h.document.defaultView as unknown as { MouseEvent: typeof MouseEvent }).MouseEvent('dblclick'));
    h.timers();
    expect(selection(h).mode).toMatchObject({ kind: 'form', editing: true });
    h.click(at(45, 17, 30));
    const edited = selection(h).click;
    expect(edited?.hit).toMatchObject({ body: 'e4' });
    expect(edited?.preview).toBeUndefined();
  });

  // a sketch seen edge-on dropped the body the click hit
  it('in a sketch whose plane the ray does not meet, the hit stays without the point in the sketch', () => {
    const solid = { positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), triangles: new Uint32Array([0, 1, 2]), faceIds: new Uint32Array([0]) };
    const name = { feature: 'b', role: 'endCap' } as const;
    const state = { document: { mechanism: { links: {}, joints: {} } }, evaluation: { bodies: { b: { solid, edges: [], faces: [{ id: 0, planar: true }] } }, faceNames: [name] } } as unknown as EngineState;
    const host: SpotHost = {
      view: () => state,
      pose: () => () => ({}),
      shownMechanism: () => undefined,
      sketch: { kind: 'sketch', id: 's', tool: 'select', clicks: [], selection: [] },
      sketchContext: () => ({ frame: { origin: [0, 0, 0], x: [1, 0, 0], y: [0, 0, 1], normal: [0, -1, 0] } }) as SketchContext,
      pick: () => ({ kind: 'face', body: 'b', faceId: 0, name, planar: true }),
      planePoint: () => undefined,
      pixelSize: () => 1,
    };
    const view = { pickBody: () => ({ body: 'b', triangle: 0, point: [0.2, 0.2, 0] as [number, number, number], depth: 1 }), projector: () => () => ({ x: 0, y: 0, depth: 0 }) };
    expect(spotAt(host, view, { clientX: 0, clientY: 0 })).toEqual({ point: [0.2, 0.2, 0], hit: { body: 'b', face: name, planar: true, normal: [0, 0, 1] } });
  });
});

// The external reviews read on 2026-11-30 (codex 13, 14, 18, 27, 34 and 35): a file is read with a
// wait and was then used for whatever document was open by then, and a form of the mechanism
// outlived its document.
describe('the reviews of 2026-11-30: a document replaced under a file being read or a form', () => {
  // a file whose read the test finishes when it likes
  const slowFile = (name: string, text: string) => {
    let release = (): void => undefined;
    const gate = new Promise<void>((done) => (release = done));
    const file = { name, text: async () => (await gate, text), arrayBuffer: async () => (await gate, new TextEncoder().encode(text).buffer) };
    return { file: file as unknown as File, release };
  };
  const quick = (name: string, text: string): File => ({ name, text: async () => text, arrayBuffer: async () => new TextEncoder().encode(text).buffer }) as unknown as File;
  const unreadable = (name: string): File => {
    const fail = async (): Promise<never> => {
      throw new Error('The file could not be read');
    };
    return { name, text: fail, arrayBuffer: fail } as unknown as File;
  };
  const documentWith = (parameter: string, more: object = {}): string => JSON.stringify({ ...emptyDocument(), parameters: [{ name: parameter, expr: '1' }], ...more });
  const open = (h: Harness, file: File): Promise<void> => {
    const input = h.document.querySelector('#toolbar input[type=file]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    return (h.app as unknown as { open(input: HTMLInputElement): Promise<void> }).open(input);
  };
  const parameters = (h: Harness): string[] => h.engine.getState().document.parameters.map((p) => p.name);
  const status = (h: Harness): string => h.document.getElementById('status')?.textContent ?? '';
  const facet = (...v: number[][]): string => `facet normal 0 0 0\nouter loop\n${v.map((p) => `vertex ${p.join(' ')}`).join('\n')}\nendloop\nendfacet\n`;
  const [o, x, y, z] = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const STL = `solid part\n${facet(o, y, x)}${facet(o, x, z)}${facet(o, z, y)}${facet(x, y, z)}endsolid part\n`;
  const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="10mm" height="10mm" viewBox="0 0 10 10"><rect width="10" height="5"/></svg>';
  const host = (h: Harness): SketchHost => h.app as unknown as SketchHost;
  // the app with `mode` as its open sketch
  const sketching = (h: Harness, mode: SketchMode | undefined): SketchHost => Object.create(h.app as object, { sketch: { get: () => mode } }) as SketchHost;
  const disc = (id: string, start: number): Command => ({ type: 'addFeature', feature: { id, name: id, suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [{ outerLoop: ['k'] }] }, extent: { type: 'distance', start, distance: 10 }, operation: 'new' } });
  // a sketch with a circle and discs over it: the panel of the mechanism needs a body
  const discs = (h: Harness, ...more: Command[]): void => {
    const made = h.engine.execute({
      type: 'batch',
      commands: [{ type: 'addFeature', feature: emptySketch('s', 's', { kind: 'base', plane: 'XY' }) }, { type: 'addCurve', sketch: 's', id: 'k', curve: { type: 'circle', center: 'origin' }, radius: 5 }, disc('e', 0), disc('f', 20), ...more],
    });
    if (!made.ok) throw new Error(made.error.message);
  };

  // codex 13: the file read last was opened, over a document opened or made after it was chosen
  it('of two files chosen by Open the one chosen last is opened, and New ends an Open that still reads', async () => {
    const h = (harness = await startApp());
    const a = slowFile('a.json', documentWith('A'));
    const first = open(h, a.file);
    await open(h, quick('b.json', documentWith('B')));
    h.engine.execute({ type: 'setParameter', name: 'edited', expr: '2' });
    a.release();
    await first;
    expect(parameters(h)).toEqual(['B', 'edited']);
    expect(h.engine.getState().canUndo).toBe(true); // a load would have taken the undo history with it
    expect(status(h)).toBe('Document loaded.');
    const c = slowFile('c.json', documentWith('C'));
    const third = open(h, c.file);
    h.press('toolbar', 'New');
    c.release();
    await third;
    expect(parameters(h)).toEqual([]);
    expect(status(h)).toBe('New document.');
    // a read that fails after the Open was replaced says nothing over the line of what replaced it
    let fail = (): void => undefined;
    const broken = { name: 'd.json', text: () => new Promise<string>((_, reject) => (fail = () => reject(new Error('The file could not be read')))) } as unknown as File;
    const fourth = open(h, broken);
    await open(h, quick('e.json', documentWith('E')));
    fail();
    await fourth;
    expect([parameters(h), status(h)]).toEqual([['E'], 'Document loaded.']);
    // the first of two finishes first and the second cannot be loaded: the first stands, the error is said
    await open(h, quick('f.json', documentWith('F')));
    await open(h, quick('bad.json', '{not json'));
    expect(parameters(h)).toEqual(['F']);
    expect(status(h)).toMatch(/^The file cannot be opened: /);
  });

  // codex 34: a revision of a stored part, a mesh and an outline read for one document changed the next
  it('a file read for a document that was replaced meanwhile is not used for the one open now', async () => {
    const h = (harness = await startApp());
    const part = (parameter: string) => ({ ...emptyDocument(), parameters: [{ name: parameter, expr: '1' }] });
    h.engine.execute({ type: 'addDocument', id: 'part', document: part('ofA') as never });
    const revision = slowFile('revision.json', JSON.stringify(part('revised')));
    const replacing = readDocumentFile(host(h), revision.file, 'part');
    await open(h, quick('b.json', documentWith('B', { documents: { part: { document: part('ofB') } } })));
    revision.release();
    expect(await replacing).toBeUndefined();
    expect(h.engine.getState().document.documents.part.document.parameters.map((p) => p.name)).toEqual(['ofB']);
    expect(status(h)).toBe('revision.json was read for the document that was open before; nothing was changed. Choose the file again for this one.');
    expect(h.engine.getState().canUndo).toBe(false);

    const mesh = slowFile('partA.stl', STL);
    const importing = importFile(host(h), mesh.file);
    h.press('toolbar', 'New');
    mesh.release();
    expect(await importing).toBeUndefined();
    expect(Object.keys(h.engine.getState().document.meshes)).toEqual([]);

    const mode = { id: 's' } as SketchMode;
    const outline = slowFile('board.svg', SVG);
    const reading = openOutline(sketching(h, mode), mode, outline.file);
    h.press('toolbar', 'New');
    outline.release();
    await reading;
    expect(mode.outline).toBeUndefined();
    // the sketch left while its file was read (the document is the same one)
    await openOutline(sketching(h, undefined), mode, quick('board.svg', SVG));
    expect([mode.outline, status(h)]).toEqual([undefined, 'board.svg was read for a sketch that is no longer open. Choose the file again in the sketch.']);

    // with the document left alone each of them is read as before
    expect(await importFile(host(h), quick('partA.stl', STL))).toBe('partA');
    expect(await readDocumentFile(host(h), quick('kit.json', JSON.stringify(part('p'))))).toBe('kit');
    await openOutline(sketching(h, mode), mode, quick('board.svg', SVG));
    expect(mode.outline).toMatchObject({ file: 'board.svg', outcome: { ok: true } });
  });

  // codex 35: a read that failed was an unhandled rejection, with nothing in the status bar
  it('a file that cannot be read is said with its name and the reason, by every reader', async () => {
    const h = (harness = await startApp());
    await open(h, unreadable('gone.json'));
    expect(status(h)).toBe('gone.json cannot be read: The file could not be read');
    expect(await importFile(host(h), unreadable('gone.stl'))).toBeUndefined();
    expect(status(h)).toBe('gone.stl cannot be read: The file could not be read');
    expect(await readDocumentFile(host(h), unreadable('part.json'))).toBeUndefined();
    expect(status(h)).toBe('part.json cannot be read: The file could not be read');
    const mode = { id: 's' } as SketchMode;
    await openOutline(sketching(h, mode), mode, unreadable('board.svg'));
    expect([status(h), mode.outline]).toEqual(['board.svg cannot be read: The file could not be read', undefined]);
  });

  // codex 14: the selection in the view went with a load that failed, and the same file could not be chosen again
  it('an Open that fails leaves the selection in the view, and the file can be chosen again', async () => {
    const h = (harness = await startApp());
    h.engine.execute({
      type: 'batch',
      commands: [
        { type: 'addFeature', feature: emptySketch('s', 's', { kind: 'base', plane: 'XY' }) },
        { type: 'addCurve', sketch: 's', id: 'k', curve: { type: 'circle', center: 'origin' }, radius: 20 },
        { type: 'addFeature', feature: { id: 'e', name: 'e', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [{ outerLoop: ['k'] }] }, extent: { type: 'distance', start: 0, distance: 10 }, operation: 'new' } },
      ],
    });
    h.click(client([0, 0, 10])); // the top face
    const app = h.app as unknown as { selected?: unknown };
    const selected = app.selected;
    expect(selected).toMatchObject({ kind: 'face', name: { feature: 'e', role: 'endCap' } });
    const input = h.document.querySelector('#toolbar input[type=file]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [quick('bad.json', '{not json')], configurable: true });
    await (h.app as unknown as { open(input: HTMLInputElement): Promise<void> }).open(input);
    expect(status(h)).toMatch(/^The file cannot be opened: /);
    expect(app.selected).toBe(selected);
    // the toolbar is drawn again, with an input that holds no file: the same file can be chosen
    expect(h.document.querySelector('#toolbar input[type=file]')).not.toBe(input);
  });

  // codex 18: the form of a link of the old document was confirmed into the new one
  it('a form of the mechanism goes with its document: New, Open, and a load that fails brings it back', async () => {
    const h = (harness = await startApp());
    const forms = (): number => h.document.querySelectorAll('#panel button.primary').length;
    discs(h);
    h.press('panel', 'New link');
    h.type(h.field('Name (empty: the ID)'), 'From document A');
    expect(forms()).toBe(1);
    h.press('toolbar', 'New');
    expect(() => h.field('Name (empty: the ID)')).toThrow();
    expect(forms()).toBe(0);
    expect(h.engine.getState().document.mechanism.links).toEqual({});
    // a load that fails restores the form with what was typed
    discs(h);
    h.press('panel', 'New link');
    h.type(h.field('Name (empty: the ID)'), 'Kept');
    await open(h, quick('bad.json', '{not json'));
    expect((h.field('Name (empty: the ID)') as HTMLInputElement).value).toBe('Kept');
    await open(h, quick('b.json', documentWith('B')));
    expect(() => h.field('Name (empty: the ID)')).toThrow();
    expect(forms()).toBe(0);
  });

  // codex 27: setLink and setJoint make and change, so a new one under a taken ID replaced the other
  it('a new link or joint under an ID the mechanism has is refused; the form stays', async () => {
    const h = (harness = await startApp());
    discs(h, { type: 'setLink', id: 'Base', name: 'Original', bodies: ['e'] }, { type: 'setLink', id: 'Arm', bodies: ['f'] }, { type: 'setJoint', id: 'J', joint: { type: 'revolute', name: 'Keep', parent: 'Base', child: 'Arm', axis: { kind: 'base', axis: 'Z' }, lower: -1, upper: 1, value: 0.5 } });
    const before = h.engine.getState().document.mechanism;
    h.press('panel', 'New link');
    h.type(h.field('ID'), 'Base');
    h.type(h.field('Name (empty: the ID)'), 'New');
    h.press('panel', 'OK');
    expect(status(h)).toContain('The mechanism has a link "Base" already: give the new link another ID, or edit that one.');
    expect((h.field('ID') as HTMLInputElement).value).toBe('Base');
    h.press('panel', 'Cancel');
    h.press('panel', 'New joint');
    h.type(h.field('ID'), 'J');
    h.press('panel', 'OK');
    expect(status(h)).toContain('The mechanism has a joint "J" already: give the new joint another ID, or edit that one.');
    expect(h.engine.getState().document.mechanism).toBe(before);
    // a link removed while its form was open is not made again by the form
    (h.document.querySelector('#panel .mech-link button') as HTMLButtonElement).click();
    expect((h.field('ID') as HTMLInputElement).disabled).toBe(true);
    outside(h, { type: 'batch', commands: [{ type: 'removeJoint', id: 'J' }, { type: 'removeLink', id: 'Base' }] });
    h.press('panel', 'OK');
    expect(status(h)).toContain('is no longer in the mechanism; cancel the form.');
    expect(Object.keys(h.engine.getState().document.mechanism.links)).toEqual(['Arm']);
    outside(h, { type: 'setLink', id: 'Base', bodies: ['e'] });
    // with a free ID the same form makes the link
    h.press('panel', 'Cancel');
    h.press('panel', 'New link');
    h.type(h.field('ID'), 'Third');
    h.press('panel', 'OK');
    expect(Object.keys(h.engine.getState().document.mechanism.links).sort()).toEqual(['Arm', 'Base', 'Third']);
  });

  // the AI replaces the document as New and Open do: a load, and new_document
  it('a document loaded or emptied by the AI ends a file being read and a form of the mechanism', async () => {
    const bridge = await startBridge(0);
    bridgeUrl.value = `http://127.0.0.1:${bridge.port}`;
    try {
      const h = (harness = await startApp());
      h.press('toolbar', 'AI');
      await vi.waitFor(() => expect(bridge.connected() && status(h).startsWith('Connected')).toBe(true));
      h.engine.execute({ type: 'setParameter', name: 'A', expr: '1' });
      let mesh = slowFile('partA.stl', STL);
      let importing = importFile(host(h), mesh.file);
      expect(await bridge.call('_load', { json: documentWith('B') })).toMatchObject({ ok: true });
      mesh.release();
      expect(await importing).toBeUndefined();
      expect(Object.keys(h.engine.getState().document.meshes)).toEqual([]);
      // new_document: the form of a link that was open, and a mesh being read
      discs(h);
      h.press('panel', 'New link');
      mesh = slowFile('partB.stl', STL);
      importing = importFile(host(h), mesh.file);
      expect(await bridge.call('new_document', { discard: true })).toMatchObject({ ok: true });
      mesh.release();
      expect(await importing).toBeUndefined();
      expect(() => h.field('Name (empty: the ID)')).toThrow();
      expect(h.engine.getState().document).toMatchObject({ parameters: [], meshes: {}, mechanism: { links: {} } });
      h.press('toolbar', 'AI: connected');
      await vi.waitFor(() => expect(bridge.connected()).toBe(false));
    } finally {
      bridgeUrl.value = '';
      await bridge.close();
    }
  });
});

describe('the reviews of 2026-11-30: MCP and the interface for the AI', () => {
  const DISTANCE = 'Distance (mm or an expression; negative = against the normal)';
  const at = (x: number, y: number, z = 0) => client([x, y, z]);
  const selection = (h: Harness): AppSelection => (h.app as { selection(): AppSelection }).selection();

  // carbon 24: the pointer over the preview of a form never said `preview`
  it('the pointer over the preview of a new feature says so, as the click does', async () => {
    const h = (harness = await startApp());
    h.press('toolbar', 'Sketch');
    h.press('panel', 'XY');
    h.press('toolbar', 'Rectangle');
    h.click(at(0, 0));
    h.click(at(40, 30));
    h.press('toolbar', 'Finish sketch');
    h.press('toolbar', 'Extrude');
    h.type(h.field(DISTANCE), '20');
    h.timers();
    h.move(at(20, 15, 20)); // the top of the preview
    const s = selection(h);
    expect(s.mode).toMatchObject({ kind: 'form', type: 'extrude', editing: false });
    expect(s.pointer).toMatchObject({ hit: { body: 'e1', face: { feature: 'e1', role: 'endCap' } }, preview: true });
    h.press('panel', 'OK');
    expect(selection(h).pointer?.preview).toBeUndefined();
  });

  // carbon 24: a plane a form previews, and a face or an edge a pattern or a combine copies onto a
  // body of the document, were not said to be previews
  it('a plane and the copies of the previewed feature are named by it', () => {
    const plane = { point: [0, 0, 5] as Vec3, hit: { plane: { kind: 'plane' as const, feature: 'p1' }, normal: [0, 0, 1] as Vec3 } };
    expect(namesFeature(plane, 'p1')).toBe(true);
    expect(namesFeature(plane, 'p2')).toBe(false);
    expect(namesFeature({ ...plane, hit: { plane: { kind: 'base', plane: 'XY' }, normal: [0, 0, 1] } }, 'p1')).toBe(false);
    const copied = { feature: 'h1', role: 'holeWall', copy: [{ pattern: 'pat1', index: 2 }] } as unknown as FaceName;
    const top = { feature: 'e1', role: 'endCap' } as unknown as FaceName;
    const face = { point: [0, 0, 0] as Vec3, hit: { body: 'e1', face: copied, planar: false, normal: [1, 0, 0] as Vec3 } };
    expect(namesFeature(face, 'pat1')).toBe(true);
    expect(namesFeature(face, 'pat2')).toBe(false);
    expect(namesFeature({ point: [0, 0, 0], hit: { body: 'e1', edge: { a: top, b: copied }, kind: 'circle' } }, 'pat1')).toBe(true);
    expect(namesFeature({ point: [0, 0, 0], hit: { body: 'e1', face: top, planar: true, normal: [0, 0, 1] } }, 'pat1')).toBe(false);
  });
});

describe('the reviews of 2026-11-30: the forms and the display of the app', () => {
  const status = (h: Harness): string => h.document.getElementById('status')?.textContent ?? '';
  const exec = (h: Harness, ...commands: Command[]): void => {
    const result = h.engine.execute({ type: 'batch', commands });
    if (!result.ok) throw new Error(result.error.message);
  };
  const disc = (id: string, start: number): Command => ({ type: 'addFeature', feature: { id, name: id, suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [{ outerLoop: ['k'] }] }, extent: { type: 'distance', start, distance: 10 }, operation: 'new' } });
  const sketch: Command[] = [
    { type: 'addFeature', feature: emptySketch('s', 's', { kind: 'base', plane: 'XY' }) },
    { type: 'addCurve', sketch: 's', id: 'k', curve: { type: 'circle', center: 'origin' }, radius: 5 },
  ];
  const checkbox = (h: Harness, text: string): HTMLInputElement => {
    const label = Array.from(h.document.querySelectorAll<HTMLLabelElement>('#panel label.check')).find((candidate) => candidate.textContent === text);
    if (!label) throw new Error(`no checkbox "${text}"`);
    return label.querySelector('input') as HTMLInputElement;
  };
  const boxes = (h: Harness): string[] => Array.from(h.document.querySelectorAll<HTMLLabelElement>('#panel label.check')).map((label) => `${(label.querySelector('input') as HTMLInputElement).checked ? '[x]' : '[ ]'} ${label.textContent}`);

  // X38
  it('the insert form lists a chosen body a revision dropped, so that it can be unticked', async () => {
    const h = (harness = await startApp());
    const box = (id: string, start: number) => ({ id, name: id, suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [{ outerLoop: ['c'] }] }, extent: { type: 'distance', start, distance: 2 }, operation: 'new' });
    const s = { ...emptySketch('s', 'S', { kind: 'base', plane: 'XY' }), curves: { c: { type: 'circle', center: 'origin' } }, radii: { c: 5 } };
    const both = { ...emptyDocument(), features: [s, box('One', 0), box('Two', 10)] };
    exec(h, { type: 'addDocument', id: 'a', document: both as never }, { type: 'addFeature', feature: { id: 'I', name: 'Part', suppressed: false, type: 'insert', document: 'a', placement: { frame: { kind: 'base', plane: 'XY' } }, bodies: ['Two'] } as never });
    exec(h, { type: 'replaceDocument', id: 'a', document: { ...both, features: [s, box('One', 0)] } as never });
    expect(h.engine.getState().evaluation.features.I.bodies).toEqual([]);
    h.row('Part').dispatchEvent(new (h.document.defaultView as unknown as typeof globalThis).MouseEvent('dblclick'));
    expect(boxes(h)).toEqual(['[ ] One', '[x] Two (missing)']);
    checkbox(h, 'Two (missing)').click();
    expect(boxes(h)).toEqual(['[ ] One']);
    // the one body there ticked: every body, no list, and with one body nothing to choose
    checkbox(h, 'One').click();
    expect(boxes(h)).toEqual([]);
    h.press('panel', 'OK');
    expect(h.engine.getState().document.features.find((f) => f.id === 'I')).not.toHaveProperty('bodies');
    expect(h.engine.getState().evaluation.features.I.bodies).toEqual(['I/One']);
    // two bodies there and a list of one of them and one gone: ticking the other and unticking it
    // again keeps the list (dropped, it would bring in every body)
    const three = { ...emptyDocument(), features: [s, box('One', 0), box('Two', 10), box('Three', 20)] };
    exec(h, { type: 'addDocument', id: 'b', document: three as never }, { type: 'addFeature', feature: { id: 'J', name: 'Kit', suppressed: false, type: 'insert', document: 'b', placement: { frame: { kind: 'base', plane: 'XY' } }, bodies: ['One', 'Three'] } as never });
    exec(h, { type: 'replaceDocument', id: 'b', document: { ...three, features: [s, box('One', 0), box('Two', 10)] } as never });
    h.row('Kit').dispatchEvent(new (h.document.defaultView as unknown as typeof globalThis).MouseEvent('dblclick'));
    expect(boxes(h)).toEqual(['[x] One', '[ ] Two', '[x] Three (missing)']);
    checkbox(h, 'Two').click();
    expect(boxes(h)).toEqual(['[x] One', '[x] Two', '[x] Three (missing)']);
    checkbox(h, 'Two').click();
    expect(boxes(h)).toEqual(['[x] One', '[ ] Two', '[x] Three (missing)']);
    h.press('panel', 'OK');
    expect(h.engine.getState().document.features.find((f) => f.id === 'J')).toMatchObject({ bodies: ['One', 'Three'] });
    // the gone body keeps the insertion in error until it is unticked; Two did not come in
    expect(h.engine.getState().evaluation.features.J).toMatchObject({ status: 'error', bodies: [] });
  });

  // X06
  it('Combine opens with one body and a pattern of it, and takes every copy of the pattern as the tool', async () => {
    const h = (harness = await startApp());
    h.press('toolbar', 'Combine');
    expect(status(h)).toBe('A combine needs two bodies, or a body and a pattern of a body. Create them first.');
    exec(h, ...sketch, disc('e', 0));
    h.press('toolbar', 'Combine');
    expect(status(h)).toBe('A combine needs two bodies, or a body and a pattern of a body. Create them first.');
    // a count of 1: the pattern makes no copy yet, and a combine over its copies follows a later count
    exec(h, { type: 'addFeature', feature: { id: 'P', name: 'P', suppressed: false, type: 'pattern', source: { type: 'body', body: 'e' }, transform: { type: 'linear', direction: { kind: 'base', axis: 'X' }, count: 1, span: { type: 'spacing', spacing: 20 } } } as never });
    h.press('toolbar', 'Combine');
    expect(h.document.querySelector('#panel h2:last-of-type')?.textContent).toBe('New combine');
    h.choose('Target', 'e');
    checkbox(h, 'All copies of P (0 now)').click();
    h.press('panel', 'OK');
    const combine = h.engine.getState().document.features.find((f) => f.type === 'combine');
    expect(combine).toMatchObject({ target: 'e', tools: [{ copiesOf: 'P' }] });
    expect(h.engine.getState().evaluation.features[combine?.id as string].status).not.toBe('error');
  });

  // X36
  it('a joint renamed in its form keeps the numbers nobody typed, its expressions too; another unit reads the field', async () => {
    const h = (harness = await startApp());
    exec(
      h,
      { type: 'setParameter', name: 'reach', expr: '0.0000123456789' },
      ...sketch,
      disc('e', 0),
      disc('f', 20),
      { type: 'setLink', id: 'A', bodies: ['e'] },
      { type: 'setLink', id: 'B', bodies: ['f'] },
      { type: 'setJoint', id: 'J', joint: { type: 'prismatic', parent: 'A', child: 'B', axis: { kind: 'base', axis: 'Z' }, lower: 0, upper: 'reach', value: 0.0000004, effort: 0.00000012 } as never },
    );
    const joint = () => h.engine.getState().document.mechanism.joints.J as unknown as Record<string, unknown>;
    const edit = () => (h.document.querySelector('#panel .mech-joint button') as HTMLButtonElement).click();
    edit();
    // the field of the form (the first of the label is the field of the pose in the tree)
    const travel = (): HTMLInputElement => h.field('Travel (mm or an expression)', 1) as HTMLInputElement;
    expect(travel().value).toBe('0');
    h.type(h.field('Name (empty: the ID)'), 'Renamed');
    h.press('panel', 'OK');
    expect(joint()).toMatchObject({ name: 'Renamed', value: 0.0000004, upper: 0.0000123456789, effort: 0.00000012, expressions: { upper: 'reach' } });
    // a number typed is read as typed
    edit();
    h.type(travel(), '0.000001');
    h.press('panel', 'OK');
    expect(joint()).toMatchObject({ value: 0.000001 });
    // a slide made a revolute joint: the value 0 its field shows now is degrees, not the millimetres stored
    exec(h, { type: 'setPose', values: { J: 0.0000004 } });
    edit();
    h.choose('Kind', 'revolute');
    expect((h.field('Angle (° or an expression in radians)') as HTMLInputElement).value).toBe('0');
    h.press('panel', 'OK');
    expect(joint()).toMatchObject({ type: 'revolute', value: 0 });
  });

  // C13
  it('before the first feature the view draws no thread of the model', async () => {
    const h = (harness = await startApp());
    exec(
      h,
      { type: 'addFeature', feature: { id: 'p', name: 'Plane', suppressed: false, type: 'plane', base: { kind: 'base', plane: 'XY' }, offset: 5 } as never },
      ...sketch,
      disc('e', 0),
      { type: 'addFeature', feature: { id: 'm10', name: 'm10', suppressed: false, type: 'thread', body: 'e', faces: [{ feature: 'e', role: 'side', curve: 'k' }], modelled: false, diameter: 10, pitch: 1.5, hand: 'right', direction: 'backward', label: 'M10' } as never },
    );
    expect(h.engine.getState().evaluation.threads.length).toBeGreaterThan(0);
    expect((h.app as unknown as PanelHost).stateBefore(0).evaluation.threads).toEqual([]);
    // the plane at the start of the timeline edited with an offset the engine refuses: the view shows the state before it
    h.row('Plane').dispatchEvent(new (h.document.defaultView as unknown as typeof globalThis).MouseEvent('dblclick'));
    h.type(h.field('Offset along the normal (mm or an expression)'), 'no_such_parameter');
    h.timers();
    expect(h.view.scene.bodies).toEqual([]);
    expect(h.view.scene.lines.filter((set) => set.color === COLOR.thread && set.segments.length > 0)).toEqual([]);
  });

  // C14
  it('a face of a pocket is named as one wherever a panel or a form names a face', async () => {
    const h = (harness = await startApp());
    exec(h, ...sketch, disc('e', 0), disc('t', 5), { type: 'addFeature', feature: { id: 'c', name: 'Pocket', suppressed: false, type: 'combine', operation: 'difference', target: 'e', tools: ['t'], keepTools: true, clearance: 0.2 } as never });
    const host = h.app as unknown as PanelHost;
    const pocket: FaceName = { feature: 't', role: 'side', curve: 'k', copy: [{ pattern: 'c', index: 1 }] };
    const label = 't – side, in the pocket of tool 1 of Pocket';
    expect(host.faceLabel(pocket)).toBe(label);
    expect(axisFaceText(host, 'e', pocket)).toBe(`the face ${label} of e`);
    expect(planeText(host, { kind: 'face', body: 'e', face: pocket })).toBe(`face ${label} (e)`);
    expect(axisRows(host, { kind: 'face', body: 'e', face: pocket }, [], () => undefined, '').map((row) => row.textContent)).toContain(`Face: ${label} (e)`);
  });

  // C20
  it('a number too large to be finite is no number in a field, and a count of a pattern tool is a whole number from 1', async () => {
    expect(parseField('1e500', 'mm')).toBe('1e500');
    expect(parseField('-1e500', 'rad')).toBe('-1e500');
    expect(fieldText('1e500', 'mm')).toBe('1e500');
    expect(expressionProblem('1e500', 'number', [])).toBe('1e500 is not a finite number');
    expect(expressionProblem('2 * 1e500', 'number', [])).toBe('1e500 is not a finite number');
    expect(expressionProblem('x1e500 * 2', 'number', ['x1e500'])).toBeUndefined();
    // a decimal comma: the number is said whole, not from its digit after the comma
    expect(parseField(' 1,5e500 ', 'mm')).toBe('1,5e500');
    expect(expressionProblem('1,5e500', 'number', [])).toBe('1,5e500 is not a finite number');
    // stricter than the engine, which takes a finite result: the app refuses the number as written
    expect(expressionProblem('1/1e500', 'number', [])).toBe('1e500 is not a finite number');
    expect(fieldProblem('2.5', 'count', [], PATTERN_COUNT)).toBe('Count: the value 2.5 is not an integer');
    expect(fieldProblem('0', 'count', [], PATTERN_COUNT)).toMatch(/^Count: /);
    expect(fieldProblem('3', 'count', [], PATTERN_COUNT)).toBeUndefined();
    expect(fieldProblem('', 'count', [], PATTERN_COUNT)).toBeUndefined();
    // in the sketch: the distance of Offset and the count of Linear pattern refuse such a number and show the one they keep
    const h = (harness = await startApp());
    h.press('toolbar', 'Sketch');
    h.press('panel', 'XY');
    h.press('toolbar', 'Offset');
    const distance = h.field('Distance') as HTMLInputElement;
    h.type(distance, '1e500');
    expect(distance.classList.contains('invalid')).toBe(true);
    h.type(distance, '1e500', true);
    expect((h.field('Distance') as HTMLInputElement).value).toBe('2');
    h.press('toolbar', 'Linear pattern');
    for (const typed of ['2.5', '0', '1e500']) {
      const count = h.field('Count') as HTMLInputElement;
      h.type(count, typed);
      expect(count.classList.contains('invalid')).toBe(true);
      h.type(count, typed, true);
      expect((h.field('Count') as HTMLInputElement).value).toBe('3');
    }
    h.type(h.field('Count'), '4', true);
    expect((h.field('Count') as HTMLInputElement).value).toBe('4');
    // the count in the form of an entry is marked as well (the engine refuses it when it is sent)
    const id = h.engine.getState().document.features[0].id;
    exec(h, { type: 'addPoint', sketch: id, id: 'q', x: 5, y: 5 }, { type: 'addExternal', sketch: id, id: 'p1', ref: { type: 'pattern', sources: ['q'], transform: { type: 'linear', direction: 'origin/x', count: 3, span: { type: 'spacing', spacing: 10 } } } as never });
    h.press('toolbar', 'Select');
    Array.from(h.document.querySelectorAll<HTMLElement>('#panel .constraint .name')).find((name) => name.textContent?.startsWith('Linear pattern'))?.click();
    const entryCount = h.field('Count') as HTMLInputElement;
    h.type(entryCount, '2.5');
    expect([entryCount.classList.contains('invalid'), entryCount.title]).toEqual([true, 'Count: the value 2.5 is not an integer']);
  });

  // C26
  it('"Suppressed when" marks an unknown name while it is typed', async () => {
    const h = (harness = await startApp());
    exec(h, { type: 'setParameter', name: 'lip', expr: '1' }, ...sketch, disc('e', 0));
    h.row('e').click();
    const input = h.document.querySelector('#panel input.expr') as HTMLInputElement;
    h.type(input, 'lip_typo == 0');
    expect([input.classList.contains('invalid'), input.title]).toEqual([true, 'unknown name "lip_typo"']);
    h.type(input, 'lip == 0');
    expect(input.classList.contains('invalid')).toBe(false);
  });

  // R-P3.3
  it('the page says its language is English', async () => {
    const { readFileSync } = await import('node:fs');
    expect(readFileSync(new URL('../index.html', import.meta.url), 'utf8')).toMatch(/<html lang="en">/);
  });
});

describe('the reviews of 2026-11-30: imports of outlines and meshes', () => {
  const panelText = (h: Harness): string => h.document.getElementById('panel')?.textContent ?? '';
  const statusText = (h: Harness): string => h.document.getElementById('status')?.textContent ?? '';
  // the file input of the draft given a file of these bytes, as a user picks one
  async function pick(h: Harness, name: string, content: string | Uint8Array): Promise<void> {
    const input = h.document.getElementById('outline-file') as HTMLInputElement;
    const FileOf = (h.document.defaultView as unknown as { File: typeof File }).File;
    Object.defineProperty(input, 'files', { value: [new FileOf([content as BlobPart], name)], configurable: true });
    const before = panelText(h);
    h.type(input, '', true);
    for (let i = 0; i < 200 && panelText(h) === before && !statusText(h).includes(name); i++) await new Promise((done) => setTimeout(done, 5));
  }
  const layerBox = (h: Harness, starts: string): HTMLInputElement => {
    const label = Array.from(h.document.querySelectorAll<HTMLLabelElement>('#panel label.check')).find((l) => l.textContent?.startsWith(starts));
    if (!label) throw new Error(`no checkbox ${starts}`);
    return label.querySelector('input') as HTMLInputElement;
  };
  const flip = (h: Harness, input: HTMLInputElement): void => {
    input.checked = !input.checked;
    input.dispatchEvent(new (h.document.defaultView as unknown as typeof globalThis).Event('change'));
  };
  async function inSketch(): Promise<Harness> {
    const h = (harness = await startApp());
    h.engine.execute({ type: 'addFeature', feature: emptySketch('s', 'Sketch 1', { kind: 'base', plane: 'XY' }) } as Command);
    h.row('Sketch 1').dispatchEvent(new (h.document.defaultView as unknown as typeof globalThis).MouseEvent('dblclick'));
    return h;
  }
  const svg = (body: string): string => `<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100">${body}</svg>`;

  // X42: unchecking a group nested in a checked one changed nothing (the group asked for holds
  // it), while its box said it was left out; it is shown checked and cannot be unchecked now
  it('a layer nested in a checked group is shown checked and cannot be unchecked', async () => {
    const h = await inSketch();
    await pick(h, 'nested.svg', svg('<g id="Parent"><line x2="10"/><g id="Child"><circle cx="50" cy="50" r="5"/></g></g><g id="Other"><circle r="2"/></g>'));
    const state = (): [string, boolean, boolean][] => ['Parent', 'Child', 'Other'].map((name) => [name, layerBox(h, name).checked, layerBox(h, name).disabled]);
    expect(state()).toEqual([['Parent', true, false], ['Child', true, true], ['Other', true, false]]);
    // without the group around it the layer is a choice of its own again, and keeps it
    flip(h, layerBox(h, 'Parent'));
    expect(state()).toEqual([['Parent', false, false], ['Child', true, false], ['Other', true, false]]);
    flip(h, layerBox(h, 'Child'));
    expect(state()).toEqual([['Parent', false, false], ['Child', false, false], ['Other', true, false]]);
    expect(panelText(h)).toContain('1 circle');
    // the group checked again brings it, and the box says so
    flip(h, layerBox(h, 'Parent'));
    expect(state()).toEqual([['Parent', true, false], ['Child', true, true], ['Other', true, false]]);
    h.press('panel', 'Place');
    const entry = (h.engine.getState().document.features[0] as SketchFeature).external.nested as SketchOutline;
    expect(Object.values(entry.curves).map((c) => c.type).sort()).toEqual(['circle', 'circle', 'line']);
  });

  // C18: the bytes of a file picked in the app were decoded as UTF-8 without a check, so two layers
  // of windows-1250 became one; the declaration of the file is honoured now, as by the server
  it('a picked SVG in the encoding its XML declaration names shows its layers apart', async () => {
    const h = await inSketch();
    const text = `<?xml version="1.0" encoding="windows-1250"?>${svg('<g id="Vrstva_X"><rect width="1" height="1"/></g><g id="Vrstva_Y"><circle r="1"/></g>')}`;
    const raw = new TextEncoder().encode(text);
    raw[text.indexOf('Vrstva_X') + 7] = 0xe8; // č
    raw[text.indexOf('Vrstva_Y') + 7] = 0xf8; // ř
    await pick(h, 'layers.svg', raw);
    expect(layerBox(h, 'Vrstva_č').checked).toBe(true);
    expect(layerBox(h, 'Vrstva_ř').checked).toBe(true);
    // the same bytes without the declaration are refused with what to do
    h.press('panel', 'Cancel');
    await pick(h, 'bare.svg', raw.slice(text.indexOf('<svg')));
    expect(panelText(h)).toContain('unreadable: svg: the file is not UTF-8');
  });

  // X42, the review of the fix: a layer with one place inside a checked group and another outside
  // any was shown free and unchecked while its part inside the group was read
  it('a layer only partly inside a checked group keeps its box and says that its part inside is read with the group', async () => {
    const h = await inSketch();
    await pick(h, 'partly.svg', svg('<g id="Parent"><line x2="10"/><g id="Child"><circle r="1"/></g></g><g id="Child"><circle cx="50" r="2"/></g><g id="Other"><circle cx="80" r="3"/></g>'));
    const label = (): string => Array.from(h.document.querySelectorAll<HTMLLabelElement>('#panel label.check')).find((l) => l.textContent?.startsWith('Child'))?.textContent ?? '';
    // all checked: no note, and the box is free (its place outside Parent is its own choice)
    expect([layerBox(h, 'Child').checked, layerBox(h, 'Child').disabled, label()]).toEqual([true, false, 'Child (2 circle)']);
    flip(h, layerBox(h, 'Child'));
    expect([layerBox(h, 'Child').checked, layerBox(h, 'Child').disabled]).toEqual([false, false]);
    expect(label()).toBe('Child (2 circle) (its part inside Parent is read with it)');
    expect(panelText(h)).toContain('1 line, 2 circles');
    // without Parent the note goes
    flip(h, layerBox(h, 'Parent'));
    expect(label()).toBe('Child (2 circle)');
  });
});
