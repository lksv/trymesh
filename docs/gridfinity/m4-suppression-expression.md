# M4: suppressing a feature by an expression

Design of 2026-11-27 for the medium finding M4 of the Gridfinity session (backlog row "Suppressing a feature by an expression, configurations"); revised the same day after the independent reviews `docs/gridfinity/reviews/fable-A.md` and `docs/gridfinity/reviews/opus-A.md`. Amended on 2026-11-28 after the owner's answer, with the warning `unconditionalDependent` (section 3), and revised the same day after the independent review of that amendment. Decision number: D83. State: implemented 2026-11-28 (section "Implementation"). Lines are cited against `HEAD` `9df785c` of the branch `gridfinity/medium`.

**Straightforward: yes**, for the suppression and for the warning the owner added. Two things the row names are settled here:

- **No upgrade step is needed**, contrary to the row ("Touches the schema (a step of `UPGRADES`)"): the condition lives in `feature.expressions`, and a build without it refuses such a document by itself (measured, section 2).
- **Configurations** (named sets of parameter values) are **not in this point**. With a condition per feature the parameters are the configuration; a named set of values is a small item of its own and stays in the backlog.

## Confirmed by the owner (2026-11-28)

- **Question:** is it right that what refers to a feature suppressed by its condition ends in `brokenReference`, as for a feature suppressed by hand, so that a switch is the same condition on every feature of its group (seven features for the lip of the bin)? The backlog row left "what depends on a feature suppressed by a value" open.
- **Answer: yes.** `brokenReference`, as designed. Suppression does not spread to dependents.
- **The argument for the other answer** (second review): with this rule a model is consistent only in the variants someone has evaluated, since a forgotten member of a group shows only where the switch is off; with spreading every variant is consistent by construction, and the lip needs one condition instead of seven.
- **The addition that came with the answer:** the weakness the argument names is **narrowed, not closed**, by a warning (section 3, "The warning for a member without a condition"). **What it catches:** a member without a condition that refers to a switched feature; it is warned while that feature is on, where today nothing shows. **What it does not catch:** a member that refers to nothing switched (the four cuts `lip1` … `lip4` of the lip: forgotten, they cut the variant without the lip, with no error and no warning), a feature upstream of the group (the feature that makes the tool body of a conditional combine: its body stays in the model), and a dependence through geometry. For those, stepping every switch through its values and comparing the bodies of the variants stays the main defence, not the second line.

## 1. Goal and product view

OpenSCAD projects are driven by switches (Gridfinity: `include_lip`, `scoop`, `style_tab`, magnet holes or not, tabs left out below a height of 3 units); converted to trymesh, a model is one variant of the original. With `suppressed` taking a condition over the parameters, one model gives every variant by a change of a parameter, and a variant that does not fit (a tab taller than its compartment) switches itself off.

## 2. What the code says today

- **The field.** `FeatureBase.suppressed: boolean` (`packages/engine/src/types.ts:240-250`), read by `base()` for eleven feature types (`packages/engine/src/validation.ts:55-57`) and by the sketch itself (`packages/engine/src/features/sketch.ts:135`), each with `boolean(...)`.
- **The command.** `setSuppressed { id, suppressed: boolean }` (`types.ts:2032`; `packages/engine/src/document.ts:567-570`, which writes the field with `boolean(...)` and no reader of fields). `updateFeature` does not reach the field (it is no entry of `patch.fields`), `setField` only numeric fields (`document.ts:613-625`).
- **Expressions of fields.** `feature.expressions` is keyed by the address of a numeric field; the field holds the last valid number. All of them go through one reader, `Fields.number` (`validation.ts:82-129`): `add` evaluates, `load` and `update` check the syntax and keep the number; `Fields.expressions()` refuses an address the validator did not read (`:124-128`). `Input<T>` lets a number be a string (`types.ts:2012`) and is applied to features, to entries of a sketch, to constraints and to joints; `featureInput` writes the expressions back into the fields (`document.ts:184-187`).
- **Recompute.** `Evaluator.resolve` evaluates every expression as a number against the spec of its field and skips an address without one (`packages/engine/src/evaluate.ts:86-117`, the skip at `:99`); its `values` are `Record<FieldPath, number>` and are published as `FeatureResult.values` (`:174`); the key of a resolution is `JSON.stringify([values, errors])` (`:105`). The resolved feature differs from the stored one when a value changed and is then written back (`:144-147`, `settle` in `packages/engine/src/engine.ts:92-107`). `Evaluator.step` returns `status: 'suppressed'` first (`:178`), then turns field errors into `invalidExpression`, except for a sketch (`keepsLastValidValues`, `:183`).
- **Conditions exist already.** The kind `check` of the expression language (comparisons, `&&`, `||`, `!`) is what a check of the document and the first argument of `if(condition, a, b)` are; `evaluateCheck` (`packages/engine/src/expression.ts:470`) answers `ok`, `failed` or `error`; a number in the place of a condition is refused with the hint "for a number n as a switch write n != 0" (`:251`).
- **`renameParameter`** rewrites every entry of `feature.expressions` (`document.ts:644-652`), whatever its address: the names, not the logic.
- **`addFeature`** fills a `suppressed` that is left out with `false` before the validator runs (`newFeature`, `document.ts:108`), and a number with an entry of `expressions` is evaluated from the entry in the mode `add` (`validation.ts:101-102`).
- **The recompute of a stored document** for an insertion writes nothing back (`evaluate.ts:189-202`).
- **A trap.** `withConstraints` (`document.ts:409-425`), which every sketch command that touches constraints goes through (`removeExternal` too, `:866`), rebuilds the expressions of the sketch and keeps only the addresses under `constraints/` and `external/` (`:417-423`). An entry `suppressed` would be dropped by the next `addConstraint`. No other place rebuilds a feature's expressions by known prefixes (the review looked too: `withEntryExpressions` and `updateExternal` keep the rest, the cut tools go through commands).
- **An insertion** (`packages/engine/src/features/insert.ts:109-111`) brings the bodies its `bodies` lists, or every body of the stored document when the field is absent; a listed body the stored document does not have with the values of the insertion makes the whole insertion `brokenReference`.
- **The app**: a button *Suppress* / *Unsuppress* in the model panel that sends `!f.suppressed` (`packages/app/src/panels/model.ts:38`), a hollow dot on the timeline (`packages/app/src/app.ts:531`), field errors printed as "Field <path>: <message>" (`app.ts:625`).
- **MCP** (`packages/mcp/src/api.ts`): `CONVENTIONS` says of `addFeature` "`suppressed` (false) may be left out" (`:49`) and holds the sentence on parameters and expressions (`:60`); the lead of the section `numeric-fields` says the address of a field is the key in `expressions` and the argument of `setField` (`:622`). `get_model` prints `expressions` of a feature as they are (`packages/mcp/src/tools.ts:312`).
- **Warnings.** A warning is an `Issue` in `FeatureResult.warnings` with a code of `WarningCode` (`types.ts:1817-1857`, the newest `notJoined` of D78) and a text in `MESSAGE` (`packages/engine/src/recompute/services.ts:21-50`); the step of a module makes it and it is remembered with the step. A status `ok` with warnings becomes `warning` where the warnings are added (`packages/engine/src/features/extrude.ts:84`). What reads them needs nothing per code: `problems` of `execute` lists every feature that is neither `ok` nor `suppressed` with its warnings (`tools.ts:912`, `featureStatus` at `:169-182`), the app prints them in the model panel and marks the timeline, and names the features and bodies in `refs` for the codes of one list (`NAMED`, `packages/app/src/issue-text.ts:96`). An insertion carries up only the errors and the failed checks of its document (`insertedIssues`, `insert.ts:68-88`).
- **The references of a feature** are in the registry; `featureRefs` (`document.ts:191-203`) maps them to features: a body to the feature that owns it, and it leaves out entities of a sketch, stored meshes and documents and what belongs to them. The generic `Evaluator.step` builds the result of every feature in `done` (`evaluate.ts:174-176`) and sees the feature and the state before it, in which the result of every earlier feature is.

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
- The message of `invalidExpression` (`packages/engine/src/recompute/services.ts:35`) loses the word "numeric".

### Dependents (confirmed by the owner, above)

Nothing changes: a feature suppressed by its condition is an empty operation, and what refers to it ends in `brokenReference` (a projection in `brokenProjection`), as `docs/architecture/recompute.md` says of every suppressed feature. **A switch is a condition on every feature of its group**, sent in one batch:

| Switch of the bin | Features that get `suppressed: "<condition>"` |
|---|---|
| `lip == 0` | `lipRing`, `lipRingHole`, `lipJoin`, `lip1` … `lip4` |
| `magnets == 0` | `magnetHoles`, `holeCone`, `holesGrid` |
| `scoopW == 0` | `scoop` |
| `tabOn == 0`, with the parameter `tabOn = if(gz >= 3 && tabs != 0, 1, 0)` | `tab`, and whatever else belongs to the tab |

Of the seven members of the lip, the warning can find three when they are forgotten (`lipRingHole` and `lipJoin` refer to the body of `lipRing`; `lipRing` itself only as the upstream case below); the four cuts `lip1` … `lip4` refer to the sketch and the bin, which are always there. The table illustrates the rule; which features belong to a switch is the model's choice (the parameters `lip`, `magnets` and `tabs` are not in the saved bin). Sizes that go with a switch use `if`: `lipTop = binH + if(lip != 0, 3.55, 0)`.

**What the rule costs.**

- Every member of a group carries the condition. A forgotten member that **refers to a switched feature** ends in `brokenReference` where the switch is off, and, so that a model built and checked with every switch on shows it too, carries the warning of the next subsection while the switch is on. A forgotten member that **refers to nothing switched** raises no issue in any variant: it is simply there where it should not be (a cut that is still made, a tool body that stays). It is found only by stepping every switch through its values once the model is built and comparing the bodies of the variants (a `query` with `after: setParameter` reads a variant without writing it). The text for the AI says both.
- **A condition is repeated on every member**, and `renameParameter` rewrites its names, not its logic: a compound condition edited on one member and not on the others splits the group. So a switch with more than one term is **one derived parameter** (`tabOn = if(gz >= 3 && tabs != 0, 1, 0)`) and the members say `tabOn == 0`; the logic is then in the parameter table, once.
- **Nothing inside one feature is optional.** A tool that is there only in some variants cannot stay in a combine with the tools that are always there: it moves to a combine of its own with the condition. With a clearance that renames its pocket faces: they carry the tag of the combine that made them (`…/@pockets:2` becomes `…/@pocketOfInsert:1`), so a sketch that stands on such a face is re-pointed. A cut likewise names the targets that are always there, and a second cut with the condition takes the optional one.

### The warning for a member without a condition (`unconditionalDependent`)

The owner approved the idea on 2026-11-28. It is designed here from the code and revised after an independent review of it, which confirmed the mechanism from the code and corrected what the first version claimed for it. Nothing of it is run (the worktree was in use by an implementation); section 7 says what is verified by reading and what the implementer runs first.

**What it is for, and what not.** It reports **a feature that loses a reference when a switch is off**, while the switch is on. It does not report that a group is complete: a member that refers to nothing switched is outside it (see "What stays uncaught").

**The rule.** A feature X carries the warning when all of these hold:

- X has no entry `suppressed` in its `expressions`;
- X has a result in this recompute (its status is `ok` or `warning`): a feature suppressed by hand is off, and a feature in error has its error to show;
- a feature X refers to **has a condition**: an entry `suppressed` in its `expressions`, whatever the condition gives now, and also when it cannot be evaluated.

"Refers to" is what `featureRefs(X)` maps (`document.ts:191-203`), every reference of the registry that leads to a feature: the plane and the sketch of a feature, the feature that owns a body (a target, a tool, the source body of a pattern, the body of a face, of a split, of a blend; a copy `p/2` is owned by its pattern, a body `ins/ring` by its insertion), the feature that named a face or an edge and every pattern in its tags, the source features of a pattern, the gear of `meshWith`, the sketch or the body an entry of a sketch projects from, and the pattern of `{ copiesOf }` (D82). The review read every module against it: it leaves no reference to a feature out and takes none in that is not one.

**When it shows.** While every feature X follows is on, X has the warning. While one of them is off, X is in `brokenReference`, and an error carries no warnings (`evaluate.ts:176`): the error is the message there. Only a feature whose lost reference is itself a warning has it in both: a sketch whose entry projects from the switched feature (`brokenProjection`, the entry keeps its last place) and a gear whose `meshWith` is switched (`gearMesh`, the gear uses its parameter `rotation`).

**Where it is computed: in the shared part of `Evaluator.step`, by no module.**

- **A mark for the feature with a condition, inside the recompute.** The state gets a slot `switched: Record<Id, true>`; `done` of the shared step (`evaluate.ts:175`) adds the feature to it when the feature has the entry, in every status (`ok`, `suppressed`, `error`). It is empty in the first state (`evaluate.ts:127`). It is not a member of `FeatureResult`: that type is in the part of `types.ts` that `describe_api` prints, and no client needs the mark, since the document says which feature has a condition (`expressions.suppressed`, which `get_model` prints and the app reads).
- **The references with their places.** `featureRefs` loses the `path` of a reference, and the warning names it. So `document.ts` exports the rule `featureRefs` applies to one reference, `refFeature(ref): Id | undefined` (a body gives its owner; an entity of a sketch, a stored mesh or document and what belongs to them give none), and `featureRefs` is written over it. The shared step, which asks `specOf(feature)` anyway (`:179`), reads `spec.refs(feature)`, keeps the references whose `refFeature` is in `state.switched`, and groups their distinct `path`s by that feature, in the order of the references.
- **The warning on X.** With any such reference, `done` appends the issue to the warnings of a result whose status is `ok` or `warning` and makes an `ok` a `warning`, as `packages/engine/src/features/extrude.ts:84` does for its own warnings. It comes after the warnings of the module (a `notJoined` of D78 first) and once.
- **It costs no step and does not touch the memo.** Its inputs are the feature X and the state before it, which are the key a step is remembered by (`evaluate.ts:138-139`); it is remembered with the step and nothing is computed on a hit. A condition set on Y, changed or removed makes Y a new feature object, so the step of Y and of every feature after it is computed in that recompute anyway (the replay is linear and keyed by the identity of the state before; `rehang` keeps the states, `:157-163`), the one of X included: the warning comes and goes in the command that causes it. Nothing is written back for it.

**It is a fact of the document carried by the recompute, not a second analysis of the document.** A function over `document.features` beside the evaluation would give the same list, but every reader would have to learn a second place; as a warning of X it is in `problems` of `execute`, in `get_model`, in the model panel and on the timeline with no change to any of them, and it is there at a point of the timeline (`at`), in a preview and inside the recompute of an inserted document.

**Not transitive.** Only a feature with a condition of its own is in `switched`. A feature Y without one that refers to a conditional Z is warned itself; X, which refers to Y, is not, until Y gets its condition, and then X is warned.

- The transitive rule would catch nothing more in the end: when a feature without a condition would lose a reference because a switch is off, the chain of references from it to the switched feature has a feature without a condition that refers directly to one with a condition, and that feature is warned. (This is a statement about features that lose a reference, not about every forgotten member.)
- It would need to know which references break a feature and which only warn: a sketch that projects from a switched feature keeps the place of its entry, and what is extruded from that sketch does not break. The registry does not say that of a reference.

**Two cures, and the first one must not be followed blindly.** A warned feature either belongs to the switched group, or it must exist in every variant and took something from the group by mistake or for a part of what it does.

- A sketch whose regions feed extrusions that are always there, and which also projects an edge of an optional boss, is warned. Given the condition, it is off with the boss, and its extrusions are warned next; a modeller or an AI that answers every warning with the condition makes the base body conditional, one link at a time.
- So the message, the comment of the code and the text for the AI give **both cures, with the question that tells them apart**: "if it belongs to the switched group, give it the same condition; if it must exist in every variant, take the reference out: stand on or project from something that is always there, or move what it takes from the switched feature into a feature of its own with the condition."
- The detail names **where** the reference is (`external/e3`, `plane`, `tools`), so that the second cure has an address.

**Any condition on X silences it.** The engine cannot prove that the condition of X holds whenever the one of Y does (`lip == 0 || small == 1` on X is right for `lip == 0` on Y, and no comparison of texts sees it), so it does not try. A constant (`"0 > 1"`) silences it too and switches nothing; the text for the AI says that the condition is the switch of the group, never a constant.

**The texts.**

- The code `unconditionalDependent` in `WarningCode`, with a comment `describe_api` prints: "The feature refers to a feature with a condition in `expressions.suppressed` and has none of its own, so it loses that reference while the feature is switched off. Reported while the features it refers to are on; while one is off this feature is in `brokenReference` (a sketch that projects from it and a gear meshed with it only warn there, and keep this warning). `refs`: the features with a condition it refers to, by their IDs, in the order of its references; the message says at which fields. The cure depends on the feature: one of the switched group gets the same condition; one that must exist in every variant gets the reference taken out. Not reported: a feature with any condition of its own; a feature suppressed by hand; a chain through a feature without a condition (that feature is reported); a member of a group that refers to nothing switched (a cut of the base body that belongs to an optional lip); the feature that makes a body only a switched feature uses (the tool of a conditional combine: the body stays in the model); a dependence through geometry (a chamfer on a hole through an optional boss); body properties, links, and a body an insertion no longer brings."
- The message in `MESSAGE`: "The feature refers to a feature that a condition can suppress and has no condition of its own: while that feature is switched off, this one ends in brokenReference (a sketch only loses the source of a projection, which keeps its last place, and a gear its mesh, and uses its parameter rotation). If it belongs to the switched group, give it the same condition (setSuppressed). If it must exist in every variant, take the reference out: stand on or project from something that is always there, or move what it takes from the switched feature into a feature of its own with the condition."
- `refs`: the IDs of those features. The detail, in the parentheses `issue` adds: each of them with the fields that name it, `"boss" at external/e3; "lipRing" at tools`.
- The app (`packages/app/src/issue-text.ts`): a branch of `issueText` for this code names each ref with `featureName`. The code does **not** join `NAMED` (`:96`): that list goes through `refName` (`:72-77`, `:112`), which asks for the name of a body first, and an extrusion that made a body would be named as its body. The model panel shows the text under the name of X, where the field "Suppressed when" is, and the timeline shows ▲.
- `docs/ui/errors.md` gets the row: `unconditionalDependent` (a warning) | a feature of the switched group: give it the condition; a feature that must always exist: take the reference out (pick another plane, re-point or remove the projection, change the tools or the targets) | `setSuppressed`; `setSketchPlane`, `updateExternal`, `removeExternal`, `updateFeature`.

**False alarms: is X without a condition, referring to a conditional Y, ever right?**

| Case | Does it warn | Verdict |
|---|---|---|
| The condition of Y can never hold (`"1 > 2"`, or a parameter that never takes the value) | Yes | A false alarm the engine cannot tell from a real switch. Cured by removing the condition that does nothing. Accepted |
| X is meant to break when Y is off | Yes | No model means that: a feature in error applies nothing, a combine none of its tools, a cut none of its targets. Not a false alarm |
| X is a sketch with an entry that projects an edge or a curve of Y; the rest of X is used by features that are always there | Yes | When Y is off the entry keeps its last place and X warns `brokenProjection`: a tolerated state, not an error, but a variant with a warning and with geometry from a stored last value. A true alarm, **whose cure is the second one**: the projection goes into a sketch of its own with the condition, or is taken from something that is always there. The condition on X would be wrong |
| X is a gear with `meshWith` an optional gear | Yes | `gearMesh` when Y is off, and the gear stands at its parameter `rotation`. True in the same sense; the cure is a `rotation` that is right without the mate and no `meshWith`, or the gear in the group |
| Y is suppressed by hand, without a condition | No | Y is not in `switched`; X is in `brokenReference` now, which is the message |
| Y has a condition and is off now | No warning on X: X is in error | The error is the message; the warning is back when Y is on |
| X is suppressed by hand | No | X is off |
| X has a condition that is another one | No | Not an alarm at all; uncaught, below |
| A feature inside an inserted document | Inside that document, yes | It is a warning of that document's feature, seen where that document is edited; the insertion carries up only errors and failed checks (`insert.ts:83-86`), so the host shows nothing |
| X refers to a body of an insertion that has a condition | Yes | The owner of `ins/ring` is the insertion: right |
| During construction, between the command that gives Y its condition and the one that gives it to X | Yes, until then | Meant: it is the list of the dependents still to decide. One batch for the group shows nothing |

**What stays uncaught.** The first three are common, and for them stepping every switch through its values is the main defence: the variants are compared by their `bodies` (how many, their volumes), because none of the three raises an issue.

- **(a) A member that refers to nothing switched.** `lip1` … `lip4` cut the bin from a sketch that is always there. Forgotten, such a cut is never warned and never in error: it is made in the variant without the lip.
- **(b) A feature upstream of the group.** The feature that makes the tool body of a conditional combine, left without the condition: while the combine is off, the tool stays in the model as a body of its own, printed and counted. Nothing refers the wrong way, so nothing is warned.
- **(c) A dependence through geometry.** A hole H without a condition goes through an optional boss B (its sketch on a base plane), and a chamfer X sits on the edge of H. X refers to H and never to B. With B off the hole and its edge are other than X expects (`noEffect`, a blend that does not fit, an edge that is gone); with B on nothing is reported.
- **X with a condition of its own that is not implied by the one of Y** (X on `tabs == 0`, Y on `lip == 0`), or a constant. One derived parameter per switch makes the conditions of a group the same text; nothing checks it.
- **What is no reference of a feature**: an entry of body properties, a body of a link or the axis of a joint that belongs to a switched feature (they show under `problems` of the document only in the variant where the body is gone), and a check.
- **A body of an inserted document that a parameter of the insertion switches off**: the insertion has no condition, so what refers to `ins/ring` is not warned, and the insertion itself is `brokenReference` when its `bodies` lists it.
- **The rest of a chain** until its first link is dealt with (found in the next recompute, not missed).

### The app (light)

- Model panel, under the buttons: a text field **"Suppressed when"** with the condition (empty for none) and beside it its value now ("holds" / "does not hold" / the error). A change sends `setSuppressed` with the text; the engine's message of an invalid command is shown as for a parameter.
- **The button *Suppress* / *Unsuppress* is disabled while a condition is set**, with the title "Switched by its condition: change the parameter, or empty the condition to switch by hand". So no click removes a condition by accident.
- **Emptying the field removes the condition and keeps the state**: it sends `setSuppressed` with the boolean the feature has now, so the model does not change at that moment; the button is enabled again.
- The timeline: the hollow dot as today; the title of the row names the condition when there is one.
- `host.issues` already prints "Field suppressed: …" for the error of a condition. A sketch whose condition is in error is in error itself: it has no evaluated state, so it cannot be opened or drawn until the condition is fixed in the model panel, which shows whatever the state of the feature.
- The warning `unconditionalDependent` needs a branch of `issueText` that names its features by `featureName` (not `NAMED`, which would name a body); it is shown by what shows every warning.
- No entry of `FEATURE_UI`: the field is of every type.

### MCP (`packages/mcp/src/api.ts`)

`describe_api` reads the comments: `FeatureBase.suppressed` and `expressions` (the one key that is no numeric field), `Input`, the command `setSuppressed` (its own one-line header and the three cases above). The texts, each with its place:

- **`CONVENTIONS`, the sentence on IDs and `addFeature` (`:49`).** "…and so may `suppressed` (false)" becomes "…and so may `suppressed` (false; it also takes a condition, see Parameters)".
- **`CONVENTIONS`, the sentence on parameters (`:60`).** Add at its end: "A feature is switched by a parameter with a condition in `suppressed`: `{ type: \"setSuppressed\", id, suppressed: \"lip == 0\" }`, or the field in addFeature. It is a comparison as in a check; the feature is suppressed while it holds, and get_model shows it under `expressions.suppressed`. A boolean sent to `suppressed` removes the condition: to switch such a feature on or off, change the parameter. What refers to a suppressed feature ends in brokenReference, so every feature of a switched group gets the same condition; a feature that refers to one with a condition and has none carries the warning unconditionalDependent while that feature is on (in `problems`) and ends in brokenReference while it is off."
- **`MODELLING`, a new entry after the entry on combine and split (`:111-112`).** "Variants of one part (with a lip and without, magnets or not): make the switch a parameter (1 or 0) and send every feature of its group `suppressed: \"lip == 0\"` in one batch: the features that are only there with the lip, the cuts of the base body that belong to it, and the features that make the tool bodies of a conditional combine (a tool body whose combine is off stays in the model). The condition is the switch of the group, never a constant. A feature that refers to one with a condition and has none carries the warning unconditionalDependent while that one is on; the message says at which field. If it belongs to the group, give it the same condition. If it must exist in every variant (a sketch whose regions the base body is made of), do not: take the reference out instead, by standing on or projecting from something that is always there, or by moving what it takes from the switched feature into a feature of its own with the condition; a condition passed on from warning to warning ends on the base body. The warning sees only a feature that loses a reference. It does not see a member that refers to nothing switched (a cut of the base body), a tool body left over, a cut or a chamfer that depends on a switched feature only through the shape of the body, or a member whose condition is another one. So when the model is built, step each switch through its values (a query with `after: { type: \"setParameter\", … }` reads a variant without writing it) and compare `bodies` of get_model in each variant, their count and their volumes: a body left over and a cut that should not be there raise no issue. A condition of more than one term is one derived parameter, `tabOn = if(gz >= 3 && tabs != 0, 1, 0)`, and its features say `suppressed: \"tabOn == 0\"`, so the logic is written once. A size that goes with the switch uses `if(lip != 0, a, b)`. Nothing inside one feature is optional: a tool that is not always there goes into a combine of its own with the condition (its pocket faces with a clearance are then tagged by that combine), and a cut names the targets that are always there. A pattern that should have no copies takes a count of 1, not a condition. A condition reads parameters only."
- **The lead of the section `modelling`** (the list of what it covers, `:597`) gets "variants by a switch".
- **The lead of the section `numeric-fields`** (`:622`, neither of the two arrays) gets: "One key of `expressions` is no numeric field: `suppressed`, the condition of the suppression, which the command setSuppressed sets and setField does not take."

`get_model` shows the condition with the other expressions and `status: "suppressed"`, and the warning with the other warnings of a feature. No new tool.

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
| A member without the condition that refers to a switched feature, the switch on | The warning `unconditionalDependent` on it, with the features it follows in `refs` and the fields that name them in the message; its result is built as before |
| The same member, the switch off | `brokenReference`, an error; an error carries no warnings |
| A member without the condition that refers to nothing switched (a cut of the base body) | No issue in any variant; the cut is made where it should not be (uncaught, (a)) |
| The feature that makes the tool body of a conditional combine, without the condition | No issue; the tool body stays in the model while the combine is off (uncaught, (b)) |
| A chamfer on a hole that goes through an optional boss | Not warned; it refers to the hole (uncaught, (c)) |
| A feature that must always exist is warned (a base sketch that projects from an optional boss) | The reference is taken out; with the condition instead, what is built on it is warned next |
| A warned feature that has a warning of its own (`notJoined`) | Both, the module's first, each once |
| The member gets a condition, any | The warning is gone in that command; a constant silences it and switches nothing |
| The condition of the feature referred to is removed, or the feature is suppressed by hand instead | It is not in `switched`; no warning |
| A preview, a state at a feature (`at`) | The warning is there, as every warning of a step |
| A chain: X on Y on Z, only Z with a condition | Y is warned; X when Y has its condition |
| A feature with a condition that another condition should imply | Not warned (uncaught); stepping the switches finds it |
| A condition that can never hold | Its dependents warn; a false alarm, cured by removing the condition |
| A sketch that projects from a switched feature; a gear meshed with one | Warned, also while the switch is off, when the sketch warns `brokenProjection` (the entry keeps its last place) and the gear `gearMesh` (it uses its parameter `rotation`) |
| Body properties, a link or a joint of a switched body | Not warned; `problems` of the document in the variant where the body is gone, as today |
| The condition of the feature referred to cannot be evaluated | It is in `switched` all the same; it is in error, so its dependents are in `brokenReference` |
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
| A profile that degenerates at a size of 0 (D79) | Since D79 the other regions of the sketch stand; the feature over the degenerate region gets `suppressed: "size == 0"` to be quiet |
| A hole from a hardware catalog, a split, a mirror, a chamfer | Nothing special: the field is of the base |
| Inside an inserted document (D62) | Conditions there are evaluated with the values the insertion sets, so a host switches a variant of an inserted part by `parameters`; the insertion itself takes a condition like any feature, and what refers to its bodies is then warned like any dependent. A warning `unconditionalDependent` of a feature inside is a warning there and is not carried up. Nothing is written back into a stored document, so the boolean stored in a feature there is the value its own document last had and stays stale; the status is right, since the step reads the resolved feature |
| An insertion that lists `bodies`, one of them switched off there | The whole insertion is `brokenReference` naming the body ("the inserted document has no body … with these parameters"). An insertion of a part with variants leaves `bodies` out (it then brings what is there), or gets a condition of its own; with nothing left to bring it is `emptyResult` |
| `moveFeature`, `removeFeature`, `renameFeature` | Unaffected |
| Load | The stored boolean is the last value; the first recompute rewrites it when the parameters say otherwise |
| An older build | Refuses the document ("\"suppressed\" is not a numeric field of this feature") |
| The Onshape converter | Leaves suppressed features out today (`tools/onshape/studio.ts:99`); mapping a configuration of Onshape to conditions is a later row |

**Known limits, to record in the decision.** A condition reads parameters only, not measured geometry ("the tab is taller than the pocket" is said by the parameters both are built from). There is no optional tool or target inside one feature, with the cost named in section 3. No named configurations. The warning `unconditionalDependent` reports a feature that loses a reference, not a group that is incomplete: a member that refers to nothing switched, a tool body left over and a dependence through geometry raise no issue, and any condition on the dependent is taken as enough (section 3, "What stays uncaught").

## 5. Tests the implementation owes

- `packages/engine/test/parameters.test.ts`: the reader in its three modes; `setSuppressed` with a boolean, a condition, the same condition again, a bad one (the error with `path: 'suppressed'`), a number; **`setSuppressed` in a batch after the `setParameter` its condition uses**; `addFeature` with the condition in the field, in `expressions` beside a boolean, **in `expressions` with `suppressed` left out** (a condition that holds: the feature is stored suppressed), and with both; the refusals of a number and of an unknown name with the same text from `setSuppressed` and from `addFeature`; `featureInput` round trip; a load with a condition, with a syntax error in it, with a string in the field; `renameParameter`; `removeParameter`; `updateFeature` and `setField` of another field with a condition that no longer evaluates; `setField` of `suppressed` refused; `fieldsOf` unchanged; the type `Input` (a feature takes a string in `suppressed`, an entry of a sketch and a joint do not get the key).
- `packages/engine/test/document.test.ts`: every sketch command that goes through `withConstraints` keeps the condition of the sketch.
- The recompute, in the file of `packages/engine/test` that already runs the `Evaluator` (the implementer picks it; otherwise in the scenario below): flips with a parameter, the write-back and undo in one step, the memo (a parameter that does not change the value), `FeatureResult.values` without the flag, the error for a plain feature and for a sketch, the order (an error of the condition wins over a stored `true`), and **a preview and a query with `after: setParameter` that flip a condition** (the stored boolean stale, the status right).
- **The warning**, in the same file of `packages/engine/test`: X without a condition on a conditional Y that is on (`warning`, `refs: [Y]`, the fields in the message, the result as without it) and off (`brokenReference`, no warning); X with any condition, a constant too; X and Y suppressed by hand; the condition of Y removed and set again, each in one command; Y with a condition that cannot be evaluated; the chain of three; **two warnings on one feature**, `notJoined` of D78 and this one, in that order and each once; the slot `switched` in every status of Y and `FeatureResult` without a new member; **the warning in a preview and at a feature (`at`)**. One case per kind of reference, in a table typed by `RefKind` so that a new kind has to say whether it leads to a feature: a plane, a sketch, a target, a tool, the source body and the source features of a pattern, a face and its copy tag, a projected edge, a projection from a sketch, `meshWith`, an insertion, and `copies` (D82). **The uncaught cases pinned as not warned**: (a) a cut of the base body that belongs to a switched group, (b) the maker of the tool body of a conditional combine, with the body in the model while the combine is off, (c) a chamfer on a hole through an optional boss. The memo: after a change of a parameter that flips no condition the state after X is the same object and the warning is there.
- `packages/engine/test/insert.test.ts`: the warning of a feature inside a stored document is not in `insertedIssues`; a host feature on a body of a conditional insertion is warned.
- `packages/scenarios/test/parameters.test.ts` (real adapters): a box with an optional boss, pocket and pattern of holes, three switches and a size by `if`; every switch is stepped through its values and every variant has no error; a member of a group without the condition shows `brokenReference` where the switch is off and `unconditionalDependent` where it is on, and the finished model has no warning in any variant; the variants compared by the count and the volumes of their bodies, with a forgotten cut and a forgotten maker of a tool body found that way and by no issue; a switch of two terms as one derived parameter; an optional tool in a combine of its own with a clearance and the names of its pocket faces.
- A second model in `packages/scenarios/test/parameters.test.ts`, apart from the first (which ends with no warning): a base sketch that also projects an edge of an optional boss: warned while the boss is on, warned and `brokenProjection` while it is off; cured by a sketch of its own with the condition for the projection, after which the base body has no warning and no condition.
- `packages/scenarios/test/insert.test.ts`: an inserted copy of the part with the switch set by the insertion, without `bodies` (it brings what is there) and with `bodies` that list the switched body (`brokenReference`); the stored document keeps its boolean while the status inside follows the insertion.
- `packages/engine/test/schema.test.ts`: no step was added (`SCHEMA_VERSION` unchanged), and a note of the refusal of an older build as a comment.
- `packages/app/test/issue-text.test.ts`: the text of the warning with the names of its features, the feature name also for an extrusion whose body has a name of its own. `packages/app/test/app.test.ts`: the field in the model panel, the button disabled while a condition is set, the emptied field, the warning in the panel and on the timeline (every snapshot that shows the model panel of a feature changes by that line: the commit says so).
- `packages/mcp/test/tools.test.ts`: `execute` of `setSuppressed` with a condition and `get_model` after it; the warning in `problems` of the `execute` that leaves a member without a condition, and gone after the next; the text of `describe_api { command: 'setSuppressed' }` and the sentences of the conventions.

## 6. Docs to update

- `docs/architecture/document.md`: `FeatureBase` and "Parameters and expressions" (where an expression lives: the one flag with a condition; the reader `flag`; the branch of `Input`), `docs/architecture/recompute.md` (the order in `step`, the error of a condition, the member of the resolution, the write-back; the warning `unconditionalDependent`: the slot `switched` of the state, where the warning is added, why it is in the memo, not transitive, when it shows), `docs/architecture/api.md` (the command, `Input`, the note that no schema step was needed and why).
- `docs/architecture/ai.md` (the sentences of `CONVENTIONS` and the entry of `MODELLING`), `docs/architecture/insert.md` (an insertion of a part with variants and `bodies`; nothing is written back into a stored document, so a `suppressed` stored there is stale and the status is what counts).
- `docs/ui/model.md` (the field, the disabled button, the emptied field, the timeline), `docs/ui/errors.md` (the row of the warning and its cure), `docs/ui/sketch.md` (a sketch whose condition is in error cannot be opened or drawn; where it is fixed).
- `docs/decisions.md`: D83, with the rule of the dependents as the owner confirmed it on 2026-11-28, its cost, the warning with what it catches (a feature that loses a reference), its two cures, its false alarms and what it does not catch ((a), (b), (c) by name), and the limits.
- `docs/backlog.md`: the row becomes "Configurations: named sets of parameter values"; a row "An optional tool or target of a feature"; a row "A group of a switch that is incomplete: a member that refers to nothing switched, a tool body left over, a dependence through geometry, a condition not implied by the one it follows, body properties and links of a switched body" (what the warning does not catch; it would need the group as a thing of the document).
- `docs/requirements.md`: the requirement "a feature switched by a parameter".

## 7. Risks and what to verify first

- **Probes run**: section 2 (the refusal on load by today's build; the dependents). **Nothing of the warning is run.**
- **The warning, verified by the review from the code** (read, not run):
  - The memo and the visibility of the mark: a step is remembered by the resolved feature and the state before it (`evaluate.ts:138-139`), `rehang` keeps the states (`:157-163`), and `done` builds the state every later step sees (`:175`).
  - `at`, a preview and an insertion go through the same step; an insertion carries up errors and failed checks only (`insert.ts:83-86`).
  - `featureRefs` neither takes in a reference that is no feature nor leaves one out; every module was read.
  - A lost projection and a lost `meshWith` end in warnings, not errors (`packages/engine/src/references/projection.ts:105`, `references/edge.ts:29`, `features/sketch.ts:214-219`; `packages/engine/src/generators.ts:163`, `:342`, where the gear takes its parameter `rotation`).
  - The reference kind `copies` of D82 maps to the pattern by the default branch of `featureRefs`, with no change there.
- **The order.** M4 lands after D82 (the implementation of M1): the typed table of the test has `copies`, and the state then has two new slots, `copies` and `switched`, in its one literal.
- **The warning, to run first**:
  1. The whole suite unchanged after the slot and the rule are in: no test of today has a condition, so `switched` is empty and no status may change. A status that changes is a bug of the rule.
  2. The memo, by the identity of the state after X: setting, changing and removing the condition of Y recomputes X in that command; a parameter that flips no condition recomputes nothing.
  3. The three uncaught cases, written as tests before the texts are final, so that what the comment and the text for the AI say of them is what the build does.
- **`status: 'warning'` in more places.** A model half way through getting its conditions has warnings on the dependents still to decide; `problems` of `execute` lists them. That is the intent; the scenario checks that a finished model has none.
- **The warning can be over-trusted.** A model with no `unconditionalDependent` is not a model whose groups are complete. The texts say so in the same sentence that introduces it; the review of the implementation reads them for that.
- **`withConstraints`** is the one place found that rebuilds `expressions` by a list of known prefixes; neither review found another.
- **`Fields.expressions()` in the mode `update`** drops what the validator did not read: the flag must count as read there, or the first `updateFeature` removes the condition without a word. The first test to write.
- **The typo guard of `addFeature`** (`addedFeature`, a proxy over the input): `suppressed` is read by `base`, so it stays known.
- **The snapshots of the app** change in every step that shows a feature in the model panel; the diff is one line a step, and the main cost of the point.
- **Review depth**: full (validation and the recompute of every feature type).

## 8. Rejected alternatives

- **A field of its own** (`suppressedWhen: Expr` beside `suppressed`): needs an upgrade step (an unknown field on a feature is dropped by an older build), its own handling in `renameParameter`, `featureInput` and the write-back, and leaves two fields to disagree ("suppressed by hand and a condition that does not hold").
- **The condition as a numeric field** (`suppressed` is 0 or 1, an expression with `if`): a boolean of the document would become a number in every document and every consumer; a check is the kind the language has for it.
- **Suppression that spreads to dependents** (a feature that refers to a suppressed one is suppressed too, as some CAD systems do): cheap to write over the references of the registry, but it hides a real mistake (a reference to something suppressed by hand would go quiet), it does not reach the members of a group that depend on nothing suppressed (the four cuts of the lip), and a combine or a cut with one optional body would vanish whole. The error on a forgotten member is the better signal for an AI stepping parameters. The owner decided so on 2026-11-28, with the warning for the member that the error would show only in one variant.
- **The warning as a list beside the features** (a member of `Evaluation`, or a query over the document): the same content, but `problems` of `execute`, the model panel and the timeline would each have to learn a second place, and it would not be there in a preview or at a feature (`at`) without more code. A warning of the feature is where every other "this has a result, look at it" is.
- **The warning in the validation of a command** (a refusal, or a hint in its answer): a command is valid or not, and a group gets its conditions command by command.
- **A transitive warning** (X follows Z through Y): needs to know which references break a feature and which only warn, which the registry does not say; and without it no forgotten member goes without a warning (section 3).
- **Comparing the texts of the two conditions** to catch a dependent on another switch: a condition that is implied and written otherwise would warn for ever.
- **Leaving out the references that only warn** (a projection, `meshWith`): a table of kinds in the shared step, and a variant with a warning nobody was told of.
- **The mark as a member of `FeatureResult`** (`conditional: true`, the first version of this amendment): the type is printed by `describe_api`, and no client needs the member: the document says which feature has a condition. A slot of the state keeps it inside the recompute.
- **A second warning for the upstream case (b)**: a conditional combine with `keepTools: false` whose tools are made by features without a condition. Rejected: a tool that is meant to stay a part of its own while the switch is off is a right model (an optional "join the lid to the box": the lid is always made, and the switch only joins it), it would warn for ever, and it has no cure that keeps the model, since any condition on the lid is wrong. Narrowed to a difference it fires less often and still judges an intent the document does not hold (a cutter that is also shown as a part). It also covers one shape of (b) only. The comparison of the bodies of the variants finds every shape of it.
- **The claim that a model with a forgotten member always has a warning** (the first version): true only of a member that loses a reference; (a), (b) and (c) are forgotten members with no issue at all.
- **The condition as the one cure in the message**: it walks from a sketch to everything built on it (section 3, "Two cures").
- **`refs` as objects with the feature and its paths**: the readers of today name a string in `refs`; the paths are in the detail of the message, which every reader prints.
- **A condition that cannot be evaluated means "not suppressed", with a warning**: the model would silently switch variants when a parameter is renamed away.
- **A boolean keeps the condition, or is refused while one is set**: the first leaves no way to remove a condition by the command, the second makes the app's emptied field a second command; one rule for every field with an expression (a plain value removes it) is what the AI already knows, and the sentence of the conventions and the disabled button cover the slip.
- **The app asks before the button removes a condition**: a dialog for what the field beside it does plainly.
- **`setField` as the command**: its value is a number or a numeric expression and its paths are the catalog of numeric fields; one more meaning of the path would leak into `fieldsOf` and the description of the fields.
- **Named configurations in the same point**: a section of the document with its commands, its UI and its export, unrelated to the recompute change here.

## Review

The warning `unconditionalDependent` and the section "Confirmed by the owner" were added on 2026-11-28, after both reviews of the design. An independent review of that amendment followed the same day (it has no file in `docs/gridfinity/reviews/`); it confirmed the mechanism from the code and found two majors and eight minors, all taken into the text above; none is rejected. It changed three things of substance: the claim (a feature that loses a reference, not a complete group), the cure (two, with the question that tells them apart, and the fields in the message), and the mark (a slot of the state, not a member of `FeatureResult`). Its second rule for the upstream case is rejected with it (section 8). Nothing of the warning is run.

The findings of `docs/gridfinity/reviews/fable-A.md` and of `docs/gridfinity/reviews/opus-A.md` on M4 are taken into the design; none is rejected. The second review's two mitigations of the rule for dependents (stepping every switch, one derived parameter) are in the `MODELLING` text and in the owner question. One finding of the first review is changed in its fix, and the second review agrees with the change:

- **Finding 5 (`Input<T>` by key name), accepted in substance, another fix.** The key is mapped only where `T` is a feature (a branch `T extends FeatureBase` in `Input`), which removes the fragility the review names. The fix it proposes, a second type at the level of a feature, would give `featureInput` another return type than `Input<F>` and rename the draft type of every form of the app.

## Implementation

Implemented on 2026-11-28 as D83 ([decisions.md](../decisions.md#d83-a-feature-suppressed-by-a-condition)), as designed. What the code added, what was measured first (section 7), and the details the design left open.

**The code.** `types.ts` (the comments of `FeatureBase`, `Input` with its branch `T extends FeatureBase`, `NewFeature`, the command `setSuppressed` with `boolean | Expr` and its own comment, the code `unconditionalDependent` in `WarningCode`); `validation.ts` (`SUPPRESSED`, `base(o, what, fields)`, `Fields.flag` with its three modes, the condition in `Fields.expressions()`); the eleven modules and the sketch read `suppressed` through the reader; `document.ts` (`setSuppressed` through `Fields.flag` in the mode `add`, the refusal of `setField` with the path `suppressed`, `withConstraints` keeping the address, `refFeature` exported and `featureRefs` written over it); `evaluate.ts` (the condition first in `resolve`, `Resolution.suppressed` in the key, the write-back by the resolved feature, the order in `step`, the warning from the shared `done` and the function `unconditionalDependent`); `recompute/state.ts` (the slot `switched`); `recompute/services.ts` (the message of the warning, "numeric" out of `invalidExpression`); `packages/mcp/src/api.ts` (the sentences of section 3, "MCP", in the places named there) and the comment of `featureStatus` in `tools.ts`; the app (`panels/model.ts`: the field and the disabled button; `app.ts`: the title of a row; `issue-text.ts`: the branch of the warning).

**Measured first.**

1. **The whole suite with the engine change, before any test was edited**: one test failed, the snapshot `model.txt` of `packages/app/test/app.test.ts`, by the text of `invalidExpression` alone ("The expression of a numeric field …" became "The expression of a field …", as section 3 asks). No status changed anywhere: with no condition in any test, `switched` is empty.
2. **The memo**, counted by the feature results that are other objects after a command (the steps it computed), on a plate, a boss with a condition-to-be, a sketch on the boss and a pin on the sketch (six features): setting the boss's condition computed 3 steps (the boss, the sketch, which got the warning in that command, and the pin); a parameter nothing uses computed 0; a value of the switch that leaves the condition false computed 0; removing the condition computed 3 and the warning was gone; a flip of the condition by its parameter computed 3; after the flip and its write-back a parameter nothing uses computed 0 (the step re-hung onto the written feature is the one remembered).
3. **The three uncaught cases, written as tests before the texts were final** (`packages/scenarios/test/suppression.test.ts`), behave as section 3 says: (a) a cut of the base body that belongs to the lip, left without the condition: no issue with the lip on or off, and without the lip the plate has the cut (its volume is the plate's less the cut's); (b) the maker of the tool of a conditional combine: no issue in either variant, and with the combine off the tool is a body of its own in the model; (c) a hole through an optional boss only, with a chamfer on the edge of its floor: no `unconditionalDependent` while the boss is on; off, the hole warns `noEffect` and the chamfer is `brokenReference` (its edge is gone), which is what section 3 names. No text needed a correction.

The claim of section 2 was run again on the build before this point: a document with `expressions: { suppressed: "gz < 3" }` on a sketch is refused on load, "features[0].expressions: \"suppressed\" is not a numeric field of this feature".

**Where the design left a detail open, the simplest choice.**

- The tests the design put into "the file of `packages/engine/test` that already runs the `Evaluator`" and into `packages/engine/test/insert.test.ts` need the real kernel, which no test of the engine has; they are in a new file `packages/scenarios/test/suppression.test.ts` (the recompute, the warning, the table of reference kinds, the uncaught cases) and in `packages/scenarios/test/insert.test.ts`, as section 5 allows for the recompute ("otherwise in the scenario below").
- A boolean or a string is all `Fields.flag` takes; anything else is refused with "true or false is expected" and, in the modes `add` and `update`, ", or a condition as a string (for a parameter n as a switch write \"n != 0\")".
- The message of a condition that cannot be evaluated is `<what>: condition "<text>": <reason>`; for a number in its place the reason is "a comparison is expected, the expression is a number; for a parameter n as a switch write n != 0", also in `error.expression.error.message`.
- The detail of the warning lists, per feature with a condition, its distinct reference paths joined by ", ", and the features joined by "; " (`"boss" at plane`, `"lip" at tools`); a projected edge, whose body and faces share the path of the entry, is one path (`external/x1`).
- The app derives the value beside the field from the result of the feature (`fieldErrors.suppressed`: "! <message>"; the status `suppressed`: "holds"; otherwise "does not hold") rather than evaluating the condition again; the title of a timeline row appends "Suppressed when <condition>" after its issues.
- In the scenario of the insertion with the switch set by `parameters`, the sketch on the switched body that the part leaves without the condition is in error inside, so the insertion carries it up in `insertedIssues`; the test pins it.
