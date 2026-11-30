// The operation `view_image` (D43): what it asks of the view of the app for given arguments (the
// state, the bodies, the camera, the cut taken from the query `section`), its refusals, and the
// way of a picture from the app through the bridge and the server to a client. The view here
// draws nothing: it writes down what it was asked for.
import { deflateRawSync, inflateSync } from 'node:zlib';
import { type Command, type Engine, SECTION_ARGS, type SectionResult, completeRegions, takenAt } from '@trymesh/engine';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Bridge, startBridge } from '../src/bridge';
import { type BridgeStatus, connectBridge } from '../src/bridge-client';
import { HOST_OPERATIONS, type Host, callHostOperation } from '../src/host';
import type { ToolAnswer } from '../src/tools';
import { THREAD_COLOR, pictureModel, serverView } from '../src/picture';
import { type ImageRequest, MAX_IMAGE_BASE64, type RenderedImage, VIEWS, type ViewCapability, cutOf, imageRequest } from '../src/view-image';
import { connect, newEngine } from './kit';

// A disc of radius 5 and height 10 at the origin (`disc`), a pin of radius 3 and height 20 at
// x = 20 (`pin`), and after them a block 4 × 4 × 4 far along Y (`late`).
const sketch = (id: string): Command => ({ type: 'addFeature', feature: { id, name: id, suppressed: false, type: 'sketch', plane: { kind: 'base', plane: 'XY' }, points: {}, radii: {}, curves: {}, constraints: {}, external: {}, solved: { inputs: '', external: {} } } });
const extrude = (id: string, from: string, loop: string[], distance: number): Command => ({
  type: 'addFeature',
  feature: { id, name: id, suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: from, regions: [{ outerLoop: loop }] }, extent: { type: 'distance', start: 0, distance }, operation: 'new' },
});
const MODEL: Command = {
  type: 'batch',
  commands: [
    sketch('s'),
    { type: 'addCurve', sketch: 's', id: 'k', curve: { type: 'circle', center: 'origin' }, radius: 5 },
    { type: 'addPoint', sketch: 's', id: 'p', x: 20, y: 0 },
    { type: 'addCurve', sketch: 's', id: 'm', curve: { type: 'circle', center: 'p' }, radius: 3 },
    extrude('disc', 's', ['k'], 10),
    extrude('pin', 's', ['m'], 20),
    sketch('t'),
    { type: 'addPoint', sketch: 't', id: 'a', x: 0, y: 50 },
    { type: 'addPoint', sketch: 't', id: 'b', x: 4, y: 50 },
    { type: 'addPoint', sketch: 't', id: 'c', x: 4, y: 54 },
    { type: 'addPoint', sketch: 't', id: 'd', x: 0, y: 54 },
    { type: 'addCurve', sketch: 't', id: 'ab', curve: { type: 'line', a: 'a', b: 'b' } },
    { type: 'addCurve', sketch: 't', id: 'bc', curve: { type: 'line', a: 'b', b: 'c' } },
    { type: 'addCurve', sketch: 't', id: 'cd', curve: { type: 'line', a: 'c', b: 'd' } },
    { type: 'addCurve', sketch: 't', id: 'da', curve: { type: 'line', a: 'd', b: 'a' } },
    extrude('late', 't', ['ab', 'bc', 'cd', 'da'], 4),
  ],
};
function model(): Engine {
  const engine = newEngine();
  const done = engine.execute(MODEL);
  if (!done.ok) throw new Error(done.error.message);
  expect(Object.keys(engine.getState().evaluation.bodies)).toEqual(['disc', 'pin', 'late']);
  return engine;
}

// A host whose view writes down every request and answers with a picture of `base64`. It says
// that a cut removes `gone` whole.
function hostOf(engine: Engine, base64 = 'UE5H', gone: string[] = []): { host: Host; requests: ImageRequest[] } {
  const requests: ImageRequest[] = [];
  const view = {
    async image(request: ImageRequest): Promise<RenderedImage> {
      requests.push(request);
      const drawn = Object.keys(request.state.evaluation.bodies).filter((id) => !request.bodies || request.bodies.includes(id));
      const shown = drawn.filter((body) => !request.cut || !gone.includes(body));
      return { base64, width: request.width, height: request.height, scale: 0.123456789, bodies: shown.map((body, index) => ({ body, color: `#00000${index}`, colorName: `colour ${index}` })), cutAway: request.cut ? drawn.filter((body) => gone.includes(body)) : [] };
    },
  };
  return { host: { engine, view }, requests };
}
const ask = (host: Host, args: unknown) => callHostOperation(host, 'view_image', args);
const pictureOf = async (host: Host, args: unknown): Promise<Extract<ToolAnswer, { kind: 'image' }>> => {
  const outcome = await ask(host, args);
  if (!outcome.ok) throw new Error(outcome.error);
  return outcome.result as Extract<ToolAnswer, { kind: 'image' }>;
};
const XZ = { kind: 'base', plane: 'XZ' };

describe('the operation view_image', () => {
  const engine = model();

  it('without arguments: the whole model as it is now, from the direction the app starts with, 800 by 600', async () => {
    const { host, requests } = hostOf(engine);
    const picture = await pictureOf(host, {});
    expect(requests).toHaveLength(1);
    expect(requests[0]).toEqual({ state: engine.getState(), camera: VIEWS.iso, width: 800, height: 600 });
    expect(requests[0].state.document).toBe(engine.getState().document);
    // the picture, and next to it what pixels do not say: the scale to six digits and the colour of every body
    expect(picture).toEqual({
      kind: 'image',
      mediaType: 'image/png',
      base64: 'UE5H',
      about: { width: 800, height: 600, scale: 0.123457, bodies: [{ body: 'disc', color: '#000000', colorName: 'colour 0' }, { body: 'pin', color: '#000001', colorName: 'colour 1' }, { body: 'late', color: '#000002', colorName: 'colour 2' }] },
    });
  });

  it('a named view, some bodies, a size; `current` is the camera of the user', async () => {
    const { host, requests } = hostOf(engine);
    await pictureOf(host, { view: 'top', bodies: ['pin', 'disc'], width: 1024, height: 768 });
    expect(requests[0]).toMatchObject({ camera: { from: [0, 0, 1], up: [0, 1, 0] }, bodies: ['pin', 'disc'], width: 1024, height: 768 });
    expect(requests[0].cut).toBeUndefined();
    await pictureOf(host, { view: 'current' });
    expect(requests[1].camera).toBe('current');
    for (const view of ['iso', 'front', 'back', 'left', 'right', 'top', 'bottom'] as const) {
      await pictureOf(host, { view });
      expect(requests[requests.length - 1].camera).toBe(VIEWS[view]);
    }
    // every named view looks along its direction with something else up
    for (const camera of Object.values(VIEWS)) expect(Math.abs(camera.from[0] * camera.up[0] + camera.from[1] * camera.up[1] + camera.from[2] * camera.up[2])).toBeLessThan(0.5);
    expect(VIEWS.front).toEqual({ from: [0, -1, 0], up: [0, 0, 1] });
    expect(VIEWS.left).toEqual({ from: [-1, 0, 0], up: [0, 0, 1] });
  });

  it('the model as it was after a feature: the state and the bodies of that state', async () => {
    const { host, requests } = hostOf(engine);
    const picture = await pictureOf(host, { at: 'pin' });
    expect(requests[0].state).toEqual(engine.getState('pin'));
    expect(Object.keys(requests[0].state.evaluation.bodies)).toEqual(['disc', 'pin']);
    expect((picture.about!.bodies as { body: string }[]).map((entry) => entry.body)).toEqual(['disc', 'pin']);
    // a body of the document that the earlier state does not have yet
    // the arguments are checked in the state asked about (5b): before, they were checked in the state now
    expect(await ask(host, { at: 'pin', bodies: ['disc', 'late'] })).toEqual({ ok: false, error: 'notAvailable: view_image: bodies[1]: the body "late" is not in the state asked about' });
    expect(requests).toHaveLength(1);
    // a body that only a previewed command adds can be named with `after`, and one it removes cannot
    const before = engine.save();
    const extra: Command = { type: 'addFeature', feature: { id: 'extra', name: 'extra', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [{ outerLoop: ['k'] }] }, extent: { type: 'distance', start: 30, distance: 5 }, operation: 'new' } };
    await pictureOf(host, { bodies: ['extra'], after: extra });
    expect(Object.keys(requests[1].state.evaluation.bodies)).toEqual(['disc', 'pin', 'late', 'extra']);
    expect(await ask(host, { bodies: ['late'], after: { type: 'removeFeature', id: 'late' } })).toEqual({ ok: false, error: 'notAvailable: view_image: bodies[0]: the body "late" is not in the state asked about' });
    // with both, the document after the command up to `at`; the command may add the feature `at` names
    await pictureOf(host, { at: 'extra', after: extra });
    expect(Object.keys(requests[2].state.evaluation.bodies)).toEqual(['disc', 'pin', 'late', 'extra']);
    expect(await ask(host, { after: { type: 'removeFeature', id: 'nope' } })).toMatchObject({ ok: false, error: expect.stringMatching(/^after: invalidCommand: /) });
    expect(await ask(host, { at: 7 })).toEqual({ ok: false, error: 'invalidArguments: view_image: at: a feature ID is expected' });
    expect(await ask(host, { after: 'setPose' })).toEqual({ ok: false, error: 'invalidArguments: view_image: after: a command is expected' });
    expect(engine.save()).toBe(before);
  });

  it('a section: the cut is the answer of the query section, in the plane it was taken at, a region per body', async () => {
    const { host, requests } = hostOf(engine);
    // the plane y = 1 (the normal of XZ is −Y): what lies at y < 1 is cut away
    await pictureOf(host, { section: { plane: XZ, offset: -1 } });
    const asked = engine.query('section', { plane: { kind: 'base', plane: 'XZ' }, offset: -1, outline: 'polylines', maxPoints: 1_000_000 });
    if (!asked.ok) throw new Error(asked.error.message);
    const cut = requests[0].cut;
    expect(cut?.frame).toEqual(takenAt(asked.result));
    expect(cut?.frame.normal).toEqual([0, -1, 0]);
    expect(cut?.frame.origin[1]).toBeGreaterThan(1); // just below the plane asked for, against its normal
    expect(cut?.frame.origin[1]).toBeLessThan(1.001);
    // the disc and the pin are cut, the block far along Y is not
    expect(cut?.regions.map((region) => region.body)).toEqual(['disc', 'pin']);
    expect(cut?.regions.map((region) => region.loops.length)).toEqual([1, 1]);
    // a rectangle each: four corners, flat as x and y of the frame
    expect(cut?.regions.map((region) => region.loops[0].length)).toEqual([8, 8]);
    const [low, high] = [Math.min(...(cut?.regions[1].loops[0].filter((_, index) => index % 2 === 1) ?? [])), Math.max(...(cut?.regions[1].loops[0].filter((_, index) => index % 2 === 1) ?? []))];
    expect([low, high]).toEqual([expect.closeTo(0, 6), expect.closeTo(20, 6)]); // the pin is 20 high
    expect(cut).toEqual(cutOf(asked.result));
    // seen from the other side, and only of the bodies drawn: the section is asked of those bodies
    await pictureOf(host, { section: { plane: XZ, offset: -1, flip: true }, bodies: ['pin'] });
    expect(requests[1].cut?.frame.normal).toEqual([expect.closeTo(0, 12), 1, expect.closeTo(0, 12)]);
    expect(requests[1].cut?.regions.map((region) => region.body)).toEqual(['pin']);
    const ofThePin = engine.query('section', { plane: { kind: 'base', plane: 'XZ' }, offset: -1, flip: true, bodies: ['pin'], outline: 'polylines', maxPoints: 1_000_000 });
    const ofAll = engine.query('section', { plane: { kind: 'base', plane: 'XZ' }, offset: -1, flip: true, outline: 'polylines', maxPoints: 1_000_000 });
    if (!ofThePin.ok || !ofAll.ok) throw new Error('the section failed');
    expect(requests[1].cut).toEqual(cutOf(ofThePin.result));
    // the far block, whose box stays clear of the plane, does not move the plane it is taken at
    // even when it is asked about (X49 of the reviews of 2026-11-30)
    expect(ofAll.result.below).toBe(ofThePin.result.below);
    expect(requests[1].cut?.frame.origin).toEqual(takenAt(ofAll.result).origin);
    // in an earlier state the plane cuts what was there then
    await pictureOf(host, { section: { plane: XZ, offset: -52 }, at: 'pin' });
    expect(requests[2].cut?.regions).toEqual([]);
    await pictureOf(host, { section: { plane: XZ, offset: -52 } });
    expect(requests[3].cut?.regions.map((region) => region.body)).toEqual(['late']);
  });

  it('the answer says which bodies the plane goes through and which it removes whole', async () => {
    // the plane z = −5 under the model, the normal up: everything is cut away and nothing is cut
    const { host, requests } = hostOf(engine, 'UE5H', ['disc', 'pin', 'late']);
    const empty = await pictureOf(host, { section: { plane: { kind: 'base', plane: 'XY' }, offset: -5 } });
    expect(requests[0].cut?.regions).toEqual([]);
    expect(empty.about).toMatchObject({ bodies: [], section: { cut: [], cutAway: ['disc', 'pin', 'late'] } });
    // the plane y = 1: the disc and the pin are cut, a region each, and the view says the block is gone
    const partly = hostOf(engine, 'UE5H', ['late']);
    const cut = await pictureOf(partly.host, { section: { plane: XZ, offset: -1, flip: true } });
    expect(cut.about?.section).toEqual({ cut: ['disc', 'pin'], cutAway: ['late'] });
    expect((cut.about!.bodies as { body: string }[]).map((entry) => entry.body)).toEqual(['disc', 'pin']);
    // without a section the answer has no such part
    expect((await pictureOf(host, {})).about).not.toHaveProperty('section');
  });

  it('a section that does not fit its budget is refused, not drawn half filled; a refusal names its argument as the check does', () => {
    const { host } = hostOf(engine);
    const args = { width: 800, height: 600, section: { plane: { kind: 'base' as const, plane: 'XZ' as const }, offset: -1 } };
    expect(imageRequest(host, args, engine.getState(), 5)).toEqual({ ok: false, error: { code: 'failed', message: 'section: the section has 10 loops and points, too many to draw; name fewer bodies', arg: ['section'] } });
    expect(imageRequest(host, args, engine.getState(), 10)).toMatchObject({ cut: { regions: [{ body: 'disc' }, { body: 'pin' }] } });
    // the plane of the section, under `section`; the bodies and the state are the operation's own
    const round = imageRequest(host, { width: 800, height: 600, section: { plane: { kind: 'face', body: 'disc', face: { feature: 'disc', role: 'side', curve: 'k' } }, offset: 0 } }, engine.getState());
    expect(round).toEqual({ ok: false, error: { code: 'notAvailable', message: 'section.plane: the face is not planar, so it gives no cutting plane', arg: ['section', 'plane'] } });
    // a face of a body that the earlier state does not have: the query checks the plane in that state
    const early = imageRequest(host, { width: 800, height: 600, section: { plane: { kind: 'face', body: 'late', face: { feature: 'late', role: 'endCap' } }, offset: 0 } }, engine.getState('pin'));
    expect(early).toMatchObject({ ok: false, error: { code: 'notAvailable', arg: ['section', 'plane', 'body'], message: expect.stringMatching(/^section\.plane\.body: /) } });
    // the colours of the model go to the view; the palette is its default (D73)
    expect(imageRequest(host, { width: 800, height: 600, colors: 'model' }, engine.getState())).toMatchObject({ colors: 'model' });
    expect(imageRequest(host, { width: 800, height: 600, colors: 'palette' }, engine.getState())).not.toHaveProperty('colors');
    expect(imageRequest(host, { width: 800, height: 600, bodies: ['disc', 'late'] }, engine.getState('pin'))).toEqual({ ok: false, error: { code: 'notAvailable', message: 'bodies[1]: the body "late" is not in the state asked about', arg: ['bodies', 1] } });
  });

  it('a cut is taken only from a complete answer, and only of the bodies named', () => {
    const asked = engine.query('section', { plane: { kind: 'base', plane: 'XZ' }, offset: -1, outline: 'polylines', maxPoints: 1_000_000 });
    if (!asked.ok) throw new Error(asked.error.message);
    const whole: SectionResult = asked.result;
    expect(cutOf(whole)?.regions).toHaveLength(completeRegions(whole)?.length ?? -1);
    expect(cutOf(whole, ['pin'])?.regions.map((region) => region.body)).toEqual(['pin']);
    expect(cutOf(whole, [])?.regions).toEqual([]);
    // an answer that left something out is not drawn half filled
    expect(cutOf({ ...whole, truncated: { shown: 3, total: 9 } })).toBeUndefined();
    const short = engine.query('section', { plane: { kind: 'base', plane: 'XZ' }, offset: -1, outline: 'polylines', maxPoints: 5 });
    expect(short.ok && cutOf(short.result)).toBeUndefined();
  });

  it('refusals: a host without a view, what is not in the model, a plane that is not one, a picture too large', async () => {
    const { host, requests } = hostOf(engine);
    expect(await ask({ engine }, {})).toEqual({ ok: false, error: 'notAvailable: view_image: the app that is connected has no view to draw a picture with. The queries section and body describe the shape in numbers without it.' });
    // the arguments are checked before the operation runs, in the state of the document
    expect(await ask(host, { bodies: ['disc', 'nope'] })).toEqual({ ok: false, error: 'notAvailable: view_image: bodies[1]: the body "nope" is not in the state asked about' });
    expect(await ask(host, { at: 'nope' })).toMatchObject({ ok: false, error: expect.stringMatching(/^notAvailable: view_image: at: /) });
    expect(await ask(host, { view: 'isometric' })).toMatchObject({ ok: false, error: expect.stringMatching(/^invalidArguments: view_image: view: /) });
    expect(await ask(host, { section: { offset: 4 } })).toMatchObject({ ok: false, error: expect.stringMatching(/^invalidArguments: view_image: section\.plane: /) });
    expect(await ask(host, { width: 63 })).toMatchObject({ ok: false, error: expect.stringMatching(/^invalidArguments: view_image: width: /) });
    expect(await ask(host, { height: 1601 })).toMatchObject({ ok: false, error: expect.stringMatching(/^invalidArguments: view_image: height: /) });
    expect(await ask(host, { bodies: [] })).toMatchObject({ ok: false, error: expect.stringMatching(/^invalidArguments: view_image: bodies: /) });
    // the round wall of the disc is no plane: the query section says so, and the operation passes it on
    const round = await ask(host, { section: { plane: { kind: 'face', body: 'disc', face: { feature: 'disc', role: 'side', curve: 'k' } } } });
    expect(round).toEqual({ ok: false, error: 'notAvailable: view_image: section.plane: the face is not planar, so it gives no cutting plane' });
    expect(requests).toEqual([]);
    // a picture over the limit is not sent
    const large = hostOf(engine, 'A'.repeat(MAX_IMAGE_BASE64 + 1));
    expect(await ask(large.host, {})).toEqual({ ok: false, error: `failed: view_image: the picture is too large to send (${MAX_IMAGE_BASE64 + 1} characters of ${MAX_IMAGE_BASE64}); ask for a smaller width and height` });
    const fits = hostOf(engine, 'A'.repeat(MAX_IMAGE_BASE64));
    expect((await ask(fits.host, {})).ok).toBe(true);
  });

  it('the registry has the operation, described for the AI', () => {
    expect(Object.keys(HOST_OPERATIONS)).toEqual(['view_image', 'get_selection']);
    // the three arguments of a section are the descriptions of the query themselves
    expect(HOST_OPERATIONS.view_image.args.section.fields).toEqual({ plane: SECTION_ARGS.plane, offset: SECTION_ARGS.offset, flip: SECTION_ARGS.flip });
    expect(HOST_OPERATIONS.view_image.args.section.fields.offset).toBe(SECTION_ARGS.offset);
    expect(HOST_OPERATIONS.view_image.args.width.spec).toMatchObject({ min: { value: 64 }, max: { value: 1600 }, default: 800 });
    expect(HOST_OPERATIONS.view_image.args.height.spec).toMatchObject({ min: { value: 64 }, max: { value: 1600 }, default: 600 });
  });
});

// A view of a detail (D85): what the operation asks of the view and what the answer lists, drawn
// by the server's view so that the legend is the one both drawers take from `pictureModel`.
describe('view_image with a detail (D85)', () => {
  const engine = model();
  const server: Host = { engine, view: serverView({ deflater: { deflate: (bytes) => deflateRawSync(bytes) } }) };
  type About = { width: number; scale: number; bodies: { body: string; sharedWith?: string[] }[]; detail?: { at: number[]; span: number; underPrecision?: true }; section?: { cut: string[]; cutAway: string[] } };
  const about = async (host: Host, args: unknown): Promise<About> => (await pictureOf(host, args)).about as unknown as About;
  const listed = (seen: About): string[] => seen.bodies.map((entry) => entry.body);
  // the pixels of a PNG of the server: one IDAT, every row with the filter 0
  const pixels = (base64: string): Uint8Array => {
    const png = Buffer.from(base64, 'base64');
    const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
    let at = 8;
    let data = Buffer.alloc(0);
    while (at < png.length) {
      const length = png.readUInt32BE(at);
      if (png.toString('latin1', at + 4, at + 8) === 'IDAT') data = Buffer.concat([data, png.subarray(at + 8, at + 8 + length)]);
      at += 12 + length;
    }
    const rows = inflateSync(data);
    const rgb = new Uint8Array(3 * width * height);
    for (let y = 0; y < height; y++) rgb.set(rows.subarray((3 * width + 1) * y + 1, (3 * width + 1) * (y + 1)), 3 * width * y);
    return rgb;
  };

  it('the request carries the detail in its camera; the bodies, the lines, the cut and its fills are those of the whole request', async () => {
    const { host, requests } = hostOf(engine);
    const section = { plane: XZ, offset: -1 };
    await pictureOf(host, { view: 'front', section, detail: { at: [0, 1, 5], span: 4 } });
    await pictureOf(host, { view: 'front', section });
    expect(requests[0].camera).toEqual({ ...VIEWS.front, detail: { at: [0, 1, 5], span: 4 } });
    expect(requests[1].camera).toBe(VIEWS.front);
    expect(requests[0].cut).toEqual(requests[1].cut);
    // the model drawn is the whole request's: nothing is left out for the frame
    expect(pictureModel(requests[0]).model).toEqual(pictureModel(requests[1]).model);
    expect(pictureModel(requests[0]).model.bodies).toHaveLength(3);
  });

  it('the point and the span as given, the scale the span over the width to six digits', async () => {
    const seen = await about(server, { view: 'front', detail: { at: [0, 0, 5], span: 16 }, width: 600, height: 450 });
    expect(seen.detail).toEqual({ at: [0, 0, 5], span: 16 });
    expect(seen.scale).toBe(0.0266667);
    expect(seen.scale).toBe(Number((16 / 600).toPrecision(6)));
    // without a detail the answer has no such part
    expect(await about(server, { view: 'front', width: 64, height: 64 })).not.toHaveProperty('detail');
  });

  it('what is listed goes by the frame: one body of two, none, and one cut away whole there', async () => {
    const section = { plane: XZ, offset: -1 }; // y < 1 cut away: the disc and the pin cut, the block beyond y = 50 kept
    const whole = await about(server, { view: 'front', section, width: 400, height: 300 });
    expect(whole.section).toEqual({ cut: ['disc', 'pin'], cutAway: [] });
    // from the front the block lies behind the disc, x and z from 0 to 4: a frame off it
    const disc = await about(server, { view: 'front', section, detail: { at: [-3, 1, 8], span: 2 }, width: 400, height: 300 });
    expect(listed(disc)).toEqual(['disc']);
    expect(disc.section).toEqual({ cut: ['disc'], cutAway: [] });
    const none = await about(server, { view: 'front', section, detail: { at: [-50, 1, 5], span: 4 }, width: 400, height: 300 });
    expect(listed(none)).toEqual([]);
    expect(none.section).toEqual({ cut: [], cutAway: [] });
    // flipped at z = 12: what lies under it is cut away, the disc and the block whole, the pin cut
    const low = { plane: { kind: 'base', plane: 'XY' }, offset: 12, flip: true };
    expect((await about(server, { view: 'front', section: low, width: 400, height: 300 })).section).toEqual({ cut: ['pin'], cutAway: ['disc', 'late'] });
    const gone = await pictureOf(server, { view: 'front', section: low, detail: { at: [0, 0, 5], span: 2 }, width: 400, height: 300 });
    const goneAbout = gone.about as unknown as About;
    expect(listed(goneAbout)).toEqual([]);
    expect(goneAbout.section).toEqual({ cut: [], cutAway: ['disc'] });
    // and the picture is background: what was there is cut away
    const rgb = pixels(gone.base64);
    for (let i = 0; i < rgb.length; i += 3) expect([rgb[i], rgb[i + 1], rgb[i + 2]]).toEqual([0xf2, 0xf4, 0xf7]);
  });

  it('a pin with a cosmetic thread: a frame just off its box and on its helix lists it', async () => {
    const thread: Command = { type: 'addFeature', feature: { id: 'm6', name: 'm6', suppressed: false, type: 'thread', body: 'pin', faces: [{ feature: 'pin', role: 'side', curve: 'm' }], modelled: false, diameter: 6, pitch: 1, hand: 'right', direction: 'backward' } };
    // from the front the pin reaches x = 23 and its helix 23.03 (a hundredth of the radius off the
    // wall); a frame from x = 23.01 on, 0.8 mm across 800 pixels, grown by its pixel of 0.001 mm
    const close = { view: 'front', detail: { at: [23.41, 0, 10], span: 0.8 }, width: 800, height: 600, after: thread };
    const seen = await pictureOf(server, close);
    expect(listed(seen.about as unknown as About)).toEqual(['pin']);
    const rgb = pixels(seen.base64);
    const helix = [(THREAD_COLOR >> 16) & 255, (THREAD_COLOR >> 8) & 255, THREAD_COLOR & 255];
    let drawn = 0;
    for (let i = 0; i < rgb.length; i += 3) if (rgb[i] === helix[0] && rgb[i + 1] === helix[1] && rgb[i + 2] === helix[2]) drawn++;
    expect(drawn).toBeGreaterThan(0);
    // without the thread the same frame is off the pin
    expect(listed(await about(server, { ...close, after: undefined }))).toEqual([]);
  });

  it('a pin with a cosmetic thread at a coarse chord tolerance, from the front and from the left: a frame that shows its helix lists it (review of D85)', async () => {
    // The mesh of a pin of radius 3 falls short of the radius where its polygon has no vertex, by
    // up to the chord tolerance, and the helix is drawn at 3.03: a frame just off the box of the
    // mesh, grown by a hundredth of the radius, still shows the helix.
    const helix = [(THREAD_COLOR >> 16) & 255, (THREAD_COLOR >> 8) & 255, THREAD_COLOR & 255];
    let shown = 0;
    for (const chord of [0.01, 0.05]) {
      const pin = newEngine();
      const loaded = pin.load(JSON.stringify({ ...JSON.parse(pin.save()), settings: { chordTolerance: chord } }));
      if (!loaded.ok) throw new Error(loaded.error.message);
      const done = pin.execute({
        type: 'batch',
        commands: [
          sketch('s'),
          { type: 'addCurve', sketch: 's', id: 'm', curve: { type: 'circle', center: 'origin' }, radius: 3 },
          extrude('pin', 's', ['m'], 20),
          { type: 'addFeature', feature: { id: 'm6', name: 'm6', suppressed: false, type: 'thread', body: 'pin', faces: [{ feature: 'pin', role: 'side', curve: 'm' }], modelled: false, diameter: 6, pitch: 1, hand: 'right', direction: 'backward' } },
        ],
      });
      if (!done.ok) throw new Error(done.error.message);
      const host: Host = { engine: pin, view: serverView({ deflater: { deflate: (bytes) => deflateRawSync(bytes) } }) };
      const { min, max } = pin.getState().evaluation.bodies.pin.bounds;
      const span = 2;
      const pixel = span / 800;
      // from the front +X is to the right, from the left +Y is to the left: a frame whose near edge
      // lies two pixels beyond the box grown by 0.03, on each side
      for (const [view, axis] of [['front', 0], ['left', 1]] as const) {
        for (const sign of [1, -1]) {
          const edge = sign > 0 ? max[axis] + 0.03 + 2 * pixel : min[axis] - 0.03 - 2 * pixel;
          const middle = edge + (sign * span) / 2;
          const at = axis === 0 ? [middle, 0, 10] : [0, middle, 10];
          const seen = await pictureOf(host, { view, detail: { at, span }, width: 800, height: 600 });
          const rgb = pixels(seen.base64);
          let drawn = 0;
          for (let i = 0; i < rgb.length; i += 3) if (rgb[i] === helix[0] && rgb[i + 1] === helix[1] && rgb[i + 2] === helix[2]) drawn++;
          shown += drawn;
          if (drawn > 0) expect(listed(seen.about as unknown as About), `${view}, chord ${chord}, side ${sign}: ${drawn} pixels of helix`).toEqual(['pin']);
        }
      }
    }
    // the frames do show the helix somewhere: the case is not empty
    expect(shown).toBeGreaterThan(0);
  });

  it('only some bodies, with the point on another: no body listed; a colour shared only among bodies listed', async () => {
    expect(listed(await about(server, { view: 'front', bodies: ['pin'], detail: { at: [0, 0, 5], span: 4 }, width: 400, height: 300 }))).toEqual([]);
    // the disc and the pin in one green, the block too: in a frame on the disc and the pin from
    // the top the disc and the pin share it, and the block, not listed, is not named
    const green: Command = { type: 'batch', commands: ['disc', 'pin', 'late'].map((body): Command => ({ type: 'setBodyProperties', body, patch: { color: '#00ff00' } })) };
    const all = await about(server, { view: 'front', colors: 'model', after: green, width: 400, height: 300 });
    expect(all.bodies.map((entry) => entry.sharedWith)).toEqual([['pin', 'late'], ['disc', 'late'], ['disc', 'pin']]);
    const two = await about(server, { view: 'top', colors: 'model', after: green, detail: { at: [10, 0, 5], span: 30 }, width: 400, height: 300 });
    expect(two.bodies.map((entry) => [entry.body, entry.sharedWith])).toEqual([['disc', ['pin']], ['pin', ['disc']]]);
  });

  it('underPrecision: a pixel under a millionth of the largest coordinate of the bodies drawn, where the pose puts them', async () => {
    // a box from the origin to 200 mm (`far`), the same about the origin (`about`), each alone on
    // a prismatic joint along X from a small stand
    const boxes = newEngine();
    const rect = (into: string, id: string, [x0, y0]: number[], [x1, y1]: number[]): Command[] => [
      ...[[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y], k): Command => ({ type: 'addPoint', sketch: into, id: `${id}p${k}`, x, y })),
      ...[0, 1, 2, 3].map((k): Command => ({ type: 'addCurve', sketch: into, id: `${id}${k + 1}`, curve: { type: 'line', a: `${id}p${k}`, b: `${id}p${(k + 1) % 4}` } })),
    ];
    const done = boxes.execute({
      type: 'batch',
      commands: [
        sketch('a'),
        ...rect('a', 'f', [0, 0], [200, 200]),
        { ...extrude('far', 'a', ['f1', 'f2', 'f3', 'f4'], 200) },
        sketch('b'),
        ...rect('b', 'g', [-100, -100], [100, 100]),
        { ...extrude('about', 'b', ['g1', 'g2', 'g3', 'g4'], 10) },
        sketch('c'),
        ...rect('c', 'h', [0, 0], [1, 1]),
        { ...extrude('stand', 'c', ['h1', 'h2', 'h3', 'h4'], 1) },
        { type: 'setLink', id: 'base', bodies: ['stand'] },
        { type: 'setLink', id: 'slide', bodies: ['about'] },
        { type: 'setJoint', id: 'push', joint: { type: 'prismatic', parent: 'base', child: 'slide', axis: { kind: 'base', axis: 'X' }, lower: -200, upper: 200, value: 0 } },
      ],
    });
    if (!done.ok) throw new Error(done.error.message);
    const host: Host = { engine: boxes, view: serverView({ deflater: { deflate: (bytes) => deflateRawSync(bytes) } }) };
    const flag = async (bodies: string[], span: number, after?: Command) => (await about(host, { view: 'top', bodies, detail: { at: [50, 50, 0], span }, width: 800, height: 600, ...(after ? { after } : {}) })).detail?.underPrecision;
    // 0.1 mm over 800 pixels is 0.000125 mm a pixel, under 0.0002 (200 mm) and over 0.0001 (100 mm)
    expect(await flag(['far'], 0.1)).toBe(true);
    expect(await flag(['far'], 1)).toBeUndefined();
    expect(await flag(['about', 'stand'], 0.1)).toBeUndefined();
    // the largest coordinate decides, not the size: pushed 100 mm along X the box reaches 200 mm
    expect(await flag(['about', 'stand'], 0.1, { type: 'setPose', values: { push: 100 } })).toBe(true);
  });

  it('with `at` and with `after`: the state asked about, listed by the frame', async () => {
    const { host, requests } = hostOf(engine);
    await pictureOf(host, { at: 'pin', view: 'front', detail: { at: [20, 0, 10], span: 8 } });
    expect(Object.keys(requests[0].state.evaluation.bodies)).toEqual(['disc', 'pin']);
    expect(listed(await about(server, { at: 'pin', view: 'front', detail: { at: [20, 0, 10], span: 8 }, width: 400, height: 300 }))).toEqual(['pin']);
    const extra: Command = { type: 'addFeature', feature: { id: 'extra', name: 'extra', suppressed: false, type: 'extrude', profile: { type: 'regions', sketch: 's', regions: [{ outerLoop: ['k'] }] }, extent: { type: 'distance', start: 30, distance: 5 }, operation: 'new' } };
    expect(listed(await about(server, { view: 'front', detail: { at: [0, 0, 32], span: 8 }, width: 400, height: 300, after: extra }))).toEqual(['extra']);
  });

  it('refused: with `current`, for the app and for the server alike, before the host is asked; a span under the smallest, a span of zero, a point of two numbers', async () => {
    const { host, requests } = hostOf(engine);
    const current = { view: 'current', detail: { at: [0, 0, 0], span: 10 } };
    const text = 'invalidArguments: view_image: detail: not with view: current, which has the target and the scale of the camera of the app';
    expect(await ask(host, current)).toEqual({ ok: false, error: text });
    expect(await ask(server, current)).toEqual({ ok: false, error: text });
    // a host without a view refuses it as an error of the arguments too
    expect(await ask({ engine }, current)).toEqual({ ok: false, error: text });
    expect(await ask(server, { view: 'current' })).toMatchObject({ ok: false, error: expect.stringMatching(/^notAvailable: view_image: view: current /) });
    expect(await ask(host, { detail: { at: [0, 0, 0], span: 0.05 } })).toMatchObject({ ok: false, error: expect.stringMatching(/^invalidArguments: view_image: detail\.span: the value 0\.05 is not /) });
    expect(await ask(host, { detail: { at: [0, 0, 0], span: 0 } })).toMatchObject({ ok: false, error: expect.stringMatching(/^invalidArguments: view_image: detail\.span: /) });
    expect(await ask(host, { detail: { at: [0, 0], span: 1 } })).toEqual({ ok: false, error: 'invalidArguments: view_image: detail.at: three finite numbers are expected' });
    expect(await ask(host, { detail: { at: [0, 0, 0] } })).toEqual({ ok: false, error: 'invalidArguments: view_image: detail.span: the argument is required' });
    expect(requests).toEqual([]);
    // the smallest span itself is drawn
    expect((await ask(host, { detail: { at: [0, 0, 0], span: 0.1 } })).ok).toBe(true);
  });
});

// A picture of a state that is not written (5b, D59): the model with a mechanism. The disc is the
// root `base`, the pin turns on it about Z (`turn`), and the block `late` turns on the pin about the
// point `q` of a sketch `u` made after it (`lift`, at 0.5): in the state after `late` the sketch is
// not made yet, so `lift` has no motion and blocks `late`.
function posedModel(): Engine {
  const engine = model();
  const done = engine.execute({
    type: 'batch',
    commands: [
      sketch('u'),
      { type: 'addPoint', sketch: 'u', id: 'q', x: 20, y: 0 },
      { type: 'setLink', id: 'base', bodies: ['disc'] },
      { type: 'setLink', id: 'arm', bodies: ['pin'] },
      { type: 'setLink', id: 'far', bodies: ['late'] },
      { type: 'setJoint', id: 'turn', joint: { type: 'revolute', parent: 'base', child: 'arm', axis: { kind: 'base', axis: 'Z' }, lower: -2, upper: 2, value: 0 } },
      { type: 'setJoint', id: 'lift', joint: { type: 'revolute', parent: 'arm', child: 'far', axis: { kind: 'sketchPoint', sketch: 'u', point: 'q' }, lower: -1, upper: 1, value: 0.5 } },
    ],
  });
  if (!done.ok) throw new Error(done.error.message);
  return engine;
}

describe('view_image of a state that is not written (5b)', () => {
  const engine = posedModel();

  it('a pose by `after`: drawn posed, named in the answer, nothing written', async () => {
    const { host, requests } = hostOf(engine);
    const before = engine.save();
    const picture = await pictureOf(host, { view: 'top', after: { type: 'setPose', values: { turn: 1.2 } } });
    expect(picture.about).toMatchObject({ pose: { turn: 1.2, lift: 0.5 } });
    expect(picture.about).not.toHaveProperty('blocked');
    const { transform } = requests[0].state.evaluation.mechanism.links.arm;
    expect(transform.matrix[0][0]).toBeCloseTo(Math.cos(1.2), 12);
    expect(engine.save()).toBe(before);
    expect(engine.getState().evaluation.mechanism.joints.turn.value).toBe(0);
    // the pose of the document is named as well
    expect((await pictureOf(host, {})).about).toMatchObject({ pose: { lift: 0.5 } });
    // a command that does not apply: outside the limits of the joint
    expect(await ask(host, { after: { type: 'setPose', values: { turn: 3 } } })).toMatchObject({ ok: false, error: expect.stringMatching(/^after: invalidCommand: setPose\.values\.turn: the value 3 rad is outside the limits/) });
  });

  it('a link beyond a joint without a motion: drawn with the joint at zero and named; with a section refused in the words of the operation', async () => {
    const { host, requests } = hostOf(engine);
    const picture = await pictureOf(host, { at: 'late' });
    expect(requests[0].state.evaluation.mechanism.joints.lift.error?.code).toBe('brokenReference');
    expect(picture.about).toMatchObject({ blocked: [{ joint: 'lift', bodies: ['late'] }] });
    expect(picture.about).not.toHaveProperty('pose');
    // a section is a query, posed: the body whose pose is not known is refused, with the ways out
    const section = { plane: XZ, offset: -1 };
    const refused = await ask(host, { at: 'late', section });
    expect(refused).toEqual({
      ok: false,
      error:
        'failed: view_image: section: the pose of the body "late" is not known, so the section cannot be cut through it: the joint "lift" has no motion (brokenReference: The reference leads to a plane, face, sketch or body that does not exist at this point of the timeline. (the axis of the joint "lift")). ' +
        'Without a section the picture draws it with the joint at zero; a section of the other bodies: bodies: ["disc","pin"]; or the joints at zero, which writes nothing: after: {"type":"setPose","values":{"lift":0}}',
    });
    // with the caller's own `after`, the joints at zero are offered in one batch with it
    const turned = { type: 'setPose', values: { turn: 0.3 } };
    expect(await ask(host, { at: 'late', section, after: turned })).toMatchObject({ ok: false, error: expect.stringContaining(`after: {"type":"batch","commands":[${JSON.stringify(turned)},{"type":"setPose","values":{"lift":0}}]}`) });
    // the ways out work
    await pictureOf(host, { at: 'late', section, bodies: ['disc', 'pin'] });
    await pictureOf(host, { at: 'late', section, after: { type: 'setPose', values: { lift: 0 } } });
    expect(requests.at(-1)?.cut?.regions.map((region) => region.body)).toEqual(['disc', 'pin']);
  });
});

describe('a picture on its way to a client', () => {
  let bridge: Bridge;
  beforeAll(async () => {
    bridge = await startBridge(0);
  });
  afterAll(async () => {
    await bridge.close();
  });
  const until = async (condition: () => boolean, what: string) => {
    for (let i = 0; i < 200 && !condition(); i++) await new Promise((resolve) => setTimeout(resolve, 10));
    if (!condition()) throw new Error(`waited in vain for ${what}`);
  };

  it('a server without a view lists the tool and answers notAvailable without an app; the app draws; the client gets image content and the text about it', async () => {
    const session = await connect({ bridge });
    const tool = (await session.client.listTools()).tools.find((entry) => entry.name === 'view_image');
    expect(tool?.description).toMatch(/^A picture of the model, to check its shape by eye/);
    expect(tool?.description).toMatch(/It runs in the app: without a connected app it answers notAvailable\.$/);
    expect(Object.keys((tool!.inputSchema as { properties: object }).properties)).toEqual(['view', 'bodies', 'section', 'width', 'height', 'colors', 'detail', 'at', 'after']);
    expect((tool!.inputSchema as { required: string[] }).required).toEqual([]);
    // no app: nothing to draw with, whatever the document of the server holds
    session.engine.execute(MODEL);
    expect(await session.call('view_image')).toEqual({ error: expect.stringMatching(/^notAvailable: view_image: the operation runs in the app and no app is connected/) });

    const app = model();
    const { host, requests } = hostOf(app);
    let status: BridgeStatus = 'off';
    const served: string[] = [];
    const connection = connectBridge(app, { url: `http://127.0.0.1:${bridge.port}`, retryMs: 20, onStatus: (next) => (status = next), host, onCall: (name, outcome) => served.push(`${name} ${outcome.ok ? 'ok' : outcome.error}`) });
    await until(() => status === 'connected' && bridge.connected(), 'the app to connect');
    const answer = await session.client.callTool({ name: 'view_image', arguments: { view: 'front', bodies: ['pin'], section: { plane: XZ, offset: -1 }, width: 320, height: 240 } });
    expect(answer.isError).toBeUndefined();
    const content = answer.content as { type: string; data?: string; mimeType?: string; text?: string }[];
    // the third: the first answer after the app connected says that the tools switched (D73, review)
    expect(content).toHaveLength(3);
    expect(content[2].text).toMatch(/^Note: the app connected through the bridge/);
    expect(content[0]).toEqual({ type: 'image', data: 'UE5H', mimeType: 'image/png' });
    expect(JSON.parse(content[1].text ?? '')).toEqual({ width: 320, height: 240, scale: 0.123457, bodies: [{ body: 'pin', color: '#000000', colorName: 'colour 0' }], section: { cut: ['pin'], cutAway: [] } });
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ camera: VIEWS.front, bodies: ['pin'], width: 320, height: 240 });
    expect(requests[0].cut?.regions.map((region) => region.body)).toEqual(['pin']);
    // a refusal comes back as the text of an error; the app is told of both calls
    expect(await session.call('view_image', { bodies: ['nope'] })).toEqual({ error: 'notAvailable: view_image: bodies[0]: the body "nope" is not in the state asked about' });
    expect(served).toEqual(['view_image ok', 'view_image notAvailable: view_image: bodies[0]: the body "nope" is not in the state asked about']);
    // `at` and `after` through the bridge (5b): a body only a previewed command removes is refused,
    // the state after a feature is drawn, and nothing of the app's document is written
    const before = app.save();
    expect(await session.call('view_image', { bodies: ['late'], after: { type: 'removeFeature', id: 'late' } })).toEqual({ error: 'notAvailable: view_image: bodies[0]: the body "late" is not in the state asked about' });
    expect((await session.client.callTool({ name: 'view_image', arguments: { at: 'pin', after: { type: 'setParameter', name: 'q', expr: '1' } } })).isError).toBeUndefined();
    expect(Object.keys(requests[1].state.evaluation.bodies)).toEqual(['disc', 'pin']);
    expect(requests[1].state.document.parameters.map((parameter) => parameter.name)).toEqual(['q']);
    expect(await session.call('view_image', { at: 'nope' })).toEqual({ error: 'notAvailable: view_image: at: the feature "nope" is not in the document' });
    expect(app.save()).toBe(before);
    expect((tool!.inputSchema as { properties: Record<string, { type?: string }> }).properties.after.type).toBe('object');
    expect(app.getState().canUndo).toBe(true);
    connection.stop();
    await until(() => !bridge.connected(), 'the app to disconnect');
    await session.close();
  });

  // the twin of the case above (D82): the server draws when no app is connected
  it('a server with a view draws without an app: the same legend, `drawnBy: "server"`, no `current`; with an app connected the app draws', async () => {
    const own = serverView({});
    const drawn: ImageRequest[] = [];
    const view: ViewCapability = { noUserCamera: true, image: (request) => (drawn.push(request), own.image(request)) };
    const session = await connect({ bridge, view });
    const tool = (await session.client.listTools()).tools.find((entry) => entry.name === 'view_image');
    expect(tool?.description).toMatch(/^A picture of the model, to check its shape by eye/);
    expect(tool?.description?.endsWith(` ${HOST_OPERATIONS.view_image.withoutApp}`)).toBe(true);
    expect(tool?.description).not.toMatch(/It runs in the app/);
    session.engine.execute(MODEL);
    const answer = await session.client.callTool({ name: 'view_image', arguments: { view: 'front', bodies: ['pin'], section: { plane: XZ, offset: -1 }, width: 320, height: 240 } });
    expect(answer.isError).toBeUndefined();
    const content = answer.content as { type: string; data?: string; mimeType?: string; text?: string }[];
    expect(content).toHaveLength(2);
    expect(content[0]).toMatchObject({ type: 'image', mimeType: 'image/png' });
    expect([...Buffer.from(content[0].data ?? '', 'base64').subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    // the legend is that of the app's picture of the same request
    const { bodies } = pictureModel(drawn[0]);
    expect(JSON.parse(content[1].text ?? '')).toEqual({ width: 320, height: 240, scale: expect.any(Number), bodies, drawnBy: 'server', section: { cut: ['pin'], cutAway: [] } });
    expect(drawn[0]).toMatchObject({ camera: VIEWS.front, bodies: ['pin'], width: 320, height: 240 });
    // the camera of a user is the app's: refused before anything is drawn
    expect(await session.call('view_image', { view: 'current' })).toEqual({ error: 'notAvailable: view_image: view: current is the camera of the user of the app, and no app is connected (the server draws the picture itself); name a view: iso, front, back, left, right, top, bottom' });
    expect(drawn).toHaveLength(1);
    // `at` and `after` as with the app; refusals in the same words
    expect(await session.call('view_image', { bodies: ['nope'] })).toEqual({ error: 'notAvailable: view_image: bodies[0]: the body "nope" is not in the state asked about' });
    expect((await session.client.callTool({ name: 'view_image', arguments: { at: 'pin', width: 64, height: 64 } })).isError).toBeUndefined();
    expect(Object.keys(drawn[1].state.evaluation.bodies)).toEqual(['disc', 'pin']);
    // with an app connected the app's view is asked and the server's is not
    const app = model();
    const { host, requests } = hostOf(app);
    let status: BridgeStatus = 'off';
    const connection = connectBridge(app, { url: `http://127.0.0.1:${bridge.port}`, retryMs: 20, onStatus: (next) => (status = next), host });
    await until(() => status === 'connected' && bridge.connected(), 'the app to connect');
    const fromApp = await session.client.callTool({ name: 'view_image', arguments: { view: 'current' } });
    expect((fromApp.content as { data?: string }[])[0].data).toBe('UE5H');
    expect(JSON.parse((fromApp.content as { text?: string }[])[1].text ?? '')).not.toHaveProperty('drawnBy');
    expect(requests).toHaveLength(1);
    expect(drawn).toHaveLength(2);
    connection.stop();
    await until(() => !bridge.connected(), 'the app to disconnect');
    // the app gone, the server draws its own document again, and says that the tools switched
    const after = await session.client.callTool({ name: 'view_image', arguments: { width: 64, height: 64 } });
    const afterContent = after.content as { type: string; text?: string }[];
    expect(after.isError).toBeUndefined();
    expect(afterContent[0].type).toBe('image');
    expect(JSON.parse(afterContent[1].text ?? '')).toMatchObject({ drawnBy: 'server', bodies: [{ body: 'disc' }, { body: 'pin' }, { body: 'late' }] });
    expect(afterContent[2].text).toMatch(/^Note: the app is no longer connected/);
    expect(requests).toHaveLength(1);
    expect(drawn).toHaveLength(3);
    await session.close();
  });
});
