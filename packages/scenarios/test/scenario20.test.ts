// Scenario 20 (D85): pictures of a bowl and its screw-on lid, with no app. The model of
// thread-bowl.test.ts, the lid seated, seen through the operation `view_image` on a host with the
// server's view (`serverView`, D82), as an AI without the app sees it: a cut through the axis,
// the two threads where they meet 16 mm across the picture, the threaded wall of the bowl in a
// detail, what a detail answers when it shows nothing, and the bowl alone, whose pocket reads as
// a hollow under the shade of D85. Written out from docs/decisions/D85-picture-detail/calls.ts (a).
// The scenario is of one size and one mesh: every picture 800 by 600 (the default of the
// operation), the document at its default chord tolerance (0.01 mm). The pixels of its assertions
// are of that size; the margins were set by measurements at four sizes and three chord tolerances
// (design of D85, "Tests the implementation owes"). It builds two modelled threads and draws ten
// pictures: it has the 120 s the tests of thread-bowl.test.ts have, and starts with a turn of the
// event loop as they do.
import { inflateSync } from 'node:zlib';
import { createPakoDeflater } from '@trymesh/deflate-pako';
import type { Command, Engine, Id, Vec3 } from '@trymesh/engine';
import { describe, expect, it } from 'vitest';
import { callHostOperation } from '../../mcp/src/host';
import { SHADE_FLOOR, fittedCamera, serverView } from '../../mcp/src/picture';
import { SMALLEST_SPAN, VIEWS } from '../../mcp/src/view-image';
import { newEngine, run } from './kit';
import { aTurn, chamfer, rod, rodSide, thread, top } from './thread-kit';

// The bowl 80 across and 40 high with its wall threaded 12 down from the rim behind a lead-in
// chamfer, and a cap whose thread has the phase that seats it.
const PITCH = 3;
const LEAD = 6;
const DEPTH = (5 * PITCH) / 16; // of the thread 80 x 3 with flanks at 90°
const CLEARANCE = 0.3;
const common = { diameter: 80, pitch: PITCH, flankAngle: 'deg(90)', starts: 2, hand: 'right', direction: 'backward', modelled: true } as const;
function theModel(engine: Engine): void {
  run(engine, rod('bowl', 0, 0, 40, 0, 40), rod('pocket', 0, 0, 37, 3, 40, 'cut', 'bowl'), rod('lid', 0, 0, 44, 30, 43), rod('socket', 0, 0, 40 - DEPTH + CLEARANCE, 30, 40, 'cut', 'lid'), chamfer('leadIn', 'bowl', [{ a: top('bowl'), b: rodSide('bowl') }], 1));
  const state = run(engine, thread('bowlThread', { body: 'bowl', faces: [rodSide('bowl')], ...common, length: 12 }));
  const bowlStart = (state.evaluation.threads ?? []).filter((entry) => entry.feature === 'bowlThread')[0].origin[2];
  run(engine, thread('lidThread', { body: 'lid', faces: [rodSide('socket')], ...common, clearance: CLEARANCE, phase: (-2 * Math.PI * (40 - bowlStart)) / LEAD }));
}

type Call = Record<string, unknown> & { after?: Command };
const XZ = { kind: 'base', plane: 'XZ' } as const;
const XY = { kind: 'base', plane: 'XY' } as const;
// the bowl alone: is it hollow, is the thread on its wall?
const bowlAlone: Call = { bodies: ['bowl'] };
// cut through the axis, seen from the front: the walls, the pocket, the two threads
const cut: Call = { view: 'front', section: { plane: XZ } };
// the threads of the two where they meet, 16 mm across the picture: do they seat?
const threads: Call = { view: 'front', section: { plane: XZ }, detail: { at: [-40, 0, 35], span: 16 } };
// the same with the thread of the lid at its default phase, without writing the change: they collide
const wrongPhase: Call = { ...threads, after: { type: 'updateFeature', id: 'lidThread', patch: { phase: 0 } } };
// the threaded wall of the bowl against the background, 24 mm across
const wall: Call = { bodies: ['bowl'], view: 'front', detail: { at: [-40, 0, 30], span: 24 } };
// the same wall aimed at from behind the bowl: the same line of sight, so the same picture
const wallFromBehind: Call = { bodies: ['bowl'], view: 'front', detail: { at: [-40, 300, 30], span: 24 } };
// a point off the model: a picture of the background, and no body listed
const offTheModel: Call = { detail: { at: [500, 0, 0], span: 10 } };
// the rim of the bowl with everything above z = 2 cut away: a picture of the background too, but
// the box of the bowl is in the frame and the lid that was there is cut away whole
const cutAwayThere: Call = { view: 'front', section: { plane: XY, offset: 2 }, detail: { at: [-40, 0, 38], span: 10 } };
// closer than the description of the argument allows
const tooClose: Call = { detail: { at: [-40, 0, 35], span: SMALLEST_SPAN / 2 } };
// at the smallest span: this model (its largest coordinate is 44 mm, the precision of its
// coordinates 0.000044 mm) is not under its precision there, at 0.000125 mm a pixel
const closest: Call = { detail: { at: [-40, 0, 35], span: SMALLEST_SPAN } };
// a detail of the user's own camera is not a thing
const ofTheUser: Call = { view: 'current', detail: { at: [0, 0, 0], span: 10 } };

interface About {
  width: number;
  height: number;
  scale: number;
  drawnBy?: 'server';
  bodies: { body: Id; color: string; cutColor?: string }[];
  detail?: { at: number[]; span: number; underPrecision?: true };
  section?: { cut: Id[]; cutAway: Id[] };
}
interface Seen {
  about: About;
  width: number;
  height: number;
  rgb: Uint8Array;
}
// A PNG of the operation read back into its pixels: rows without a filter, as `pngOf` writes them.
function decode(base64: string): { width: number; height: number; rgb: Uint8Array } {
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
  return { width, height, rgb };
}
const colorAt = (seen: Seen, x: number, y: number): number => (seen.rgb[3 * (y * seen.width + x)] << 16) | (seen.rgb[3 * (y * seen.width + x) + 1] << 8) | seen.rgb[3 * (y * seen.width + x) + 2];
const parse = (hex: string): number => Number.parseInt(hex.slice(1), 16);
const count = (seen: Seen, color: number): number => {
  let pixels = 0;
  for (let y = 0; y < seen.height; y++) for (let x = 0; x < seen.width; x++) if (colorAt(seen, x, y) === color) pixels++;
  return pixels;
};
const BACKGROUND = 0xf2f4f7;
const bytes = (color: number): [number, number, number] => [(color >> 16) & 255, (color >> 8) & 255, color & 255];
const times = (color: number, factor: number): number => (Math.round(bytes(color)[0] * factor) << 16) | (Math.round(bytes(color)[1] * factor) << 8) | Math.round(bytes(color)[2] * factor);
// The factor a pixel is a shade of a colour by: its three bytes are those of the colour times one
// factor, as the rasteriser rounds them. Undefined for a pixel that is none: the background, a
// line, a blend at a rim.
const shadeOf = (pixel: number, color: number): number | undefined => {
  // each byte of the pixel allows a stretch of factors; a shade is where the three stretches meet
  const low = Math.max(...bytes(pixel).map((value, k) => (value - 0.5) / bytes(color)[k]));
  const high = Math.min(...bytes(pixel).map((value, k) => (value + 0.5) / bytes(color)[k]));
  return low < high && times(color, (low + high) / 2) === pixel ? (low + high) / 2 : undefined;
};

describe('scenario 20: pictures of a bowl and its lid, with no app (D85)', () => {
  it('the cut against the query section, the threads seated and colliding in a detail, the silhouette of the thread, what a detail answers when it shows nothing, and the hollow of the bowl', { timeout: 120_000 }, async () => {
    await aTurn();
    const engine = newEngine();
    theModel(engine);
    const host = { engine, view: serverView({ deflater: createPakoDeflater() }) };
    const picture = async (args: Call): Promise<Seen> => {
      const outcome = await callHostOperation(host, 'view_image', args);
      if (!outcome.ok) throw new Error(outcome.error);
      const answer = outcome.result as { kind: 'image'; base64: string; about: unknown };
      return { about: answer.about as About, ...decode(answer.base64) };
    };
    // a body without a cut colour fails here: otherwise an assertion of distances would pass on nothing
    const cutColorOf = (seen: Seen, body: Id): number => {
      const color = seen.about.bodies.find((entry) => entry.body === body)?.cutColor;
      if (color === undefined) throw new Error(`${body} is not cut`);
      return parse(color);
    };

    // ---- 1. the cut from the front: the area of each cut by its pixels against the query `section`
    // A pixel has the colour of a cut where all four of its samples are the fill. The outline of
    // the cut is a line three samples (a pixel and a half) wide over its rim, half of it inside the
    // fill, and the pixels it shares with the fill are blends: a strip one pixel wide along the
    // outline is lost, within a half. (Measured: 0.87 to 1.02 pixels on the bowl and the lid at
    // 800 × 600 and at 1600 × 1200, and 0.84 to 1.12 over four sizes and three chord tolerances;
    // the area alone is 4 to 9 % short, which is why the tolerance is the outline's and not a
    // percentage.)
    const whole = await picture(cut);
    expect(whole.about.drawnBy).toBe('server');
    const section = engine.query('section', { plane: XZ, outline: 'polylines' });
    if (!section.ok) throw new Error(section.error.message);
    expect(section.result.bodies.map((body) => body.body)).toEqual(['bowl', 'lid']);
    for (const body of section.result.bodies) {
      const loops = (body.regions ?? []).flatMap((region) => [region.outer, ...region.holes]);
      expect(loops.length).toBeGreaterThan(0);
      const outline = loops.reduce((sum, loop) => {
        const points = loop.points ?? [];
        return sum + points.reduce((length, point, i) => length + Math.hypot(points[(i + 1) % points.length][0] - point[0], points[(i + 1) % points.length][1] - point[1]), 0);
      }, 0);
      const seen = count(whole, cutColorOf(whole, body.body)) * whole.about.scale ** 2;
      const strip = (body.area - seen) / (outline * whole.about.scale); // in pixels
      expect(strip, `${body.body}: the cut is ${seen} mm² in the picture and ${body.area} mm² by the section`).toBeGreaterThan(0.5);
      expect(strip, `${body.body}: the cut is ${seen} mm² in the picture and ${body.area} mm² by the section`).toBeLessThan(1.5);
    }
    // no face is drawn in the colour of a cut: the same picture without its section has no pixel
    // in either colour
    const uncut = await picture({ view: 'front' });
    for (const entry of whole.about.bodies) if (entry.cutColor) expect(count(uncut, parse(entry.cutColor)), entry.body).toBe(0);

    // ---- 2. the threads 16 mm across: seated they keep apart, at the default phase they do not
    // Along a row of the picture, the fewest pixels between a pixel of the cut of the bowl and one
    // of the cut of the lid. Seated, the clearance of the lid's thread lies between them: 0.3 mm
    // is 15 pixels (measured: 17, with the two outlines), and the test asks for two thirds of it,
    // 10 (the coarsest mesh measured, a chord tolerance of 0.05, eats a sixth of the clearance).
    // Colliding, one outline at most: 4 pixels or fewer (measured: 2, in 179 rows). The oracle
    // beside the picture is the query `interference`: no pair, and a pair.
    const between = (seen: Seen): { least: number; rows: number } => {
      const [bowl, lid] = [cutColorOf(seen, 'bowl'), cutColorOf(seen, 'lid')];
      let [least, rows] = [Infinity, 0];
      for (let y = 0; y < seen.height; y++) {
        let [lastBowl, lastLid, here] = [-1, -1, Infinity];
        for (let x = 0; x < seen.width; x++) {
          const color = colorAt(seen, x, y);
          if (color === bowl) {
            lastBowl = x;
            if (lastLid >= 0) here = Math.min(here, x - lastLid - 1);
          } else if (color === lid) {
            lastLid = x;
            if (lastBowl >= 0) here = Math.min(here, x - lastBowl - 1);
          }
        }
        least = Math.min(least, here);
        if (here <= 4) rows++;
      }
      return { least, rows };
    };
    const close = await picture(threads);
    // the answer rounds a scale to six digits, and so does the test
    expect(close.about.detail?.span).toBe(16);
    expect(close.about.scale).toBe(Number((16 / close.about.width).toPrecision(6)));
    expect(close.about.bodies.map((entry) => entry.body)).toEqual(['bowl', 'lid']);
    expect(close.about.section).toEqual({ cut: ['bowl', 'lid'], cutAway: [] });
    const interference = (after?: Command): number => {
      const previewed = after ? engine.preview(after) : undefined;
      if (previewed && !previewed.ok) throw new Error(previewed.error.message);
      const answer = engine.query('interference', { bodies: ['bowl', 'lid'] }, previewed ? { state: previewed.state } : {});
      if (!answer.ok) throw new Error(answer.error.message);
      return answer.result.pairs.length;
    };
    expect(interference()).toBe(0);
    const seated = between(close).least;
    // finite: both cuts are in some row together
    expect(Number.isFinite(seated)).toBe(true);
    expect(seated, 'seated, the two cuts keep the clearance apart').toBeGreaterThanOrEqual(((2 / 3) * CLEARANCE) / close.about.scale);
    const colliding = await picture(wrongPhase);
    expect(interference(wrongPhase.after)).toBe(1);
    expect(between(colliding).rows, 'at the default phase the cut of one runs into the cut of the other').toBeGreaterThanOrEqual(50);

    // ---- 3. the threaded wall of the bowl against the background, 24 mm across (0.03 mm a pixel)
    // The first pixel of a row that is not background. Over three whole pitches of the thread
    // (z from 29 to 38: a window of whole pitches crosses the middle of the profile outwards once
    // a pitch wherever it starts) it goes in and out by the depth of the thread (0.94 mm; measured
    // 32 pixels, 0.96 mm); on the plain wall below (z from 22 to 26) it is one column.
    const side = await picture(wall);
    const first = (seen: Seen, y: number): number => {
      let x = 0;
      while (x < seen.width && colorAt(seen, x, y) === BACKGROUND) x++;
      return x;
    };
    const rowsOf = (seen: Seen, from: number, to: number): number[] => {
      const rows: number[] = [];
      for (let y = 0; y < seen.height; y++) {
        const z = 30 + (seen.height / 2 - y - 0.5) * seen.about.scale;
        if (z >= from && z <= to) rows.push(first(seen, y));
      }
      return rows;
    };
    const [threaded, plain] = [rowsOf(side, 29, 29 + 3 * PITCH), rowsOf(side, 22, 26)];
    const depth = (Math.max(...threaded) - Math.min(...threaded)) * side.about.scale;
    const middle = (Math.max(...threaded) + Math.min(...threaded)) / 2;
    const turns = threaded.filter((x, i) => i > 0 && threaded[i - 1] >= middle && x < middle).length;
    expect(Math.abs(depth - DEPTH), `the silhouette goes in and out by ${depth} mm`).toBeLessThanOrEqual(3 * side.about.scale);
    expect(turns).toBe(3);
    expect(Math.max(...plain)).toBe(Math.min(...plain));
    // A point on the same line of sight gives the same picture, byte for byte: the view is along
    // an axis, where the camera of a detail does not read the depth of the point at all.
    const behind = await picture(wallFromBehind);
    expect(Buffer.compare(Buffer.from(side.rgb), Buffer.from(behind.rgb))).toBe(0);

    // ---- 4. what a detail answers when it shows nothing, and what is refused
    const nothing = await picture(offTheModel);
    expect(nothing.about.bodies).toEqual([]);
    expect(count(nothing, BACKGROUND)).toBe(nothing.width * nothing.height);
    // only background again, but the answer tells the two apart: the box of the bowl is in the
    // frame (it is cut, and shows nothing there), and the lid that stood there is cut away
    const gone = await picture(cutAwayThere);
    expect(count(gone, BACKGROUND)).toBe(gone.width * gone.height);
    expect(gone.about.bodies.map((entry) => entry.body)).toEqual(['bowl']);
    expect(gone.about.section).toEqual({ cut: ['bowl'], cutAway: ['lid'] });
    expect((await picture(closest)).about.detail, 'a pixel of 0.000125 mm is not under the precision of a model of 44 mm').toEqual({ at: [-40, 0, 35], span: SMALLEST_SPAN });
    // an error of the arguments is said before the host is asked for a camera: without an app
    // `view: current` alone is `notAvailable`, with a detail it is `invalidArguments`
    for (const [call, start] of [[ofTheUser, 'invalidArguments: view_image: detail: '], [tooClose, 'invalidArguments: view_image: detail.span: '], [{ view: 'current' }, 'notAvailable: view_image: ']] as const) {
      const refused = await callHostOperation(host, 'view_image', call);
      expect(refused.ok).toBe(false);
      expect(refused.ok ? '' : refused.error).toMatch(new RegExp(`^${start.replace(/\./g, '\\.')}`));
    }

    // ---- 5. the bowl is hollow (part 2 of D85: the lowest shade 0.75, question 60 answered (a))
    // The bowl alone, from `iso`. Five points on the inner wall of its pocket (radius 37, z = 30),
    // on the side away from the camera, and five on its outer wall under the thread (radius 40,
    // z = 14), on the side of the camera, 25° apart: where they land is asked of the camera of the
    // picture, which the test builds as the server does. A point of the pocket and the point of the
    // wall at the same angle have the same normal, so the same shade; they land on opposite sides
    // of the picture. So where the pocket is darkest the wall under it (17 columns from it at 800
    // pixels) is lightest: the shading of the pocket runs against that of the wall, which is what
    // reads as a hollow.
    // - Every one of the ten pixels is a shade of the colour of the bowl (not the background, not
    //   a line, not a blend): otherwise the test fails rather than measure something else.
    // - A point of the pocket and the point of the wall at the same angle share a normal: their two
    //   shades agree within 0.01 (measured: 0.008 at most, over eight sizes and five chord
    //   tolerances). That holds all ten pixels on the two round walls: a point that lands on
    //   another face is still a shade of the bowl, and fails here (0.2 apart with the points 40°
    //   from each other, where the outermost leave the wall).
    // - The pocket on its dark side is more than 12 % darker than the wall under it. On this bowl
    //   D82 gives 6.0 %; under D82 two faces of a body differ by 12 % at most (1 − 0.88; 12.1 with
    //   the rounding of a byte). Measured, by the factors, the same at 400 × 300, 800 × 600 and
    //   1600 × 1200: 6.0 % at 0.88, 10.8 % at 0.80 (under answer (b) the assertion would be
    //   dropped, not loosened), 13.8 % at 0.75, 20.5 % at 0.64; on the other side 6.0, 10.3, 13.0
    //   and 20.2 % the other way.
    // - The margin is 1.0 to 1.8 points: the mesh moves the pair by one step of a byte (13.8 % at
    //   a chord tolerance of 0.01, 13.0 % at 0.05; the true cylinder gives 13.5 %). It passes from
    //   a lowest shade of 0.77 down and fails at 0.78, and for points 22.5° to 35° from each other
    //   (12.6 % and 12.9 %; 11.5 % at 20°). The 25° of the points are in the middle of that window.
    // (The median of points spread evenly over the pocket is the median of the wall: 1 to 4 %
    // apart at any floor. The pair in one column is the measure.)
    const alone = await picture(bowlAlone);
    expect(alone.about.bodies.map((entry) => entry.body)).toEqual(['bowl']);
    const bowl = parse(alone.about.bodies[0].color);
    const camera = fittedCamera(VIEWS.iso.from as Vec3, VIEWS.iso.up as Vec3, [{ solid: engine.getState().evaluation.bodies.bowl.solid }], alone.width, alone.height);
    expect(alone.about.scale, 'the camera of the test is the camera of the picture').toBe(Number(camera.scale.toPrecision(6)));
    const pixelOf = (point: Vec3): [number, number] => {
      const across = (axis: Vec3): number => (point[0] - camera.center[0]) * axis[0] + (point[1] - camera.center[1]) * axis[1] + (point[2] - camera.center[2]) * axis[2];
      return [Math.floor(alone.width / 2 + across(camera.right) / camera.scale), Math.floor(alone.height / 2 - across(camera.up) / camera.scale)];
    };
    const towards = Math.atan2(camera.back[1], camera.back[0]); // the side of the camera, about the axis of the bowl
    const angles = [-50, -25, 0, 25, 50].map((degrees) => (degrees * Math.PI) / 180);
    const shades = (radius: number, z: number, turned: number): number[] =>
      angles.map((angle) => {
        const [x, y] = pixelOf([radius * Math.cos(towards + turned + angle), radius * Math.sin(towards + turned + angle), z]);
        const shade = shadeOf(colorAt(alone, x, y), bowl);
        if (shade === undefined) throw new Error(`the pixel (${x}, ${y}) is not a shade of the bowl`);
        return shade;
      });
    const [pocket, outer] = [shades(37, 30, Math.PI), shades(40, 14, 0)];
    // pocket[i] and outer[i] share a normal: the same shade, which only the two round walls give
    for (let i = 0; i < 5; i++) expect(Math.abs(pocket[i] - outer[i]), 'the ten points are on the inner and the outer wall').toBeLessThan(0.01);
    // pocket[i] and outer[4 − i] are on the same side of the picture, one above the other
    const darkSide = pocket.indexOf(Math.min(...pocket));
    expect(1 - pocket[darkSide] / outer[4 - darkSide], 'the pocket of the bowl reads as a hollow').toBeGreaterThan(1 - SHADE_FLOOR);
    expect(pocket[4 - darkSide], 'and on its other side the pocket is the lighter of the two').toBeGreaterThan(outer[darkSide]);
  });
});
