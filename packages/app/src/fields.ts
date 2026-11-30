// Numeric fields of forms: a number, or an expression over parameters. Pure functions, no DOM.
// Rule (D35, point 1): the app converts bare numbers only (it shows and accepts an angle in degrees);
// it shows and sends an expression unchanged, in engine units, and displays its resulting value next to it.
import { type Expr, type ExprKind, type NumberSpec, type ResultUnit, type Unit, analyzeExpression, checkNumber } from '@trymesh/engine';
import { angleProblem } from './issue-text';

const NUMBER = /^[+-]?(?:\d+[.,]?\d*|[.,]\d+)(?:[eE][+-]?\d+)?$/;
const DEGREES = 180 / Math.PI;

// A number for a form field: at most six decimal places, no trailing zeros.
export const plainNumber = (value: number): string => String(Math.round(value * 1e6) / 1e6 + 0);

// Field text → the value for a command. A bare number is a number (a decimal comma counts as a dot,
// an angle is in degrees and is converted to radians); anything else is an expression. An empty
// field means nothing. A number too large to be one (`1e500`) is never a number here: it stays the
// text, which `expressionProblem` marks and a form does not take; sent as it is, the engine refuses
// it too, as its value is not finite. Taken as Infinity it passed every check of a form that
// compares (`> 0`), and the field showed it empty.
export function parseField(text: string, unit: Unit): number | Expr | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return undefined;
  if (!NUMBER.test(trimmed)) return trimmed;
  const value = Number(trimmed.replace(',', '.'));
  if (!Number.isFinite(value)) return trimmed;
  return unit === 'rad' ? value / DEGREES : value;
}

// What the field shows: an expression unchanged, a number in units for a human. An expression that
// is just a number (set elsewhere as `"0.5"`) is shown as that number, converted like any other:
// shown as typed it would read as radians here but as degrees once the user retyped it. One that is
// not finite (`"1e500"`) is shown as written.
export function fieldText(value: number | Expr, unit: Unit): string {
  const number = typeof value === 'string' && NUMBER.test(value.trim()) ? Number(value.trim().replace(',', '.')) : undefined;
  const shown = number !== undefined && Number.isFinite(number) ? number : value;
  if (typeof shown === 'string') return shown;
  return Number.isFinite(shown) ? plainNumber(unit === 'rad' ? shown * DEGREES : shown) : '';
}

// A number written in the text that is too large to be a finite number (`1e500`), said; undefined
// when there is none. The app is stricter here than the engine: the engine refuses only a value
// that is not finite, so it takes `1/1e500` or `min(1e500, 5)`, but such a number is a slip of the
// hand, and the app refuses it wherever it is written. A digit after a letter, a digit or an
// underscore is a part of a name (`x1e500`), not a number. A text that is one number (with a
// decimal comma too) is said whole.
const WRITTEN_NUMBER = /(?<![\w.])(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g;
export function infiniteProblem(text: string): string | undefined {
  const trimmed = text.trim();
  const numbers = NUMBER.test(trimmed) ? [trimmed] : (text.match(WRITTEN_NUMBER) ?? []);
  const written = numbers.find((number) => !Number.isFinite(Number(number.replace(',', '.'))));
  return written === undefined ? undefined : `${written} is not a finite number`;
}

const UNIT_LABEL: Record<Unit, string> = { mm: ' mm', rad: '°', count: '', none: '', mm2: ' mm²', mm3: ' mm³', g: ' g', 'g/cm3': ' g/cm³', N: ' N', 'N·mm': ' N·mm', 'rad/s': ' rad/s', 'mm/s': ' mm/s', 'g·mm2': ' g·mm²' };

// A number as it is shown: six decimal places, or that many significant digits (a value that is
// small on purpose, which six decimal places would round to zero).
const shownNumber = (value: number, significant?: number): string => (significant === undefined ? plainNumber(value) : String(Number(value.toPrecision(significant)) + 0));

// A value with its unit for a human: "16.2 mm", "30°".
export const valueText = (value: number, unit: Unit, significant?: number): string => `${shownNumber(unit === 'rad' ? value * DEGREES : value, significant)}${UNIT_LABEL[unit]}`;

// The unit as it is written after a number.
export const unitLabel = (unit: Unit): string => UNIT_LABEL[unit].trim();
// A number of the result of a query with its unit, which may be one only a result has.
export const resultText = (value: number, unit: ResultUnit, significant?: number): string => (unit === 'g·mm2' ? `${shownNumber(value, significant)} g·mm²` : valueText(value, unit, significant));

// The note next to a field with an expression: its resulting value.
export const fieldNote = (value: number | Expr, computed: number | undefined, unit: Unit): string => (typeof value !== 'string' ? '' : computed === undefined ? '= ?' : `= ${valueText(computed, unit)}`);

// What is wrong with an expression while the user is typing it; undefined = fine. Given a list of
// names an unknown name is reported too (in a feature field it is an invalid command, for
// a parameter it is not).
export function expressionProblem(text: string, kind: ExprKind, names?: string[]): string | undefined {
  const infinite = infiniteProblem(text);
  if (infinite !== undefined) return infinite;
  const result = analyzeExpression(text, { kind, ...(names ? { names } : {}) });
  return result.ok ? undefined : result.error.message;
}

// What is wrong with the text of a numeric field, while it is typed and before it is taken;
// undefined = fine, and so is an empty field (what that means is the form's). An expression is
// checked as `expressionProblem` checks it; a number against the spec of the field, when the form
// has one (a count of a pattern is a whole number from 1); an angle out of its range is said in
// degrees.
export function fieldProblem(text: string, unit: Unit, names: string[], spec?: NumberSpec): string | undefined {
  const parsed = parseField(text, unit);
  if (typeof parsed === 'string') return expressionProblem(parsed, 'number', names);
  if (parsed === undefined || spec === undefined) return undefined;
  const checked = checkNumber(parsed, spec);
  return checked.ok ? undefined : (angleProblem(parsed, spec) ?? `${spec.title}: ${checked.message}`);
}
