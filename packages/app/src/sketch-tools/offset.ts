// The tool Offset (D81): a click on a curve of a closed outline (lines, round corners, or a circle)
// draws a copy of the outline held at the distance of the options, outside or inside it. The batch is sent as the engine's sketch tool
// made it: the switch of construction curves does not apply, the copy follows its source.
import { type Expr, sketchTool } from '@trymesh/engine';
import { h, markProblem } from '../dom';
import { expressionProblem, fieldText, parseField } from '../fields';
import { type SketchPlaceTool, anchor } from './spec';

// What the tool remembers between outlines: the distance, a number or an expression, and the side.
export interface OffsetOptions {
  distance: number | Expr;
  side: 'outside' | 'inside';
}

export const offset: SketchPlaceTool<OffsetOptions> = {
  label: 'Offset',
  hint: 'Click a curve of a closed outline; the distance and the side are set in the panel.',
  picks: 'curve',
  // own lines, arcs and circles: a spline has no offset that is a curve of the sketch
  eligible: (curve, context) => curve in context.feature.curves && context.feature.curves[curve].type !== 'spline',
  atClick: true,
  click: (host, _m, places, context, options) => {
    const place = anchor(places[places.length - 1]);
    if (place.snap?.kind !== 'curve') return host.say('Click a curve of a closed outline.', true);
    const made = sketchTool('offset', context.tool, { curve: place.snap.id, distance: options.distance, side: options.side }, host.newId);
    if (!made.ok) return host.say(`Offset: ${made.message}`, true);
    const { curves, patched, unheld } = made.ids;
    const notes = [
      `${curves.length === 1 ? '1 curve' : `${curves.length} curves`} at the distance ${options.side === 'outside' ? 'outside' : 'inside'}`,
      patched.length === 0 ? 'no feature needed the region of the copy' : `the region of the copy was added to ${patched.map((id) => host.nameOf(id)).join(', ')}`,
      ...(unheld.length > 0 ? [`tangent as drawn only, add a tangent constraint to the outline at ${unheld.join(', ')}`] : []),
    ];
    host.run({ type: 'batch', commands: made.commands }, `Outline copied: ${notes.join('; ')}.`);
  },
  options: {
    initial: { distance: 2, side: 'outside' },
    panel: (host, value, store) => {
      const names = host.doc.parameters.map((p) => p.name);
      const distance = h('input', {
        className: 'value',
        value: fieldText(value.distance, 'mm'),
        title: 'mm, or an expression',
        oninput: () => {
          const parsed = parseField(distance.value, 'mm');
          markProblem(distance, typeof parsed === 'string' ? expressionProblem(parsed, 'number', names) : typeof parsed === 'number' && !(parsed > 0) ? 'The distance has to be positive.' : undefined);
        },
        onchange: () => {
          // an empty field, a distance that is not positive or an expression in error leaves it as it was
          const parsed = parseField(distance.value, 'mm');
          const fine = typeof parsed === 'number' ? parsed > 0 : parsed !== undefined && expressionProblem(parsed, 'number', names) === undefined;
          if (fine) store({ ...value, distance: parsed as number | Expr });
          host.renderPanel();
        },
      });
      const side = (which: OffsetOptions['side'], label: string): HTMLElement =>
        h(
          'label',
          { className: 'check' },
          h('input', {
            type: 'radio',
            name: 'offset-side',
            checked: value.side === which,
            onchange: () => {
              store({ ...value, side: which });
              host.renderPanel();
            },
          }),
          label,
        );
      return [
        h('h2', {}, 'Offset'),
        h('label', {}, 'Distance', distance),
        side('outside', 'Outside the outline'),
        side('inside', 'Inside the outline'),
        h('p', { className: 'hint' }, 'Click a curve of a closed outline of lines, round corners or a circle. The whole outline is copied at the distance and held by constraints, every line by a dimension of its own: a parameter as the distance changes them all at once. A change too large for one step ends in a conflict of the sketch: undo it and take it in parts. One does not: a distance raised in one step by more than about three times the radius of the round corners can turn them over in the outline itself, with no message; raise it in smaller steps. The features that use the region the copy lies in get the region of the copy, so their bodies stay as they were. A wall that needs no second loop in the sketch is simpler as the offset of the profile of its extrusion.'),
      ];
    },
  },
};
