// The settings of the document (D93) at the end of the panel of the model: a field per row of the
// catalog SETTINGS (the chord tolerance). A change sends setSettings, one undo step; the model is
// recomputed. The field is a number only (a setting takes no expression), checked against its row
// while it is typed; a value a file brought from outside the range is marked as it is shown.
import { type Command, SETTINGS, type SettingName, checkNumber, rangeText } from '@trymesh/engine';
import { h, markProblem } from '../dom';
import { parseField, unitLabel } from '../fields';
import type { PanelHost } from '../host';

// What a setting is for, beside its range and its default from the catalog.
const HINTS: Record<SettingName, string> = {
  chordTolerance: 'How far a round face may be from its true shape. A finer value is more exact and slower: about ten times per decimal place for fillets and revolves.',
};

// The value of the text of a setting, or what is wrong with it.
function parsed(text: string, name: SettingName): { value: number } | { problem: string } {
  const spec = SETTINGS[name];
  const value = parseField(text, spec.unit);
  if (typeof value !== 'number') return { problem: `${spec.title}: a number is expected` };
  const checked = checkNumber(value, spec);
  return checked.ok ? { value: checked.value } : { problem: `${spec.title}: ${checked.message}` };
}
const problemOf = (text: string, name: SettingName): string | undefined => {
  const read = parsed(text, name);
  return 'problem' in read ? read.problem : undefined;
};

export function settingsPanel(host: PanelHost): HTMLElement[] {
  const names = Object.keys(SETTINGS) as SettingName[];
  const field = (name: SettingName): HTMLElement => {
    const spec = SETTINGS[name];
    const now = host.doc.settings[name];
    const unit = unitLabel(spec.unit);
    const input = h('input', {
      value: String(now),
      oninput: () => markProblem(input, input.value.trim() === '' ? undefined : problemOf(input.value, name)),
      onchange: () => {
        // an empty field, a refusal and the value the document has put the field back
        if (input.value.trim() === '') return host.refresh();
        const read = parsed(input.value, name);
        if ('problem' in read) return host.say(read.problem, true), host.refresh();
        if (read.value === now || !host.run({ type: 'setSettings', [name]: read.value } as Command, `${spec.title} ${read.value} ${unit}; the model was recomputed.`)) host.refresh();
      },
    });
    markProblem(input, problemOf(input.value, name));
    return h('label', {}, `${spec.title} (${unit})`, input);
  };
  // the hint of a row: what it is for, its range and its default
  const hint = (name: SettingName): string => `${HINTS[name]} ${SETTINGS[name].title}: ${rangeText(SETTINGS[name])} ${unitLabel(SETTINGS[name].unit)}, ${SETTINGS[name].default} unless changed.`;
  return [h('h2', {}, 'Document settings'), ...names.map(field), ...names.map((name) => h('p', { className: 'hint' }, hint(name)))];
}
