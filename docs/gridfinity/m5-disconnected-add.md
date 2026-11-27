# M5: a warning when added material is not joined to its target

Design of 2026-11-27 for the medium finding M5 of the Gridfinity session (backlog row "A warning when an added extrusion is not joined to its target"). Decision number: `D7x`. State: designed, not implemented; revised 2026-11-27 after the independent review (`docs/gridfinity/reviews/fable-B.md`, section "Review" at the end). Line numbers are of `master` at `2478272`.

**Straightforward: yes.** Decided here, no question for the owner:

1. **The warning is judged once, at the end of the step of a feature**, on the body as that feature leaves it, against the body as the feature found it. It does not look at later features. Inside one feature the order does not matter: a pattern is judged after all its copies, a combine after all its tools.
2. **The saved Gridfinity bin therefore warns on `foot1` and on nothing else** (measured): `foot1` (z 0 to 0.8) is added to `bin` (from z 4.75 up) and floats until `foot3` closes the gap. That is accepted: it is true when the feature is made, it is what a CAD user knows from a join that touches nothing, and the cure is cheap (the three feet reorder freely). The pattern `feet` does not warn: after each of its copies is complete the body is one piece.
3. **Whether the piece was joined later can be read**: the query `body` gains `pieces`, the number of separate pieces of a body, computed on demand. The message and the conventions for the AI name it.
4. A warning that is *withdrawn* when a later feature joins the piece is not built. It goes to the backlog as a row of its own (section 6).

Two deviations from the wording of the backlog row:

- Not "the number of connected pieces before and after": a count misses a tool that joins two pieces and adds a loose one, and reads a tool that swallows the body as a loose piece. The rule asks which pieces of the result hold nothing of the body as it was.
- Not only the extrusion: a revolve that adds, the copies of a pattern and the union of a combine are covered by the same function.

## 1. Goal and product view

An `add` that misses its target (a foot drawn a millimetre off, a boss on the wrong side of a plate) makes one body of two separate pieces and nothing says so; it shows later as a strange mass or a part that falls apart in the slicer. The warning names the mistake at the feature that made it, which matters most for an AI that does not see the model, and `pieces` lets it check the end state in one call.

## 2. What the code says today

- **Applying a tool** (`applyTool`, `packages/engine/src/recompute/services.ts:119-161`): one boolean per target, `union` for `add` (`:133`). A target whose volume did not change is `unchanged`; anything else replaces the body (`:150-151`). The answer is `Applied = { ok: true; model; unchanged }` (`packages/engine/src/recompute/state.ts:107`). The tool's faces carry the numbers from `first = model.faceNames.length` on (`:124`). An `add` has exactly one target (`packages/engine/src/types.ts:699`).
- **The result of a feature** (`toolResult`, `services.ts:178-186`): the one warning it knows is `noEffect`, with the unchanged targets in `refs`. An extrusion and a revolve that add or cut and a hole end here (`features/extrude.ts:110`, `features/revolve.ts:75`, `features/hole.ts:258`). It has the state before the step and the model after it, but not the kernel.
- **A pattern of features** (`features/pattern.ts:121-134`) applies every recipe per copy through the same `applyTool`, copy by copy and within a copy source by source, and lists the applications that changed nothing as `{ copy, feature, targets }` in one `noEffect`. The faces of a copy carry the tag `{ pattern, index }` (`features/hole.ts:249`, the same line of every build).
- **A combine** (`features/combine.ts:51-90`) calls `booleanOfBodies` (`recompute/body-boolean.ts:217-237`) for one tool after another on `current`. The face numbers of a tool are replaced for each call and put back after it, and two bodies of a model may share numbers (the two halves of a split), so a number does not say which operand a face came from once the step is over. Tools that changed nothing are `idle`, reported as `noEffect` with the tools in `refs` (`combine.ts:88`).
- **Warnings**: `WarningCode` (`types.ts:1802-1829`), their texts in `MESSAGE` (`services.ts:20-48`, a record over every `IssueCode`, so a code without a text does not compile), `issue(code, refs, detail)` (`:49`). The app prints the string refs of some codes as body names (`NAMED`, `packages/app/src/issue-text.ts:94`); MCP prints every issue with its refs (`packages/mcp/src/tools.ts:167`).
- **Connected pieces**: `pieceSolids` (`packages/engine/src/solid.ts:352-389`) groups the triangles of a mesh through shared edges, as the library's `decompose` does. They are pieces of the *surface* (shells): the wall of a closed cavity is a shell of its own, with a negative volume. On the saved bin (22 836 triangles) it takes 5.7 ms.
- **Crumbs**: the adapter can leave closed shells of 4 to 6 triangles with a volume of 3e-9 mm³ or less (some exactly 0) in a valid flush union, up to 24 in one result (the review's probe, and [m8-flush-union-repro.md](m8-flush-union-repro.md), table b). A shell is therefore not yet a piece.
- **The kernel**: the port has no question about components and needs none. `intersectionAsComputed(a, b)` (`types.ts:1391-1411`, D50) gives what two solids share, "may hold more than they share, never less", and "two solids that are apart give a mesh without triangles": it "may only clear a pair", which is the question here. It takes a shell given as a mesh over the positions of the whole result (the review's probe: 0 for loose pieces, 12 000 mm³ for a tool that swallows the plate), so nothing has to be compacted.
- **The query `body`** (`packages/engine/src/query/body.ts:116-161`, `BodyDescription` at `types.ts:2224-2231`): the volume, the bounds, the faces and the edges, kept by the mesh (`context.memo([result.solid], 'description', …)`), so a body that did not change is not walked again. `get_body` prints it (`bodyDetail`, `packages/mcp/src/tools.ts:467`). Nothing says how many pieces a body is in.

**The claims of the backlog row, measured** (a plate 40 × 30 × 10 and a block added to it; repeated by the reviewer, who added the last two rows):

| The block | Today | Shells of the body after it |
|---|---|---|
| on the plate | `ok` | 1, body and tool faces mixed |
| 1 mm beside the plate, 1 mm above it | `ok`, no warning (confirmed) | 2: the plate (body faces only), the block (tool faces only) |
| 0.0001 mm above (inside the band of guarantee 3) | `ok` | 1: the kernel joins it |
| 0.002 mm above (outside the band) | `ok` | 2 |
| touching the plate along one edge, or at one vertex | `ok` | 2 |
| touching it at a whole face | `ok` | 1 |
| around the whole plate (also flush at the bottom) | `ok` | 1, **tool faces only** |
| inside the plate | `warning: noEffect` | 1 |
| in a closed cavity of the body | `ok` | a shell more, tool faces only, sharing nothing |

So "the number of pieces went up" is the usual sign, and a piece of tool faces only is a sharper one, but a tool that swallows the body leaves a piece of tool faces only too. What decides is whether the piece holds anything of the body as it was.

## 3. The design

### The rule

A step that added material to a body is judged once, when the step is done: `before` is the body as the step found it, `after` the body as it leaves it. A **loose piece** is a shell of `after` (`pieceSolids`) that

1. has a volume above `INTERFERENCE_THRESHOLD` (0.001 mm³): a wall of a cavity has a negative volume and a crumb of the kernel next to none, and neither is a piece;
2. has no face that only `before` can have given it (the callers say which faces those are, below). This costs nothing and keeps the kernel from being asked about the pieces a body had already;
3. shares nothing with `before`: `volumeOfPieces(kernel.intersectionAsComputed(before, shell).unverified) ≤ INTERFERENCE_THRESHOLD`, the same threshold on the other side.

Condition 3 is the rule; 1 and 2 are what makes it cheap and safe. It tells a loose piece from a tool that swallowed a piece of the body whole (its faces are all new, and the body is inside it). Nothing is asked of the kernel unless `after` has at least two shells that pass condition 1, so a step that joins costs one `pieceSolids` per changed body and no boolean. When the kernel throws, the shell is not reported (the port's guarantee is one-sided: the mesh may clear a pair, never convict it).

### The code

- **`services.ts`**: `loosePieces(kernel: SolidKernel, before: Solid, after: Solid, old: (face: number) => boolean): LoosePiece[]`, each `{ volume: number; at: Vec3; faces: number[] }` (the volume of the shell, the middle of its box, its face numbers). It catches what the kernel throws. No new function in `solid.ts`: `pieceSolids` over the whole result, once per step, is 5.7 ms on the bin.
- **`toolResult`** gains the kernel as an argument (its three callers have `deps.kernel`). For a recipe with the operation `add` and a target `t` that changed: `loosePieces(kernel, state.bodies[t], applied.model.bodies[t], (face) => face < state.faceNames.length)`. `applyTool` and `Applied` do not change.
- **`pattern.ts`** (a pattern of features): the loop notes the targets some `add` recipe changed. After the last copy, for each of them `loosePieces(kernel, state.bodies[t], model.bodies[t], (face) => face < state.faceNames.length)`: every face any copy made has a number from there on. The applications are named from the faces of the loose shells: a face `model.faceNames[n]` has the source in `feature` and the copy in its tag of this pattern.
- **`combine.ts`**: for a `union` in which a tool changed the target, after the last tool: `loosePieces(kernel, state.bodies[feature.target], current, (face) => onlyTarget.has(face))`, `onlyTarget` the face numbers the target had before the step and no tool has. The tools are named from the faces too: a tool whose body (before the step) has a face number of a loose shell. Where that names none (the numbers are shared with the target, the halves of a split), the tools that changed the target are named. `booleanOfBodies` does not change.

### The warning

```ts
// The material a feature added is not joined to the body: after the feature a piece of the body
// (above 0.001 mm³) holds nothing of the body as it was before it. It touches it nowhere, or only
// along an edge or at a point, so the body is in separate pieces.
// - An extrusion and a revolve with the operation `add`: `refs` is the target.
// - A pattern of them: `{ copy, feature, targets }` for every application whose material is in
//   such a piece, judged once after all copies.
// - A combine `union`: the tools whose material is in such a piece, judged once after all tools.
// The message says how many pieces, their volume and where the largest is. It is judged when the
// feature is done and not again: a piece that a later feature joins is still reported here, so add
// pieces in an order in which each touches what is there. `pieces` of the query `body` says how
// many pieces a body is in at the end (or at a feature, with `at`). Not reported: a new body of
// several regions, a cut that takes a body apart, a tool that holds the body whole.
| 'notJoined'
```

- `MESSAGE.notJoined`: "The added material is not joined to the body: a piece of it touches the body nowhere (or only along an edge or at a point), so the body is in separate pieces after this feature. If a later feature joins them, `pieces` of the query body is 1 at the end; put that feature first to clear this warning."
- The detail, from the loose pieces: "1 piece of 125 mm³ around (12.5, 12.5, 13.5)"; for several "3 pieces of 3180 mm³ together, the largest around (…)"; numbers to four significant digits.
- `refs` hold only what has a loose piece: the target of an add (it has one target), the applications of a pattern (in the order of the copies, then of the sources), the tools of a combine (in the order of `tools`).
- The status of the feature is `warning`. The body is what it is today, one body of several pieces: no geometry, no name and no later feature changes.

### The query `body`: `pieces`

```ts
export interface BodyDescription {
  …
  pieces: number; // separate pieces of the body: its closed shells of more than 0.001 mm³ (not the wall of a cavity, not a crumb); 1 for a sound part
}
```

Computed with `pieceSolids` inside the description the query keeps by the mesh, so it costs one pass the first time a body is asked for and nothing in a recompute. It is always there, also with the filters `feature` and `only`, like `volume`. The `returns` text of the query starts "`volume` (mm³), `pieces` (the number of separate pieces the body is in; 1 for a sound part), `bounds` …". `bodyDetail` of `packages/mcp/src/tools.ts` prints it in `get_body`; the generic query form of the app shows it with the rest of the answer. `get_model` does not get it: it would be a pass over every body at every call.

### Document, commands, schema

Nothing. No field, no command, no validation, no upgrade step (a warning is not stored).

### The app

- `packages/app/src/issue-text.ts:94`: `notJoined` joins `NAMED`, so the target and the tools are printed by their body names; the refs of a pattern are printed as for `noEffect` already ("whatever the issue is").
- No form changes. The model panel shows a warning of a feature as it shows `noEffect`.

### MCP: the sentences

- `describe_api` prints the comment of the code and of `BodyDescription`. `get_model` and `execute` print the warning with its refs (`issueInfo`); the comment above it at `tools.ts:173` names the new refs.
- **`CONVENTIONS`** of `packages/mcp/src/api.ts`, the paragraph "The ID of a body …" at `:57`, appended after its last sentence ("… the warning `noEffect` lists it in `refs`."): "An `add` whose tool does not touch its target still adds it, as a loose piece of the same body, and the feature warns `notJoined`. The warning is judged when that feature is done, so add pieces in an order in which each touches what is there; whether a later feature joined them shows in `pieces` of get_body."
- **`CONVENTIONS`**, the paragraph "Every body in get_model and get_body …" at `:58`, after its first sentence: "get_body also gives `pieces`, the number of separate pieces the body is in: 1 for a sound part."
- **`MODELLING`**, the paragraph of the pattern at `:104`, after the sentence about `noEffect`: "Copies whose added material ends apart from the body are listed in the warning `notJoined` in the same shape, judged once after all copies."
- **`MODELLING`**, the paragraph of the combine at `:111`, after the sentence about `keepTools`: "A `union` whose tool does not touch the target once all tools are joined warns `notJoined` with that tool in `refs`."

## 4. Edge cases

| Case | Behaviour |
|---|---|
| The tool touches the target, overlaps it, or stands on it within the band of guarantee 3 | One shell: nothing is asked, no warning |
| The tool misses by more than the band | `notJoined`, the target in `refs` |
| The tool touches only along an edge or at a vertex | Two shells that share no volume: `notJoined` ("or only along an edge or at a point") |
| A profile of several regions, some on the target and some off | `notJoined`; the detail counts the loose ones only |
| The tool holds the target whole (a larger block around it, also flush on one side) | One shell, or a shell of new faces that holds the body: condition 3 clears it; no warning |
| The tool holds one piece of a body of two and misses the other | The same: not loose |
| The tool lies inside the target | `noEffect` as today (the volume did not change); never both warnings for one target |
| The tool lies in a closed cavity of the target | A loose piece inside the body: `notJoined`, rightly |
| A crumb of the kernel in a correct add (a shell of a few triangles, 3e-9 mm³) | Below the floor of condition 1: not a piece, not counted by `pieces` either |
| A real loose piece under 0.001 mm³ | Not reported: below what the collisions call nothing |
| The target is in several pieces already (an earlier `notJoined`, a cut that took it apart) | Their shells have faces of the body before the step (condition 2) and are not asked about; a tool that touches any of them is joined |
| A later feature joins the loose piece (the feet of the bin) | The earlier feature keeps its warning; the later ones have none (`foot2` lands on `foot1`, which is the body by then); `pieces` of the body is 1 at the end and 2 `at` the earlier feature |
| A later cut removes the loose piece | The warning stays on the feature that added it; it was true there |
| A pattern of several sources that only together reach the body (the pattern `feet`: three stacked adds per copy) | Judged after all copies: one piece, no warning |
| A pattern whose copy passes the edge of a plate | `notJoined` with `{ copy, feature, targets }` of that copy; it goes when the count takes the copy away, and when a later copy of the same pattern lands on it and on the body |
| A pattern with cuts and adds | A cut of the pattern that trims a loose piece leaves it a shell of new faces: still judged. A cut that takes the old body apart leaves shells with old faces: not judged |
| A pattern whose source is `notJoined` | The source keeps its warning; the pattern is judged on its own result (a copy may land on the body, or the other way round) |
| A mirrored copy | `applyTool` turns the tool over first; the face numbers and tags are what they are |
| A pattern of bodies, a mirror of a body, an insertion | New bodies, no add: not judged. Warnings of the features of an inserted document are not repeated by `insertedIssues`, as today |
| A revolve that adds | Covered by `toolResult`. A full turn of a region with a hole has a cavity: its wall has a negative volume (condition 1) |
| A hole, a cut | Never judged (`operation === 'add'` only) |
| A combine `union`, a tool apart from the target | `notJoined` with the tool in `refs`, with `keepTools` true or false |
| A combine `union` with tools `[a, b]`, `a` touching only `b` and `b` the target, in either order | Judged after all tools: one piece, no warning (measured: one shell both ways) |
| A combine `union`, several tools, one apart at the end | That tool in `refs` |
| A combine whose tool and target share face numbers (the halves of a split joined again with a third body apart) | The loose piece is found (condition 3 does not use numbers); the tool is named by its numbers where they tell, else all tools that changed the target are named |
| A combine `difference` (also with a clearance) or `intersection` | Not judged |
| An extrusion `new` of several regions | Not judged: there is no target, and such a body is asked for. `pieces` shows it |
| The feature suppressed, in error, with a broken target, an imported target | No result, so no warning |
| The kernel refuses the measurement of condition 3 | No warning for that shell (never a guess) |
| A closed hollow tool around the body that does not touch it | The filled outer shell holds the body, so condition 3 clears it: not reported (a limit; no extrusion makes such a tool, a revolve of a ring region can). `pieces` counts it |
| Preview, undo, the state `at` a feature | A warning of the step, like any other; `pieces` with `at` is the count there |
| The parts list, mass, print check | Unchanged: the body is one part of several pieces, as today |
| The Onshape converter | Reports features that are not `ok` in its notes (`tools/onshape/assembly.ts:83`, `convert.test.ts:50`); a converted part built bottom-up will show there |

## 5. Tests the implementation owes

- `packages/engine/test/loose-pieces.test.ts` (new), `loosePieces` on hand-made meshes with a stub kernel that counts its calls: two boxes apart, one of old and one of new faces (loose; one call); the same in one shell (no call); a crumb of new faces of 1e-9 mm³ beside a sound body (not loose, no call); a shell of new faces with a negative volume (no call); a shell of new faces the stub says holds 12 000 mm³ of the body (not loose); the stub throwing (not loose).
- `packages/scenarios/test/not-joined.test.ts` (new), against the real adapters, the rows of the tables of sections 2 and 4: beside, above by 1 mm, by 0.002 mm and by 0.0001 mm, along an edge, at a vertex, at a face, around the plate, inside it, in a cavity, two regions of which one misses (the detail counts one), a second add that bridges (no warning on it, the first keeps its), a body of two pieces and a tool on one of them.
- The same file: a revolve that adds apart; a pattern of an add along a plate whose last copy passes the edge (`refs` `[{ copy, feature, targets }]`), the count lowered (no warning) and raised; a pattern with `noEffect` entries and `notJoined` entries, independent; a combine `union` with a tool apart, with `keepTools` true and false; tools `[a, b]` and `[b, a]` with `a` touching only `b` (no warning either way).
- **The Gridfinity regression** in that file: three stacked adds from the bottom up warn on the first only, and a pattern of the three (2 × 1) does not warn; the same three from the top down do not warn at all; both give the same volume; `pieces` of the body is 2 `at` the first add and 1 at the end.
- `packages/scenarios/test/body-query.test.ts`: `pieces` is 1 for a block, 2 after an add apart, 1 for a body with a closed cavity, present with the filters.
- `packages/app/test/issue-text.test.ts`: the text with the body name; the refs of a pattern.
- `packages/mcp/test/tools.test.ts`: the warning with its refs in the answer of `execute` or `get_model`; `pieces` in `get_body`.
- **Existing tests.** A scenario that adds a piece apart on purpose turns from `ok` to `warning`. The implementer runs the whole suite once after the engine change, lists every test that changed, and for each either reorders the model or pins the warning; the list goes into the commit message. The reviewer found no candidate in three other saved models (a robot arm with 8 adds and a mirrored add, a planetary gearbox, a flange), so a handful at most is expected: **more than five changed test files stop the point for a second look at the rule**. The snapshots of `packages/app/test/app.test.ts` change only if one of their models has such an add, or prints the answer of the query `body`; the commit says which.

No numbered scenario of its own; `docs/requirements.md` gets none.

## 6. Docs to update

- `docs/architecture/recompute.md`: the code in the list of warnings, and the rule (judged once per step).
- `docs/architecture/extrude.md`: the table of results (the row beside "`add` adds nothing"), with the rule, the floor, the measurement and the limits.
- `docs/architecture/pattern.md` and `docs/architecture/combine.md`: judged after all copies and after all tools, and the refs; `docs/architecture/revolve.md`: one line.
- `docs/architecture/api.md`: `pieces` of the query `body`; `docs/ui/queries.md` if it lists the answer.
- `docs/ui/errors.md`: the row "`notJoined` (a warning) | move or lengthen the tool so that it reaches the body, or put the feature that joins it first | `updateFeature`, `moveFeature`".
- `docs/decisions.md`: `D7x` in the table and in full: the rule by what a piece holds and not by a count, judged once per step, why local in time and what `pieces` is for, why a union of a combine is in and a new body is out.
- `packages/mcp/src/api.ts`: the four sentences of section 3, in `CONVENTIONS` (`:57`, `:58`) and `MODELLING` (`:104`, `:111`).
- `docs/backlog.md`: the row goes. A new row takes its place: "A `notJoined` withdrawn when a later feature joins the piece | **Why we want it:** a part built from the bottom up (the feet of the Gridfinity bin) keeps the warning on its first piece although the body is one piece at the end; today the author reorders the features or reads `pieces`. | It can be decided from the final mesh (the shell that holds the faces of the feature holds an older face too), but it makes the published warnings of a feature depend on the features after it, which nothing in the evaluator does: the result of a step is the state the next step starts from, and `getState(at)` would show the warning at the feature and not at the end. Needs a design: where the withdrawn form lives, the entries of a pattern, a body used up by a combine."

## 7. Risks and what was verified first

- **Probe (run, 2026-11-27, deleted; repeated by the reviewer):** the table of section 2, through the engine with the real adapters. A missed add is silent; the loose piece is a shell of tool faces only; the kernel joins within the band and not outside it; a swallowing tool gives a shell of tool faces too.
- **Probe (run, deleted; repeated by the reviewer):** the saved bin up to `feet`: `bin` is 1 shell after `bin`, 2 after `foot1` (427 054.8 and 1 059.1 mm³), 2 after `foot2`, 1 after `foot3` and after `feet`; both bodies of the whole model are 1 shell at the end. Judged per step, the warning lands on `foot1` only.
- **Probe (run, deleted):** a combine `union` of a plate with `[A, B]` and with `[B, A]`, `A` apart from the plate and `B` bridging them: one shell of 14 000 mm³ both ways. `pieceSolids` on the bin: 5.7 ms for 22 836 triangles, on the baseplate 0.8 ms for 5 018.
- **The reviewer's probes:** `intersectionAsComputed(before, shell)` takes a shell over the positions of the whole result; crumbs of the adapter exist and are closed shells of 3e-9 mm³ or less.
- **Existing tests turning to `warning`**: section 5, with its limit.
- Review depth: new geometry and a heuristic, so a **full** review.

## 8. Rejected alternatives

- **A count of pieces before and after** (the row's wording). Wrong for a tool that joins two pieces and adds a loose one (the count stays), for a body with a cavity or a crumb (shells are not pieces), and for a tool that swallows the body.
- **Judging every application of a pattern and every tool of a combine by itself** (the first form of this design). The warnings then depend on the order inside one feature: the pattern `feet` warned five times on a body that is one piece after each copy, and a combine with `[a, b]` warned where `[b, a]` did not. The message's cure (put the joining feature first) names nothing an author can move there.
- **A warning withdrawn when a later feature joins the piece.** The backlog row of section 6.
- **An error instead of a warning.** A body of two pieces is legal and some models pass through it (the feet); an error would stop them.
- **A new body for the loose piece** (as Fusion does). The number of bodies of a model would depend on a millimetre of geometry, and every later reference to the target would mean less than it says.
- **Asking the kernel for components** (a method of the port over the library's `decompose`). The engine counts shells itself, and what is needed is not the count but what a shell holds.
- **A pass of its own over the tool's triangles only** (`ownPieces` of the first form). It saved the pass over the whole result per application; judged once per step, `pieceSolids` is 5.7 ms on the bin.
- **A point-in-solid test instead of the kernel's intersection** for condition 3. It needs a point safely inside the body, away from the faces flush with the tool, and a ray test that is robust on them; the port's as-computed intersection gives the one-sided answer with its guarantee.
- **Leaving out the union of a combine.** A union with a body apart is the same mistake, made by the same kind of author (OpenSCAD builds by `union()`), and it is one call of the same function.
- **Judging `new` with several regions.** Nothing was missed there: no target.
- **`pieces` on every body of the evaluation, or in `get_model`.** A pass over every body at every recompute or call; in the query it is paid once per mesh and only when asked.

## Review

The independent review (`docs/gridfinity/reviews/fable-B.md`) found three major and four minor points. All are in the text above: the judgement once per step for a pattern and a combine (major 1), `pieces` in the query `body` and in the message (major 2), the volume floor (major 3), the top paragraph without the open question and the withdrawn variant as a backlog row (minor 4), `refs` holding only what has a loose piece (minor 5), the limit of five changed test files (minor 6), `pieceSolids` instead of a pass of its own (minor 7).

One point is taken another way than the review proposes:

- Major 1, naming the tools of a combine "by an as-computed intersection with the loose shell, or … only the place": they are named from the face numbers of the loose shell, with all tools that changed the target as the fallback. It needs no further boolean, and the numbers fail to tell only where a tool and the target share them (the halves of a split), where the fallback still names a true superset.
