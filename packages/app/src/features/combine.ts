// The combine in the app (D56): its form (the operation, the target, the tools, whether they stay,
// the clearance of a difference), its summary and the faces of its pockets. A tool may be every copy
// of a pattern of a body, `{ copiesOf }` (D83).
import { type BodyEntry, type Command, type CombineFeature, type Id, type Input, bodyOwner, copiesBody } from '@trymesh/engine';
import { h } from '../dom';
import type { PanelHost } from '../host';
import { shownValue } from '../labels';
import { type DraftMode, type FeatureForm, type FeatureUi, draftButtons, draftChanged, draftField, editDraft, startDraft } from './draft';

type CombineDraft = Input<CombineFeature>;
type Extra = Record<string, never>; // the form remembers nothing beyond the draft
type CombineMode = DraftMode<CombineFeature, Extra>;

export const OPERATIONS: Record<CombineFeature['operation'], string> = { union: 'Union (join the tools to the target)', difference: 'Difference (subtract the tools)', intersection: 'Intersection (keep what the target shares with the tools)' };
const SHORT: Record<CombineFeature['operation'], string> = { union: 'Union', difference: 'Difference', intersection: 'Intersection' };

// The bodies of the model before the feature.
const bodiesBefore = (host: PanelHost, index: number): Id[] => Object.keys(host.stateBefore(index).evaluation.bodies);
// The patterns of a body before the feature, whose copies an entry `{ copiesOf }` stands for (D83).
const patternsBefore = (host: PanelHost, index: number): Id[] => host.doc.features.slice(0, index).filter(copiesBody).map((f) => f.id);
// The pattern whose copies the entries name as a whole, when the body is one of them.
const setOf = (tools: readonly BodyEntry[], body: Id): Id | undefined => tools.find((tool): tool is { copiesOf: Id } => typeof tool !== 'string' && tool.copiesOf === bodyOwner(body).feature)?.copiesOf;
const isSet = (tool: BodyEntry, pattern: Id): boolean => typeof tool !== 'string' && tool.copiesOf === pattern;
// The label of an entry: the body's name, or every copy of a pattern.
export const entryName = (host: PanelHost, tool: BodyEntry): string => (typeof tool === 'string' ? host.bodyName(tool) : `all copies of ${host.nameOf(tool.copiesOf)}`);

function combineCommand(draft: CombineDraft, editing: boolean, index: number): Command {
  if (!editing) return { type: 'addFeature', feature: draft, index };
  const { operation, target, tools, keepTools, clearance } = draft;
  return { type: 'updateFeature', id: draft.id, patch: { operation, target, tools, keepTools, clearance: clearance ?? null } };
}

// The draft with another target, tools or operation: the target is never a tool nor among the
// copies of a pattern the tools name as a whole, and only a difference keeps a clearance.
function changed(m: CombineMode, change: Partial<CombineDraft>): CombineDraft {
  const next = { ...m.draft, ...change };
  const tools = next.tools.filter((tool) => tool !== next.target && !(next.target !== '' && isSet(tool, bodyOwner(next.target).feature)));
  const { clearance, ...rest } = next;
  return next.operation === 'difference' && clearance !== undefined ? { ...rest, tools, clearance } : { ...rest, tools };
}

function combinePanel(m: CombineMode, host: PanelHost): HTMLElement[] {
  const bodies = bodiesBefore(host, m.index);
  const set = (change: Partial<CombineDraft>, rebuild = true) => {
    m.draft = changed(m, change);
    draftChanged(host, rebuild);
  };
  const option = (value: string, label: string, selected: boolean) => h('option', { value, textContent: label, selected });
  const { operation, target, tools, keepTools } = m.draft;
  const missing = [target, ...tools.filter((tool): tool is Id => typeof tool === 'string')].filter((id) => id !== '' && !bodies.includes(id));
  const listed = [...bodies, ...missing];
  const patterns = patternsBefore(host, m.index);
  const sets = tools.flatMap((tool) => (typeof tool === 'string' ? [] : [tool.copiesOf]));
  const now = (pattern: Id): number => host.stateBefore(m.index).evaluation.features[pattern]?.bodies.length ?? 0;
  // ticked, every copy of the pattern is one entry at the end and the copies leave the list
  const toggleSet = (pattern: Id) => set({ tools: sets.includes(pattern) ? tools.filter((tool) => !isSet(tool, pattern)) : [...tools.filter((tool) => typeof tool !== 'string' || bodyOwner(tool).feature !== pattern), { copiesOf: pattern }] });
  return [
    h('h2', {}, m.editing ? `Edit: ${m.draft.name}` : 'New combine'),
    h('label', {}, 'Operation', h('select', { onchange: (event: Event) => set({ operation: (event.target as HTMLSelectElement).value as CombineFeature['operation'] }) }, ...(Object.keys(OPERATIONS) as CombineFeature['operation'][]).map((op) => option(op, OPERATIONS[op], op === operation)))),
    h(
      'label',
      {},
      'Target',
      h(
        'select',
        { onchange: (event: Event) => set({ target: (event.target as HTMLSelectElement).value }) },
        target === '' ? option('', '(choose a body)', true) : null,
        ...listed.map((body) => option(body, bodies.includes(body) ? host.bodyName(body) : `${body} (missing)`, body === target)),
      ),
    ),
    h(
      'fieldset',
      {},
      h('legend', {}, 'Tools'),
      ...[...patterns, ...sets.filter((pattern) => !patterns.includes(pattern))]
        .filter((pattern) => target === '' || bodyOwner(target).feature !== pattern)
        .map((pattern) =>
          h('label', { className: 'check' }, h('input', { type: 'checkbox', checked: sets.includes(pattern), onchange: () => toggleSet(pattern) }), patterns.includes(pattern) ? `All copies of ${host.nameOf(pattern)} (${now(pattern)} now)` : `All copies of ${host.nameOf(pattern)} (missing)`),
        ),
      ...listed
        .filter((body) => body !== target && setOf(tools, body) === undefined)
        .map((body) =>
          h('label', { className: 'check' }, h('input', { type: 'checkbox', checked: tools.includes(body), onchange: () => set({ tools: tools.includes(body) ? tools.filter((tool) => tool !== body) : [...tools, body] }) }), bodies.includes(body) ? host.bodyName(body) : `${body} (missing)`),
        ),
      listed.length < 2 && patterns.length === 0 ? h('p', { className: 'hint' }, 'A combine needs a second body, or a pattern of a body, before this place of the timeline.') : null,
    ),
    h('label', { className: 'check' }, h('input', { type: 'checkbox', checked: keepTools, onchange: () => set({ keepTools: !keepTools }) }), 'Keep the tools (unticked: the tool bodies leave the model)'),
    operation === 'difference'
      ? draftField(host, m, 'Clearance (mm or an expression; empty for none)', 'clearance', (value) => set(Number.isNaN(value) ? { clearance: undefined } : { clearance: value }, false))
      : null,
    operation === 'difference' ? h('p', { className: 'hint' }, 'With a clearance every face of a tool is moved outwards by it before the tool is subtracted; the faces of the pocket are named after the faces of the tool.') : null,
    h('p', { className: 'hint' }, 'A click on a body in the view adds it to the tools or takes it out; the first click of a new combine sets the target.'),
    ...draftButtons(host, m),
  ].filter((element): element is HTMLElement => element !== null);
}

const form: FeatureForm<CombineFeature, Extra> = {
  // A new combine: a difference that keeps its tools, the target the body selected in the view when
  // there is one; the tools are ticked in the form or clicked in the view.
  draft(host, at) {
    const bodies = bodiesBefore(host, at.index);
    // one body and a pattern of it is enough: every copy of the pattern is a tool, also while the
    // pattern makes none yet (a count of 1 switches its copies off, D83)
    if (bodies.length === 0 || (bodies.length === 1 && patternsBefore(host, at.index).length === 0)) return { problem: 'A combine needs two bodies, or a body and a pattern of a body. Create them first.' };
    const picked = host.selected && host.selected.kind !== 'plane' && bodies.includes(host.selected.body) ? host.selected.body : '';
    const id = host.newId('c');
    return {
      draft: { id, name: `Combine ${id.slice(1)}`, suppressed: false, type: 'combine', operation: 'difference', target: picked, tools: [], keepTools: true },
      extra: {},
      say: picked === '' ? 'Click the target body, then the tools.' : 'Click the tools in the view or tick them in the form.',
    };
  },
  command: combineCommand,
  incomplete: (draft) => draft.target === '' || draft.tools.length === 0,
  panel: combinePanel,
  // the view picks a face of a body: without an answer here the app handed the click over without a
  // pick, and a click on a body did nothing (found by D83)
  picks: () => ({ faces: true }),
  // a click on a body: the first one of a new combine sets the target, the others toggle a tool; a
  // copy of a pattern the tools name as a whole stays among them (D83)
  click(m, _event, pick, host) {
    if (!pick || pick.kind === 'plane' || !bodiesBefore(host, m.index).includes(pick.body)) return;
    const body = pick.body;
    if (m.draft.target === '') m.draft = changed(m, { target: body });
    else if (body !== m.draft.target) {
      const among = setOf(m.draft.tools, body);
      if (among !== undefined) return host.say(`${host.bodyName(body)} is among all copies of ${host.nameOf(among)}.`);
      m.draft = changed(m, { tools: m.draft.tools.includes(body) ? m.draft.tools.filter((tool) => tool !== body) : [...m.draft.tools, body] });
    }
    draftChanged(host);
  },
};

export const combine: FeatureUi<CombineFeature, Extra> = {
  button: { label: 'Combine', title: 'Join, subtract or intersect finished bodies; subtract with a clearance' },
  create: { run: (host, at) => startDraft(host, form, at) },
  edit: (host, feature) => editDraft(host, form, feature, {}),
  summary(host, f) {
    const clearance = f.operation === 'difference' && (f.clearance !== undefined || f.expressions?.clearance) ? `, clearance ${shownValue(f, 'clearance', f.clearance ?? 0)} mm` : '';
    return [h('p', { className: 'hint' }, `${SHORT[f.operation]} of ${host.bodyName(f.target)} with ${f.tools.map((tool) => entryName(host, tool)).join(', ')} (${f.keepTools ? 'kept' : 'used up'})${clearance}.`)];
  },
  // the faces its tools left with a clearance carry its tag
  ownsFace: (feature, name) => (name.copy ?? []).some((tag) => tag.pattern === feature.id),
  // a combine has no body of its own
  hideable: () => false,
  form,
};
