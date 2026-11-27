# M4: suppressing a feature by an expression

Design of 2026-11-27 for the medium finding M4 of the Gridfinity session (backlog row "Suppressing a feature by an expression, configurations"); revised the same day after the independent reviews `docs/gridfinity/reviews/fable-A.md` and `docs/gridfinity/reviews/opus-A.md`. Decision number: `D7x` (D75 and D76 are taken). State: designed, not implemented. Lines are cited against `HEAD` `d9fa76d` of the branch `gridfinity/medium`.

**Straightforward: yes**, for the suppression. Two things the row names are settled here:

- **No upgrade step is needed**, contrary to the row ("Touches the schema (a step of `UPGRADES`)"): the condition lives in `feature.expressions`, and a build without it refuses such a document by itself (measured, section 2).
- **Configurations** (named sets of parameter values) are **not in this point**. With a condition per feature the parameters are the configuration; a named set of values is a small item of its own and stays in the backlog.

## For the owner to confirm

- **Question:** is it right that what refers to a feature suppressed by its condition ends in `brokenReference`, as for a feature suppressed by hand, so that a switch is the same condition on every feature of its group (seven features for the lip of the bin)? The backlog row leaves "what depends on a feature suppressed by a value" open.
- **If the answer is no:** suppression spreads to dependents (a feature that refers to a suppressed one is suppressed too). That replaces the subsection "Dependents", its sentences for the AI and its scenario by a rule in `Evaluator.step` over the references of the registry, with its own cases to decide (the members of a group that depend on nothing suppressed, a combine or a cut with one optional body, a reference to a feature suppressed by hand); the field, the command, the reader and the write-back of this design stay.
- **The strongest argument for the other answer** (second review): with this rule a model is consistent only in the variants someone has evaluated, since a forgotten member of a group shows only where the switch is off; with spreading every variant is consistent by construction, and the lip needs one condition instead of seven.
- **What softens the rule**, both in the `MODELLING` text for the AI (section 3, "MCP"): after building, **every switch is stepped through its values** and get_model read, so a forgotten member is found; and **a compound condition is one derived parameter** (`tabOn = if(gz >= 3 && tabs != 0, 1, 0)`, the features get `suppressed: "tabOn == 0"`), so the logic of a switch is written once and edited in one place.

## 1. Goal and product view

OpenSCAD projects are driven by switches (Gridfinity: `include_lip`, `scoop`, `style_tab`, magnet holes or not, tabs left out below a height of 3 units); converted to trymesh, a model is one variant of the original. With `suppressed` taking a condition over the parameters, one model gives every variant by a change of a parameter, and a variant that does not fit (a tab taller than its compartment) switches itself off.

## 2. What the code says today

- **The field.** `FeatureBase.suppressed: boolean` (`packages/engine/src/types.ts:240-250`), read by `base()` for eleven feature types (`packages/engine/src/validation.ts:55-57`) and by the sketch itself (`packages/engine/src/features/sketch.ts:135`), each with `boolean(...)`.
- **The command.** `setSuppressed { id, suppressed: boolean }` (`types.ts:1992`; `packages/engine/src/document.ts:567-570`, which writes the field with `boolean(...)` and no reader of fields). `updateFeature` does not reach the field (it is no entry of `patch.fields`), `setField` only numeric fields (`document.ts:613-625`).
- **Expressions of fields.** `feature.expressions` is keyed by the address of a numeric field; the field holds the last valid number. All of them go through one reader, `Fields.number` (`validation.ts:82-129`): `add` evaluates, `load` and `update` check the syntax and keep the number; `Fields.expressions()` refuses an address the validator did not read (`:124-128`). `Input<T>` lets a number be a string (`types.ts:1972`) and is applied to features, to entries of a sketch, to constraints and to joints; `featureInput` writes the expressions back into the fields (`document.ts:184-187`).
- **Recompute.** `Evaluator.resolve` evaluates every expression as a number against the spec of its field and skips an address without one (`packages/engine/src/evaluate.ts:86-117`, the skip at `:99`); its `values` are `Record<FieldPath, number>` and are published as `FeatureResult.values` (`:174`); the key of a resolution is `JSON.stringify([values, errors])` (`:105`). The resolved feature differs from the stored one when a value changed and is then written back (`:144-147`, `settle` in `packages/engine/src/engine.ts:92-107`). `Evaluator.step` returns `status: 'suppressed'` first (`:178`), then turns field errors into `invalidExpression`, except for a sketch (`keepsLastValidValues`, `:183`).
- **Conditions exist already.** The kind `check` of the expression language (comparisons, `&&`, `||`, `!`) is what a check of the document and the first argument of `if(condition, a, b)` are; `evaluateCheck` (`packages/engine/src/expression.ts:470`) answers `ok`, `failed` or `error`; a number in the place of a condition is refused with the hint "for a number n as a switch write n != 0" (`:251`).
- **`renameParameter`** rewrites every entry of `feature.expressions` (`document.ts:644-652`), whatever its address: the names, not the logic.
- **`addFeature`** fills a `suppressed` that is left out with `false` before the validator runs (`newFeature`, `document.ts:108`), and a number with an entry of `expressions` is evaluated from the entry in the mode `add` (`validation.ts:101-102`).
- **The recompute of a stored document** for an insertion writes nothing back (`evaluate.ts:189-202`).
- **A trap.** `withConstraints` (`document.ts:409-425`), which every sketch command that touches constraints goes through (`removeExternal` too, `:866`), rebuilds the expressions of the sketch and keeps only the addresses under `constraints/` and `external/` (`:417-423`). An entry `suppressed` would be dropped by the next `addConstraint`. No other place rebuilds a feature's expressions by known prefixes (the review looked too: `withEntryExpressions` and `updateExternal` keep the rest, the cut tools go through commands).
- **An insertion** (`packages/engine/src/features/insert.ts:108-111`) brings the bodies its `bodies` lists, or every body of the stored document when the field is absent; a listed body the stored document does not have with the values of the insertion makes the whole insertion `brokenReference`.
- **The app**: a button *Suppress* / *Unsuppress* in the model panel that sends `!f.suppressed` (`packages/app/src/panels/model.ts:38`), a hollow dot on the timeline (`packages/app/src/app.ts:531`), field errors printed as "Field <path>: <message>" (`app.ts:625`).
- **MCP** (`packages/mcp/src/api.ts`): `CONVENTIONS` says of `addFeature` "`suppressed` (false) may be left out" (`:49`) and holds the sentence on parameters and expressions (`:60`); the lead of the section `numeric-fields` says the address of a field is the key in `expressions` and the argument of `setField` (`:616`). `get_model` prints `expressions` of a feature as they are (`packages/mcp/src/tools.ts:309`).

**Measured on the saved bin** (a temporary test with the real adapters, deleted):

- A document with `expressions: { suppressed: "gz < 3" }` on the extrusion `tab` is refused on load by today's build: `features[12].expressions: "suppressed" is not a numeric field of this feature`. So a build without M4 does not drop the condition without a word, and by the rule of `packages/engine/src/schema.ts:4-10` no step is needed. The check is in `validated`, shared by every type, the sketch included.
- `setSuppressed` with a string is refused ("true or false is expected"); `setField` with the path `suppressed` too ("is not a numeric field").
- Dependents of a suppressed feature: `lipRing` suppressed leaves `lipRingHole` and `lipJoin` in `brokenReference ["lipRing"]`; `magnetHoles` leaves the pattern `holesGrid` in `brokenReference ["magnetHoles"]`; the sketch `sSide` leaves `scoop` and `tab` in `brokenReference ["sSide"]`. The features that only cut the bin (`lip1` … `lip4`) depend on nothing that is suppressed and stay.

## 3. The design

### The document

`suppressed` stays a boolean: **the last valid value of its condition**, as a numeric field holds the last valid number. The condition is the entry `suppressed` of `feature.expressions`, an expression of the kind `check`:

```json
{ "id": "tab", "type": "extrude", "suppressed": false, "expressions": { "suppressed": "gz < 3 || tabs == 0" }, … }
```

A feature without the entry is suppressed or not by hand, as today. No new field, no schema step.

### The input form and the command

- **`Input<T>` gets a branch for a feature**, before its branch for an object: `T extends FeatureBase ? { [K in keyof T]: K extends 'suppressed' ? boolean | Expr : Input<T[K]> }`. Only a feature has `id`, `name` and `suppressed`, so the key is mapped at the level of a feature and nowhere inside it (an entry of a sketch, a constraint and a joint go through `Input` too and are not touched). `NewFeature` and every `Input<…Feature>` of the app follow by their type (a place that reads the `suppressed` of a draft as a boolean is found by the compiler). `featureInput` already puts the entry of `expressions` into the field, so `addFeature(featureInput(f))` gives `f` back.
- `setSuppressed { id, suppressed: boolean | Expr }`:
  - a string sets the condition: it is evaluated at once against the parameters of the document as the batch left it, the field gets its value, and one that cannot be evaluated is an invalid command with `error.expression { path: 'suppressed', error }`;
  - **the command reads its value through `Fields.flag`** (below), a reader in the mode `add` over this one address, and not through an evaluation of its own: the refusals (a number, the kind, the hint `n != 0`, an unknown name) are then one code path with `addFeature`;
  - a string equal to the condition the feature has changes nothing and is not evaluated (the rule of a repeated expression in `updateFeature`);
  - **a boolean sets the field and removes a condition**, as a number sent to a numeric field removes its expression. A feature with a condition is switched by its parameter, not by a boolean; the conventions for the AI say so in the same sentence that introduces the condition, and the app does not send a boolean while a condition is set (below).
- `addFeature` takes the condition in the field or in `expressions` (both is an invalid command, as for a number). With the field left out and the condition in `expressions`, the feature arrives at the validator as `suppressed: false` with the entry (`newFeature` fills the field), and the entry is evaluated: the feature is added suppressed when the condition holds.
- `updateFeature` and `setField` do not set it. `setField` with the path `suppressed` is refused with "the suppression is set by the command setSuppressed".

### Validation (`validation.ts`, `document.ts`)

- A second reader on `Fields`, **`flag(value, path, what): boolean`**, with the modes of `number`:
  - `load`: a boolean; an entry of `expressions` for the path is checked for syntax and kind (`analyzeExpression` with `kind: 'check'`); a string in the field is refused ("true or false is expected; a condition belongs in expressions");
  - `add`: a string in the field, or the entry beside a boolean (also the `false` that `addFeature` filled in), is evaluated (`evaluateCheck`) and the field gets the value; an error is an invalid command;
  - `update`: the entry is checked for syntax and the boolean kept.
  - A number in the place of the condition is refused with the hint of `if`: "a comparison is expected; for a parameter n as a switch write n != 0".
- The flag is **not** added to `Fields.found` (numeric `FieldInfo`), so `fieldsOf`, `setField`, the specs of `resolve` and the section "Numeric fields" of `describe_api` do not change. `Fields.expressions()` returns the numeric entries and the condition together, sorted, and counts the path as read.
- `base(o, what, fields)` reads `suppressed` through `fields.flag(o.suppressed, 'suppressed', …)`; the eleven modules pass the reader they already have, and the sketch calls the same line. A constant `SUPPRESSED = 'suppressed'` names the address.
- **`withConstraints` keeps the address `suppressed`** next to `constraints/…` and `external/…` (the trap of section 2).

### Recompute (`evaluate.ts`)

- `resolve`: for the address `suppressed`, before the lookup of a numeric spec: `evaluateCheck(expr, environment)`. `ok` is `true`, `failed` is `false`, `error` goes to `errors.suppressed`.
  - The value is carried in **a member of its own**, `Resolution.suppressed?: boolean`, **not in `values`**, which stays `Record<FieldPath, number>` and is what `FeatureResult.values` publishes.
  - The key of the resolution becomes `JSON.stringify([values, errors, suppressed])`, so the memo is keyed by the value of the condition: a change of a parameter that leaves it alone recomputes nothing.
  - The resolved feature has the value in `suppressed` when it differs from the stored one, so it is written back like a number, in the undo step of the change of the parameter. Where nothing is written back (a preview, a query with `after`), the stored boolean is stale and the status is right, because the step reads the resolved feature.
- `step`, in this order:
  1. **a condition that cannot be evaluated is the error `invalidExpression`** of the feature with `suppressed` first in `refs` and in `fieldErrors`, **for every type, the sketch too**: `keepsLastValidValues` is about numbers a shape can be drawn with, and whether the feature exists at all is not something to guess from a last value;
  2. `feature.suppressed` (now the resolved value): `status: 'suppressed'`, as today;
  3. the rest as today.
- The message of `invalidExpression` (`packages/engine/src/recompute/services.ts:34`) loses the word "numeric".

### Dependents (for the owner to confirm, above)

Nothing changes: a feature suppressed by its condition is an empty operation, and what refers to it ends in `brokenReference` (a projection in `brokenProjection`), as `docs/architecture/recompute.md` says of every suppressed feature. **A switch is a condition on every feature of its group**, sent in one batch:

| Switch of the bin | Features that get `suppressed: "<condition>"` |
|---|---|
| `lip == 0` | `lipRing`, `lipRingHole`, `lipJoin`, `lip1` … `lip4` |
| `magnets == 0` | `magnetHoles`, `holeCone`, `holesGrid` |
| `scoopW == 0` | `scoop` |
| `tabOn == 0`, with the parameter `tabOn = if(gz >= 3 && tabs != 0, 1, 0)` | `tab`, and whatever else belongs to the tab |

The table illustrates the rule; which features belong to a switch is the model's choice (the parameters `lip`, `magnets` and `tabs` are not in the saved bin). Sizes that go with a switch use `if`: `lipTop = binH + if(lip != 0, 3.55, 0)`.

**What the rule costs.**

- Every member of a group carries the condition; a member that is forgotten shows as `brokenReference`, which is how it is found, **but only in the variant where the switch is off**: a model built and checked with every switch on never shows it. So every switch is stepped through its values once the model is built (a `query` with `after: setParameter` reads a variant without writing it), and the text for the AI says so.
- **A condition is repeated on every member**, and `renameParameter` rewrites its names, not its logic: a compound condition edited on one member and not on the others splits the group. So a switch with more than one term is **one derived parameter** (`tabOn = if(gz >= 3 && tabs != 0, 1, 0)`) and the members say `tabOn == 0`; the logic is then in the parameter table, once.
- **Nothing inside one feature is optional.** A tool that is there only in some variants cannot stay in a combine with the tools that are always there: it moves to a combine of its own with the condition. With a clearance that renames its pocket faces: they carry the tag of the combine that made them (`…/@pockets:2` becomes `…/@pocketOfInsert:1`), so a sketch that stands on such a face is re-pointed. A cut likewise names the targets that are always there, and a second cut with the condition takes the optional one.

### The app (light)

- Model panel, under the buttons: a text field **"Suppressed when"** with the condition (empty for none) and beside it its value now ("holds" / "does not hold" / the error). A change sends `setSuppressed` with the text; the engine's message of an invalid command is shown as for a parameter.
- **The button *Suppress* / *Unsuppress* is disabled while a condition is set**, with the title "Switched by its condition: change the parameter, or empty the condition to switch by hand". So no click removes a condition by accident.
- **Emptying the field removes the condition and keeps the state**: it sends `setSuppressed` with the boolean the feature has now, so the model does not change at that moment; the button is enabled again.
- The timeline: the hollow dot as today; the title of the row names the condition when there is one.
- `host.issues` already prints "Field suppressed: …" for the error of a condition. A sketch whose condition is in error is in error itself: it has no evaluated state, so it cannot be opened or drawn until the condition is fixed in the model panel, which shows whatever the state of the feature.
- No entry of `FEATURE_UI`: the field is of every type.

### MCP (`packages/mcp/src/api.ts`)

`describe_api` reads the comments: `FeatureBase.suppressed` and `expressions` (the one key that is no numeric field), `Input`, the command `setSuppressed` (its own one-line header and the three cases above). The texts, each with its place:

- **`CONVENTIONS`, the sentence on IDs and `addFeature` (`:49`).** "…and so may `suppressed` (false)" becomes "…and so may `suppressed` (false; it also takes a condition, see Parameters)".
- **`CONVENTIONS`, the sentence on parameters (`:60`).** Add at its end: "A feature is switched by a parameter with a condition in `suppressed`: `{ type: \"setSuppressed\", id, suppressed: \"lip == 0\" }`, or the field in addFeature. It is a comparison as in a check; the feature is suppressed while it holds, and get_model shows it under `expressions.suppressed`. A boolean sent to `suppressed` removes the condition: to switch such a feature on or off, change the parameter. What refers to a suppressed feature ends in brokenReference, so every feature of a switched group gets the same condition."
- **`MODELLING`, a new entry after the entry on combine and split (`:111-112`).** "Variants of one part (with a lip and without, magnets or not): make the switch a parameter (1 or 0) and send every feature of its group `suppressed: \"lip == 0\"` in one batch. A member that is left out shows as brokenReference only where the switch is off: when the model is built, step each switch through its values and read get_model (a query with `after: { type: \"setParameter\", … }` reads a variant without writing it). A condition of more than one term is one derived parameter, `tabOn = if(gz >= 3 && tabs != 0, 1, 0)`, and its features say `suppressed: \"tabOn == 0\"`, so the logic is written once. A size that goes with the switch uses `if(lip != 0, a, b)`. Nothing inside one feature is optional: a tool that is not always there goes into a combine of its own with the condition (its pocket faces with a clearance are then tagged by that combine), and a cut names the targets that are always there. A pattern that should have no copies takes a count of 1, not a condition. A condition reads parameters only."
- **The lead of the section `modelling`** (the list of what it covers, `:591`) gets "variants by a switch".
- **The lead of the section `numeric-fields`** (`:616`, neither of the two arrays) gets: "One key of `expressions` is no numeric field: `suppressed`, the condition of the suppression, which the command setSuppressed sets and setField does not take."

`get_model` shows the condition with the other expressions and `status: "suppressed"`; no new tool.

## 4. Edge cases

| Case | Behaviour |
|---|---|
| The condition holds / does not hold | `suppressed` / the feature runs; the boolean in the document follows after the recompute |
| A parameter changes and the condition flips | One undo step holds the parameter and the rewritten boolean; undo restores both |
| A parameter changes and the condition keeps its value | No recompute of the feature |
| `setSuppressed` in a batch after the `setParameter` its condition uses | Evaluated against the document inside the batch: valid |
| A preview, or a query with `after: setParameter`, that flips a condition | Nothing is written back, the stored boolean is stale, and the status of the answer is right |
| The condition cannot be evaluated (a parameter removed or in error) | The feature is `invalidExpression` with `fieldErrors.suppressed`, an empty operation; its dependents `brokenReference`. At the command that sets it: an invalid command |
| A number as the condition (`"lip"`) | Refused with the hint `n != 0`, by one reader for `setSuppressed` and `addFeature` |
| `addFeature` with the condition in `expressions` and `suppressed` left out | The field is filled with `false`, the entry is evaluated, and the feature is stored with the value of the condition |
| A compound condition on several features | Each holds its own copy of the text; kept in step by one derived parameter (above) |
| A member of a group without the condition, the switch on | Nothing shows; found by stepping the switch |
| A constant condition (`"1 < 2"`) | Allowed, like a constant in a numeric field |
| A boolean sent to a feature with a condition | The condition is removed; the feature is suppressed or not by hand. The app does not do it (the button is disabled); the conventions tell the AI |
| The condition emptied in the app | Removed; the feature keeps the state it has |
| `renameParameter` | Rewrites the condition (it is an entry of `expressions`) |
| `removeParameter` of a name a condition uses | Accepted, as for a numeric field; the feature is then in error |
| `updateFeature`, `setField` on other fields | The condition stays, checked for syntax only: a condition that stopped evaluating does not block the fix of another field |
| Sketch commands (`addConstraint`, `removeEntity`, `updateExternal`, the sketch tools) | The condition of the sketch stays (`withConstraints`); a regression test |
| A suppressed sketch | Its extrusions are `brokenReference`, its projections elsewhere `brokenProjection`: they get the condition too |
| A sketch whose condition is in error | The sketch is in error: not drawn with its last values, not to be opened; the condition is fixed in the model panel |
| A feature that makes a body | The body is not in the model; its entry of body properties and its place in a link stay without a body, as for any suppressed feature; the parts list and the mass count nothing |
| A target of a later cut is suppressed | The cut is `brokenReference`: it gets the condition, or names the bodies that are always there |
| A source of a pattern of features | The pattern is `brokenReference`: it gets the condition |
| A tool of a combine | The combine is `brokenReference` and applies none of its tools. An optional tool goes into a combine of its own with the condition; with a clearance its pocket faces are then tagged by that combine |
| A pattern whose copies a combine names by `copiesOf` (M1) | The combine is `brokenReference` with the pattern: it gets the condition. A count of 1 is the better switch for "no copies" |
| A profile that degenerates at a size of 0 (M3) | With M3 the other regions of the sketch stand; the feature over the degenerate region gets `suppressed: "size == 0"` to be quiet |
| A hole from a hardware catalog, a split, a mirror, a chamfer | Nothing special: the field is of the base |
| Inside an inserted document (D62) | Conditions there are evaluated with the values the insertion sets, so a host switches a variant of an inserted part by `parameters`; the insertion itself takes a condition like any feature. Nothing is written back into a stored document, so the boolean stored in a feature there is the value its own document last had and stays stale; the status is right, since the step reads the resolved feature |
| An insertion that lists `bodies`, one of them switched off there | The whole insertion is `brokenReference` naming the body ("the inserted document has no body … with these parameters"). An insertion of a part with variants leaves `bodies` out (it then brings what is there), or gets a condition of its own; with nothing left to bring it is `emptyResult` |
| `moveFeature`, `removeFeature`, `renameFeature` | Unaffected |
| Load | The stored boolean is the last value; the first recompute rewrites it when the parameters say otherwise |
| An older build | Refuses the document ("\"suppressed\" is not a numeric field of this feature") |
| The Onshape converter | Leaves suppressed features out today (`tools/onshape/studio.ts:99`); mapping a configuration of Onshape to conditions is a later row |

**Known limits, to record in the decision.** A condition reads parameters only, not measured geometry ("the tab is taller than the pocket" is said by the parameters both are built from). There is no optional tool or target inside one feature, with the cost named in section 3. No named configurations.

## 5. Tests the implementation owes

- `packages/engine/test/parameters.test.ts`: the reader in its three modes; `setSuppressed` with a boolean, a condition, the same condition again, a bad one (the error with `path: 'suppressed'`), a number; **`setSuppressed` in a batch after the `setParameter` its condition uses**; `addFeature` with the condition in the field, in `expressions` beside a boolean, **in `expressions` with `suppressed` left out** (a condition that holds: the feature is stored suppressed), and with both; the refusals of a number and of an unknown name with the same text from `setSuppressed` and from `addFeature`; `featureInput` round trip; a load with a condition, with a syntax error in it, with a string in the field; `renameParameter`; `removeParameter`; `updateFeature` and `setField` of another field with a condition that no longer evaluates; `setField` of `suppressed` refused; `fieldsOf` unchanged; the type `Input` (a feature takes a string in `suppressed`, an entry of a sketch and a joint do not get the key).
- `packages/engine/test/document.test.ts`: every sketch command that goes through `withConstraints` keeps the condition of the sketch.
- The recompute, in the file of `packages/engine/test` that already runs the `Evaluator` (the implementer picks it; otherwise in the scenario below): flips with a parameter, the write-back and undo in one step, the memo (a parameter that does not change the value), `FeatureResult.values` without the flag, the error for a plain feature and for a sketch, the order (an error of the condition wins over a stored `true`), and **a preview and a query with `after: setParameter` that flip a condition** (the stored boolean stale, the status right).
- `packages/scenarios/test/parameters.test.ts` (real adapters): a box with an optional boss, pocket and pattern of holes, three switches and a size by `if`; every switch is stepped through its values and every variant has no error; a member of a group without the condition shows `brokenReference` where the switch is off and nothing where it is on; a switch of two terms as one derived parameter; an optional tool in a combine of its own with a clearance and the names of its pocket faces.
- `packages/scenarios/test/insert.test.ts`: an inserted copy of the part with the switch set by the insertion, without `bodies` (it brings what is there) and with `bodies` that list the switched body (`brokenReference`); the stored document keeps its boolean while the status inside follows the insertion.
- `packages/engine/test/schema.test.ts`: no step was added (`SCHEMA_VERSION` unchanged), and a note of the refusal of an older build as a comment.
- `packages/app/test/app.test.ts`: the field in the model panel, the button disabled while a condition is set, the emptied field (every snapshot that shows the model panel of a feature changes by that line: the commit says so).
- `packages/mcp/test/tools.test.ts`: `execute` of `setSuppressed` with a condition and `get_model` after it; the text of `describe_api { command: 'setSuppressed' }` and the sentences of the conventions.

## 6. Docs to update

- `docs/architecture/document.md`: `FeatureBase` and "Parameters and expressions" (where an expression lives: the one flag with a condition; the reader `flag`; the branch of `Input`), `docs/architecture/recompute.md` (the order in `step`, the error of a condition, the member of the resolution, the write-back), `docs/architecture/api.md` (the command, `Input`, the note that no schema step was needed and why).
- `docs/architecture/ai.md` (the sentences of `CONVENTIONS` and the entry of `MODELLING`), `docs/architecture/insert.md` (an insertion of a part with variants and `bodies`; nothing is written back into a stored document, so a `suppressed` stored there is stale and the status is what counts).
- `docs/ui/model.md` (the field, the disabled button, the emptied field, the timeline), `docs/ui/sketch.md` (a sketch whose condition is in error cannot be opened or drawn; where it is fixed).
- `docs/decisions.md`: `D7x`, with the rule of the dependents as the owner confirmed it, its cost and the limits.
- `docs/backlog.md`: the row becomes "Configurations: named sets of parameter values"; a row "An optional tool or target of a feature".
- `docs/requirements.md`: the requirement "a feature switched by a parameter".

## 7. Risks and what to verify first

- **Probes run**: section 2 (the refusal on load by today's build; the dependents).
- **`withConstraints`** is the one place found that rebuilds `expressions` by a list of known prefixes; neither review found another.
- **`Fields.expressions()` in the mode `update`** drops what the validator did not read: the flag must count as read there, or the first `updateFeature` removes the condition without a word. The first test to write.
- **The typo guard of `addFeature`** (`addedFeature`, a proxy over the input): `suppressed` is read by `base`, so it stays known.
- **The snapshots of the app** change in every step that shows a feature in the model panel; the diff is one line a step, and the main cost of the point.
- **Review depth**: full (validation and the recompute of every feature type).

## 8. Rejected alternatives

- **A field of its own** (`suppressedWhen: Expr` beside `suppressed`): needs an upgrade step (an unknown field on a feature is dropped by an older build), its own handling in `renameParameter`, `featureInput` and the write-back, and leaves two fields to disagree ("suppressed by hand and a condition that does not hold").
- **The condition as a numeric field** (`suppressed` is 0 or 1, an expression with `if`): a boolean of the document would become a number in every document and every consumer; a check is the kind the language has for it.
- **Suppression that spreads to dependents** (a feature that refers to a suppressed one is suppressed too, as some CAD systems do): cheap to write over the references of the registry, but it hides a real mistake (a reference to something suppressed by hand would go quiet), it does not reach the members of a group that depend on nothing suppressed (the four cuts of the lip), and a combine or a cut with one optional body would vanish whole. The error on a forgotten member is the better signal for an AI stepping parameters. The owner confirms.
- **A condition that cannot be evaluated means "not suppressed", with a warning**: the model would silently switch variants when a parameter is renamed away.
- **A boolean keeps the condition, or is refused while one is set**: the first leaves no way to remove a condition by the command, the second makes the app's emptied field a second command; one rule for every field with an expression (a plain value removes it) is what the AI already knows, and the sentence of the conventions and the disabled button cover the slip.
- **The app asks before the button removes a condition**: a dialog for what the field beside it does plainly.
- **`setField` as the command**: its value is a number or a numeric expression and its paths are the catalog of numeric fields; one more meaning of the path would leak into `fieldsOf` and the description of the fields.
- **Named configurations in the same point**: a section of the document with its commands, its UI and its export, unrelated to the recompute change here.

## Review

The findings of `docs/gridfinity/reviews/fable-A.md` and of `docs/gridfinity/reviews/opus-A.md` on M4 are taken into the design; none is rejected. The second review's two mitigations of the rule for dependents (stepping every switch, one derived parameter) are in the `MODELLING` text and in the owner question. One finding of the first review is changed in its fix, and the second review agrees with the change:

- **Finding 5 (`Input<T>` by key name), accepted in substance, another fix.** The key is mapped only where `T` is a feature (a branch `T extends FeatureBase` in `Input`), which removes the fragility the review names. The fix it proposes, a second type at the level of a feature, would give `featureInput` another return type than `Input<F>` and rename the draft type of every form of the app.
