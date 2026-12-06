// The class `App` as a user drives it (D37, part 3): fixed sequences of clicks, typing and keys on
// an instance with the real engine, a DOM and a stand-in for the view (app-kit.ts). After every
// step the harness writes down the calls the app made on the engine, what changed in the document,
// what the toolbar, the timeline, the panel and the status line show, and what the app asked of
// the view. The record is compared with the files in `snapshots/`.
//
// A change of the app that is only a move of code leaves the snapshots untouched. A commit that
// has to change one has changed behaviour, and says in its message what and why. To write the
// snapshots again: `npx vitest run packages/app/test/app.test.ts -u`.
import { writeFileSync } from 'node:fs';
import { type Command, type Frame, type PatternFeature, type PlaneFeature, emptyDocument, emptySketch } from '@trymesh/engine';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startBridge } from '../../mcp/src/bridge';
import { readZip } from '../../engine/test/zip-reader';
import { type Harness, client, onPlane, outside, startApp } from './app-kit';

// The app connects to the bridge of the MCP server at its usual address; the test points it at
// a bridge of its own.
const bridgeUrl = vi.hoisted(() => ({ value: '' }));
vi.mock('@trymesh/mcp/bridge-client', async (original) => {
  const real = await original<typeof import('@trymesh/mcp/bridge-client')>();
  return { ...real, connectBridge: ((engine, options = {}) => real.connectBridge(engine, { ...options, url: bridgeUrl.value, retryMs: 20 })) as typeof real.connectBridge };
});

let harness: Harness | undefined;
afterEach(() => {
  // while a case is being written: the record so far, also of a case that failed midway
  if (harness && process.env.APP_RECORD) writeFileSync(process.env.APP_RECORD, harness.text());
  harness?.close();
  harness = undefined;
});
// Every case starts a fresh app: the counters of generated IDs are not reset within one.
const start = async (): Promise<Harness> => (harness = await startApp());
const at = (x: number, y: number, z = 0): { x: number; y: number } => client([x, y, z]);
const matches = (h: Harness, name: string) => expect(h.text()).toMatchFileSnapshot(`./snapshots/${name}.txt`);
// Where a point of a sketch is in the window now.
const point = (h: Harness, sketch: string, id: string): { x: number; y: number } => {
  const result = h.engine.getState().evaluation.features[sketch];
  const p = result?.sketch?.points[id];
  if (!result?.plane || !p) throw new Error(`the sketch ${sketch} has no point ${id}`);
  return onPlane(result.plane, p.x, p.y);
};
// The row of a constraint in the sketch panel, by its operands as the row prints them.
const constraintRow = (h: Harness, operands: string): HTMLElement => {
  const row = Array.from(h.document.querySelectorAll<HTMLElement>('#panel .constraint.clickable')).find((candidate) => candidate.querySelector('small')?.textContent?.startsWith(operands));
  if (!row) throw new Error(`there is no constraint of ${operands}`);
  return row;
};
// The ID of the sketch point that lies at these coordinates of its sketch.
const pointIdAt = (h: Harness, sketch: string, x: number, y: number): string => {
  const found = Object.entries(h.engine.getState().evaluation.features[sketch]?.sketch?.points ?? {}).find(([, p]) => Math.hypot(p.x - x, p.y - y) < 1e-6);
  if (!found) throw new Error(`the sketch ${sketch} has no point at ${x}, ${y}`);
  return found[0];
};
const doubleClick = (h: Harness, name: string): void => void h.row(name).dispatchEvent(new (MouseEventOf(h))('dblclick'));
// A checkbox of the panel by the text of its label.
const tick = (h: Harness, label: string): void => {
  const box = Array.from(h.document.querySelectorAll<HTMLLabelElement>('#panel label.check')).find((candidate) => candidate.textContent === label)?.querySelector('input');
  if (!box) throw new Error(`there is no checkbox "${label}"`);
  box.checked = !box.checked;
  h.type(box, '', true);
};
const DISTANCE = 'Distance (mm or an expression; negative = against the normal)';
const START = 'Start (mm or an expression; offset from the sketch plane along its normal)';
const COUNT = 'Count with the original (a whole number or an expression)';
const ANGLE = 'Angle (° or an expression in radians)';
const SPACING = 'Spacing (mm or an expression; negative = against the direction)';
const LENGTH = 'Length (mm or an expression; negative = against the direction)';
const SECOND_COUNT = 'Count along the second direction (a whole number or an expression)';
const SECOND_SPACING = 'Second spacing (mm or an expression; negative = against the direction)';
const SECOND_LENGTH = 'Second length (mm or an expression; negative = against the direction)';
const OFFSET = 'Offset along the normal (mm or an expression)';
const TILT_ANGLE = 'Tilt angle (° or an expression in radians)';
const PROFILE_OFFSET = 'Offset (mm or an expression; positive grows the profile; empty = none)';
const THICKNESS = 'Thickness (mm or an expression; half of it to each side of the curves)';
const TAPER = 'Taper (degrees or an expression; positive widens away from the start; empty = none)';
const GAP = 'Gap before the plane (mm or an expression; negative = past it; empty = none)';
const HEAD_DIAMETER = 'Head diameter (mm or an expression)';
const HEAD_DEPTH = 'Head depth (mm or an expression)';
const HOLE_DEPTH = 'Depth of the whole hole (mm or an expression; negative = against the normal, into the body under a face)';
const LABEL = 'Label (for people and a parts list; empty = none)';
const CHAMFER = 'Chamfer at the mouth (mm or an expression; empty = none)';
// The name field, the expression field and the button of the row that adds a parameter (0) or a check (1).
const adder = (h: Harness, which: number): { name: HTMLInputElement; value: HTMLInputElement; add: HTMLButtonElement } => {
  const row = h.button('panel', 'Add', which).parentElement as HTMLElement;
  return { name: row.querySelector('input.pname') as HTMLInputElement, value: row.querySelector('input.expr') as HTMLInputElement, add: h.button('panel', 'Add', which) };
};
// A field of the list of parameters and checks by the value it shows.
const shown = (h: Harness, kind: 'pname' | 'expr', value: string): HTMLInputElement => {
  const input = Array.from(h.document.querySelectorAll<HTMLInputElement>(`#panel input.${kind}`)).find((candidate) => candidate.value === value);
  if (!input) throw new Error(`no field shows "${value}"`);
  return input;
};
const until = async (condition: () => boolean, what: string): Promise<void> => {
  for (let i = 0; i < 300 && !condition(); i++) await new Promise((resolve) => setTimeout(resolve, 10));
  if (!condition()) throw new Error(`waited in vain for ${what}`);
};
// A button of the panel by its title (the icons of a row share their text).
const titled = (h: Harness, title: string, nth = 0): HTMLButtonElement => {
  const button = Array.from(h.document.querySelectorAll<HTMLButtonElement>('#panel button')).filter((candidate) => candidate.title === title)[nth];
  if (!button) throw new Error(`there is no button titled "${title}"`);
  return button;
};
const MouseEventOf = (h: Harness): typeof MouseEvent => (h.document.defaultView as unknown as { MouseEvent: typeof MouseEvent }).MouseEvent;

describe('the app, driven as a user drives it', () => {
  it('a sketch: every drawing tool, constraints and dimensions, selection, a drag, the keys', async () => {
    const h = await start();
    h.record('the app starts empty');
    h.press('toolbar', 'Sketch');
    h.record('Skica: the app waits for a plane');
    h.press('panel', 'XY');
    h.record('the plane XY: a sketch is created and entered');

    h.press('toolbar', 'Rectangle');
    h.click(at(0, 0));
    h.move(at(25, 20));
    h.record('rectangle: first corner on the origin, the rubber band follows');
    h.click(at(40, 30));
    h.record('rectangle: second corner');

    h.press('toolbar', 'Line');
    // the chain lies off the axes of the origin, which a click near them would snap to (D71)
    h.click(at(60, 10));
    h.move(at(80, 12));
    h.record('line: a nearly horizontal end is inferred');
    h.click(at(80, 12));
    h.move(at(81, 35));
    h.record('line: the chain goes on from the end, a nearly vertical end is inferred');
    h.click(at(81, 35));
    h.click(at(60, 10));
    h.record('line: joining an existing point ends the chain');

    h.press('toolbar', 'Circle');
    h.click(at(20, 15));
    h.click(at(26, 15));
    h.record('circle');
    h.press('toolbar', 'Arc');
    h.click(at(60, 50));
    h.click(at(72, 50));
    h.move(at(60, 62));
    h.record('arc: centre and start, the rubber band shows the sweep');
    h.click(at(60, 62));
    h.record('arc');

    h.press('toolbar', 'Polygon');
    h.record('polygon: its options are in the panel');
    h.type(h.field('Sides (3 to 64)'), '8', true);
    h.choose('Dimension of the size', 'acrossFlats');
    h.type(h.field('Sides (3 to 64)'), '2', true); // out of range: the count stays
    h.record('polygon: eight sides with the size across flats; a count out of range is not taken');
    h.click(at(110, 20));
    h.click(at(122, 20));
    h.record('polygon');

    h.press('toolbar', 'Construction');
    h.press('toolbar', 'Line');
    h.click(at(10, 50));
    h.click(at(40, 50));
    h.key('Escape');
    h.press('toolbar', 'Construction');
    h.record('a construction line; Escape ends the chain');
    h.press('toolbar', 'Point');
    h.click(at(100, 55));
    h.record('a point');

    // selection: the bottom side of the rectangle, then with Shift its right side
    h.press('toolbar', 'Select');
    h.move(at(20, 0));
    h.record('select: a curve under the pointer is highlighted');
    h.click(at(20, 0));
    h.record('select: the bottom side');
    h.press('panel', 'Dimension');
    h.record('a dimension of the selected line');
    h.click(at(40, 15), { shiftKey: true });
    h.record('select with Shift: two sides');
    h.press('panel', 'Perpendicular');
    h.record('a constraint the sketch already implies is refused or added as the engine says');
    h.click(at(100, 55));
    h.click(at(110, 20), { shiftKey: true });
    h.press('panel', 'Dimension ↔');
    h.record('a horizontal dimension between two points');
    h.press('panel', 'Dimension ↔');
    h.record('the same dimension again is refused in words');

    // a dimension typed, made a reference one and back: the width of the rectangle
    const value = (): HTMLInputElement => constraintRow(h, 'origin, p1').querySelector('input.value') as HTMLInputElement;
    h.type(value(), '1 +');
    h.record('a dimension: an incomplete expression is marked while typing');
    h.type(value(), '', true);
    h.record('a dimension: an empty field changes nothing');
    h.type(value(), '45', true);
    h.record('a dimension: a new value');
    const driving = (): HTMLInputElement => constraintRow(h, 'origin, p1').querySelector('label.check input') as HTMLInputElement;
    driving().checked = false;
    h.type(driving(), '', true);
    h.record('a dimension made a reference one');
    driving().checked = true;
    h.type(driving(), '', true);
    h.record('and a driving one again, with the measured value');

    // a constraint explained, and Escape through its chain
    constraintRow(h, 'c1, c2').click();
    h.record('a click on a constraint: it is focused and explained');
    constraintRow(h, 'c1, c2').dispatchEvent(new (MouseEventOf(h))('mouseenter'));
    h.record('the pointer over a constraint highlights its operands');
    constraintRow(h, 'c1, c2').dispatchEvent(new (MouseEventOf(h))('mouseleave'));
    h.key('Escape');
    h.record('Escape: the selection goes first');
    h.key('Escape');
    h.record('Escape: then the focus');
    h.press('panel', 'Select free');
    h.record('the free entities are selected');
    h.key('Escape');

    // the drag of a point: p22 is held only by its horizontal dimension
    const grab = point(h, 's1', 'p22');
    const to = (dx: number, dy: number) => ({ x: grab.x + dx, y: grab.y + dy });
    h.move(grab);
    h.down(grab);
    h.move(to(2, 1), { buttons: 1 });
    h.record('a press on a point and a move within four pixels: no drag yet');
    h.move(to(3, 12), { buttons: 1 });
    h.record('a drag: the engine previews, the status follows without a rebuild of the panel');
    h.up(to(3, 15));
    h.record('the release moves the point');
    h.down(point(h, 's1', 'p22'));
    h.move(to(0, 30), { buttons: 1 });
    h.pointer('pointercancel', to(0, 30));
    h.record('a drag cancelled by the system leaves the point where it was');
    h.down(point(h, 's1', 'p22'));
    h.move(to(0, 30), { buttons: 1 });
    outside(h, { type: 'renameFeature', id: 's1', name: 'Base' });
    h.record('a change of the document under a drag ends the drag');
    h.up(to(0, 30));
    h.record('the release after it does nothing');
    h.down(point(h, 's1', 'p22'));
    h.move(to(0, 30), { buttons: 1 });
    h.key('Escape');
    h.up(to(0, 30));
    h.record('Escape ends a drag');
    h.down(point(h, 's1', 'p22'), { altKey: true });
    h.move(to(0, 30), { buttons: 1, altKey: true });
    h.up(to(0, 30), { altKey: true });
    h.record('a press with Alt belongs to the view: nothing is dragged');

    // delete
    h.click(point(h, 's1', 'p22'));
    h.record('the point is selected');
    h.key('Delete');
    h.record('Delete removes the selected point');
    h.click(at(20, 50));
    h.press('panel', 'Normal curve');
    h.record('the construction line is made an ordinary curve');
    h.press('panel', 'Delete');
    h.record('and deleted by the button, with the points nothing else uses');
    h.click(at(0, 0));
    h.key('Delete');
    h.record('the origin cannot be deleted');
    h.press('toolbar', 'Circle');
    h.click(at(150, 50));
    h.key('Escape');
    h.record('Escape drops a shape in progress');
    h.key('Escape');
    h.record('Escape: then the tool');
    h.key('z', { ctrlKey: true });
    h.record('undo in a sketch');
    h.key('z', { ctrlKey: true, shiftKey: true });
    h.record('redo');
    h.press('toolbar', 'Finish sketch');
    h.record('the sketch is finished');
    await matches(h, 'sketch');
  });

  it('the fillet of a corner and the re-point of a curve (D52)', async () => {
    const h = await start();
    // a rectangle from the origin, extruded
    h.press('toolbar', 'Sketch');
    h.press('panel', 'XY');
    h.press('toolbar', 'Rectangle');
    h.click(at(0, 0));
    h.click(at(40, 30));
    h.press('toolbar', 'Finish sketch');
    h.press('toolbar', 'Extrude');
    h.press('panel', 'OK');
    doubleClick(h, 'Sketch 1');
    h.record('a rectangle from the origin and its extrusion; the sketch opened again');

    h.press('toolbar', 'Fillet');
    h.record('the tool Fillet: its radius in the panel, 2 mm at first');
    h.type(h.field('Radius'), '-1');
    h.record('a radius that is not positive is marked while typing');
    h.type(h.field('Radius'), '-1', true);
    h.record('and not taken');
    h.type(h.field('Radius'), '5', true);
    h.click(at(20, 15));
    h.record('a click on no point says what the tool wants');
    h.click(point(h, 's1', pointIdAt(h, 's1', 40, 30)));
    h.record('a click on the corner: the arc, the lines shortened, the extrusion patched; the status says so');
    h.click(point(h, 's1', pointIdAt(h, 's1', 40, 30)));
    h.record('the same corner again is refused with the reason');
    h.type(h.field('Radius'), '50', true);
    h.click(at(0, 0));
    h.record('a radius the lines are too short for is refused with the bound');

    // the re-point row: a line and a point selected
    h.press('toolbar', 'Select');
    h.press('toolbar', 'Point');
    h.click(at(30, 45));
    h.press('toolbar', 'Select');
    h.click(at(20, 0));
    h.click(at(30, 45), { shiftKey: true });
    h.record('a line and a point selected: the row Re-point offers the start and the end, the nearer chosen');
    h.choose('Point of c1', 'a');
    h.press('panel', 'Re-point');
    h.record('the start of the line re-pointed: the line keeps its ID, the region it closed is gone');
    h.key('z', { ctrlKey: true });
    h.press('toolbar', 'Circle');
    h.click(at(70, 10));
    h.click(at(80, 10));
    h.press('toolbar', 'Select');
    h.click(at(70, 20));
    h.click(at(30, 45), { shiftKey: true });
    h.record('a circle and a point: the row offers the centre only');
    h.press('panel', 'Re-point');
    h.record('the circle moved onto the point');
    h.press('toolbar', 'Arc');
    h.click(at(100, 10));
    h.click(at(110, 10));
    h.click(at(100, 20));
    h.press('toolbar', 'Select');
    h.click(at(100 + 10 * Math.SQRT1_2, 10 + 10 * Math.SQRT1_2));
    h.click(at(30, 45), { shiftKey: true });
    h.record('an arc and a point: the centre, the start and the end');
    await matches(h, 'fillet');
  });

  it('the offset of an outline (D81)', async () => {
    const h = await start();
    // a rectangle from the origin, extruded
    h.press('toolbar', 'Sketch');
    h.press('panel', 'XY');
    h.press('toolbar', 'Rectangle');
    h.click(at(0, 0));
    h.click(at(40, 30));
    h.press('toolbar', 'Finish sketch');
    h.press('toolbar', 'Extrude');
    h.press('panel', 'OK');
    doubleClick(h, 'Sketch 1');
    h.record('a rectangle from the origin and its extrusion; the sketch opened again');

    h.press('toolbar', 'Offset');
    h.record('the tool Offset: the distance and the side in the panel, 2 mm outside at first');
    h.type(h.field('Distance'), '0', true);
    h.record('a distance that is not positive is not taken');
    h.type(h.field('Distance'), '3', true);
    h.field('Inside the outline').click();
    h.record('3 mm inside');
    h.click(at(20, 15));
    h.record('a click on no curve says what the tool wants');
    h.click(at(20, 0));
    h.record('a click on the bottom line: the copy inside, held by four distances; the extrusion got the region of the copy and keeps its body');
    h.click(at(20, 0));
    h.record('the same outline again is refused: the copy would lie on the first one');
    await matches(h, 'sketch-offset');
  });

  it('features: extrusions, a sketch on a face, a cut through all, a pattern, a plane, a gear; each form there and back', async () => {
    const h = await start();
    // the base sketch: a rectangle, a circle next to it and a point in the middle of the rectangle
    h.press('toolbar', 'Extrude');
    h.record('an extrusion needs a sketch');
    h.press('toolbar', 'Sketch');
    h.press('panel', 'XY');
    h.press('toolbar', 'Rectangle');
    h.click(at(0, 0));
    h.click(at(40, 30));
    h.press('toolbar', 'Circle');
    h.click(at(70, 15));
    h.click(at(78, 15));
    h.press('toolbar', 'Point');
    h.click(at(20, 15));
    h.press('toolbar', 'Finish sketch');
    h.record('the base sketch: two regions');

    // ----- an extrusion of a region picked in the view
    h.press('toolbar', 'Extrude');
    h.record('a new extrusion: two regions, none picked, nothing to compute or confirm');
    h.move(at(20, 10));
    h.record('the region under the pointer');
    h.click(at(20, 10));
    h.record('a click picks the region: the engine previews');
    h.click(at(20, 10));
    h.record('a second click drops it');
    h.click(at(20, 10));
    h.down(at(70, 15));
    h.up(at(90, 40));
    h.record('a drag of the view is not a click');
    h.type(h.field(DISTANCE), '12');
    h.record('a distance typed: the preview follows at once, the panel is not rebuilt');
    h.type(h.field(START), 'h / 2');
    h.record('an expression with an unknown name: the field is marked and the preview says why');
    h.type(h.field(START), '0');
    h.key('z', { ctrlKey: true });
    h.record('undo while a draft is open does nothing but say so');
    h.press('panel', 'OK');
    h.record('OK: the extrusion is in the document');

    h.press('toolbar', 'Extrude');
    h.click(at(70, 15));
    h.press('panel', 'Clear picked regions');
    h.record('the picked regions dropped by the button');
    h.click(at(70, 15));
    h.press('panel', 'OK');
    h.record('a second body: the cylinder');

    // ----- a sketch on a face, started with the face selected
    h.move(at(20, 10, 12));
    h.record('model: the face under the pointer');
    h.click(at(20, 10, 12));
    h.record('model: the top face of the plate is selected');
    h.press('toolbar', 'Sketch');
    h.record('a sketch on the selected face: its outline is projected');
    h.press('toolbar', 'Circle');
    h.click(at(10, 10, 12));
    h.click(at(14, 10, 12));
    // an edge of another body projected, repaired and removed
    h.press('toolbar', 'Project');
    h.move(at(62, 15, 10));
    h.record('project: the edge under the pointer');
    h.click(at(62, 15, 10));
    h.record('the rim of the cylinder projected into the sketch');
    titled(h, 'Project again: then click the new edge of a body', 4).click();
    h.record('a projection to repair: the next click on an edge replaces it');
    h.click(at(70, 7, 0));
    h.record('the projection repaired with the lower rim');
    h.click(at(20, 22, 12));
    h.record('a click that hits no edge projects nothing');
    titled(h, 'Remove the projection', 4).click();
    h.record('the projection removed');
    h.press('toolbar', 'Finish sketch');

    // ----- a cut: the extent there and back, the targets
    h.press('toolbar', 'Extrude');
    h.record('an extrusion of a sketch on a face proposes to add to its body');
    h.choose('Operation', 'cut');
    h.record('a cut: the targets are a list of bodies');
    h.choose('Extent', 'throughAll');
    h.record('through all: a side instead of a distance');
    h.choose('Side', 'backward');
    h.choose('Extent', 'distance');
    h.record('back to a distance: the one the draft had');
    h.choose('Extent', 'throughAll');
    h.record('and through all again: the side it had');
    tick(h, 'Extrude 2');
    h.record('a second target');
    tick(h, 'Extrude 2');
    h.choose('Operation', 'new');
    h.record('a new body cannot go through all: the extent returns to the distance');
    h.choose('Operation', 'cut');
    h.choose('Extent', 'throughAll');
    h.choose('Side', 'backward');
    h.press('panel', 'OK');
    h.record('the hole');

    // ----- a pattern of the cut, with a slow preview
    h.row('Extrude 3').click();
    h.record('the cut is selected on the timeline: its faces are highlighted');
    h.press('toolbar', 'Pattern');
    h.record('a new pattern of the selected feature');
    h.choose('Axis', 'sketchPoint');
    h.choose('Sketch', 's1');
    h.choose('Point', pointIdAt(h, 's1', 20, 15));
    h.record('the axis through a point of the base sketch');
    h.tick = 200; // from now on a preview takes 200 ms
    h.type(h.field(COUNT), '2');
    h.record('a count typed: previewed at once, because the preview before it was fast');
    h.type(h.field(COUNT), '3');
    h.record('the next keystroke waits: the last preview was slow');
    expect(h.timers()).toBe(1);
    h.record('after the pause the preview follows');
    h.choose('Span', 'angle');
    h.record('the span as an angle');
    h.type(h.field(ANGLE), '400');
    h.timers();
    h.record('an angle out of range, typed in degrees, is reported in degrees');
    h.type(h.field(ANGLE), '90');
    h.record('nothing was computed for the wrong angle, so this one is previewed at once');
    h.choose('Span', 'full');
    h.choose('Span', 'angle');
    h.record('the full circle and back: the angle the draft had');
    h.choose('Repeat', 'body');
    h.record('a pattern of a body instead');
    h.click(at(70, 15, 10));
    h.record('a click on a body in the view picks it');
    h.choose('Repeat', 'features');
    h.record('and back to the features');
    h.type(h.field(COUNT), '4');
    h.record('a typed change is waiting for its preview');
    h.press('panel', 'OK');
    h.record('OK while a preview is pending: the pattern is confirmed and not previewed again');
    h.timers();
    h.record('the timer that was left does nothing');
    h.tick = 0;

    // ----- a plane: the pick that is refused first, the base changed by a click
    h.press('toolbar', 'Plane');
    h.record('Rovina: the app waits for a plane');
    h.click(at(65.2, 8.6, 5));
    h.record('a round face is refused and the app keeps waiting');
    h.click(at(70, 15, 10));
    h.record('the top of the cylinder: a draft of a plane on it');
    h.type(h.field(OFFSET), '5');
    h.record('the offset');
    h.click(at(20, 22, 12));
    h.record('a click on another planar face changes the base');
    h.click(at(65.2, 8.6, 5));
    h.record('a click on a round face says why it cannot be one');
    h.click(at(-15, -15));
    h.record('a click on a base plane');
    h.type(h.field(OFFSET), '20');
    h.press('panel', 'OK');
    h.record('the plane');

    // ----- a sketch started with a plane selected on the timeline, and a gear on it
    h.row('Plane 1').click();
    h.press('toolbar', 'Sketch');
    h.record('a sketch on the plane selected on the timeline');
    const plane = h.engine.getState().evaluation.features.s3.plane;
    if (!plane) throw new Error('the sketch on the plane has no frame');
    h.press('toolbar', 'Circle');
    h.click(onPlane(plane, 60, 60));
    h.click(onPlane(plane, 70, 60));
    h.press('toolbar', 'Finish sketch');
    h.press('toolbar', 'Extrude');
    h.record('an extrusion of the only region of the sketch: it is picked by itself');
    h.choose('Profile', 'involuteGear');
    h.record('a gear from the generator: its fields come from the catalog');
    h.type(h.field('Number of teeth'), '12');
    h.record('the teeth: the facts follow the preview');
    h.type(h.field('Pressure angle (° or an expression in radians)'), '25');
    tick(h, 'Internal (the cut that makes a ring gear)');
    h.record('an angle in degrees and a flag');
    tick(h, 'Internal (the cut that makes a ring gear)');
    h.choose('Profile', 'regions');
    h.record('back to the regions: the picked one is remembered');
    h.choose('Profile', 'involuteGear');
    h.record('and to the gear again: its parameters are remembered');
    h.type(h.field(DISTANCE), '6');
    h.press('panel', 'OK');
    h.record('the gear');

    // ----- opened again: changed, cancelled, refused
    doubleClick(h, 'Extrude 1');
    h.record('a double click on the timeline opens the form of the feature');
    h.type(h.field(DISTANCE), '15');
    h.press('panel', 'OK');
    h.record('the change is saved');
    h.row('Extrude 4').click();
    h.record('the gear selected: its summary and its body');
    h.press('panel', 'Edit feature');
    h.type(h.field('Number of teeth'), '14');
    h.record('the form of the gear, a change typed');
    h.press('panel', 'Cancel');
    h.record('Cancel: nothing is changed');
    doubleClick(h, 'Pattern 1');
    h.record('the form of the pattern');
    tick(h, 'Extrude 3');
    h.record('a pattern without a source cannot be confirmed');
    h.key('Escape');
    h.record('Escape leaves the form');
    doubleClick(h, 'Plane 1');
    h.record('the form of the plane');
    h.type(h.field(OFFSET), '');
    h.record('an empty field: the engine refuses the preview');
    h.press('panel', 'OK');
    h.record('OK is refused by the engine and the form stays');
    h.type(h.field(OFFSET), '25');
    h.press('panel', 'OK');
    h.record('a valid offset is saved');
    doubleClick(h, 'Sketch 2');
    h.record('a double click on a sketch enters it');
    h.press('toolbar', 'Finish sketch');
    h.key('z', { ctrlKey: true });
    h.record('undo after the forms: the offset of the plane goes back');
    h.key('y', { ctrlKey: true });
    h.record('redo with Ctrl+Y');

    // ----- a sketch started by a pick: a round face is refused first
    h.row('Sketch 2').click();
    h.press('toolbar', 'Sketch');
    h.record('Skica with nothing usable selected: the app waits for a plane');
    h.click(at(65.2, 8.6, 5));
    h.record('a round face is refused and the app keeps waiting');
    h.click(at(70, 15, 10));
    h.record('the top of the cylinder: the sketch is created with its rim projected');
    h.press('toolbar', 'Finish sketch');
    await matches(h, 'features');
  });

  it('an offset of a profile and a wall along curves of a sketch (D44)', async () => {
    const h = await start();
    // a rectangle and, inside it, a chain of two construction lines
    h.press('toolbar', 'Sketch');
    h.press('panel', 'XY');
    h.press('toolbar', 'Rectangle');
    h.click(at(0, 0));
    h.click(at(40, 30));
    h.press('toolbar', 'Construction');
    h.press('toolbar', 'Line');
    h.click(at(10, 10));
    h.click(at(30, 10));
    h.click(at(30, 20));
    h.key('Escape');
    h.press('toolbar', 'Finish sketch');

    // ----- the offset of a profile of regions
    h.press('toolbar', 'Extrude');
    h.record('a new extrusion: the offset is empty, the draft has none');
    h.type(h.field(PROFILE_OFFSET), '-2');
    h.record('an offset typed: the profile shrinks in the preview, the draft has the field');
    h.type(h.field(PROFILE_OFFSET), '-20');
    h.record('an offset the outline does not survive: the preview says which curves vanish and what to do');
    h.type(h.field(PROFILE_OFFSET), '-2');
    h.press('panel', 'OK');
    h.record('OK: the extrusion with its offset is in the document');
    doubleClick(h, 'Extrude 1');
    h.record('editing: the field shows the offset');
    h.type(h.field(PROFILE_OFFSET), '');
    h.record('the field emptied: the draft has no offset and the preview is the plain outline');
    h.press('panel', 'OK');
    h.record('OK: the offset is removed from the feature');

    // ----- a wall along curves picked in the view
    h.press('toolbar', 'Extrude');
    h.choose('Profile', 'wall');
    h.record('the source of the profile is a wall: no curve yet, nothing to compute or confirm');
    h.move(at(20, 10));
    h.record('the curve under the pointer');
    h.click(at(20, 10));
    h.record('a click takes the curve: the engine previews a wall along it');
    h.click(at(30, 15));
    h.record('a second curve joined to the first: an L');
    h.click(at(30, 15));
    h.record('a click on a chosen curve drops it');
    h.click(at(20, 22));
    h.record('a click away from every curve chooses nothing');
    h.type(h.field(THICKNESS), '3');
    h.record('the thickness typed: the preview follows');
    h.choose('Profile', 'regions');
    h.record('to regions and');
    h.choose('Profile', 'wall');
    h.record('back: the wall is as it was');
    h.press('panel', 'Clear the curves');
    h.record('the curves dropped by the button');
    h.click(at(20, 10));
    h.click(at(30, 15));
    h.press('panel', 'OK');
    h.record('OK: the wall is a body of its own');
    h.row('Extrude 2').click();
    h.record('the wall selected: its summary names the thickness and the curves');
    await matches(h, 'offset');
  });

  it('the generators of 5d: a GT2 pulley at a point, a cycloidal disc over a circle, the profile shift of a gear typed and emptied (D61)', async () => {
    const h = await start();
    const SHIFT = 'Profile shift coefficient (a number or an expression; empty = 0)';
    // a sketch with a point and a construction circle of radius 25 about the origin, made by the AI
    outside(h, {
      type: 'batch',
      commands: [
        { type: 'addFeature', feature: emptySketch('s', 'Drive', { kind: 'base', plane: 'XY' }) },
        { type: 'addPoint', sketch: 's', id: 'axis', x: 60, y: 0 },
        { type: 'addCurve', sketch: 's', id: 'pins', curve: { type: 'circle', center: 'origin', construction: true }, radius: 25 },
      ],
    });
    h.row('Drive').click();
    h.press('toolbar', 'Extrude');
    h.choose('Profile', 'gt2Pulley');
    h.record('a GT2 pulley: its operand is a point, the select lists the origin and the points of the sketch; the example of the catalog, 20 grooves');
    h.choose('center (point of the sketch)', 'axis');
    h.type(h.field('Number of grooves'), '40');
    h.record('at the point, 40 grooves: the facts follow the preview');
    h.press('panel', 'OK');
    h.record('the pulley');
    h.row('Drive').click();
    h.press('toolbar', 'Extrude');
    h.choose('Profile', 'cycloidalDisc');
    h.record('a cycloidal disc over the circle: the example of the catalog, its facts');
    h.type(h.field('Input angle (° or an expression in radians)'), '90');
    h.type(h.field(DISTANCE), '3');
    h.press('panel', 'OK');
    h.record('the disc at the input angle 90°');
    h.row('Drive').click();
    h.press('toolbar', 'Extrude');
    h.choose('Profile', 'involuteGear');
    h.record('a gear: the shift is empty, the draft has none');
    h.type(h.field(SHIFT), '0.3');
    h.record('a shift typed: the tip and the root move, the facts say the shift');
    h.press('panel', 'OK');
    h.record('the gear with its shift');
    doubleClick(h, 'Extrude 3');
    h.record('editing: the field shows the shift');
    h.type(h.field(SHIFT), '');
    h.record('the field emptied: the draft has no shift, the patch removes it');
    h.press('panel', 'OK');
    h.record('OK: the shift is removed from the feature');
    await matches(h, 'generators');
  });

  it('a taper on the extent of an extrusion (D45)', async () => {
    const h = await start();
    h.press('toolbar', 'Sketch');
    h.press('panel', 'XY');
    h.press('toolbar', 'Rectangle');
    h.click(at(0, 0));
    h.click(at(40, 30));
    h.press('toolbar', 'Finish sketch');
    h.press('toolbar', 'Extrude');
    h.record('a new extrusion: the only region is selected, the taper is empty, the draft has none');
    h.type(h.field(TAPER), '-10');
    h.record('a taper typed in degrees: the draft has it in radians and the preview narrows');
    h.type(h.field(TAPER), '-80');
    h.record('a taper the far end does not survive: the preview says it is the far end and names the curves');
    h.type(h.field(TAPER), 'deg(-5)');
    h.press('panel', 'OK');
    h.record('OK: the extrusion with its taper is in the document');
    h.row('Extrude 1').click();
    h.record('selected: the summary names the taper in degrees');
    doubleClick(h, 'Extrude 1');
    h.record('editing: the field shows the expression');
    h.type(h.field(TAPER), '');
    h.record('the field emptied: the draft has no taper and the preview is the prism');
    h.press('panel', 'OK');
    h.record('OK: the taper is removed from the feature');
    await matches(h, 'taper');
  });

  it('an extent up to a plane or a face, picked in the view (D47)', async () => {
    const h = await start();
    h.press('toolbar', 'Sketch');
    h.press('panel', 'XY');
    h.press('toolbar', 'Rectangle');
    h.click(at(0, 0));
    h.click(at(40, 30));
    h.press('toolbar', 'Circle');
    h.click(at(70, 15));
    h.click(at(75, 15));
    h.press('toolbar', 'Finish sketch');
    h.press('toolbar', 'Extrude');
    h.click(at(20, 10));
    h.type(h.field(DISTANCE), '12');
    h.press('panel', 'OK');
    // the cylinder ends in the plane of the top of the plate, beside the plate itself
    h.press('toolbar', 'Extrude');
    h.click(at(70, 15));
    h.choose('Extent', 'upTo');
    h.record('up to a plane: no plane yet, nothing to compute or confirm; the button arms a pick');
    h.press('panel', 'Pick');
    h.record('the pick armed: the view picks faces and planes');
    h.move(at(20, 10, 12));
    h.record('the face under the pointer');
    h.click(at(20, 10, 12));
    h.record('the top face of the plate picked: the preview runs to its plane and says the length');
    h.type(h.field(GAP), '2');
    h.record('a gap typed: the cylinder stops 2 short of the plane');
    h.press('panel', 'Pick');
    h.click(at(70, 15, 10));
    h.record('the end of its own preview is refused: the plane stays, the pick stays armed');
    h.press('panel', 'Picking… (click to stop)');
    h.record('the pick disarmed: clicks pick regions again');
    h.press('panel', 'OK');
    h.record('OK: the extrusion with its plane and gap is in the document');
    h.row('Extrude 2').click();
    h.record('selected: the summary names the plane, the gap and the length');
    doubleClick(h, 'Extrude 2');
    h.type(h.field(GAP), '');
    h.press('panel', 'OK');
    h.record('the gap emptied and confirmed: removed from the feature');
    await matches(h, 'upto');
  });

  it('the start of an extent at a face or a plane, picked in the view; the mouth of a hole at the top (D66)', async () => {
    const h = await start();
    h.press('toolbar', 'Sketch');
    h.press('panel', 'XY');
    h.press('toolbar', 'Rectangle');
    h.click(at(0, 0));
    h.click(at(40, 30));
    h.press('toolbar', 'Circle');
    h.click(at(15, 15));
    h.click(at(19, 15));
    h.press('toolbar', 'Point');
    h.click(at(32, 22));
    h.press('toolbar', 'Finish sketch');
    h.press('toolbar', 'Extrude');
    h.click(at(5, 5));
    h.click(at(15, 15));
    h.type(h.field(DISTANCE), '10');
    h.press('panel', 'OK');
    // the boss: the circle of the same sketch, standing on the top of the plate
    h.press('toolbar', 'Extrude');
    h.click(at(15, 15));
    h.choose('Operation', 'add');
    h.record('a new extrusion: the row "Start at" says the sketch plane');
    h.choose('Operation', 'cut');
    h.record('a cut from the sketch plane: the preview has a hole through the plate');
    h.press('panel', 'Pick the start');
    h.record('the pick of the start armed: the view shows the state before the feature, the plate without the hole');
    h.key('Escape');
    h.record('Escape disarms the pick and keeps the draft: the preview with the hole again');
    h.choose('Operation', 'add');
    h.press('panel', 'Pick the start');
    h.click(at(35, 25, 10));
    h.record('the top of the plate picked: the boss starts on it, the preview says where');
    h.choose('Extent', 'upTo');
    h.record('up to a plane: the start plane goes along');
    h.choose('Extent', 'distance');
    h.choose('Operation', 'cut');
    h.choose('Extent', 'throughAll');
    h.record('through all from the plane: backward, both sides disabled');
    h.press('panel', 'Sketch plane');
    h.record('the start plane removed: through all may go to both sides again');
    h.choose('Extent', 'distance');
    h.record('the distance the draft had comes back without the start plane');
    h.press('panel', 'Pick the start');
    h.click(at(35, 25, 10));
    h.choose('Operation', 'add');
    h.press('panel', 'OK');
    h.record('OK: the boss with its start plane is in the document');
    h.row('Extrude 2').click();
    h.record('selected: the summary names the start plane and the facts say where the boss starts');
    doubleClick(h, 'Extrude 2');
    h.press('panel', 'Sketch plane');
    h.press('panel', 'OK');
    h.record('edited: the start plane removed from the feature');
    h.press('toolbar', 'Extrude');
    h.press('panel', 'Pick the start');
    h.key('Escape');
    h.key('Escape');
    h.record('a pick armed in a new draft: the first Escape disarms it, the second leaves the draft');

    // the hole: its point in the sketch at the bottom, its mouth at the top of the plate
    h.press('toolbar', 'Hole');
    tick(h, pointIdAt(h, h.engine.getState().document.features[0].id, 32, 22));
    h.record('a new hole through all backward from the sketch plane: it misses the plate');
    h.choose('Side', 'forward');
    h.record('forward from the sketch plane: the preview has the hole through the plate');
    h.press('panel', 'Pick the start');
    h.record('the pick of the mouth armed: the view shows the state before the hole, the plate without it');
    h.click(at(35, 5, 10));
    h.choose('Side', 'backward');
    h.record('the top of the plate picked and backward: the hole goes down through it from the top');
    h.choose('Extent', 'distance');
    h.record('a distance: the start plane goes along');
    h.choose('Extent', 'throughAll');
    h.choose('Side', 'forward');
    h.choose('Side', 'backward');
    h.choose('For', 'socketHead');
    h.press('panel', 'Fill from the catalog');
    h.record('filled from the catalog: a counterbore with its head at the top, the start plane kept');
    h.press('panel', 'OK');
    h.row('Hole 1').click();
    h.record('selected: the summary names the start plane');
    doubleClick(h, 'Hole 1');
    h.press('panel', 'Sketch plane');
    h.press('panel', 'OK');
    h.record('edited: the start plane removed, the hole misses the plate again');
    await matches(h, 'extent-start');
  });

  it('the kinds of a pattern: along a direction, a mirror in a plane picked in the view (D53)', async () => {
    const h = await start();
    h.press('toolbar', 'Sketch');
    h.press('panel', 'XY');
    h.press('toolbar', 'Rectangle');
    h.click(at(0, 0));
    h.click(at(40, 30));
    h.press('toolbar', 'Circle');
    h.click(at(10, 15));
    h.click(at(13, 15));
    h.press('toolbar', 'Finish sketch');
    h.press('toolbar', 'Extrude');
    h.click(at(30, 10));
    h.type(h.field(DISTANCE), '10');
    h.press('panel', 'OK');
    const plate = h.engine.getState().document.features[1].id;
    const sketch = h.engine.getState().document.features[0].id;
    const circle = Object.keys((h.engine.getState().document.features[0] as { curves: Record<string, { type: string }> }).curves).find((id) => (h.engine.getState().document.features[0] as { curves: Record<string, { type: string }> }).curves[id].type === 'circle') as string;
    outside(h, { type: 'addFeature', feature: { id: 'hole', name: 'Hole', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch, regions: [{ outerLoop: [circle] }] }, extent: { type: 'throughAll', side: 'both' }, operation: 'cut', targets: [plate] } });
    outside(h, { type: 'addFeature', feature: { id: 'mid', name: 'Mid plane', suppressed: false, type: 'plane', base: { kind: 'base', plane: 'YZ' }, offset: 50 } });
    h.record('a plate with a hole and a plane beside it');

    h.press('toolbar', 'Pattern');
    h.record('a new pattern of the hole: around an axis');
    h.choose('Kind', 'linear');
    h.record('along a direction: the axis X, a count of 3 and a spacing of 10');
    h.choose('Direction', 'sketchPoint');
    h.record('the normal of a sketch plane: no row of the point');
    h.choose('Direction', 'Y');
    h.type(h.field(SPACING), '8');
    h.record('along Y, 8 apart');
    h.choose('Span', 'length');
    h.record('a length between the first and the last copy');
    h.type(h.field(LENGTH), '20');
    h.choose('Span', 'spacing');
    h.record('back to the spacing: the one the draft had');
    h.choose('Kind', 'mirror');
    h.record('a mirror: named so, in the base plane YZ');
    h.choose('Mirror plane', 'plane:mid');
    h.record('the plane feature chosen in the list');
    h.choose('Repeat', 'body');
    h.record('a mirror of the plate: its copy beside it');
    h.press('panel', 'Pick');
    h.record('the pick armed: the view picks faces and planes');
    h.click(at(80, 15, 10));
    h.record('the top of the copy the preview made is refused: the pick stays armed');
    h.click(at(20, 25, 10));
    h.record('the top of the plate picked: the copy is its image in that plane');
    h.choose('Kind', 'circular');
    h.record('back around an axis: the transform the draft had there, named a pattern again');
    h.choose('Kind', 'mirror');
    h.record('and the mirror again: the plane it had');
    h.press('panel', 'OK');
    h.record('OK: the mirror is in the document');
    h.row('Mirror 1').click();
    h.record('selected: the summary names the plane and the body');
    doubleClick(h, 'Mirror 1');
    h.choose('Kind', 'linear');
    h.type(h.field(COUNT), '2');
    h.type(h.field(SPACING), '50');
    h.press('panel', 'OK');
    h.record('edited into a row of the plate: another kind replaces the transform; the copy keeps its ID');
    h.row('Mirror 1').click();
    h.record('the summary of a row');
    // the grid (D53): the row of the plate gets a second direction
    doubleClick(h, 'Mirror 1');
    tick(h, 'A second direction (a grid)');
    h.record('a second direction: along Y, a count of 2 and a spacing of 10; the copies 1, 1000, 1001');
    h.choose('Second direction', 'X');
    h.type(h.field(SECOND_SPACING), '50');
    h.record('along X with the step of the first: the preview says that the copies 1 and 1000 would stand in one place');
    h.choose('Second direction', 'Y');
    h.choose('Second span', 'length');
    h.type(h.field(SECOND_LENGTH), '70');
    h.type(h.field(SECOND_COUNT), '3');
    h.press('panel', 'OK');
    h.record('OK: a grid 2 × 3 over a length of 70 along Y');
    expect(h.engine.getState().evaluation.features[h.engine.getState().document.features.find((f) => f.name === 'Mirror 1')?.id as string].bodies).toHaveLength(5);
    h.row('Mirror 1').click();
    h.record('the summary of a grid');
    doubleClick(h, 'Mirror 1');
    tick(h, 'A second direction (a grid)');
    h.press('panel', 'OK');
    h.record('the checkbox cleared: a row again, the command removes the second direction by name');
    // review of D53: a direction whose point is gone can be repaired in the form
    outside(h, { type: 'addPoint', sketch, id: 'pp', x: 30, y: 25 });
    outside(h, { type: 'addFeature', feature: { id: 'lin', name: 'Row', suppressed: false, type: 'pattern', source: { type: 'features', features: ['hole'] }, transform: { type: 'linear', direction: { kind: 'sketchPoint', sketch, point: 'pp' }, count: 2, span: { type: 'spacing', spacing: 15 } } } });
    outside(h, { type: 'removeEntity', sketch, id: 'pp' });
    doubleClick(h, 'Row');
    h.record('a row along the normal of a sketch whose point is gone: the form warns and offers the origin');
    h.press('panel', 'Use the origin of the sketch');
    h.press('panel', 'OK');
    h.record('the direction repaired: the point is the origin, the row computes again (a copy up the normal of the base sketch lands on the hole through all: noEffect)');
    expect(h.engine.getState().evaluation.features.lin.status).toBe('warning');
    await matches(h, 'pattern-kinds');
  });

  it('a hole at points of a sketch on a face: the points, the kind and its fields, the extent, the label (D46)', async () => {
    const h = await start();
    h.press('toolbar', 'Hole');
    h.record('a hole needs a sketch');
    h.press('toolbar', 'Sketch');
    h.press('panel', 'XY');
    h.press('toolbar', 'Rectangle');
    h.click(at(0, 0));
    h.click(at(40, 30));
    h.press('toolbar', 'Finish sketch');
    h.press('toolbar', 'Extrude');
    h.type(h.field(DISTANCE), '10');
    h.press('panel', 'OK');
    h.click(at(20, 10, 10));
    h.press('toolbar', 'Sketch');
    h.press('toolbar', 'Point');
    h.click(at(10, 10, 10));
    h.click(at(30, 10, 10));
    h.press('toolbar', 'Finish sketch');
    const sketch = h.engine.getState().document.features.filter((f) => f.type === 'sketch').at(-1)?.id as string;
    const [left, right] = [pointIdAt(h, sketch, 10, 10), pointIdAt(h, sketch, 30, 10)];
    h.press('toolbar', 'Hole');
    h.record('a new hole: the latest sketch, its body the target, a plain hole through all backward, no point ticked yet');
    tick(h, left);
    h.record('a point ticked: the engine previews the hole');
    tick(h, right);
    h.choose('Kind', 'counterbore');
    h.record('a counterbore: the diameter kept, the head empty, the preview asks for it');
    h.type(h.field(HEAD_DIAMETER), '6');
    h.type(h.field(HEAD_DEPTH), '3');
    h.record('the head typed: the preview has the counterbore at both points');
    h.type(h.field(HEAD_DIAMETER), '3');
    h.record('a head not wider than the bore: the preview says why');
    h.type(h.field(HEAD_DIAMETER), '6');
    h.choose('Extent', 'distance');
    h.type(h.field(HOLE_DEPTH), '-2');
    h.record('a blind hole as deep as its head: refused by the preview');
    h.type(h.field(HOLE_DEPTH), '-6');
    h.type(h.field(LABEL), 'M3 socket head cap screw');
    h.press('panel', 'OK');
    h.record('OK: the hole is in the document with its label');
    h.row('Hole 1').click();
    h.record('selected: the summary names the label, the shape, the depth and the points; its faces are highlighted');
    doubleClick(h, 'Hole 1');
    h.choose('For', 'countersunk');
    h.record('from the catalog for a countersunk screw: the sizes both of its catalogs have (no M3.5)');
    h.type(h.field('Allowance (an expression added to the diameters, such as a parameter; empty = none)'), '0.2');
    h.press('panel', 'Fill from the catalog');
    h.record('filled from the catalog: a countersink with the allowance in its diameters, the angle in degrees, the label; the extent stays and the status line says so');
    h.type(h.field('Start of the mouth (mm or an expression; offset from the sketch plane along its normal)'), '1');
    h.choose('For', 'heatSetInsert');
    h.choose('Size', 'M3x4x4.5');
    h.press('panel', 'Fill from the catalog');
    h.record('filled for a heat-set insert: a plain hole, the depth of the insert as the distance, the start and the direction kept');
    h.type(h.field('Allowance (an expression added to the diameters, such as a parameter; empty = none)'), '0.2 +');
    h.press('panel', 'Fill from the catalog');
    h.record('an allowance that is no expression: the status line says why, the draft stays');
    h.choose('Kind', 'plain');
    h.type(h.field(LABEL), '');
    h.press('panel', 'OK');
    h.record('edited: a plain hole without a label');
    await matches(h, 'hole');
  });

  it('the chamfer at the mouth of a hole in the form: typed, the draft\'s across the kinds, none on a countersink, kept by the catalog, emptied (D78)', async () => {
    const h = await start();
    const XY = { kind: 'base', plane: 'XY' } as const;
    const corners: [number, number][] = [[0, 0], [40, 0], [40, 30], [0, 30]];
    // a plate 40 × 30 × 10 and a sketch on its top with the point q
    outside(h, {
      type: 'batch',
      commands: [
        { type: 'addFeature', feature: emptySketch('s', 's', XY) },
        ...corners.map(([x, y], i): Command => ({ type: 'addPoint', sketch: 's', id: `p${i}`, x, y })),
        ...corners.map((_, i): Command => ({ type: 'addCurve', sketch: 's', id: `l${i}`, curve: { type: 'line', a: `p${i}`, b: `p${(i + 1) % 4}` } })),
        { type: 'addFeature', feature: { id: 'plate', name: 'Plate', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [{ outerLoop: ['l0', 'l1', 'l2', 'l3'] }] }, extent: { type: 'distance', start: 0, distance: 10 }, operation: 'new' } },
        { type: 'addFeature', feature: emptySketch('top', 'Top', { kind: 'face', body: 'plate', face: { feature: 'plate', role: 'endCap' } }) },
        { type: 'addPoint', sketch: 'top', id: 'q', x: 10, y: 10 },
      ],
    });
    h.press('toolbar', 'Hole');
    tick(h, 'q');
    h.type(h.field(CHAMFER), '0.5');
    h.record('a chamfer typed: the preview has the cone at the mouth of the plain hole');
    h.choose('Kind', 'counterbore');
    h.type(h.field(HEAD_DIAMETER), '6');
    h.type(h.field(HEAD_DEPTH), '3');
    h.record('a counterbore: the chamfer of the draft stays, now at the rim of the head');
    h.type(h.field(CHAMFER), '0.8');
    h.choose('Kind', 'countersink');
    h.record('a countersink: no field of a chamfer, and none in the draft');
    h.choose('Kind', 'plain');
    h.record('plain again: no chamfer, as the draft has none, although the plain shape had 0.5');
    h.choose('Kind', 'counterbore');
    h.record('the counterbore again: its head remembered, not its chamfer of 0.8');
    h.type(h.field(CHAMFER), '0.4');
    h.choose('For', 'socketHead');
    h.press('panel', 'Fill from the catalog');
    h.record('filled from the catalog for a socket head: the chamfer of the draft stays and the status line says so');
    h.press('panel', 'OK');
    const name = h.engine.getState().document.features.at(-1)?.name as string;
    h.row(name).click();
    h.record('selected: the summary names the chamfer; the cone is highlighted with the hole');
    doubleClick(h, name);
    h.type(h.field(CHAMFER), '');
    h.press('panel', 'OK');
    h.record('edited: the chamfer emptied, the patch removes it');
    const hole = h.engine.getState().document.features.at(-1);
    expect(hole?.type === 'hole' && 'chamfer' in hole.shape).toBe(false);
    await matches(h, 'hole-chamfer');
  });

  // A plate, a pin apart from it and a block that reaches into the plate, drawn through the app.
  const threeBodies = async (): Promise<Harness> => {
    const h = await start();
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

  it('a revolve: the profile, the axis of a base axis or of a line of a sketch, a whole turn or an angle, the summary (D58)', async () => {
    const h = await start();
    h.press('toolbar', 'Revolve');
    h.record('a revolve needs a sketch');
    // a half profile on XZ beside the axis Z, and a construction line at x = 30 drawn from outside
    const point = (id: string, x: number, y: number) => ({ type: 'addPoint', sketch: 'S', id, x, y }) as const;
    const line = (id: string, a: string, b: string, construction = false) => ({ type: 'addCurve', sketch: 'S', id, curve: { type: 'line', a, b, ...(construction ? { construction } : {}) } }) as const;
    outside(h, {
      type: 'batch',
      commands: [
        { type: 'addFeature', feature: { id: 'S', name: 'Profile', suppressed: false, type: 'sketch', plane: { kind: 'base', plane: 'XZ' }, points: {}, radii: {}, curves: {}, constraints: {}, external: {}, solved: { inputs: '', external: {} } } },
        point('p1', 10, 0),
        point('p2', 20, 0),
        point('p3', 20, 10),
        point('p4', 10, 10),
        line('a', 'p1', 'p2'),
        line('b', 'p2', 'p3'),
        line('c', 'p3', 'p4'),
        line('d', 'p4', 'p1'),
      ],
    });
    h.row('Profile').click();
    h.press('toolbar', 'Revolve');
    h.record('a new revolve: the one region picked, the axis Z of the plane XZ, a whole turn, a new body; the preview has the ring and draws its axis');
    h.choose('Extent', 'angle');
    h.record('an angle: a start of 0° and 90°');
    h.type(h.field('Angle (° or an expression in radians; negative turns the other way)'), '360');
    h.record('an angle of a whole turn: the field refuses it');
    h.type(h.field('Angle (° or an expression in radians; negative turns the other way)'), '-120');
    h.choose('Axis', 'Y');
    h.record('the axis Y, the normal of the sketch: invalidAxis in the preview');
    h.choose('Axis', 'sketchLine');
    h.record('along a line of a sketch: the first line of the latest sketch that has one');
    h.choose('Line', 'b');
    h.record('the line b, the rim of the profile: the profile lies on one side of it');
    h.press('panel', 'OK');
    h.record('OK: the revolve is in the document');
    h.row('Revolve 1').click();
    h.record('selected: the summary names the sketch, the axis and the angle');
    doubleClick(h, 'Revolve 1');
    h.record('edited: the form with the draft of the feature');
    h.choose('Extent', 'full');
    h.press('panel', 'OK');
    h.record('OK: updateFeature with the whole turn, the axis and the profile');
    // a second sketch with a construction line: moving the profile there moves the axis along
    outside(h, {
      type: 'batch',
      commands: [
        { type: 'addFeature', feature: { id: 'S2', name: 'Second', suppressed: false, type: 'sketch', plane: { kind: 'base', plane: 'XZ' }, points: {}, radii: {}, curves: {}, constraints: {}, external: {}, solved: { inputs: '', external: {} } } },
        { type: 'addPoint', sketch: 'S2', id: 'q1', x: 40, y: 0 },
        { type: 'addPoint', sketch: 'S2', id: 'q2', x: 40, y: 10 },
        { type: 'addCurve', sketch: 'S2', id: 'qx', curve: { type: 'line', a: 'q1', b: 'q2', construction: true } },
      ],
    });
    h.row('Second').click();
    h.press('toolbar', 'Revolve');
    h.choose('Sketch', 'S');
    h.record('a new revolve in the second sketch, its profile moved to the first: the axis Z of the first, not the line of the second');
    await matches(h, 'revolve');
  });

  it('more planes: the midplane with a plane picked in the view, a tilt about an axis or about the axis of a round face (D60)', async () => {
    const h = await start();
    // a plate 40 × 30, 10 thick, with a bore of radius 3 about (10, 15)
    h.press('toolbar', 'Sketch');
    h.press('panel', 'XY');
    h.press('toolbar', 'Rectangle');
    h.click(at(0, 0));
    h.click(at(40, 30));
    h.press('toolbar', 'Circle');
    h.click(at(10, 15));
    h.click(at(13, 15));
    h.press('toolbar', 'Finish sketch');
    h.press('toolbar', 'Extrude');
    h.click(at(30, 10));
    h.type(h.field(DISTANCE), '10');
    h.press('panel', 'OK');
    h.record('a plate with a bore');

    h.press('toolbar', 'Plane');
    h.press('panel', 'XY');
    h.record('a new plane on XY: the buttons of the midplane and of the tilt');
    h.press('panel', 'Midplane with… (pick)');
    h.record('the pick of the second plane armed');
    h.click(at(30, 25, 10));
    h.record('the top of the plate picked: the midplane of XY and the top, offset by 10');
    h.type(h.field(OFFSET), '0');
    h.press('panel', 'Add a tilt');
    h.record('a tilt about the axis X by 30°: the preview draws the axis through the square');
    h.type(h.field(TILT_ANGLE), '-20');
    h.record('the angle typed in degrees');
    h.press('panel', 'OK');
    const first = h.engine.getState().document.features.find((f) => f.type === 'plane') as PlaneFeature;
    expect(first).toMatchObject({ midplaneWith: { kind: 'face' }, tilt: { axis: { kind: 'base', axis: 'X' } }, offset: 0 });
    expect(first.tilt?.angle).toBeCloseTo((-20 * Math.PI) / 180, 12);
    h.row(first.name).click();
    h.record('selected: the summary names the midplane and the tilt');
    doubleClick(h, first.name);
    h.press('panel', 'Remove the midplane');
    h.press('panel', 'Remove the tilt');
    h.record('both removed in the form: the plane on XY again');
    h.press('panel', 'OK');
    const edited = h.engine.getState().document.features.find((f) => f.id === first.id) as PlaneFeature;
    expect([edited.midplaneWith, edited.tilt, edited.expressions?.['tilt/angle']]).toEqual([undefined, undefined, undefined]);

    // a plane through the axis of the bore, turned from YZ
    h.press('toolbar', 'Plane');
    h.press('panel', 'YZ');
    h.type(h.field(OFFSET), '0');
    h.press('panel', 'Add a tilt');
    h.record('a tilt of YZ starts about Y, the first base axis in the plane');
    h.choose('Axis', 'X');
    h.record('about X: the axis is across the plane, invalidAxis in the preview');
    h.choose('Axis', 'face');
    h.record('the kind of a round face arms the pick: the view picks faces');
    h.click(at(30, 25, 10));
    h.record('the top of the plate is flat: refused, the pick stays armed');
    // the far wall of the bore, seen through its opening
    h.click(at(11.8, 17.4, 8));
    h.record('the bore picked: the plane through its axis, turned by 30° from YZ');
    h.press('panel', 'OK');
    const second = h.engine.getState().document.features.at(-1) as PlaneFeature;
    expect(second.tilt?.axis).toMatchObject({ kind: 'face', face: { role: 'side' } });
    const frame = h.engine.getState().evaluation.features[second.id]?.plane;
    expect(frame?.normal[2]).toBeCloseTo(0, 9);
    expect((10 - (frame?.origin[0] ?? NaN)) * (frame?.normal[0] ?? NaN) + (15 - (frame?.origin[1] ?? NaN)) * (frame?.normal[1] ?? NaN)).toBeCloseTo(0, 6);
    h.row(second.name).click();
    h.record('selected: the summary names the face of the axis');

    // a pattern of the plate about the axis of the bore, picked in the view
    h.press('toolbar', 'Pattern');
    h.choose('Repeat', 'body');
    h.choose('Axis', 'face');
    h.record('a pattern of the plate: the kind of a round face arms the pick');
    h.click(at(11.8, 17.4, 8));
    h.record('the bore picked: the copies turn about its axis');
    h.press('panel', 'OK');
    const pattern = h.engine.getState().document.features.at(-1) as PatternFeature;
    expect(pattern.transform).toMatchObject({ type: 'circular', axis: { kind: 'face', face: { role: 'side' } } });
    h.row(pattern.name).click();
    h.record('selected: the summary of the pattern names the face of its axis');
    await matches(h, 'planes');
  });

  it('the model: selection in the view, the selected feature, export, the timeline, parameters and checks, collisions', async () => {
    const h = await threeBodies();
    h.record('a model of three bodies');

    // ----- selection in the view
    h.click(at(20, 15, 10));
    h.record('a face selected: what it is and its body');
    h.move(at(20, 0, 10));
    h.record('an edge under the pointer');
    h.click(at(20, 0, 10));
    h.record('an edge selected');
    h.press('panel', 'Export STL');
    h.press('toolbar', 'Export STL');
    h.press('toolbar', 'Save');
    h.record('the body of the selection exported alone, the model exported, the document saved');
    h.key('Escape');
    h.record('Escape drops the selection');

    // ----- the selected feature
    h.row('Extrude 1').click();
    h.record('a feature selected on the timeline: its summary, its body, its faces highlighted');
    h.type(h.field('Feature name'), 'Deska', true);
    h.record('renamed');
    h.press('panel', 'Suppress');
    h.record('suppressed: its body is gone');
    h.press('panel', 'Unsuppress');
    h.record('restored');
    h.row('Deska').click();
    h.record('a second click on the row drops the selection of the feature');
    h.click({ x: -20, y: 4 });
    h.record('a base plane selected in the view');
    h.row('Sketch 2').click();
    h.press('panel', 'Move the sketch to the selected plane');
    h.record('the sketch moved to the selected plane: the block follows');
    h.press('toolbar', '↶ Undo');
    h.record('undo by the button');
    h.press('panel', 'Delete');
    h.record('the sketch deleted: the extrusion that used it reports an error');
    h.press('toolbar', '↶ Undo');
    h.press('toolbar', '↷ Redo');
    h.press('toolbar', '↶ Undo');
    h.record('undo, redo and undo again');

    // ----- the timeline: the marker, a feature added in the middle, moving, hiding
    h.rowIcon('Deska', '⇤');
    h.record('the marker after the plate: the model is shown as it was there');
    h.press('toolbar', 'Plane');
    h.record('Rovina with a plane selected in the view: its form opens on that plane at once');
    h.press('panel', 'Cancel');
    h.key('Escape');
    h.press('toolbar', 'Plane');
    h.press('panel', 'YZ');
    h.type(h.field(OFFSET), '15');
    h.press('panel', 'OK');
    h.record('a plane added at the marker (the cancelled draft took the number 1): it goes into the middle and the marker follows it');
    h.press('timeline', 'Show the whole model');
    h.record('the whole model again');
    h.rowIcon('Plane 2', '↓');
    h.record('the plane moved later');
    h.rowIcon('Plane 2', '↑');
    h.rowIcon('Deska', '👁');
    h.record('moved back; the plate hidden');
    h.click(at(20, 15, 10));
    h.record('a hidden body is not picked: the base plane behind it is');
    h.rowIcon('Deska', '◌');
    h.rowIcon('Plane 2', '👁');
    h.record('the plate shown, the plane hidden');
    h.press('toolbar', 'Base planes');
    h.record('the base planes switched off');
    h.press('toolbar', 'Base planes');
    h.press('toolbar', 'Fit all');
    h.record('and on; the view fitted to the model');

    // ----- parameters and checks
    h.key('Escape');
    adder(h, 0).add.click();
    h.record('a parameter without a name is not added');
    h.type(adder(h, 0).name, 'w');
    h.type(adder(h, 0).value, '4 *');
    h.record('an incomplete expression is marked while typing');
    h.type(adder(h, 0).value, '40');
    adder(h, 0).add.click();
    h.record('a parameter');
    h.type(adder(h, 0).name, 'w');
    h.type(adder(h, 0).value, '1');
    adder(h, 0).add.click();
    h.record('the same name again is refused');
    h.type(adder(h, 0).name, 'h');
    h.type(adder(h, 0).value, 'w / 4');
    adder(h, 0).value.dispatchEvent(new (h.document.defaultView as unknown as { KeyboardEvent: typeof KeyboardEvent }).KeyboardEvent('keydown', { key: 'Enter' }));
    h.record('a second parameter, added with Enter');
    h.type(adder(h, 1).name, 'fits');
    h.type(adder(h, 1).value, 'h < 20');
    adder(h, 1).add.click();
    h.record('a check that holds');
    // a field of a form takes an expression with a parameter
    h.row('Extrude 3').click();
    h.press('panel', 'Edit feature');
    h.type(h.field(DISTANCE), 'h + 3');
    h.record('a field of a form with an expression: its value is next to it');
    h.press('panel', 'OK');
    h.row('Extrude 3').click();
    h.record('the summary shows the expression and its value');
    h.row('Extrude 3').click();
    h.type(shown(h, 'expr', '40'), '100', true);
    h.record('a parameter changed: the block grows, the check fails and the status says so');
    h.type(shown(h, 'pname', 'w'), 'width', true);
    h.record('a parameter renamed: the expression that uses it follows');
    h.type(shown(h, 'expr', '100'), 'nope + 1', true);
    h.record('an expression with an unknown name: the parameter is in error');
    h.type(shown(h, 'expr', 'h < 20'), 'h <', true);
    h.record('a check that is not valid is refused and the field shows the old one');
    h.type(shown(h, 'pname', 'fits'), 'small', true);
    h.press('panel', '✕', 2);
    h.record('the check renamed and deleted');
    h.press('panel', '✕', 0);
    h.record('a parameter deleted: the one that used it is in error, and so is the extrusion');
    h.press('toolbar', '↶ Undo');
    h.record('undo brings the parameter back');
    h.type(shown(h, 'expr', 'nope + 1'), '40', true);
    h.record('the parameter repaired: the block is back');
    // ----- collisions
    h.press('toolbar', 'Collisions');
    h.record('collisions: the block reaches into the plate');
    (h.document.querySelector('#panel .row') as HTMLElement).click();
    h.record('a pair picked: its two bodies are highlighted');
    h.rowIcon('Deska', '⇤');
    h.record('the marker moved: the answer belongs to another state and is hidden, with its note');
    h.press('timeline', 'Show the whole model');
    h.record('back at the end: the answer is shown again');
    h.press('panel', 'Ask again');
    h.record('checked again');
    h.press('panel', 'Close');
    h.record('closed');
    // ----- the generic form of a query: measuring
    const menu = h.document.querySelector('#toolbar select') as HTMLSelectElement;
    const control = (label: string, index: number): HTMLSelectElement => (h.field(label).closest('label') as HTMLElement).querySelectorAll('select, input')[index] as HTMLSelectElement;
    h.type(menu, 'measure', true);
    h.record('the query Measure opened from the menu: its two arguments, the first armed');
    h.click(at(10, 15, 10));
    h.record('a click on a face goes to the armed argument, not to the selection; the next argument is armed');
    h.click(at(90, 15, 10));
    h.record('a click near the rim of the pin gives its edge: both entities given');
    h.press('panel', 'Ask');
    h.record('asked: the numbers with their units, the face highlighted, the smallest distance drawn');
    h.type(control('To', 0), 'sketchPoint', true);
    h.type(control('To', 1), control('To', 1).options[1].value, true);
    h.type(control('To', 2), 'origin', true);
    h.record('the second entity chosen from the lists: a sketch and its point; the answer stays that of the question asked');
    h.press('panel', 'Ask again');
    h.record('asked again: the face against a sketch point');
    h.type(h.document.querySelector('#toolbar select') as HTMLSelectElement, 'measure', true);
    h.press('panel', 'Ask');
    h.record('asked with nothing given: the engine names the argument, and its row is marked');
    h.press('panel', 'Pick in the view'); // nothing is armed after a question
    h.click(at(10, 15, 10));
    h.click(at(90, 15, 10));
    h.press('panel', 'Ask again');
    h.record('the arguments given and asked again: the note of the error goes with it');
    // a number out of its range reaches the engine, which refuses it at its argument
    h.press('toolbar', 'Collisions');
    h.type(h.field('Threshold (optional)'), '5', true);
    h.type(h.field('Threshold (optional)'), '-1', true);
    h.press('panel', 'Ask again');
    h.record('a threshold below zero: marked while typed, sent as typed, refused by the engine at the threshold');
    h.type(h.document.querySelector('#toolbar select') as HTMLSelectElement, 'body', true);
    h.type(h.field('Body'), (h.field('Body') as HTMLSelectElement).options[1].value, true);
    h.press('panel', 'Ask');
    h.record('a query without a view: its answer as a tree of names and values');
    h.press('panel', 'Close');
    h.record('the query closed');
    // ----- a picture of the model, saved by its button
    h.press('toolbar', 'Save picture');
    await until(() => h.downloads.includes('model.png'), 'the picture');
    h.record('a picture of the model saved: every body in its colour, from the camera of the view, drawn off the screen');
    // ----- the section view: the model cut, the cut filled, and what is cut away not picked
    h.type(h.document.querySelector('#toolbar select') as HTMLSelectElement, 'section', true);
    h.click(at(10, 15, 10));
    h.type(h.field('Offset (optional)'), '-5', true);
    h.record('the query Section: the plane is the top of the plate, taken from a click, 5 mm into the body');
    h.press('panel', 'Ask');
    h.record('asked: the model is cut, the cut of the three bodies filled and outlined, the bodies with their areas');
    h.click(at(10, 15, 5));
    h.record('a click on the filled cut selects nothing: behind it is the inside of the plate');
    h.click(at(20, 0, 2.5));
    h.record('a click on a wall below the cut selects as ever');
    h.key('Escape');
    h.move(at(95, 15, 10));
    h.record('the rim of the pin that is cut away is not under the pointer; the one below the cut is');
    h.press('panel', '+1 mm');
    h.record('the plane stepped along its normal: asked again with the arguments of the form');
    h.rowIcon('Extrude 2', '👁');
    h.record('the pin hidden: its fill and its outline go with it');
    h.press('toolbar', 'Save picture');
    await until(() => h.downloads.includes('model.png'), 'the picture');
    h.record('a picture saved while the section is shown: the bodies that are not hidden keep their colours, cut as the view is, each cut filled in the shade of its body');
    h.rowIcon('Extrude 2', '◌');
    const flip =h.field('From the other side (optional)') as HTMLInputElement;
    flip.checked = true;
    h.type(flip, 'on', true);
    h.press('panel', 'Ask again');
    h.record('seen from the other side: the other half is cut away');
    h.press('panel', 'Close');
    h.record('the section closed: the model is whole again');
    // ----- the gap view: the pairs as rows, and where a gap is
    h.type(h.document.querySelector('#toolbar select') as HTMLSelectElement, 'gap', true);
    h.type(h.field('Search distance (optional)'), '100', true);
    h.press('panel', 'Ask');
    h.record('the query Smallest gap within 100 mm: a row per pair, the closest first, a pair at zero with its contact');
    const gapRows = (): HTMLElement[] => Array.from(h.document.querySelectorAll('#panel .row')) as HTMLElement[];
    gapRows()[0].click();
    h.record('a pair at zero picked: its two bodies are highlighted');
    gapRows()[gapRows().length - 1].click();
    h.record('a pair with a gap picked: the two faces named and highlighted, the two points joined by a line with its length');
    h.press('toolbar', 'Save picture');
    await until(() => h.downloads.includes('model.png'), 'the picture');
    h.record('a picture saved while another answer is shown: the model alone, not cut and without what the answer highlights');
    h.view.failing = 'no WebGL';
    h.press('toolbar', 'Save picture');
    await until(() => (h.document.getElementById('status')?.textContent ?? '').startsWith('The picture could not'), 'the refusal');
    h.record('a picture the view cannot draw: nothing is saved and the status bar says why');
    h.view.failing = undefined;
    h.type(h.field('Most pairs (optional)'), '1', true);
    h.press('panel', 'Ask again');
    h.record('at most one pair listed: the panel says how many there are');
    h.press('panel', 'Close');
    h.record('the gaps closed');
    // ----- a query without a view whose answer has units at every depth: the mass
    h.type(h.document.querySelector('#toolbar select') as HTMLSelectElement, 'mass', true);
    // two bodies: the first is chosen before the second row is added, and stays
    const item = (index: number): HTMLSelectElement => h.document.querySelectorAll('#panel .item select')[index] as HTMLSelectElement;
    h.press('panel', 'Add');
    h.type(item(0), 'e1', true);
    h.press('panel', 'Add');
    h.type(item(1), 'e2', true);
    h.type(h.field('Density (optional)'), '1.24', true);
    // a density of its own for the second body: a row of the record by body
    h.type(h.field('Density by body (optional)'), 'e2', true);
    h.type(h.document.querySelector('#panel label .item input') as HTMLInputElement, '7.8', true);
    h.record('the query Mass properties: two bodies added to the list, the density typed with its unit, a density by body');
    h.press('panel', 'Ask');
    h.record('asked: the mass, the centre of mass and the rows of the tensor with their units; each body with its density and fill factor');
    h.type(h.field('Density (optional)'), '', true);
    h.press('panel', 'Ask again');
    h.record('asked without the density for all: refused at the density for the body that has none, its row marked');
    h.press('panel', 'Close');
    // ----- the print view: a row per body and orientation, and the faces of a picked one
    h.type(h.document.querySelector('#toolbar select') as HTMLSelectElement, 'print', true);
    // the first orientation by a direction that leans, the second by the face that lies on the bed
    const way = (index: number): HTMLElement => h.field('What is up', index).parentElement as HTMLElement;
    h.press('panel', 'Add', 1);
    h.type(h.field('What is up'), 'up', true);
    ['1', '0', '0.5'].forEach((part, axis) => h.type(way(0).querySelectorAll('input')[axis], part, true));
    h.press('panel', 'Add', 1);
    h.type(h.field('What is up', 1), 'onBed', true);
    h.type(way(1).querySelectorAll('select')[1], 'e1', true);
    const faces = way(1).querySelectorAll('select')[2];
    h.type(faces, Array.from(faces.options).find((option) => option.value.includes('endCap'))?.value ?? '', true);
    h.type(h.field('x'), '35', true);
    h.type(h.field('y'), '35', true);
    h.type(h.field('Height'), '200', true);
    h.record('the query Print check: an orientation by a direction, one by a face chosen from the lists of its body, and a bed');
    h.press('panel', 'Ask');
    h.record('asked: a row per body and orientation with its overhang, its height and what lies on the bed; what does not fit the bed says so');
    const printRows = (): HTMLElement[] => Array.from(h.document.querySelectorAll('#panel .row')) as HTMLElement[];
    printRows()[0].click();
    h.record('a row picked: the overhanging faces are listed with their areas and heights and painted on the model');
    printRows()[1].click();
    h.record('the row of the other orientation picked: the face on the bed is painted, nothing overhangs');
    // a stricter printer, a smallest overhang and one face a list
    h.type(h.field('Turn (optional)'), '30', true);
    h.type(h.field('Overhang angle (optional)'), '20', true);
    h.type(h.field('Smallest overhang listed (optional)'), '100', true);
    h.type(h.field('Most faces (optional)'), '1', true);
    h.press('panel', 'Ask again');
    printRows()[0].click();
    h.record('overhangs from 20°, the first orientation turned, at most one face a list: the picked row says what its list leaves out, and the panel how much was listed in all');
    printRows()[2].click();
    h.record('a row with an overhang below the smallest area listed: counted, not listed and not painted');
    h.press('panel', 'Close');
    h.record('the print check closed');
    h.press('toolbar', 'Collisions');
    outside(h, { type: 'renameFeature', id: 'e2', name: 'Kolík' });
    h.record('a change of the document throws the answer away');
    h.press('toolbar', 'Sketch');
    h.press('panel', 'Cancel');
    h.record('waiting for a plane cancelled');
    // ----- a condition of the suppression (D84)
    h.row('Sketch 2').click();
    h.type(h.field('Suppressed when'), 'width', true);
    h.record('a number as the condition is refused, with the hint n != 0');
    h.type(h.field('Suppressed when'), 'width > 50', true);
    h.record('the sketch of the block switched by a condition: it does not hold, the button is disabled; the block, without one, is warned');
    h.row('Extrude 3').click();
    h.record('the block selected: the warning names the sketch and both cures');
    h.type(shown(h, 'expr', '40'), '60', true);
    h.record('the parameter makes the condition hold: the sketch is suppressed, the block broken');
    h.row('Sketch 2').click();
    h.type(h.field('Suppressed when'), '', true);
    h.record('the condition emptied: the sketch stays suppressed, by hand now, and the button is enabled');
    h.press('panel', 'Unsuppress');
    h.type(shown(h, 'expr', '60'), '40', true);
    h.record('unsuppressed and the parameter back: the block is clean');
    // a condition in error (review of D84): the note under the field, the sketch opened, the field emptied
    outside(h, { type: 'setParameter', name: 'flag', expr: '0' });
    h.type(h.field('Suppressed when'), 'flag == 1', true);
    outside(h, { type: 'removeParameter', name: 'flag' });
    h.record('the parameter of the condition removed: the sketch is in error, and a note says what emptying the field does');
    doubleClick(h, 'Sketch 2');
    h.record('the sketch opened while its condition is in error: the panel names the condition, not the plane');
    h.press('toolbar', 'Finish sketch');
    h.type(h.field('Suppressed when'), '', true);
    h.record('emptied while in error: the last valid value takes over, the sketch is on again');
    h.press('toolbar', 'New');
    h.record('a new document');
    await matches(h, 'model');
  });

  it('a combine of finished bodies with a clearance, and a split of a body by a plane (D56); every copy of a pattern as a tool (D83)', async () => {
    const h = await start();
    // two bodies built by commands: a plate and a block that stands in it
    const box = (id: string, x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, name = id === 'plate' ? 'Plate' : 'Block'): Command[] => {
      const sketch = `${id}S`;
      const corners: [number, number][] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
      return [
        { type: 'addFeature', feature: emptySketch(sketch, `${id} sketch`, { kind: 'base', plane: 'XY' }) },
        ...corners.flatMap(([x, y], i): Command[] => [
          { type: 'addPoint', sketch, id: `${id}p${i}`, x, y },
          { type: 'addConstraint', sketch, id: `${id}f${i}`, constraint: { type: 'fixed', point: `${id}p${i}`, x, y } },
        ]),
        ...corners.map((_, i): Command => ({ type: 'addCurve', sketch, id: `${id}l${i}`, curve: { type: 'line', a: `${id}p${i}`, b: `${id}p${(i + 1) % 4}` } })),
        { type: 'addFeature', feature: { id, name, suppressed: false, type: 'extrude', profile: { type: 'regions', sketch, regions: [{ outerLoop: [0, 1, 2, 3].map((i) => `${id}l${i}`) }] }, extent: { type: 'distance', start: z0, distance: z1 - z0 }, operation: 'new' } },
      ];
    };
    outside(h, { type: 'batch', commands: [...box('plate', 0, 0, 40, 30, 0, 10), ...box('block', 10, 10, 20, 20, 5, 15)] });
    h.record('a plate and a block that stands in it');

    h.press('toolbar', 'Combine');
    h.record('a new combine: a difference that keeps its tools, no target yet');
    h.choose('Target', 'plate');
    tick(h, 'Block');
    h.record('the plate less the block: the preview');
    h.type(h.field('Clearance (mm or an expression; empty for none)'), '0.3');
    h.record('with a clearance of 0.3: the pocket is the block grown by it');
    h.type(h.field('Clearance (mm or an expression; empty for none)'), '0.0001');
    h.record('a clearance too small to tell from none: the form says why');
    h.type(h.field('Clearance (mm or an expression; empty for none)'), '0.3');
    h.choose('Operation', 'union');
    h.record('a union: no clearance offered');
    h.choose('Operation', 'difference');
    h.type(h.field('Clearance (mm or an expression; empty for none)'), '0.3');
    h.press('panel', 'OK');
    h.record('OK: the combine is in the document');
    expect(h.engine.getState().document.features.find((f) => f.type === 'combine')).toMatchObject({ operation: 'difference', target: 'plate', tools: ['block'], keepTools: true, clearance: 0.3 });
    h.row('Combine 1').click();
    h.record('selected: the summary');

    h.press('toolbar', 'Split');
    h.record('a new split of the latest body, the block, by XY until a plane is picked: XY does not cut it, the form says so');
    h.click(at(35, 25, 10));
    h.record('the top of the plate picked: the block split by its plane');
    h.click(at(35, 25, 10));
    h.record('a click on the plate with Pick no longer armed: the plate is the body (its own top does not cut it)');
    h.click(at(15, 15, 15));
    h.record('a click on the top of the block: the block is the body again');
    h.choose('New body', 'forward');
    h.press('panel', 'OK');
    h.record('OK: the split is in the document, the part above the plate a body of its own');
    expect(Object.keys(h.engine.getState().evaluation.bodies)).toContain(h.engine.getState().document.features.find((f) => f.type === 'split')?.id);

    // D83: a peg, a row of its copies and a split of the copy 1, by commands
    outside(h, {
      type: 'batch',
      commands: [
        ...box('peg', 2, 22, 6, 26, 5, 15, 'Peg'),
        { type: 'addFeature', feature: { id: 'pegs', name: 'Pegs', suppressed: false, type: 'pattern', source: { type: 'body', body: 'peg' }, transform: { type: 'linear', direction: { kind: 'base', axis: 'X' }, count: 3, span: { type: 'spacing', spacing: 10 } } } },
        { type: 'addFeature', feature: { id: 'cut', name: 'Cut peg', suppressed: false, type: 'split', body: 'pegs/1', plane: { kind: 'face', body: 'plate', face: { feature: 'plate', role: 'endCap' } }, side: 'forward' } },
      ],
    });
    h.record('a peg, a row of its copies, the copy 1 split at the top of the plate');
    h.press('toolbar', 'Combine');
    h.choose('Target', 'plate');
    tick(h, 'All copies of Pegs (2 now)');
    h.record('every copy of the row as one tool: the checkboxes of the copies are gone');
    tick(h, 'Peg');
    h.record('and the peg itself, listed by its ID');
    h.click(at(24, 26, 13));
    h.record('a click on a copy of the row: it is among all copies, nothing changes');
    h.press('panel', 'OK');
    h.record('OK: the combine with every copy of the row');
    expect(h.engine.getState().document.features.at(-1)).toMatchObject({ type: 'combine', target: 'plate', tools: [{ copiesOf: 'pegs' }, 'peg'] });
    h.row('Combine 2').click();
    h.record('selected: the summary names every copy of the row');
    h.row('Cut peg').click();
    h.record('the split of the copy 1: the combine is still on the part that kept the ID only');
    await matches(h, 'combine-split');
  });

  it('trim, extend and split in the sketch bar (D65): the piece under the pointer, the marks of the crossings, Split crossings, refusals', async () => {
    const h = await start();
    h.press('toolbar', 'Sketch');
    h.press('panel', 'XY');
    h.press('toolbar', 'Rectangle');
    h.click(at(0, 0));
    h.click(at(40, 30));
    h.press('toolbar', 'Finish sketch');
    h.press('toolbar', 'Extrude');
    h.press('panel', 'OK');
    doubleClick(h, 'Sketch 1');
    h.press('toolbar', 'Circle');
    h.click(at(20, -8));
    h.click(at(32, -8));
    h.record('a circle across the bottom edge: the profile is invalid, its two crossings marked, the panel says how to repair it');

    h.press('toolbar', 'Trim');
    h.move(at(20, -19.9));
    h.record('the tool Trim over the circle below the edge: the piece between the crossings drawn dashed');
    h.click(at(20, -19.9));
    h.record('a click removes it: the circle is an arc, the edge cut at the crossings, the extrusion followed; the status says so');
    h.move(at(20, 0.05));
    h.record('over the piece of the edge inside the arc');
    h.click(at(20, 0.05));
    h.record('removed: the outline is notched, the half disc gone from the extrusion');
    h.click(at(70, 70));
    h.record('a click away from every curve says what the tool wants');

    h.press('toolbar', 'Line');
    h.click(at(10, 10));
    h.click(at(10, 20));
    h.key('Escape');
    h.press('toolbar', 'Extend');
    h.move(at(10, 19));
    h.record('the tool Extend near the upper end of a line inside: its extension to the top side drawn dashed');
    h.click(at(10, 19));
    h.record('a click extends it: the top side cut there');
    h.click(at(0.05, 15));
    h.record('an end two curves share is refused with the reason');

    h.press('toolbar', 'Line');
    h.click(at(35, -10));
    h.click(at(35, 40));
    h.key('Escape');
    h.press('toolbar', 'Split');
    h.record('a line across the outline; the tool Split shows Split crossings in its panel');
    h.press('panel', 'Split crossings');
    h.record('every crossing of the outline cut; the extrusion keeps its body in two regions');
    h.click(at(0.05, 25));
    h.record('a curve nothing crosses is refused with the reason');
    await matches(h, 'trim');
  });

  it('a partly invalid sketch (D80): the regions that stand filled, the faulty curves in red, the panel, the region a new extrusion chooses', async () => {
    const h = await start();
    h.press('toolbar', 'Sketch');
    h.press('panel', 'XY');
    // two lines that cross each other first, then a rectangle apart from them
    h.press('toolbar', 'Line');
    h.click(at(-30, 5));
    h.click(at(-10, 25));
    h.key('Escape');
    h.press('toolbar', 'Line');
    h.click(at(-30, 25));
    h.click(at(-10, 5));
    h.key('Escape');
    h.record('two crossing lines: every curve faulty, no region');
    h.press('toolbar', 'Rectangle');
    h.click(at(0, 0));
    h.click(at(40, 30));
    h.record('a rectangle apart from them: its region stands and is filled, the crossing lines drawn in red, the panel counts both');
    h.press('toolbar', 'Finish sketch');
    h.press('toolbar', 'Extrude');
    h.record('a new extrusion chooses the region that stands');
    h.press('panel', 'OK');
    h.record('the extrusion is built');
    await matches(h, 'partial-profile');
  });

  it('a chamfer and a fillet of edges picked in the view from the body before them: the list, a removal, the size, the summary (D63)', async () => {
    const h = await start();
    const sketch = 'plateS';
    const corners: [number, number][] = [[0, 0], [40, 0], [40, 30], [0, 30]];
    outside(h, {
      type: 'batch',
      commands: [
        { type: 'addFeature', feature: emptySketch(sketch, 'plate sketch', { kind: 'base', plane: 'XY' }) },
        ...corners.flatMap(([x, y], i): Command[] => [
          { type: 'addPoint', sketch, id: `p${i}`, x, y },
          { type: 'addConstraint', sketch, id: `f${i}`, constraint: { type: 'fixed', point: `p${i}`, x, y } },
        ]),
        ...corners.map((_, i): Command => ({ type: 'addCurve', sketch, id: `l${i}`, curve: { type: 'line', a: `p${i}`, b: `p${(i + 1) % 4}` } })),
        { type: 'addFeature', feature: { id: 'plate', name: 'Plate', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch, regions: [{ outerLoop: ['l0', 'l1', 'l2', 'l3'] }] }, extent: { type: 'distance', start: 0, distance: 10 }, operation: 'new' } },
      ],
    });
    h.record('a plate 40 × 30 × 10');

    h.press('toolbar', 'Chamfer');
    h.record('a new chamfer: picking edges is armed, no edge yet');
    h.click(at(20, 0, 10));
    h.record('the top front edge picked: the view shows the plate before the chamfer with the edge over it');
    h.click(at(40, 15, 10));
    h.record('the top right edge picked too: two edges in the list');
    h.click(at(20, 0, 10));
    h.record('the top front edge clicked again: taken out of the list');
    h.click(at(20, 0, 10));
    h.type(h.field('Distance (mm, along both faces)'), '2');
    h.record('picked again, the distance 2');
    h.press('panel', 'Picking… (click to stop)');
    h.record('picking stopped: the view shows the preview, the setbacks under the form');
    h.press('panel', 'Remove', 0);
    h.record('the first edge removed by its button');
    h.press('panel', 'OK');
    h.record('OK: the chamfer is in the document');
    expect(h.engine.getState().document.features.find((f) => f.type === 'chamfer')).toMatchObject({ body: 'plate', distance: 2, edges: [{ a: { feature: 'plate', role: 'endCap' }, b: { feature: 'plate', role: 'side', curve: 'l0' } }] });
    h.row('Chamfer 1').click();
    h.record('selected: the summary');

    h.press('toolbar', 'Fillet');
    h.record('a new fillet of the plate, picking armed');
    h.click(at(0, 15, 5));
    h.type(h.field('Radius (mm)'), '20');
    h.record('the top left edge picked, a radius too large for its faces: the error names the edge and the face');
    h.type(h.field('Radius (mm)'), '3');
    h.press('panel', 'OK');
    h.record('a radius of 3: OK, the fillet is in the document');
    expect(h.engine.getState().document.features.find((f) => f.type === 'fillet')).toMatchObject({ body: 'plate', radius: 3 });
    expect(h.engine.getState().evaluation.features.fillet1.status).toBe('ok');
    await matches(h, 'chamfer-fillet');
  });

  it('a cosmetic thread on a pin: the face picked in the view, a size of the catalog, the fields, the helix in the view, the summary (D76)', async () => {
    const h = await start();
    const sketch = 'pinS';
    outside(h, {
      type: 'batch',
      commands: [
        { type: 'addFeature', feature: emptySketch(sketch, 'pin sketch', { kind: 'base', plane: 'XY' }) },
        { type: 'addPoint', sketch, id: 'c', x: 0, y: 0 },
        { type: 'addConstraint', sketch, id: 'fc', constraint: { type: 'fixed', point: 'c', x: 0, y: 0 } },
        { type: 'addCurve', sketch, id: 'k', curve: { type: 'circle', center: 'c' }, radius: 5 },
        { type: 'addConstraint', sketch, id: 'rk', constraint: { type: 'radius', curve: 'k', value: 5, driving: true } },
        { type: 'addFeature', feature: { id: 'pin', name: 'Pin', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch, regions: [{ outerLoop: ['k'] }] }, extent: { type: 'distance', start: 0, distance: 20 }, operation: 'new' } },
      ],
    });
    h.record('a pin of 10 mm, 20 long');

    h.press('toolbar', 'Thread');
    h.record('a new thread: picking faces is armed, M6 until a size is chosen');
    h.click(at(-3, -4, 10));
    h.record('the side of the pin picked: an M6 thread on a pin of 10 is refused, the error says the size');
    h.choose('Size (ISO metric)', 'M10');
    h.record('M10 from the catalog: diameter, pitch and label filled in, the preview draws the helix');
    h.type(h.field('Length (mm; empty: to the far end of the face)'), '12');
    h.choose('Hand', 'left');
    h.record('12 long, left-hand');
    h.press('panel', 'OK');
    h.record('OK: the thread is in the document');
    const feature = h.engine.getState().document.features.find((f) => f.type === 'thread');
    expect(feature).toMatchObject({ body: 'pin', faces: [{ feature: 'pin', role: 'side', curve: 'k' }], modelled: false, diameter: 10, pitch: 1.5, hand: 'left', length: 12, label: 'M10' });
    expect(h.engine.getState().evaluation.features[feature!.id].status).toBe('ok');
    // the view draws the helix of the thread: 12 long, every point a hair off the wall
    const helix = h.view.scene.lines.find((line) => line.color === 0x0f766e);
    expect(helix?.segments.length).toBeGreaterThan(6 * 8 * 8);
    for (let i = 0; i < helix!.segments.length; i += 3) {
      expect(Math.hypot(helix!.segments[i], helix!.segments[i + 1])).toBeCloseTo(5.05, 6);
      expect(helix!.segments[i + 2]).toBeGreaterThanOrEqual(8 - 1e-9);
    }
    h.row('Thread 1').click();
    h.record('selected: the summary');
    // the review of stage 1: an edited thread of a size of the catalog shows that size
    doubleClick(h, 'Thread 1');
    h.record('edited: the size M10 in the picker, the walls said against it');
    expect((h.field('Size (ISO metric)') as HTMLSelectElement).value).toBe('M10');
    h.press('panel', 'Cancel');
    await matches(h, 'thread');
  });

  it('the properties of a body: the form, the line of the body, the view, the export, an entry whose body is gone (D48)', async () => {
    const h = await start();
    h.press('toolbar', 'Sketch');
    h.press('panel', 'XY');
    h.press('toolbar', 'Rectangle');
    h.click(at(0, 0));
    h.click(at(40, 30));
    h.press('toolbar', 'Finish sketch');
    h.press('toolbar', 'Extrude');
    h.press('panel', 'OK');
    const body = h.engine.getState().evaluation.features[h.engine.getState().document.features[1].id].bodies[0];
    h.row('Extrude 1').click();
    h.record('the extrusion selected: the form of the properties of its body, empty, with the defaults as placeholders');
    h.choose('Material from the catalog', 'PETG');
    h.record('PETG from the catalog: the label and the density of the data sheet in the document; the line of the body has the material and the mass');
    h.type(h.field('Name'), 'Base plate', true);
    h.record('a name: the line, the form and the heading use it');
    h.type(h.field('Density (g/cm3)'), 'nope * 2', true);
    h.record('a density that does not evaluate: refused, the status line says why');
    h.type(h.field('Mass (g)'), '280', true);
    h.choose('Use', 'reference');
    h.record('a weighed mass and the use reference: the mass wins over the density, the export of the model has no printed body');
    h.type(h.field('Colour'), '#30343A', true);
    h.record('a colour: stored in lower case, the view draws the body in it');
    h.choose('Use', 'auxiliary');
    h.record('auxiliary: the view draws it see-through, it has no mass');
    h.press('panel', 'Delete');
    h.record('the extrusion deleted: its properties stay, listed as without a body');
    h.press('panel', 'Remove');
    h.record('removed: the document has no properties');
    h.engine.undo();
    h.engine.undo();
    h.record('undo twice: the extrusion and its properties are back');
    expect(Object.keys(h.engine.getState().document.bodyProperties)).toEqual([body]);
    h.row('Extrude 1').click();
    h.press('panel', 'Clear the properties');
    h.record('the properties cleared by the button of the form');
    // A copy made by a pattern of the body: its form offers the use of its source, read from the
    // result of the source, not its own use.
    outside(h, { type: 'addFeature', feature: { id: 'pat', name: 'Pattern', suppressed: false, type: 'pattern', source: { type: 'body', body }, transform: { type: 'circular', axis: { kind: 'base', axis: 'Z' }, count: 2, span: { type: 'full' } } } });
    outside(h, { type: 'setBodyProperties', body: 'pat/1', patch: { use: 'reference' } });
    h.row('Extrude 1').click(); // the extrusion no longer selected on the timeline: the form is that of the face picked
    h.click(at(-20, -15, 10));
    h.record('a face of the copy selected: its form says it is a copy, its own use is reference, the empty choice is the use of its source');
    const useOf = () => Array.from((h.field('Use') as HTMLSelectElement).options).map((option) => option.textContent);
    expect(useOf()[0]).toBe('As its source: Printed part');
    outside(h, { type: 'setBodyProperties', body, patch: { use: 'auxiliary' } });
    h.record('the source made auxiliary: the empty choice of the copy follows it');
    expect(useOf()[0]).toBe('As its source: Auxiliary (no mass, not printed)');
    h.choose('Use', '');
    h.record('the empty choice: the copy has no use of its own and takes that of its source');
    expect(h.engine.getState().evaluation.bodyProperties['pat/1'].use).toBe('auxiliary');
    await matches(h, 'properties');
  });

  it('the settings of the document: the chord tolerance typed, a value out of its range, text that is no number, one undo (D93)', async () => {
    const h = await start();
    h.press('toolbar', 'Sketch');
    h.press('panel', 'XY');
    h.press('toolbar', 'Circle');
    h.click(at(20, 15));
    h.click(at(25, 15));
    h.press('toolbar', 'Finish sketch');
    h.press('toolbar', 'Extrude');
    h.record('the form of the extrusion');
    h.press('panel', 'OK');
    h.record('a cylinder of radius 5: the section Document settings at the end of the panel, the chord tolerance 0.01');
    const field = (): HTMLInputElement => h.field('Chord tolerance (mm)') as HTMLInputElement;
    const body = h.engine.getState().evaluation.features[h.engine.getState().document.features[1].id].bodies[0];
    const coarse = h.engine.getState().evaluation.bodies[body].solid;
    h.type(field(), '0.001', true);
    h.record('0.001 typed: setSettings, the model recomputed, the status line says so');
    expect(h.engine.getState().document.settings.chordTolerance).toBe(0.001);
    expect(h.engine.getState().evaluation.bodies[body].solid.triangles.length).toBeGreaterThan(coarse.triangles.length);
    h.type(field(), '0.00001');
    h.record('0.00001 while typed: the field is marked with the range');
    h.type(field(), '0.00001', true);
    h.record('0.00001 left: refused, nothing sent, the field shows 0.001 again');
    expect(field().value).toBe('0.001');
    h.type(field(), 'fine', true);
    h.record('text that is no number: refused, the field back');
    h.type(field(), '0.001', true);
    h.record('the value the document has: nothing sent');
    h.key('z', { ctrlKey: true });
    h.record('Ctrl+Z: one undo step brings 0.01 back, with the solids of before');
    expect(h.engine.getState().document.settings.chordTolerance).toBe(0.01);
    expect(h.engine.getState().evaluation.bodies[body].solid).toBe(coarse);
    expect(field().value).toBe('0.01');
    await matches(h, 'settings');
  });

  it('the mechanism: links and a joint made in the panel, the slider, the pose in the view, the query as modelled, a blocked link (D49)', async () => {
    const h = await threeBodies();
    h.record('a model of three bodies: the panel of the mechanism offers a new link');
    h.press('panel', 'New link');
    h.record('the form of a new link: a generated ID, a name, the bodies of the model');
    h.type(h.field('Name (empty: the ID)'), 'Base');
    tick(h, 'Extrude 1');
    h.press('panel', 'OK');
    h.record('the link Base with the plate: one setLink; the other bodies are in no link');
    h.press('panel', 'New link');
    h.type(h.field('Name (empty: the ID)'), 'Arm');
    tick(h, 'Extrude 3');
    h.press('panel', 'OK');
    h.record('the link Arm with the third body');
    h.press('panel', 'New joint');
    h.record('the form of a new joint: revolute about Z, the parent the first link, the child the next one');
    h.type(h.field('Name (empty: the ID)'), 'Elbow');
    h.type(h.field('Lower limit (° or an expression in radians)'), '-90');
    h.type(h.field('Upper limit (° or an expression in radians)'), '90');
    h.press('panel', 'OK');
    h.record('the joint Elbow: one setJoint; the tree has Arm under Elbow under Base');

    // ----- the slider: a preview while dragged, one command when released
    const slider = (): HTMLInputElement => {
      const found = h.document.querySelector<HTMLInputElement>('#panel input.pose');
      if (!found) throw new Error('there is no slider');
      return found;
    };
    h.type(slider(), '45');
    h.record('the slider dragged to 45°: a preview, the view shows the arm turned, the document is unchanged');
    expect(h.engine.getState().document.mechanism.joints.joint1).toMatchObject({ value: 0 });
    h.type(slider(), '90');
    h.type(slider(), '90', true);
    h.record('the slider released at 90°: one setPose, the status line says the view shows the pose');
    expect(h.engine.getState().document.mechanism.joints.joint1).toMatchObject({ value: Math.PI / 2 });
    h.press('toolbar', '↶ Undo');
    h.record('undo: the drag was one step, the arm is back as modelled');
    expect(h.engine.getState().document.mechanism.joints.joint1).toMatchObject({ value: 0 });
    h.press('toolbar', '↷ Redo');
    h.record('redo: turned again');
    h.click(at(-17.5, 45, 8));
    h.record('a click where the turned arm is drawn picks its top face');
    h.key('Escape');
    h.press('toolbar', 'Save picture');
    await until(() => h.downloads.length > 0, 'the picture to be saved');
    h.record('a picture of the model: the arm in the pose');

    // ----- the collisions in the pose and as modelled
    h.press('toolbar', 'Collisions');
    h.record('the collisions are asked in the pose: the turned arm touches nothing; the form offers "As modelled"');
    tick(h, 'As modelled');
    h.press('panel', 'Ask again');
    h.record('asked as modelled: the plate and the arm collide, and the view shows the model as modelled while the answer is shown');
    h.press('panel', 'Close');
    h.record('the query closed: the view shows the pose again');
    h.type(slider(), '45', true);
    h.press('toolbar', 'Collisions');
    (h.document.querySelector('#panel div.row') as HTMLElement).click();
    h.record('at 45° the arm reaches into the plate: the pair picked, its two bodies highlighted where the pose puts them');
    h.press('panel', 'Close');
    h.type(slider(), '90', true);

    // ----- a sketch is edited as modelled
    doubleClick(h, 'Sketch 2');
    h.record('in the sketch the view shows the model as modelled, and the status line says so');
    h.press('toolbar', 'Finish sketch');
    h.record('back in the model: the pose');

    // ----- the value by an expression, a value out of the limits that blocks the link
    outside(h, { type: 'setParameter', name: 'q', expr: '0.5' });
    h.type(h.field('Angle (° or an expression in radians)'), 'q', true);
    h.record('the value follows the parameter q: the slider is disabled, the field shows the expression and its value');
    outside(h, { type: 'setParameter', name: 'q', expr: '3' });
    h.record('q = 3 is outside the limits: the joint is in error, the arm is drawn with it at zero and marked, the status line names the joint');
    h.press('toolbar', 'Collisions');
    h.record('the collisions cannot be asked in the pose: the arm is blocked, the form says why');
    tick(h, 'As modelled');
    h.press('panel', 'Ask again');
    h.record('as modelled they can: the plate and the arm collide there');
    h.press('panel', 'Close');
    h.type(h.field('Angle (° or an expression in radians)'), '30', true);
    h.record('a number typed into the field replaces the expression: the arm is posed again');
    h.press('panel', 'Reset pose');
    h.record('reset pose: one setPose, every value without an expression to zero');

    // ----- the marker, the state before the first feature, removing
    h.rowIcon('Extrude 1', '⇤');
    h.record('the marker after the plate: the mechanism of that state, the arm has no body there');
    h.press('timeline', 'Show the whole model');
    const before = (h.app as { stateBefore(index: number): import('@trymesh/engine').EngineState }).stateBefore(0).evaluation.mechanism;
    expect(before.links.link1).toMatchObject({ bodies: [], missing: ['e1'] });
    expect(before.unassigned).toEqual([]);
    h.press('panel', 'Remove');
    h.record('removing the link Base, which the joint names, is refused with the reason');
    h.press('panel', 'Edit', 1);
    h.record('the form of the joint, filled in from the document');
    // ----- the drive (5b): four optional fields, each in its own unit
    h.type(h.field('Effort (N·mm or an expression; optional)'), '1100');
    h.type(h.field('Velocity (rad/s or an expression; optional)'), '6.2');
    h.type(h.field('Rotor inertia (g·mm² or an expression; optional)'), '5400');
    h.type(h.field('Gear ratio (a number or an expression; optional)'), '5.18');
    h.press('panel', 'OK');
    h.record('the drive of the joint: one setJoint with the four fields, the velocity in rad/s as typed (no degrees)');
    expect(h.engine.getState().document.mechanism.joints.joint1).toMatchObject({ effort: 1100, velocity: 6.2, rotorInertia: 5400, gearRatio: 5.18 });
    h.press('panel', 'Edit', 1);
    h.record('the form of the joint with its drive filled in');
    h.type(h.field('Effort (N·mm or an expression; optional)'), '');
    h.press('panel', 'OK');
    h.record('an emptied drive field of an edited joint is sent as null: the effort removed, the rest of the drive kept');
    expect(h.engine.getState().document.mechanism.joints.joint1).not.toHaveProperty('effort');
    expect(h.engine.getState().document.mechanism.joints.joint1).toMatchObject({ velocity: 6.2, rotorInertia: 5400, gearRatio: 5.18 });
    // an effort by an expression whose parameter goes: the panel says so, the pose is not blocked (review of 5b)
    outside(h, { type: 'setParameter', name: 'torque', expr: '900' });
    h.press('panel', 'Edit', 1);
    h.type(h.field('Effort (N·mm or an expression; optional)'), 'torque');
    h.press('panel', 'OK');
    outside(h, { type: 'removeParameter', name: 'torque' });
    h.record('the parameter of the effort removed: the joint row says the drive field fails and the export refuses it; the joint is not in error');
    expect(h.engine.getState().evaluation.mechanism.joints.joint1).toMatchObject({ status: 'ok', driveErrors: { effort: { code: 'unknownName' } } });
    h.press('panel', 'Edit', 1);
    h.record('the form of the joint: the effort shows its expression and why it has no value');
    h.press('panel', 'OK');
    expect(h.engine.getState().document.mechanism.joints.joint1).toMatchObject({ expressions: { effort: 'torque' } });
    h.press('panel', 'Edit', 1);
    h.choose('Kind', 'continuous');
    h.record('a continuous joint has the same drive: the typed fields stay');
    h.choose('Kind', 'prismatic');
    h.record('another kind: the numbers start from the defaults of its unit');
    h.press('panel', 'Cancel');
    h.press('panel', 'Remove', 1);
    h.record('the joint removed: one removeJoint, the arm stands as modelled');
    await matches(h, 'mechanism');
  });

  it('the bridge to the MCP server: commands of the AI while a form is open, a load and a load that fails', async () => {
    const bridge = await startBridge(0);
    bridgeUrl.value = `http://127.0.0.1:${bridge.port}`;
    try {
      const h = await threeBodies();
      const status = (): string => h.document.getElementById('status')?.textContent ?? '';
      const ai = async (name: string, args: Record<string, unknown>): Promise<string> => {
        const outcome = await bridge.call(name, args);
        return outcome.ok ? 'ok' : outcome.error;
      };
      const rename = (name: string): Command => ({ type: 'renameFeature', id: 'e1', name });
      h.record('a model of three bodies');
      h.press('toolbar', 'AI');
      await until(() => bridge.connected() && status().startsWith('Connected'), 'the app to connect');
      h.record('the app is connected to the bridge');

      h.press('toolbar', 'Plane');
      h.press('panel', 'XY');
      h.record('a form is open');
      expect(await ai('view_image', { view: 'top', bodies: ['e1'], width: 320, height: 240 })).toBe('ok');
      h.record('the AI takes a picture: it is drawn off the screen, the form stays, and the status bar says that one was taken');
      expect(await ai('view_image', { view: 'front', detail: { at: [10, 0, 5], span: 8 }, width: 320, height: 240 })).toBe('ok');
      h.record('the AI takes a picture of a detail (D85): the view is asked for the camera with its point and span, and given every body of the request');
      expect(await ai('view_image', { bodies: ['nope'] })).toMatch(/^notAvailable: view_image: bodies\[0\]/);
      h.record('a picture of a body that is not there is refused: the AI has the reason, and the app says nothing, as for any question');
      expect(await ai('get_model', {})).toBe('ok');
      h.record('a question of the AI leaves the form alone');
      expect(await ai('execute', { command: rename('Extrude 1') })).toBe('ok');
      h.record('a command that changes nothing leaves the form alone');
      expect(await ai('execute', { command: { type: 'removeFeature', id: 'nope' } })).toMatch(/^invalidCommand/);
      h.record('a command the engine refuses leaves the form alone and is reported');
      expect(await ai('execute', { command: rename('Deska') })).toBe('ok');
      h.record('a command that changes the document closes the form first');

      h.press('toolbar', 'Extrude');
      expect(await ai('_load', { json: '{"schemaVersion": 99}' })).toMatch(/schema version/);
      h.record('a load that fails: the form and the rest of the app are as they were');
      expect(await ai('_load', { json: JSON.stringify(emptyDocument()) })).toBe('ok');
      h.record('a load: the app starts over with the new document');
      expect(await ai('undo', {})).toBe('there is nothing to undo');
      h.record('undo by the AI after a load has nothing to undo, and says so');
      expect(await ai('execute', { command: { type: 'setParameter', name: 'a', expr: '1' } })).toBe('ok');
      expect(await ai('undo', {})).toBe('ok');
      h.record('a command of the AI and its undo: the app follows both');

      // the import of an outline where the engine is (D72): the status line reads the answer
      const square = { name: 'square.svg', base64: btoa('<svg xmlns="http://www.w3.org/2000/svg" width="10mm" height="10mm" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>') };
      expect(await ai('execute', { command: { type: 'addFeature', feature: { id: 'so', name: 'Outline', suppressed: false, type: 'sketch', plane: { kind: 'base', plane: 'XY' }, points: {}, radii: {}, curves: {}, constraints: {}, external: {}, solved: { inputs: '', external: {} } } } })).toBe('ok');
      h.record('the AI adds a sketch for an outline');
      expect(await ai('_outline', { file: square })).toBe('ok');
      h.record('the AI looks at an outline file: nothing changes, and the status line says nothing new');
      const broken = { name: 'broken.svg', base64: btoa('<svg') };
      expect(await ai('_outline', { file: broken })).not.toBe('ok');
      h.record('the AI looks at a file that cannot be read: a question refused, the status line says nothing new');
      expect(await ai('_outline', { file: square, sketch: 'so', id: 'sq' })).toBe('ok');
      h.record('the AI places the outline in a sketch: the status line names the entry and the sketch');
      expect(await ai('_outline', { file: square, sketch: 'so', id: 'sq' })).toBe('ok');
      h.record('a second placement under the same ID is refused inside the answer: the status line says so as an error');
      expect(await ai('_outline', { file: broken, sketch: 'so', id: 'sq2' })).not.toBe('ok');
      h.record('a placement of a file that cannot be read fails: the status line says it in words, as an error');

      h.press('toolbar', 'AI: connected');
      await until(() => !bridge.connected(), 'the app to disconnect');
      h.record('the connection is switched off');
      await matches(h, 'bridge');
    } finally {
      await bridge.close();
    }
  });

  it('the selection for the AI (D74): the mode, the picks, the last click marked in the view, the pointer, a sketch, a pose; at and after refused', async () => {
    const bridge = await startBridge(0);
    bridgeUrl.value = `http://127.0.0.1:${bridge.port}`;
    try {
      const h = await threeBodies();
      const status = (): string => h.document.getElementById('status')?.textContent ?? '';
      // the answer of the operation over the bridge: its data, or the text of a refusal
      const ask = async (args: Record<string, unknown> = {}): Promise<unknown> => {
        const outcome = await bridge.call('get_selection', args);
        return outcome.ok ? (outcome.result as { kind: string; data: unknown }).data : outcome.error;
      };
      const leave = (): void => h.pointer('pointerleave', at(0, 0));
      // the top face of the plate, its edge along the front (y = 0) and along the right (x = 40)
      const TOP = { body: 'e1', face: { feature: 'e1', role: 'endCap' }, planar: true };
      const FRONT = { body: 'e1', edge: { a: { feature: 'e1', role: 'endCap' }, b: { feature: 'e1', role: 'side', curve: 'c1' } }, kind: 'line' };
      const RIGHT = { body: 'e1', edge: { a: { feature: 'e1', role: 'endCap' }, b: { feature: 'e1', role: 'side', curve: 'c2' } }, kind: 'line' };
      h.press('toolbar', 'AI');
      await until(() => bridge.connected() && status().startsWith('Connected'), 'the app to connect');
      leave();
      h.record('a model of three bodies, the app connected, the pointer outside the view');
      expect(await ask()).toEqual({ mode: { kind: 'model' }, click: { point: [60, 25, 0], sketch: { sketch: 's2', at: [60, 25] } } });

      h.click(at(20, 15, 10));
      leave();
      h.record('a click on the top of the plate: it is selected, and the click is marked in the view');
      expect(await ask()).toEqual({ mode: { kind: 'model' }, pick: TOP, click: { point: [20, 15, 10], hit: { ...TOP, normal: [0, 0, 1] } } });
      h.click(at(20, 0, 10));
      leave();
      h.record('a click on an edge of the plate');
      expect(await ask()).toEqual({ mode: { kind: 'model' }, pick: FRONT, click: { point: [20, 0, 10], hit: FRONT } });
      h.move(at(10, 20, 10));
      h.record('the pointer over the top of the plate: nothing changes in the app');
      expect(await ask()).toEqual({ mode: { kind: 'model' }, pick: FRONT, click: { point: [20, 0, 10], hit: FRONT }, pointer: { point: [10, 20, 10], hit: { ...TOP, normal: [0, 0, 1] } } });
      expect(await ask({ at: 'e1' })).toBe('invalidArguments: get_selection: at: the operation answers about the app as it is now, so it takes no at and no after');
      expect(await ask({ after: { type: 'setParameter', name: 'a', expr: '1' } })).toBe('invalidArguments: get_selection: after: the operation answers about the app as it is now, so it takes no at and no after');
      expect(await ask({ at: null, after: null })).toEqual({ mode: { kind: 'model' }, pick: FRONT, click: { point: [20, 0, 10], hit: FRONT }, pointer: { point: [10, 20, 10], hit: { ...TOP, normal: [0, 0, 1] } } });
      h.click(at(150, 100, 0));
      leave();
      h.record('a click on empty space: the selection and the click go, the mark is removed');
      expect(await ask()).toEqual({ mode: { kind: 'model' } });
      h.click({ x: -20, y: 4 });
      leave();
      h.record('a click on a base plane');
      expect(await ask()).toEqual({ mode: { kind: 'model' }, pick: { plane: { kind: 'base', plane: 'XZ' } }, click: { point: [-23, 0, 10], hit: { plane: { kind: 'base', plane: 'XZ' }, normal: [0, -1, 0] } } });
      h.key('Escape');
      h.record('Escape: the selection and the mark of the click go');
      expect(await ask()).toEqual({ mode: { kind: 'model' } });

      h.row('Extrude 1').click();
      h.rowIcon('Extrude 2', '⇤');
      h.press('toolbar', 'Sketch');
      h.record('a feature selected on the timeline, the marker after Extrude 2, a sketch waiting for its plane');
      expect(await ask()).toEqual({ mode: { kind: 'model', at: 'e2', pending: 'sketch' }, feature: { id: 'e1', type: 'extrude', name: 'Extrude 1' } });
      h.key('Escape');

      doubleClick(h, 'Sketch 2');
      h.click(point(h, 's2', 'p6'));
      h.record('in Sketch 2: a click on a corner selects it; the click has the point of the sketch nearest to it');
      expect(await ask()).toEqual({ mode: { kind: 'sketch', sketch: 's2', tool: 'select' }, feature: { id: 's2', type: 'sketch', name: 'Sketch 2' }, sketch: { sketch: 's2', selected: [{ id: 'p6', kind: 'point', source: 'own' }] }, click: { point: [60, 10, 0], sketch: { sketch: 's2', at: [60, 10], nearest: { id: 'p6', kind: 'point', source: 'own', distance: 0 } } }, pointer: { point: [60, 10, 0], sketch: { sketch: 's2', at: [60, 10], nearest: { id: 'p6', kind: 'point', source: 'own', distance: 0 } } } });
      const plane = h.engine.getState().evaluation.features.s2.plane as Frame;
      h.click(onPlane(plane, 45, 25), { shiftKey: true });
      h.move(onPlane(plane, 45, 40));
      h.record('a line added to the selection (the click has it as the nearest entity), the pointer above it');
      expect(await ask()).toEqual({ mode: { kind: 'sketch', sketch: 's2', tool: 'select' }, feature: { id: 's2', type: 'sketch', name: 'Sketch 2' }, sketch: { sketch: 's2', selected: [{ id: 'p6', kind: 'point', source: 'own' }, { id: 'c8', kind: 'line', source: 'own' }] }, click: { point: [45, 25, 0], hit: { ...RIGHT, point: [40, 21, 10] }, sketch: { sketch: 's2', at: [45, 25], nearest: { id: 'c8', kind: 'line', source: 'own', distance: 0 } } }, pointer: { point: [45, 40, 0], hit: { ...RIGHT, point: [40, 30, 10] }, sketch: { sketch: 's2', at: [45, 40], nearest: { id: 'c8', kind: 'line', source: 'own', distance: 15 } } } });
      // the edge of the plate along the front at its bottom, which the axis X runs along
      const BOTTOM = { body: 'e1', edge: { a: { feature: 'e1', role: 'side', curve: 'c1' }, b: { feature: 'e1', role: 'startCap' } }, kind: 'line', point: [20, 0, 0] };
      const AXIS = { point: [20, 0, 0], hit: BOTTOM, sketch: { sketch: 's2', at: [20, 0], nearest: { id: 'origin/x', kind: 'line', source: 'reference', distance: 0 } } };
      h.click(onPlane(plane, 20, 0));
      leave();
      h.record('a click on the axis X of the origin: reference geometry');
      expect(await ask()).toEqual({ mode: { kind: 'sketch', sketch: 's2', tool: 'select' }, feature: { id: 's2', type: 'sketch', name: 'Sketch 2' }, sketch: { sketch: 's2', selected: [{ id: 'origin/x', kind: 'line', source: 'reference' }] }, click: AXIS });
      h.press('toolbar', 'Finish sketch');
      h.record('the sketch finished: the click made in it stays');
      expect(await ask()).toEqual({ mode: { kind: 'model', at: 'e2' }, feature: { id: 's2', type: 'sketch', name: 'Sketch 2' }, click: AXIS });
      // ----- a pose: the click is where the view draws the turned arm
      h.press('timeline', 'Show the whole model');
      h.press('panel', 'New link');
      tick(h, 'Extrude 1');
      h.press('panel', 'OK');
      h.press('panel', 'New link');
      tick(h, 'Extrude 3');
      h.press('panel', 'OK');
      h.press('panel', 'New joint');
      h.press('panel', 'OK');
      outside(h, { type: 'setPose', values: { joint1: Math.PI / 2 } });
      h.click(at(-17.5, 45, 8));
      leave();
      h.record('the arm turned by 90° about Z: a click on its top where the view draws it');
      expect(await ask()).toEqual({ mode: { kind: 'model' }, feature: { id: 's2', type: 'sketch', name: 'Sketch 2' }, pick: { body: 'e3', face: { feature: 'e3', role: 'endCap' }, planar: true }, click: { point: [-17.5, 45, 8], hit: { body: 'e3', face: { feature: 'e3', role: 'endCap' }, planar: true, normal: [0, 0, 1] }, pose: { joint1: 1.570796 }, modelled: { point: [45, 17.5, 8], normal: [0, 0, 1] } } });

      h.click(at(20, 15, 10));
      expect((await bridge.call('new_document', { discard: true })).ok).toBe(true);
      leave();
      h.record('the AI empties the document (new_document): the mark of the click is removed');
      expect(await ask()).toEqual({ mode: { kind: 'model' } });
      h.click({ x: -20, y: 4 });
      h.press('toolbar', 'New');
      leave();
      h.record('a click on a base plane, then New: the mark of the click is removed');
      expect(await ask()).toEqual({ mode: { kind: 'model' } });
      await matches(h, 'selection');
    } finally {
      await bridge.close();
    }
  });

  it('the export form: a format from the menu, a face picked into its plane, an export with nothing in it, a refusal, a set as one ZIP, the state at the marker (D54)', async () => {
    const h = await start();
    const saved = vi.spyOn(URL, 'createObjectURL');
    const savedBytes = async (index: number): Promise<Uint8Array> => new Uint8Array(await (saved.mock.calls[index][0] as Blob).arrayBuffer());
    const exportMenu = (): HTMLSelectElement => h.document.querySelectorAll<HTMLSelectElement>('#toolbar select')[1];
    try {
      h.press('toolbar', 'Sketch');
      h.press('panel', 'XY');
      h.press('toolbar', 'Rectangle');
      h.click(at(0, 0));
      h.click(at(40, 30));
      h.press('toolbar', 'Finish sketch');
      h.press('toolbar', 'Extrude');
      h.press('panel', 'OK');
      outside(h, { type: 'addFeature', feature: { id: 'top', name: 'Top', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's1', regions: [{ outerLoop: ['c1', 'c2', 'c3', 'c4'] }] }, extent: { type: 'distance', start: -20, distance: 5 }, operation: 'new' } });
      h.record('a plate and a second body under it; the menu Export… beside the queries');
      h.type(exportMenu(), 'dxf', true);
      h.record('DXF opened from the menu: its options, the plane armed');
      h.click(at(10, 15, 10));
      h.record('a click on the top face of the plate goes to the armed plane, not to the selection');
      h.type(h.field('Offset (optional)'), '-1', true);
      h.press('panel', 'Export');
      h.record('exported a millimetre under the face: the outline of the plate saved under its suggested name, its size in the status line');
      expect(new TextDecoder().decode(await savedBytes(0))).toContain('POLYLINE');
      h.type(h.field('Offset (optional)'), '1', true);
      h.press('panel', 'Export');
      h.record('a millimetre above the face: nothing is cut, the text of the export stays in the form, nothing is saved');
      expect(saved.mock.calls.length).toBe(1);
      h.type(h.document.querySelector('#toolbar select') as HTMLSelectElement, 'body', true);
      h.record('a query opened: the export form closes, one form at a time');
      h.type(exportMenu(), 'svg', true);
      h.record('SVG opened: the query closes');
      h.press('panel', 'Export');
      h.record('exported without a plane: refused by the engine, the row of the plane marked');
      h.type(exportMenu(), 'stl', true);
      const perBody = h.field('A file per body (optional)') as HTMLInputElement;
      perBody.checked = true;
      h.type(perBody, '', true);
      h.press('panel', 'Export');
      h.record('STL with a file per body: the set saved as one ZIP');
      expect(readZip(await savedBytes(1)).map((entry) => entry.name)).toEqual(['e1.stl', 'top.stl']);
      h.type(exportMenu(), '3mf', true);
      h.rowIcon('Extrude 1', '⇤');
      h.press('panel', 'Export');
      h.record('3MF with the marker after the plate: the state there, the plate alone');
      h.press('timeline', 'Show the whole model');
      h.press('panel', 'Export');
      h.record('3MF at the end of the timeline: no `at`, both bodies');
      expect(readZip(await savedBytes(3)).map((entry) => entry.name)).toEqual(['[Content_Types].xml', '_rels/.rels', '3D/3dmodel.model']);
      h.press('panel', 'Close');
      h.record('the form closed');
    } finally {
      saved.mockRestore();
    }
    await matches(h, 'export');
  });

  it('the parts list: asked as its form opens, the three groups, a picked row of bodies and of hardware, the sums; the table as a file (D57)', async () => {
    const h = await start();
    const saved = vi.spyOn(URL, 'createObjectURL');
    const exportMenu = (): HTMLSelectElement => h.document.querySelectorAll<HTMLSelectElement>('#toolbar select')[1];
    const rows = (): HTMLElement[] => Array.from(h.document.querySelectorAll('#panel .row')) as HTMLElement[];
    try {
      const XY = { kind: 'base', plane: 'XY' } as const;
      const corners: [number, number][] = [[0, 0], [40, 0], [40, 30], [0, 30]];
      const extrude = (id: string, sketch: string, loop: string[], start: number, distance: number): Command => ({ type: 'addFeature', feature: { id, name: id, suppressed: false, type: 'extrude', profile: { type: 'regions', sketch, regions: [{ outerLoop: loop }] }, extent: { type: 'distance', start, distance }, operation: 'new' } });
      // a plate with a labelled hole, in a row of three; a motor bought with the mass of its data
      // sheet; a body kept free, which is no part
      outside(h, {
        type: 'batch',
        commands: [
          { type: 'addFeature', feature: emptySketch('s', 's', XY) },
          ...corners.map(([x, y], i): Command => ({ type: 'addPoint', sketch: 's', id: `p${i}`, x, y })),
          ...corners.map((_, i): Command => ({ type: 'addCurve', sketch: 's', id: `l${i}`, curve: { type: 'line', a: `p${i}`, b: `p${(i + 1) % 4}` } })),
          extrude('plate', 's', ['l0', 'l1', 'l2', 'l3'], 0, 5),
          { type: 'addFeature', feature: emptySketch('hs', 'hs', XY) },
          { type: 'addPoint', sketch: 'hs', id: 'q', x: 10, y: 10 },
          { type: 'addFeature', feature: { id: 'holes', name: 'Holes', suppressed: false, type: 'hole', sketch: 'hs', points: ['q'], shape: { type: 'plain', diameter: 3.4, chamfer: 0.5 }, extent: { type: 'distance', start: 5, distance: -6 }, targets: ['plate'], label: 'M3x8 screw' } },
          { type: 'addFeature', feature: { id: 'row', name: 'Row', suppressed: false, type: 'pattern', source: { type: 'body', body: 'plate' }, transform: { type: 'linear', direction: { kind: 'base', axis: 'X' }, count: 3, span: { type: 'spacing', spacing: 50 } } } },
          { type: 'addFeature', feature: emptySketch('ms', 'ms', XY) },
          { type: 'addPoint', sketch: 'ms', id: 'mc', x: 20, y: 60 },
          { type: 'addCurve', sketch: 'ms', id: 'mk', curve: { type: 'circle', center: 'mc' }, radius: 8 },
          extrude('motor', 'ms', ['mk'], 0, 20),
          extrude('keep', 'ms', ['mk'], 30, 10),
          { type: 'setBodyMaterial', body: 'plate', material: 'PLA' },
          { type: 'setBodyProperties', body: 'motor', patch: { name: 'Motor', color: '#30343a', use: 'reference', mass: 60 } },
          { type: 'setBodyProperties', body: 'keep', patch: { use: 'auxiliary' } },
        ],
      });
      h.record('a plate with a labelled hole in a row of three, a motor bought, a body kept free');
      h.type(h.document.querySelector('#toolbar select') as HTMLSelectElement, 'partsList', true);
      h.record('the parts list opened: asked at once; to print, to buy, the hardware, the sums, the body that is no part; the note counts the three');
      rows()[0].click();
      h.record('the row of the plate picked: its three bodies drawn in the colour of a selection');
      rows()[2].click();
      h.record('the row of the screws picked: the bores of the hole feature and the cones of their chamfers painted in the three plates');
      outside(h, { type: 'setBodyProperties', body: 'row/2', patch: { color: '#000000' } });
      h.press('panel', 'Ask');
      h.record('a copy painted black and asked again: a row of its own, with a patch of its colour, a copy of the plate');
      h.press('panel', 'Close');
      h.type(exportMenu(), 'partsCsv', true);
      h.record('the export Parts list (CSV) opened: no option, its button alone');
      h.press('panel', 'Export');
      h.record('exported: the table saved under its suggested name');
      const text = await (saved.mock.calls[0][0] as Blob).text();
      expect(text.split('\r\n')).toEqual([
        'Kind,Name,Count,Material,Colour,Mass each (g),Mass total (g),Note,IDs',
        expect.stringMatching(/^printed,plate,2,PLA,,[0-9.]+,[0-9.]+,,plate row\/1$/),
        expect.stringMatching(/^printed,plate,1,PLA,#000000,[0-9.]+,[0-9.]+,copy of plate,row\/2$/),
        'bought,Motor,1,,#30343a,60,60,,motor',
        'hardware,M3x8 screw,3,,,,,,holes',
        '',
      ]);
      h.press('panel', 'Close');
    } finally {
      saved.mockRestore();
    }
    await matches(h, 'parts-list');
  });

  it('a bought part from an STL file: the form, the import, the placement on a point of a sketch, a reference part, the stored meshes in the panel (D55)', async () => {
    const h = await start();
    // a tetrahedron, its four faces outwards, as binary STL
    const corners = [
      [0, 0, 0, 0, 10, 0, 10, 0, 0],
      [0, 0, 0, 10, 0, 0, 0, 0, 10],
      [0, 0, 0, 0, 0, 10, 0, 10, 0],
      [10, 0, 0, 0, 10, 0, 0, 0, 10],
    ];
    const bytes = new Uint8Array(84 + 50 * corners.length);
    const data = new DataView(bytes.buffer);
    data.setUint32(80, corners.length, true);
    corners.forEach((triangle, t) => triangle.forEach((value, k) => data.setFloat32(84 + 50 * t + 12 + 4 * k, value, true)));
    const choose = async (name: string, content: Uint8Array<ArrayBuffer>): Promise<void> => {
      const input = h.document.getElementById('mesh-file') as HTMLInputElement;
      const FileOf = (h.document.defaultView as unknown as { File: typeof File }).File;
      Object.defineProperty(input, 'files', { value: [new FileOf([content], name)], configurable: true });
      const before = Object.keys(h.engine.getState().document.meshes).length;
      const status = h.document.getElementById('status') as HTMLElement;
      const said = status.textContent;
      h.type(input, '', true);
      await until(() => Object.keys(h.engine.getState().document.meshes).length > before || status.textContent !== said, 'the import');
    };
    h.press('toolbar', 'Sketch');
    h.press('panel', 'XY');
    h.press('toolbar', 'Rectangle');
    h.click(at(0, 0));
    h.click(at(40, 30));
    h.press('toolbar', 'Finish sketch');
    h.record('a sketch with a rectangle: its corners are points a frame can be');
    h.press('toolbar', 'Mesh');
    h.record('the button Mesh without a stored mesh: the form says to import a file, OK is disabled');
    await choose('broken.stl', bytes.slice(0, 100));
    h.record('a file that is no STL: the status line says why, nothing is stored');
    await choose('tetra 1.stl', bytes);
    h.record('the tetrahedron imported: one undo step (addMesh), the report in the status line, the form uses it, the preview places it on XY');
    h.choose('Frame', 'point');
    h.record('a point of a sketch as the frame: the latest sketch, its origin');
    const corner = Object.keys((h.engine.getState().document.features[0] as { points: Record<string, unknown> }).points)[2];
    h.choose('Point', corner);
    h.type(h.field(OFFSET), '5');
    h.type(h.field('Turn about the normal (° or an expression in radians)'), '90');
    h.timers();
    h.record('a corner of the rectangle, 5 mm up, turned by 90°: the facts of the preview say where the origin and the axes are');
    h.press('panel', 'OK');
    h.record('confirmed: one batch, the feature and the use reference (a bought part)');
    expect(h.engine.getState().evaluation.bodyProperties.m1?.use).toBe('reference');
    doubleClick(h, 'Mesh 1');
    h.record('the feature edited: every number shown, a zero for one it does not have, no box of a bought part');
    h.type(h.field('Turn about the normal (° or an expression in radians)'), '0');
    h.timers();
    h.press('panel', 'OK');
    h.record('the turn set back to zero: the patch removes it');
    expect(h.engine.getState().document.features[1]).toMatchObject({ placement: { z: 5 } });
    expect('rz' in (h.engine.getState().document.features[1] as { placement: object }).placement).toBe(false);
    h.row('Mesh 1').click();
    h.press('panel', 'Delete');
    h.record('the feature deleted: the stored mesh is not placed, the panel offers to remove it');
    titled(h, 'Remove the stored mesh from the document').click();
    h.record('the stored mesh removed; the properties of the body stay, listed as without a body');
    expect(h.engine.getState().document.meshes).toEqual({});
    await matches(h, 'mesh');
  });
  it('a part from a document file: the form, the file, the values of its parameters, its bodies, the stored documents in the panel (D62)', async () => {
    const h = await start();
    // a part as a document file: a disc of the radius 5 and the height `H`, and a pin on it
    const part = {
      ...emptyDocument(),
      parameters: [{ name: 'H', expr: '5' }],
      features: [
        { ...emptySketch('s', 'Disc', { kind: 'base', plane: 'XY' }), curves: { c: { type: 'circle', center: 'origin' } }, radii: { c: 5 } },
        { id: 'disc', name: 'Disc', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [{ outerLoop: ['c'] }] }, extent: { type: 'distance', start: 0, distance: 5 }, operation: 'new', expressions: { 'extent/distance': 'H' } },
        { id: 'pin', name: 'Pin', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [{ outerLoop: ['c'] }] }, extent: { type: 'distance', start: 20, distance: 2 }, operation: 'new' },
      ],
      bodyProperties: { disc: { name: 'Disc part', use: 'reference', mass: 3 } },
    };
    const choose = async (name: string, content: string): Promise<void> => {
      const input = h.document.getElementById('document-file') as HTMLInputElement;
      const FileOf = (h.document.defaultView as unknown as { File: typeof File }).File;
      Object.defineProperty(input, 'files', { value: [new FileOf([content], name)], configurable: true });
      const before = Object.keys(h.engine.getState().document.documents).length;
      const status = h.document.getElementById('status') as HTMLElement;
      const said = status.textContent;
      h.type(input, '', true);
      await until(() => Object.keys(h.engine.getState().document.documents).length > before || status.textContent !== said, 'the file');
    };
    h.press('toolbar', 'Insert');
    h.record('the button Insert without a stored document: the form says to insert a file, OK is disabled');
    await choose('notes.json', 'hello');
    h.record('a file that is no document: the status line says why, nothing is stored');
    await choose('disc part.json', JSON.stringify(part));
    h.record('the part stored: one undo step (addDocument), the form uses it, the preview places it on XY with both of its bodies');
    h.type(h.field('H (there 5 = 5)'), '8');
    h.timers();
    h.record('a value of its parameter here: the preview follows');
    const boxes = Array.from(h.document.querySelectorAll<HTMLInputElement>('#panel input[type=checkbox]'));
    boxes[1].checked = false;
    h.type(boxes[1], '', true);
    h.record('the pin left out: the list of bodies');
    h.press('panel', 'OK');
    h.record('confirmed: the insertion with the value and the list; the body named after the insertion');
    expect(h.engine.getState().evaluation.features.i1?.bodies).toEqual(['i1/disc']);
    expect(h.engine.getState().evaluation.bodyProperties['i1/disc']).toMatchObject({ name: 'Part 1', use: 'reference', mass: 3, fromDocument: 'disc_part' });
    doubleClick(h, 'Part 1');
    h.type(h.field('H (there 5 = 5)'), '');
    h.timers();
    h.press('panel', 'OK');
    h.record('the value emptied: the patch removes it, the part is its own again');
    expect(h.engine.getState().document.features[0]).not.toHaveProperty('parameters');
    h.row('Part 1').click();
    h.press('panel', 'Delete');
    h.record('the insertion deleted: the stored document is not inserted, the panel offers to remove it');
    titled(h, 'Remove the stored document from the document').click();
    h.record('the stored document removed');
    expect(h.engine.getState().document.documents).toEqual({});
    await matches(h, 'insert');
  });

  it('the rows of what is under the pointer: a face, an edge, a copy of a pattern, a plane, the line of a body, a curve of a sketch; leaving the view; a scroll only to a hidden row', async () => {
    const h = await start();
    h.press('toolbar', 'Sketch');
    h.press('panel', 'XY');
    h.press('toolbar', 'Rectangle');
    h.click(at(0, 0));
    h.click(at(40, 30));
    h.press('toolbar', 'Circle');
    h.click(at(10, 15));
    h.click(at(13, 15));
    h.press('toolbar', 'Finish sketch');
    h.press('toolbar', 'Extrude');
    h.click(at(30, 10));
    h.type(h.field(DISTANCE), '10');
    h.press('panel', 'OK');
    const [sketch, plate] = h.engine.getState().document.features.map((f) => f.id);
    const circle = Object.entries((h.engine.getState().document.features[0] as { curves: Record<string, { type: string }> }).curves).find(([, curve]) => curve.type === 'circle')?.[0] as string;
    outside(h, { type: 'addFeature', feature: { id: 'hole', name: 'Hole', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch, regions: [{ outerLoop: [circle] }] }, extent: { type: 'throughAll', side: 'both' }, operation: 'cut', targets: [plate] } });
    outside(h, { type: 'addFeature', feature: { id: 'copies', name: 'Copies', suppressed: false, type: 'pattern', source: { type: 'body', body: plate }, transform: { type: 'linear', direction: { kind: 'base', axis: 'Y' }, count: 2, span: { type: 'spacing', spacing: 40 } } } });
    outside(h, { type: 'addFeature', feature: { id: 'mid', name: 'Mid plane', suppressed: false, type: 'plane', base: { kind: 'base', plane: 'YZ' }, offset: 50 } });
    h.frames();
    h.record('a plate with a hole, a copy of it and a plane beside them');
    // the rows marked now: the names of the rows of the timeline, the text of the other rows
    const marked = (): string[] => Array.from(h.document.querySelectorAll<HTMLElement>('.hovered')).map((row) => (row.querySelector('.name') ?? row).textContent?.trim() ?? '');
    const hover = (x: number, y: number, z: number): void => {
      h.move(at(x, y, z));
      h.frames();
    };

    hover(20, 25, 10);
    h.record('the pointer over the top of the plate: the row of the feature that made it');
    expect(marked()).toEqual(['Extrude 1']);
    hover(13, 15, 10);
    h.record('over the rim of the hole: the rows of the features of both faces of the edge');
    expect(marked()).toEqual(['Extrude 1', 'Hole']);
    hover(20, 65, 10);
    h.record('over the top of the copy: the row of the feature copied and of the pattern');
    expect(marked()).toEqual(['Extrude 1', 'Copies']);
    hover(50, 20, 15);
    h.record('over the plane: its row');
    expect(marked()).toEqual(['Mid plane']);
    hover(150, 150, -50);
    h.record('over nothing: no row is marked');
    expect(marked()).toEqual([]);

    // many moves before a frame: one frame, which picks nothing of its own
    h.move(at(20, 25, 10));
    h.move(at(21, 25, 10));
    h.move(at(22, 25, 10));
    expect(h.frames()).toBe(1);
    expect(marked()).toEqual(['Extrude 1']);
    h.pointer('pointerleave', at(22, 25, 10));
    h.frames();
    h.record('the pointer left the view: no row is marked');
    expect(marked()).toEqual([]);

    // the feature selected: its body has a line in the panel, marked with its row
    h.row('Extrude 1').click();
    hover(20, 25, 10);
    h.record('the plate selected on the timeline, the pointer over its top: its row and the line of its body');
    expect(marked()).toEqual(['Extrude 1', expect.stringMatching(/^Extrude 1: .* mm³/)]);

    // a row is scrolled to only when it lies outside the visible part of the timeline, by the smallest move
    const box = (element: HTMLElement, top: number, bottom: number): void => void Object.assign(element, { getBoundingClientRect: () => ({ top, bottom, left: 0, right: 100, width: 100, height: bottom - top, x: 0, y: top }) });
    const scrolls: string[] = [];
    box(h.document.getElementById('timeline') as HTMLElement, 0, 100);
    for (const [name, top] of [['Extrude 1', 20], ['Copies', 150], ['Mid plane', 40]] as const) {
      const row = h.row(name);
      box(row, top, top + 20);
      Object.assign(row, { scrollIntoView: (options: ScrollIntoViewOptions) => scrolls.push(`${name} ${JSON.stringify(options)}`) });
    }
    hover(20, 65, 10);
    expect(scrolls).toEqual([]); // the copy marks the row of the plate too, which is shown
    hover(50, 20, 15);
    hover(150, 150, -50);
    box(h.row('Extrude 1'), -40, -20); // scrolled away above
    hover(20, 65, 10);
    expect(scrolls).toEqual(['Extrude 1 {"block":"nearest"}']);
    hover(21, 65, 10); // the same rows: no scroll again
    expect(scrolls).toEqual(['Extrude 1 {"block":"nearest"}']);
    h.pointer('pointerleave', at(0, 0));
    h.frames();

    // a sketch: the constraints that name the curve under the pointer
    h.key('Escape');
    doubleClick(h, 'Sketch 1');
    h.frames();
    h.record('the sketch entered');
    hover(20, 0, 0);
    h.record('the pointer over the bottom side of the rectangle: the constraints that name it');
    const line = (h.app as { sketch?: { hover?: string } }).sketch?.hover as string;
    expect(line).toBeDefined();
    const rows = Array.from(h.document.querySelectorAll<HTMLElement>('#panel .constraint.hovered'));
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row.querySelector('small')?.textContent?.split(/[, ·]+/)).toContain(line);
    h.pointer('pointerleave', at(0, 0));
    h.frames();
    h.record('the pointer left the view: no row is marked');
    expect(marked()).toEqual([]);
    await matches(h, 'hover');
  });
});
