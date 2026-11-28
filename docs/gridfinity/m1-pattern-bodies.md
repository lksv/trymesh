# M1: every copy of a pattern as a tool of a combine

Design of 2026-11-27 for the medium finding M1 of the Gridfinity session (backlog row "All the bodies of a pattern as the tools of a combine"); revised the same day after the independent reviews `docs/gridfinity/reviews/fable-A.md` and `docs/gridfinity/reviews/opus-A.md`. Decision: [D82](../decisions.md#d82-every-copy-of-a-pattern-as-a-tool-of-a-combine) (D75 and D76 were taken). State: confirmed by the owner and implemented on 2026-11-28 (section "Implementation" at the end). Lines are cited against `HEAD` `d9fa76d` of the branch `gridfinity/medium`.

**Straightforward: yes.** It is the largest of the three points (a reference kind, a registry member, a state slot, the expansion, the rule of face names, the app's form) and gets a full review.

## Confirmed by the owner (2026-11-28)

- **The question:** is it right that `{ copiesOf: "<pattern>" }` stands for the copies only, and the source body is listed beside it (`tools: ["cutter", { copiesOf: "cutters" }]`), where the backlog row says "its source body and all its copies"?
- **The answer: yes.** The entry stands for the copies only; the source is listed beside it when it is a tool too, as section 3 says ("Why the source is not included").
- **The argument for the other answer** (second review), kept: a source listed beside the entry stays the old body when the source of the pattern is changed (`updateFeature { source: { body } }` of the pattern). The old body is then still a tool, and the new source stays in the model as a body, with no error. An entry that included the source would follow the change. The engine does nothing about it, neither a warning nor a refusal (the state cannot tell a body listed because it was the source from any other tool, and a warning for "the source of the pattern is neither the target nor a tool" would fire on every list that means it); the sentence for the AI on patterns says to change the tool together with the source, the behaviour is pinned by a test, and a warning for a forgotten source is a row of the backlog.

The design also drops the row's "cheaper half" (a warning for a copy no later feature uses); the reason is in section 8.

## 1. Goal and product view

A count of copies is a parameter of most parametric parts (the compartments of a bin, the cutouts of a grid). Today a combine lists the copies one by one, so a count that goes up leaves a stray solid in the model with no warning (it is exported, printed and counted in the parts list and the mass), and a count that goes down breaks the whole combine. With one entry that stands for every copy of a pattern, a `for` inside a `difference()` stays right for any count.

## 2. What the code says today

- **The combine** (`packages/engine/src/features/combine.ts`): `tools: Id[]`, validated as a non-empty list of strings, none twice, none the target, each a body reference (`:23-27`). The step takes the missing bodies of `[target, ...tools]` as `brokenReference` (`:39-40`) and applies the tools in the order of the list (`:51-86`). With a clearance the moved faces of tool `i` get the next free numbers (`:63-64`) and the tag `{ pattern: <combine>, index: i + 1 }` (`:65`); they enter the face table only when the tool changed the target (`:76-85`), and the first free number handed to the boolean counts them (`:70`). A refused union gets the advice of D76 after its message (`:71-74`). With `keepTools: false` the tools are deleted (`:88`). The warning `noEffect` says "only the tools in refs" when fewer tools were idle than `feature.tools` has entries (`:89`).
- **The pattern of a body** (`packages/engine/src/features/pattern.ts:93-116`; its places come from a function that is itself called `copiesOf`, `:148`, called at `:88`) creates `<pattern>/<number>` and reports them in `FeatureResult.bodies` in the order of their numbers (`:115`); a count of 1 gives `[]`. `createsBody` accepts any number from 1 (`:250`), because the count may be an expression: whether a copy exists shows only in the recompute.
- **References** (`packages/engine/src/validation.ts:219-230`, `packages/engine/src/features/index.ts:113-179`): a `FeatureRef` has a kind; `requireRef` decides by the registry whether the target fits. The kind `pattern` is taken (the feature in a copy tag, `tagsFaces`). `featureRefs` (`packages/engine/src/document.ts:191-203`) maps every reference to a feature for `moveFeature`. `bodyRefs` (`features/index.ts:36`) keeps the kind `body` only; its one reader outside the engine is the split form, which lists the later features that still name the body of a split (`stillOnBody`, `packages/app/src/features/split.ts:82-86`). The registry is read by the app through such exported readers (`bodyRefs`, `producesTool`, `features/index.ts:36-38`), not by looking into a feature.
- **The state** (`packages/engine/src/recompute/state.ts:18-40`) has no record of what a pattern copied: `features[p].bodies` is `[]` both for a pattern of a body with a count of 1 and for a pattern of features. A step sees of the document only what its module names by `input(feature, doc)` (D55, `packages/engine/src/evaluate.ts:137-139`): one object, compared by identity for the memo. Section 8 says why the design does not use it.
- **The app** (`packages/app/src/features/combine.ts:62-66`): a checkbox per body before the feature; the summary names the tools by `host.bodyName` (`:112`). A face of a pocket is labelled "in the pocket of tool N of …" from the index of the tag (`packages/app/src/issue-text.ts:67`).
- **MCP** (`packages/mcp/src/api.ts`): the convention on body IDs (`:57`, in `CONVENTIONS`, the text an AI reads first) says of copies "read them from `bodies` of the pattern in get_model", which today leads to a list of IDs. The pattern paragraph (`:98-104`) and the combine paragraph (`:111`, which since D76 ends with the advice on a refused union) are in `MODELLING`. `describe_api` prints the comment of `CombineFeature` (`packages/engine/src/types.ts:803-839`).
- **Docs**: `docs/architecture/naming.md:46` states the tag index as "the place of the tool in tools".

**The claims of the backlog row, measured** on the saved bin (`pockets`: a difference of `bin` with `cutter`, `cutters/1`, `cutters/2`, `keepTools: false`; `cutters` a row with the count `divx`):

| `divx` | Result |
|---|---|
| 3 → 4 | `pockets` is `ok` with no warning; `cutters/3` stays in the model as a body of 77 606 mm³. Confirmed |
| 3 → 2 | `pockets` is `brokenReference ["cutters/2"]`; `cutter` and `cutters/1` stay as bodies and the bin is a solid block. Confirmed |
| 3 → 1 | `brokenReference ["cutters/1", "cutters/2"]`; the pattern itself is `ok` with `bodies: []` |

One claim to correct: the row says the reference "stands for its source body and all its copies". The design does not include the source (section 3, "Why the source is not included").

## 3. The design

### The document

```ts
// One entry of a list of bodies: a body by its ID, or every copy a pattern of a body made.
export type BodyEntry = Id | CopiesRef;
// Every copy of a pattern of a body (`<pattern>/<number>`), whatever its count: the copies the
// pattern made in this recompute, in the order of their numbers. The source body of the pattern
// is not among them: list it as the body it is.
export interface CopiesRef { copiesOf: Id }

interface CombineFeature { …; tools: BodyEntry[]; … }
```

Example, the bin: `tools: ["cutter", { "copiesOf": "cutters" }]`. A spoke joined with its copies: `target: "spoke", tools: [{ "copiesOf": "spokes" }]`.

**No upgrade step.** A build without the change reads `tools[i]` with `string(...)` (`combine.ts:24`) and refuses the document ("a string is expected"), which is the case `packages/engine/src/schema.ts:4-10` exempts. Documents of today are valid unchanged.

**Why the source is not included.**

- The source of a pattern is very often the **target** (a tooth, a spoke or a rib joined with its own copies). "Source and copies" would then need a rule that silently leaves the target out, or a flag.
- The step does not know the source: the state does not hold it, and the source may have been changed, split or used up since the pattern.
- `{ copiesOf }` names exactly the bodies the pattern creates (`FeatureResult.bodies`), which is the set whose size changes with the count. One more ID in the list for the source is no burden and says what happens.

### Validation (`packages/engine/src/validation.ts`, used by `features/combine.ts`)

A shared reader, so that another list of bodies can take the entry later with one line:

- `bodyEntries(context, v, what): BodyEntry[]`: a non-empty list; an entry is a string (a body, `requireRef` of the kind `body`) or an object with the one field `copiesOf` (a string; `onlyFields`; `requireRef` of the new kind `copies`). Refused: an entry twice (the same body, the same pattern), and **a body that is a copy of a pattern the list names as a whole** (`bodyOwner(id).feature === copiesOf`): "`cutters/2` is among the copies of `cutters`, which the list names as a whole".
- `bodyEntryRefs(entries, path): FeatureRef[]`: `{ path, id, kind: 'body' }` or `{ path, id: copiesOf, kind: 'copies' }`.
- The combine adds its own two rules: the target is no tool (today's), and the target is no copy of a pattern the tools name as a whole ("the target `spokes/1` is one of the copies of `spokes`"; such a combine lists the other copies one by one).

**The reference kind `copies`** (`RefKind`, `REF_LABEL.copies = 'a pattern of a body'`): the target must be a feature whose module answers the new optional member `copiesBody?(f): boolean` ("does the feature make numbered copies of a body, `<feature>/<number>`, that `{ copiesOf }` stands for?"; the pattern: `f.source.type === 'body'`; absent: never), and lie before the referring feature. `requireRef` gets one branch next to `pattern` and `insertion` (`features/index.ts:163-173`). The engine exports the reader **`copiesBody(feature): boolean`** beside `producesTool` and `bodyRefs`, for the app's form: the app does not look into `source` to decide what a pattern is.

**Why a member of its own.** No member the registry has says "a pattern of a body": `bodySource` is defined by the pattern of a body (`pattern.ts:252`) and by the split too (`packages/engine/src/features/split.ts:76`), and is asked per body, not per feature; `info.bodies === 'derived'` is also an insertion; `createsBody(f, '1')` would be a question in disguise. `requireRef` must not ask `target.type === 'pattern'` and look into `source` itself: what a type is like is the module's to say.

**Who names a body.** `featureRefs` maps the new reference to the pattern by its default branch, so `moveFeature` keeps the combine behind the pattern. `bodyRefs` keeps listing body IDs and so does not list a copy a feature reaches only through `{ copiesOf }`. For its reader the engine exports **`namesBody(feature, body): boolean`**: true when `bodyRefs(feature)` holds the body, or when the feature has a reference of the kind `copies` to `bodyOwner(body).feature` and the body is one of its numbered copies. The split form uses it in `stillOnBody`, so a combine with `{ copiesOf: "p" }` after a split of `p/1` is listed as still on the part that kept the ID.

`updateFeature` replaces `tools` whole, as today (a list is replaced, `document.ts:215-217`); only the references the feature did not have are verified (`:608-609`), by `refKey`, which already tells the kinds apart.

### Recompute

**The state** gets `copies: Record<Id, Id[]>`: per pattern of a body that ran, its copies in the order of their numbers (what it reports in `bodies`), also `[]` for a count of 1. Set by the step of the pattern (`pattern.ts:115`), empty in the first state (`packages/engine/src/evaluate.ts:127`). **A name to free:** the function `copiesOf(transform, state)` of `features/pattern.ts` (`:148`) is renamed `placesOf` in this point, so that `copiesOf` means the key of the document and `copies` the slot of the state; the private function of the same name in `references/pattern.ts` (`:244`, the copies of a sketch pattern) stays until the profile half of section 9. A pattern of features, a pattern in error and a suppressed one have no entry. An insertion does not bring the entries of its stored document into the state of the host (the inner state is separate, `packages/engine/src/features/insert.ts:106-107`), so a pattern of the host and one of an inserted document with the same ID are not confused.

**The expansion** (`recompute/services.ts`): `bodiesOf(entries, state): { bodies: { id: Id; place: number }[] } | { missing: Id[] }`, `place` the place of the entry in the list from 1.

- A body entry: the body, or missing with its ID.
- `{ copiesOf: p }`: no `state.copies[p]` is missing with `p` (the pattern is removed, suppressed, in error, or is a pattern of features now). Otherwise every ID of `state.copies[p]` in its order; one that is no body of the state any more (an earlier combine used it up) is missing with its ID, as a copy listed by its ID is today.
- Anything missing is `brokenReference` with the IDs in `refs`, before any tool is applied (as `combine.ts:39-40`).

**The step of the combine** works on the expanded list: the check of imported bodies, the booleans one after another in the order of the entries and, within an entry, of the numbers, `noEffect` with the body IDs of the idle tools, `emptyResult`, `kernelFailure` (with the advice of D76 for a union, as today) and `invalidClearance` with the body ID, and `keepTools: false` deletes every expanded body. `refs` always name bodies, never the entry. **The detail of `noEffect` counts bodies:** "only the tools in refs; the others changed the target" is said when fewer bodies were idle than the expanded list has, not than `tools` has entries (`combine.ts:89`); with one `{ copiesOf }` entry and one idle copy of three the comparison by entries would lose it.

**No copy and no other tool** (a count of 1, `tools: [{ copiesOf }]`): the combine has nothing to do and is `ok` with no warning; the target is unchanged, for every operation (an intersection with no tool keeps the target). A count of 1 is a valid variant of the part, not a mistake.

### Names of faces with a clearance

The index of the tag of a moved face is **the place of the entry in `tools`**, not of the body among the expanded ones: `{ pattern: <combine>, index: place }`. For a list of plain bodies that is the index of today, so no name of an existing document changes. For `{ copiesOf }` every copy shares the index, and the names stay apart by the tag the pattern gave the copy: `scoop/side/sc_arc/@cutters:2/@pockets:2`. The names do not move when the count changes, which the index of the expanded list would not give.

**A face several copies share.** A feature after the pattern may give several copies a face under one name and number (a cut with `targets: ["p/1", "p/2"]`: measured by the review's probe, the faces of the cut carry one number on both copies, and their moved surfaces are equal, for planar faces). Moved by the clearance, that face of both copies gets the same tagged name, so it must keep one number:

- Per entry the step keeps a map **from the number a face has on the tool to the number its moved face got**. It starts empty at every entry, so for plain entries nothing is ever shared and the step does what it does today.
- For a tool of the entry, a face the map holds takes that number; the others are numbered `faceNames.length + k`, `k` counting **the new faces only**, and only they are in `added`. The first free number handed to `booleanOfBodies` is `faceNames.length + added.length`, as at `combine.ts:70`.
- The map and the face table are filled when the tool changed the target, as today (`:76-85`). **An idle copy leaves nothing behind**: when copy 1 misses the target and copy 2 hits it, copy 2 numbers the shared face anew and its numbers enter the table.
- **A reused number must describe the same surface.** The moved `FaceInfo` of the tool is compared field by field with the one the table holds for that number (both come from one description moved by one clearance, so they are equal to the bit when the material lies on the same side). A difference is `invalidClearance` with the copy and the face (the design said `kernelFailure`; changed after the review of the implementation, see "Implementation"), never a silent keep of the first.
- **Why a reused number is safe in the boolean.** `booleanOfBodies` gives every face number of the tool a temporary number from `firstFree` on for the call and puts it back in the result (`packages/engine/src/recompute/body-boolean.ts:203-221`), so the operands share no number while the kernel works, although the target already carries the number from copy 1. In the result the face of both copies has the one number, as a face of a tool that lies on two bodies has today.

### The app (`packages/app/src/features/combine.ts`, `split.ts`; light)

- Under *Tools*, for every pattern of a body before the feature (the features up to the index for which the engine's `copiesBody(feature)` answers true), a checkbox **"All copies of <pattern name> (N now)"**. Ticked, it puts `{ copiesOf }` at the end of `tools`, removes the copies of that pattern from the list and hides their checkboxes. A pattern the list names that is gone stays listed as missing, as a body does.
- `changed()` also drops `{ copiesOf: p }` when the new target is a copy of `p`. A click in the view on a copy whose pattern is ticked changes nothing and says "among all copies of <pattern>".
- The summary names an entry "all copies of <pattern name>". The label of a pocket face stays "in the pocket of tool N of …"; N is the place in the list.
- The split form's `stillOnBody` asks `namesBody` (above).
- No change of `FEATURE_UI`; the form is not `incomplete` with one `{ copiesOf }` entry.

### MCP (`packages/mcp/src/api.ts`)

`describe_api` takes the comments of `BodyEntry`, `CopiesRef` and `CombineFeature` in `types.ts` (within the section markers; `CombineFeature` says: the entries, the order, that `{ copiesOf }` leaves out the source, a count of 1, the index of the tag). The texts, each with its array:

- **`CONVENTIONS`, the sentence on body IDs (`:57`).** After "…, listed in `bodies` of the pattern in get_model." add: "As tools of a combine name the copies all at once with `{ copiesOf: \"<pattern>\" }`, which follows the count; an ID such as `<pattern>/2` names that one copy and breaks when the count no longer makes it."
- **`MODELLING`, the pattern paragraph (`:103`).** After "… so what a mirrored half should also get is modelled before the mirror." add: "Copies that are tools of a combine are named there by `{ copiesOf: \"<pattern>\" }`, not one by one; the source body is listed there by its ID, so when the source of the pattern is changed to another body, change it among the tools too."
- **`MODELLING`, the combine paragraph (`:111`).** After "(a later feature that names a tool that left is a brokenReference)." add: "An entry of `tools` is a body ID or `{ copiesOf: \"<pattern>\" }`: every copy of a pattern of a body, whatever its count, without the source body. List the source next to it when it is a tool too (`tools: [\"cutter\", { copiesOf: \"cutters\" }]`); a part joined with its own copies is `target: \"spoke\", tools: [{ copiesOf: \"spokes\" }]`. Do not list `p/1`, `p/2` one by one when the count is an expression: a copy the list does not name stays in the model as a body, and one the count no longer makes breaks the combine. `copiesOf` is for a union or a difference: an intersection is made with one tool after another, so copies that do not overlap each other leave nothing (emptyResult)." The sentences go before the advice of D76 on a refused union, which ends the paragraph. In the same paragraph "index: <the tool in tools, from 1>" becomes "index: <the place of the entry in tools, from 1; the copies of one `copiesOf` share it and differ by the tag of their pattern>".

No new tool, query or `Engine` method.

## 4. Edge cases

| Case | Behaviour |
|---|---|
| Count 1 | No copy; the other tools are applied; with none the combine is `ok` and changes nothing |
| Count goes up | The new copies are tools in the same recompute; no stray body, and the parts list and the mass count no body more |
| Count goes down | Fewer tools; no error. A feature that names a copy by its ID (`cutters/2`) is still `brokenReference`, as today |
| A grid | Every place, row by row in the order of the numbers (`i + 1000 · j`), gaps included |
| A mirror | The one copy `m/1`; equal to listing it |
| Pattern suppressed, in error, removed, or changed to a pattern of features | `brokenReference` with the pattern in `refs`; nothing is combined (the rule "what depends on it ends in an error") |
| A copy used up by an earlier combine (`keepTools: false`) | `brokenReference` with that copy, as for a copy listed by its ID. Two combines over one set: the first keeps its tools |
| A copy changed after the pattern (a cut, a fillet) | It keeps its ID, so it is a tool as it is at the combine |
| A copy split after the pattern | The half that kept the ID is in the set; the new body of the split is listed by its ID. The split form lists the combine under "still on the part that kept the ID only" (`namesBody`) |
| The source changed after the pattern | Not in the set; listed as a body, taken as it is |
| A pattern of a copy (`q` copies `p/1`) | `{ copiesOf: "q" }` is the copies of `q`; `{ copiesOf: "p" }` those of `p`. Both may stand in one list |
| The target is the source | The common case: `tools: [{ copiesOf }]` |
| The target is a copy of the set | Refused by the validator (structural); list the others by ID |
| A copy also listed by ID | Refused by the validator |
| An imported body among the copies | `importedTarget` with those bodies, as today |
| A clearance | Tags by the place of the entry; names stable under a change of the count |
| A clearance, a face shared by copies | One number per entry (above); copy 1 idle and copy 2 hitting: the numbers of copy 2 enter the table; surfaces that differ: `invalidClearance` (list those copies by ID) |
| Some copies miss the target | `noEffect` with their IDs and "only the tools in refs", counted over the expanded bodies: also for one `{ copiesOf }` entry with one idle copy of three |
| An intersection with a set | Made with one copy after another, as with listed tools (`types.ts:803-807`): copies that do not overlap each other end in `emptyResult`. Allowed (overlapping copies have a common part); the text for the AI says the entry is for a union or a difference |
| The source of the pattern changed to another body (`updateFeature` of the pattern) | The copies follow; a source listed among the tools stays the old body, and the new source stays in the model as a body, with no error. Not caught by the engine (confirmed by the owner, at the top); the tools are changed with the source; a warning is a row of the backlog |
| One copy empties the target or fails in the kernel | The combine is in error with that body; nothing changes and no tool leaves (atomic, as today) |
| Undo | The document before; nothing special |
| `moveFeature` | The combine cannot move before the pattern, nor the pattern after it |
| `updateFeature { tools }` | Replaced whole; a reference repeated from before is not verified again |
| Inside an inserted document (D62) | `copiesOf` works on the patterns of that document, in its own state; a pattern of the host with the same ID is another pattern |
| The copies of a pattern of an inserted document, from the host | Not reachable: `copiesOf` takes a pattern of this document. An insertion without `bodies` brings every body its document has, so the copies come in with any count, but a host combine names them by ID (`ins/p/1`); limit, below |
| Suppression by an expression (M4) | A pattern switched off by its condition breaks the combine; the combine gets the same condition. A count of 1 is the better switch for "no copies" |
| The Onshape converter | Writes no combine today; unaffected |
| Body properties and links of copies | Unchanged: an entry of a copy that left keeps no body |

**Known limits, to record in the decision.** Only `tools` of a combine take the entry. The targets of a cut or a hole (a hole through every copy), the bodies of a link and of an export, and the copies of a pattern of an inserted document seen from the host are lists of IDs still; the reader and the expansion are written so that each can adopt it (a row of the backlog). "The copies that are left" after an earlier combine used some up cannot be said.

## 5. Tests the implementation owes

- `packages/engine/test/combine.test.ts`: the validator (an entry of each kind; the refusals: an entry twice, a copy next to its set, the target in the set, a `copiesOf` that names a pattern of features, a body, a later feature, a field beside `copiesOf`); `refs`, `featureRefs`, `namesBody` and `copiesBody`; `moveFeature` both ways; `updateFeature` with a repeated broken reference; a document of today loads unchanged; the round trip `addFeature(featureInput(f))`.
- `packages/engine/test/document.test.ts` or `pattern.test.ts`: the kind `copies` in `requireRef`.
- `packages/engine/test/insert.test.ts`: a stored document with `copiesOf` loads and recomputes inside an insertion; a host pattern with the ID of a pattern of the inserted document is not confused with it.
- `packages/scenarios/test/combine.test.ts` (real adapters):
  - a block with a row of cutter bodies whose count is a parameter, stepped 3 → 4 → 1 → 3: the volume follows, no body but the target is left, no error, and **the parts list and the mass** (the queries `partsList` and `mass`) count one part at every count;
  - the grid; the spoke joined with its copies; the pattern suppressed and changed to features; a copy used up earlier;
  - `noEffect` for a copy outside the target, with one `{ copiesOf }` entry and one idle copy of three: the detail "only the tools in refs" is there;
  - an intersection with copies that overlap (a result) and that do not (`emptyResult`);
  - the source of the pattern changed to another body while the old one is listed as a tool: what the model then holds, pinned as the known behaviour;
  - a clearance with the names of the pocket faces at two counts (the names of the lower count are a subset);
  - a later cut over two copies: one number for its moved face, for a planar face and for **a shared cylinder face** (a round cut over both copies);
  - **copy 1 idle and copy 2 hitting** with such a shared face: the face is in the table once, with the numbers of copy 2.
- `packages/app/test/app.test.ts`: the form with the checkbox and the split form's line (the snapshot `combine-split.txt` changes: the commit says so).
- `packages/mcp/test/tools.test.ts`: `execute` of a combine with `copiesOf`; the texts of `describe_api` (the conventions, the section that prints `CombineFeature`).
- A pinned regression in `review.test.ts` for whatever the review finds.

## 6. Docs to update

- `docs/architecture/combine.md` (the type, validation, the step, the tag index, the shared face), `docs/architecture/naming.md:46` (the row "A combine with a clearance": the place of the entry, the number shared within an entry), `docs/architecture/pattern.md` ("A pattern of a body": the state slot `copies` and who reads it; `copiesOf` of `features/pattern.ts` is `placesOf` there), `docs/architecture/recompute.md` (the state), `docs/architecture/document.md` (the reference kind, `copiesBody` of the registry, `namesBody`), `docs/architecture/ai.md` (the changed texts).
- `docs/ui/combine.md` (the checkbox, the summary, the split form's line).
- `docs/decisions.md`: D82 with the reasons of section 3, the owner's answer on the source, and the limits of section 4.
- `docs/backlog.md`: remove the row; add "A list of bodies that takes `{ copiesOf }` elsewhere (targets, link, export, the copies of an inserted pattern)"; reword the row "A profile of every copy of an entry (6h)" as in section 9.

## 7. Risks and what to verify first

- **Probe run by the design** (a temporary test over the saved bin with the real adapters, deleted): the table of section 2, and with `clearance: 0.2` on `pockets` 39 tagged faces, all distinct, of the form `scoop/side/sc_arc` with `copy: [{ pattern: "cutters", index: 2 }, { pattern: "pockets", index: 3 }]`. The index is the place of the body in the list, so the names of the saved document do not change; rewritten to `["cutter", { copiesOf: "cutters" }]` both copies get the index 2 and stay apart by the tag of `cutters`.
- **Probe run by the review**: two copies cut by one later feature carry one face number, and their moved planar faces have equal surfaces. Round faces were not probed: the scenario of the shared cylinder face is written before the rule.
- **The state slot** is one more field every `State` literal needs; there is one (`evaluate.ts:127`). The memo is unaffected: the expansion reads the state the step is keyed by.
- **Review depth**: full (the recompute and face names change), not light.
- A side observation of the probe, not part of this item: on `master` the saved bin recomputes with `cutterFillet` in error (`blendDoesNotFit`, "the fillet comes within 0.01 mm of the axis of the circular edge"), so the volumes above are of unfilleted cutters.

## 8. Rejected alternatives

- **"Source and all copies" in one entry** (the backlog wording): needs the source in the state and a silent exception when the source is the target (section 3). The owner confirmed the copies only on 2026-11-28.
- **A wildcard ID** (`"cutters/*"`): a string that is no body ID in a field of body IDs; `bodyOwner`, `bodyRefs`, the app's names and every consumer of `tools` would have to learn it, and a typo would be a body that is not there.
- **A separate field** (`toolCopies: Id[]` beside `tools`): keeps `tools` a list of strings, but `tools` would have to be allowed empty, the order of the two lists would be a rule of its own, and the tag index of a set would shift whenever a body is added to `tools`.
- **Copies used up earlier are skipped**: "the copies that are left" reads well, but a second combine over a set the first used up would do nothing without a word.
- **A missing pattern counts as no copies**: a pattern in error would let the combine run with the source alone and report `ok`.
- **A warning for a copy no later feature uses** (the "cheaper half"): a pattern of bodies whose copies are parts (four feet, a row of pins) is the normal use and would warn for ever; a narrower warning (a combine names some copies of a pattern by ID and not all) still fires on a list that is meant. The conventions for the AI say to use `copiesOf` instead.
- **The index of the tag by the expanded body**: every name of a pocket face would move when the count changes.
- **The pattern handed to the step by `input(feature, doc)`** (D55) in place of the state slot: the memo keeps a step only while `input` is the same object, so it has to be one object of the document; a combine with two `{ copiesOf }` entries would need a list made anew at every run and would never be remembered. The document also tells only what kind the pattern is, not whether it ran or how many copies its count gave; that is in the state either way.
- **A warning or a refusal for a source that is no tool** (the owner's question, at the top): the engine cannot tell a list that forgot the new source from one that leaves the source out on purpose, and `updateFeature` of a pattern does not validate the features that refer to it (no command does).
- **Refusing `{ copiesOf }` in an intersection**: copies that overlap have a common part, and a list of IDs is not refused either.
- **A shared face found by its tagged name** (a lookup in the step's face table) instead of the map by number: the same result while a name has one number, but the map says what is meant and cannot hit a name of another entry.

## 9. The same idea for profiles ("A profile of every copy of an entry", 6h)

The two **do not share one mechanism**, and should share their **shape and rules**.

- Different spaces: here bodies of the model state, made by a pattern feature and read from `state.copies`; there regions of one sketch, whose copies are curves `<entry>/<n>/<curve>` of an entry of `external` (D68), expanded inside `recompute/profile.ts` from the sketch state. Nothing of the validation, the references (`RegionRef` is followed by the cut tools and rewritten by names) or the expansion is common code; a generic layer over both would be an abstraction with two unlike users.
- The shape to keep in common, so the AI and the docs learn it once: the key **`copiesOf`** (`{ outerLoop: [...], copiesOf: "<entry>" }`: the region of these source curves in every copy of the entry); the source is **not** included and is listed as a region of its own; expansion at the recompute in the order of the copy numbers; no copy is no error; an entry or pattern that did not evaluate is `brokenReference`; a copy listed next to its set is refused. The owner confirmed that `copiesOf` of bodies leaves the source out; the profile half follows.
- The profile half stays a row of the backlog (it touches `RegionRef`, the profile picker and the region rewriting of the cut tools, a full review of its own); its row says "as D82, with `copiesOf`".

## Review

Every finding of `docs/gridfinity/reviews/fable-A.md` and of `docs/gridfinity/reviews/opus-A.md` on M1 is taken into the design; none is rejected.

- First review: where it offered a choice (finding 3: extend `stillOnBody` or record a limit), the design extends it through `namesBody`.
- Second review: its argument for including the source is at the top, with what the design does about it (nothing in the engine, and why); the owner confirmed the copies only.

## Implementation

Implemented on 2026-11-28 on the branch `gridfinity/medium` as [D82](../decisions.md#d82-every-copy-of-a-pattern-as-a-tool-of-a-combine), as designed. What the code added, and where it went beyond the text:

- **Measured first (section 7).** The scenario "measured first" of `packages/scenarios/test/combine.test.ts` builds a row of three cutters, cuts a round pocket (a cylinder of r = 8) and a slot over the copies 1 and 2, and moves both copies by 0.2 with `movedOutwards`: the cylinder face, the floor of the round cut and a side of the slot each carry one number on both copies, and their moved descriptions are equal field by field (the cylinder r = 7.8 on both). The rule was then written as designed, not loosened.
- **The claim on `booleanOfBodies` checked against the code** (`recompute/body-boolean.ts`): every face number of the tool is mapped to `firstFree + i` for the call, `onSurface` and the sheet check work on those numbers, and the result is mapped back. The step hands it `faceNames.length + added.length`, above every number the target or the tool can hold (a reused number is below `faceNames.length`, a new one below the first free one), so a number reused from copy 1 never meets the target's own in the kernel. Without the rule the scenario of the shared faces fails (one name twice in the table): checked by disabling the reuse.
- **The old build refuses the document.** The build of `9df785c` loads a combine with `tools: ["B", { copiesOf: "P" }]` as `features[4].tools[1]: a string is expected` (run on an extracted copy of that build), so no schema step.
- **Details the design left open, the simplest choice taken.**
  - The count of 1 with no other tool returns `ok` before the check of imported bodies, so an imported target with no copies is `ok` and unchanged too (the target is not changed; tested inside an insertion of a mesh body in `packages/engine/test/insert.test.ts`).
  - `bodyEntries` also refuses an entry that is neither a string nor an object ("a body ID or { copiesOf: "<pattern>" } is expected"), and the shape rules (an entry twice, a copy next to its set, the target in the set) are checked on a load too: they need no registry.
  - `namesBody(f, body)` counts a body as a copy of a named pattern when its local name is a number from 1 without leading zeros, as `createsBody` of the pattern reads it; it does not ask the document.
  - A reused number whose moved description differs was first `kernelFailure`; after the review of the implementation it is `invalidClearance` with `refs: [<the copy>, <the face>]` and the cure in the detail ("list these copies by their IDs in tools; each then has its own index"): the kernel did nothing wrong, and the clearance is what the entry cannot take. Reached by a real model: copies 10 mm apart and `combine { target: "close/1", tools: ["close/2"], keepTools: true }` before, which gives the side of copy 2 to copy 1 with the material on its other side; the same copies listed by their IDs are `ok`. A known limit of D82.
  - `looseTools` of D78 takes the target and the expanded body IDs (`looseTools(target, tools, bodies, after, idle, kernel)`) instead of the feature; a loose copy is named by its body ID, in the order of the expanded list.
  - `amongCopies(entries, body)` of `validation.ts` is the one test "is the body a copy of a pattern the entries name as a whole", used by the validator of the combine for its target.
- **Found in the app, not in the design.** The combine form had no `picks`, so the app handed every click in the view over without a pick and "a click on a body adds it to the tools" did nothing. The form now asks for a face (`picks: () => ({ faces: true })`), which makes the click of section 3 ("among all copies of <pattern>") reachable and the old toggling work again; the snapshot `combine-split.txt` records it.
- **Tests** as section 5 lists them: `packages/engine/test/combine.test.ts` (an entry of each kind, `featureRefs`, `bodyRefs`, `namesBody`, `copiesBody`, the round trips, a document of today, every refusal, a load with a copy next to its set, `moveFeature` both ways, `updateFeature` repeating a broken reference), `packages/engine/test/pattern.test.ts` (the kind `copies` in `requireRef`; `placesOf`), `packages/engine/test/insert.test.ts` (a stored document with `copiesOf` inside two insertions, a count of 1 and of 3, a host pattern with the ID of a suppressed pattern of the kit, the host refused `copiesOf` of an insertion; no kernel call), `packages/engine/test/loose-pieces.test.ts` (the new signature), `packages/scenarios/test/combine.test.ts` (the scenarios of the reduced compartments: the grid, the spoke, the loose copy, the broken references, `noEffect`, the intersection, the pin of the changed source, the names at two counts, the shared planar and round faces, copy 1 idle and copy 2 hitting, the differing surfaces), `packages/mcp/test/tools.test.ts`, `packages/app/test/app.test.ts` (snapshot `combine-split.txt`).
- **After the review of the implementation** (no serious defect): the differing surfaces are `invalidClearance` with the cure (above), the split form asks the view for a face too (the same gap since D56), the conventions sentence carries the rule on the source, and the reviewer's probes are pinned in `packages/scenarios/test/combine.test.ts` (features on the pocket of copy 1 over the counts 3→4→2→5→1→3 with and without a clearance; a circular pattern with faces shared by two copies; a copy split before the combine; an insertion on the real kernel).
