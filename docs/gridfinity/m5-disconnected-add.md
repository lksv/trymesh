# M5: a warning when added material is not joined to its target

Design of 2026-11-27 for the medium finding M5 of the Gridfinity session (backlog row "A warning when an added extrusion is not joined to its target"). Decision: [D78](../decisions.md#d78-added-material-apart-from-its-target). State: implemented 2026-11-27 (section "Implementation" at the end says what was measured and what was done differently); revised before that after two independent reviews (`docs/gridfinity/reviews/fable-B.md` and `opus-B.md`, section "Review" at the end). Line numbers are of the branch `gridfinity/medium` at `d9fa76d`.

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

- **Applying a tool** (`applyTool`, `packages/engine/src/recompute/services.ts:126-170`): one boolean per target, `union` for `add` (`:142`). A target whose volume did not change is `unchanged`; anything else replaces the body (`:160-161`). The answer is `Applied = { ok: true; model; unchanged }` (`packages/engine/src/recompute/state.ts:107`). The tool's faces carry the numbers from `first = model.faceNames.length` on (`:131`). An `add` has exactly one target (`packages/engine/src/types.ts:699`).
- **The result of a feature** (`toolResult`, `services.ts:188-196`): the one warning it knows is `noEffect`, with the unchanged targets in `refs`. An extrusion and a revolve that add or cut and a hole end here (`features/extrude.ts:110`, `features/revolve.ts:75`, `features/hole.ts:258`). It has the state before the step and the model after it, but not the kernel.
- **A pattern of features** (`features/pattern.ts:121-134`) applies every recipe per copy through the same `applyTool`, copy by copy and within a copy source by source, and lists the applications that changed nothing as `{ copy, feature, targets }` in one `noEffect`. The faces of a copy carry the tag `{ pattern, index }` (`features/hole.ts:249`, the same line of every build).
- **A combine** (`features/combine.ts:51-91`) calls `booleanOfBodies` (`recompute/body-boolean.ts:217-237`) for one tool after another on `current`. The face numbers of a tool are replaced for each call and put back after it, and two bodies of a model may share numbers (the two halves of a split), so a number does not say which operand a face came from once the step is over. Tools that changed nothing are `idle`, reported as `noEffect` with the tools in `refs` (`combine.ts:89`).
- **Warnings**: `WarningCode` (`types.ts:1803-1830`), their texts in `MESSAGE` (`services.ts:20-48`, a record over every `IssueCode`, so a code without a text does not compile), `issue(code, refs, detail)` (`:56`). The app prints the string refs of some codes as body names (`NAMED`, `packages/app/src/issue-text.ts:94`); MCP prints every issue with its refs (`packages/mcp/src/tools.ts:167`).
- **Connected pieces**: `pieceSolids` (`packages/engine/src/solid.ts:352-389`) groups the triangles of a mesh through shared edges, as the library's `decompose` does. They are pieces of the *surface* (shells): the wall of a closed cavity is a shell of its own, with a negative volume. On the saved bin it takes 5.7 ms (measured at `2478272`, where the bin had 22 836 triangles; on this branch it has 27 824).
- **Crumbs**: the adapter can leave closed shells of 4 to 6 triangles with a volume of 3e-9 mm³ or less (some exactly 0) in a valid flush union, up to 24 in one result (the review's probe, and [m8-flush-union-repro.md](m8-flush-union-repro.md), table b). A shell is therefore not yet a piece.
- **The kernel and what two solids share**: the port has no question about components and needs none. The verified `boolean('intersection', a, b)` answers what two solids share and gives a mesh without triangles for two that are apart, but may throw at flush faces. `intersectionAsComputed(a, b)` (`types.ts:1391-1411`, D50) is the second opinion for that case: "may hold more than they share, never less", so it "may only clear a pair". **D50 keeps it to one module**: "the collisions ask it when `boolean('intersection', a, b)` threw" (the port comment, which `describe_api` prints), `sharedBy` of `packages/engine/src/interference.ts:105-126` is "the only caller" ([ports.md](../architecture/ports.md), `:99`), and `packages/engine/test/modules.test.ts:116-121` holds it ("the intersection as computed is asked in interference.ts alone"); the owner approved the method for the collisions (`docs/decisions.md:61`). The same module has the test of the boxes (`boxesApart`, `:159`) and the threshold (`INTERFERENCE_THRESHOLD`, `:16`). Both kernel calls take a shell given as a mesh over the positions of the whole result (the first review's probe for the one as computed, this design's for both), so nothing has to be compacted. Measured on the bin of this branch (27 824 triangles) against a box of 5 mm: about 40 ms a call for either method, whether the box is far below the bin, in the air of a pocket, 0.002 mm above a floor or in a wall.
- **The query `body`** (`packages/engine/src/query/body.ts:116-162`, `BodyDescription` at `types.ts:2225-2232`): the volume, the bounds, the faces and the edges, kept by the mesh (`context.memo([result.solid], 'description', …)`, `:130`), so a body that did not change is not walked again. The answer is built in two places: whole (`:155`) and with a filter (`:160`). `get_body` prints it (`bodyDetail`, `packages/mcp/src/tools.ts:467`). Nothing says how many pieces a body is in.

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
3. shares nothing with `before`: the volume the two share is at most `INTERFERENCE_THRESHOLD`, the same threshold on the other side. It is measured the way the collisions measure a pair, in three steps (`sharesWith`, below): boxes that do not overlap share nothing, with no call of the kernel; else the verified intersection of the kernel; and only when that throws, the intersection as computed, which may only clear.

Condition 3 is the rule; 1 and 2 are what makes it cheap and safe. It tells a loose piece from a tool that swallowed a piece of the body whole (its faces are all new, and the body is inside it). Nothing is measured unless `after` has at least two shells that pass condition 1, so a step that joins costs one `pieceSolids` per changed body and no boolean. A piece beside, above or below the body is cleared by its box alone when the body as the step found it is joined; the kernel is asked only about a piece whose box overlaps the body's (in a pocket, in a cavity, around a pin, and beside a loose piece the body holds already, see the Implementation). At most `LOOSE_KERNEL_CHECKS` (30) pieces of a body are asked about in one step; the rest are counted in the detail as not measured. When both calls of the kernel throw, the shell is not reported: the warning never rests on a guess.

### The code

- **`interference.ts`**: `sharesWith(kernel: SolidKernel, a: Solid, b: Solid): number | undefined`, beside `sharedBy` and built like it: the boxes of the triangles of each (a shell lies over the positions of the whole result, so its box is taken from its triangles, not from the positions) by `boxesApart`: 0; else `Math.abs(volumeOf(kernel.boolean('intersection', a, b)))`; when that throws, `volumeOfPieces(kernel.intersectionAsComputed(a, b).unverified)`; when that throws too, `undefined`. **The intersection as computed stays asked in `interference.ts` alone**: D50's rule, the test of `modules.test.ts` and "the only caller is this module" hold as they are; the module gets a second use of it, by the same rule (asked only when the verified one threw, only to clear).
- **`services.ts`**: `loosePieces(kernel: SolidKernel, before: Solid, after: Solid, old: (face: number) => boolean): LoosePiece[]`, each `{ volume: number; at: Vec3; faces: number[] }` (the volume of the shell, the middle of its box, its face numbers). A shell is loose when `sharesWith(kernel, before, shell)` is a number at most the threshold. `services.ts` imports `interference.ts`, as `recompute/body-boolean.ts` does; `interference.ts` imports nothing of `recompute/`, so there is no cycle. No new function in `solid.ts`: `pieceSolids` over the whole result, once per step, is 5.7 ms on the bin.
- **`toolResult`** gains the kernel as an argument (its three callers have `deps.kernel`). For a recipe with the operation `add` and a target `t` that changed: `loosePieces(kernel, state.bodies[t], applied.model.bodies[t], (face) => face < state.faceNames.length)`. `applyTool` and `Applied` do not change.
- **`pattern.ts`** (a pattern of features): the loop notes the targets some `add` recipe changed. After the last copy, for each of them `loosePieces(kernel, state.bodies[t], model.bodies[t], (face) => face < state.faceNames.length)`: every face any copy made has a number from there on. The applications are named from the faces of the loose shells: a face `model.faceNames[n]` has the source in `feature` and the copy in its tag of this pattern. **Only applications whose recipe adds are named**: a loose piece that a cut of the same pattern trimmed holds faces of that cut too, and a cut added nothing. Where the faces of a shell name no adding application (every face of the piece was cut again), the adding applications of the copies its faces name that changed `t` are named.
- **`combine.ts`**: for a `union` in which a tool changed the target, after the last tool: `loosePieces(kernel, state.bodies[feature.target], current, (face) => onlyTarget.has(face))`, `onlyTarget` the face numbers the target had before the step and no tool has. A union makes no face number, so every face of a loose shell has the number of some tool, and the tools are named from them: **a tool is named when the shell holds a number that this tool alone has among the tools; where a shell holds no such number, every tool that has one of its numbers is named.** The limit is over-naming, in that second case only: two tools that share all their numbers (the two halves of a split, one touching the target and one apart) are both named. `booleanOfBodies` does not change.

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

Computed with `pieceSolids` inside the description the query keeps by the mesh, so it costs one pass the first time a body is asked for and nothing in a recompute. It is always there, also with the filters `feature` and `only`, like `volume`: the answer is built in two places (`body.ts:155` whole, `:160` filtered) and both carry it. The `returns` text of the query starts "`volume` (mm³), `pieces` (the number of separate pieces the body is in; 1 for a sound part), `bounds` …". `bodyDetail` of `packages/mcp/src/tools.ts` prints it in `get_body`; the generic query form of the app shows it with the rest of the answer. `get_model` does not get it: it would be a pass over every body at every call.

### Document, commands, schema

Nothing. No field, no command, no validation, no upgrade step (a warning is not stored).

### The app

- `packages/app/src/issue-text.ts:94`: `notJoined` joins `NAMED`, so the target and the tools are printed by their body names; the refs of a pattern are printed as for `noEffect` already ("whatever the issue is").
- No form changes. The model panel shows a warning of a feature as it shows `noEffect`.

### MCP: the sentences

- `describe_api` prints the comment of the code and of `BodyDescription`, and the port comment of `intersectionAsComputed` (`types.ts:1391-1393`), whose "the collisions ask it when `boolean('intersection', a, b)` threw, and it may only clear a pair" becomes "the collisions, and the check of a loose piece of the warning `notJoined`, ask it when `boolean('intersection', a, b)` threw, and it may only clear". `get_model` and `execute` print the warning with its refs (`issueInfo`); the comment above it at `tools.ts:173` names the new refs.
- **`CONVENTIONS`** of `packages/mcp/src/api.ts`, the paragraph "The ID of a body …" at `:57`, appended after its last sentence ("… the warning `noEffect` lists it in `refs`."): "An `add` whose tool does not touch its target still adds it, as a loose piece of the same body, and the feature warns `notJoined`. The warning is judged when that feature is done, so add pieces in an order in which each touches what is there; whether a later feature joined them shows in `pieces` of get_body."
- **`CONVENTIONS`**, the paragraph "Every body in get_model and get_body …" at `:58`, after its first sentence: "get_body also gives `pieces`, the number of separate pieces the body is in: 1 for a sound part."
- **`MODELLING`**, the paragraph of the pattern at `:104`, after the sentence about `noEffect`: "Copies whose added material ends apart from the body are listed in the warning `notJoined` in the same shape, judged once after all copies."
- **`MODELLING`**, the paragraph of the combine at `:111` (which carries the sentences of D76 about a refused union since `3b3b08b`; this one goes before them), after the sentence about `keepTools`: "A `union` whose tool does not touch the target once all tools are joined warns `notJoined` with that tool in `refs`."

## 4. Edge cases

| Case | Behaviour |
|---|---|
| The tool touches the target, overlaps it, or stands on it within the band of guarantee 3 | One shell: nothing is asked, no warning |
| The tool misses by more than the band | `notJoined`, the target in `refs`. Beside, above or below the body its box clears it; no call of the kernel |
| A grid of 10 × 10 bosses below the plate or past its edge (99 loose pieces) | Corrected by the measurement (Implementation): the boxes clear the copies only when the source boss is joined. A source boss that is itself loose below the plate is in the body the pattern starts from, its box spans the copies in its plane, and none is cleared, as for the same grid inside one large pocket. Without a bound that was 99 calls, about 30 ms each on a body of 23 000 triangles (2.9 s at every recompute of the pattern); with the bound 30 calls (0.9 s), the detail "at least 30 pieces …; 69 more pieces were not measured" |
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
| A pattern with cuts and adds | A cut of the pattern that trims a loose piece leaves it a shell of new faces: still judged, and `refs` name the add of that copy, not the cut. A cut that takes the old body apart leaves shells with old faces: not judged |
| A pattern whose source is `notJoined` | The source keeps its warning; the pattern is judged on its own result (a copy may land on the body, or the other way round) |
| A mirrored copy | `applyTool` turns the tool over first; the face numbers and tags are what they are |
| A pattern of bodies, a mirror of a body, an insertion | New bodies, no add: not judged. Warnings of the features of an inserted document are not repeated by `insertedIssues`, as today |
| A revolve that adds | Covered by `toolResult`. A full turn of a region with a hole has a cavity: its wall has a negative volume (condition 1) |
| A hole, a cut | Never judged (`operation === 'add'` only) |
| A combine `union`, a tool apart from the target | `notJoined` with the tool in `refs`, with `keepTools` true or false |
| A combine `union` with tools `[a, b]`, `a` touching only `b` and `b` the target, in either order | Judged after all tools: one piece, no warning (measured: one shell both ways) |
| A combine `union`, several tools, one apart at the end | That tool in `refs` |
| A combine whose tools share all the face numbers of a loose piece | The loose piece is found (condition 3 does not use numbers). No number in it is one tool's alone, so both tools are named: the limit of the naming. Tools with numbers of their own are named exactly. Corrected in the implementation: the two halves of a split are no example (they touch along the cut, and a gap between them gives one a face of its own); the test builds it with a union that keeps its tool (`A` takes a copy of `B` apart, then `[B, A]` joined to a target that `A` touches) |
| A combine whose tool shares numbers with the target (one half of a split the target, the other the tool, apart) | `onlyTarget` leaves out the shared numbers, so the tool's shell is a candidate; the old half has numbers of its own and is not asked about |
| A combine `difference` (also with a clearance) or `intersection` | Not judged |
| An extrusion `new` of several regions | Not judged: there is no target, and such a body is asked for. `pieces` shows it |
| The feature suppressed, in error, with a broken target, an imported target | No result, so no warning |
| The kernel refuses the verified intersection of condition 3 | The intersection as computed is asked, and may clear the shell (D50's rule) |
| The kernel refuses both | No warning for that shell (never a guess) |
| A closed hollow tool around the body that does not touch it | The filled outer shell holds the body, so condition 3 clears it: not reported (a limit; no extrusion makes such a tool, a revolve of a ring region can). `pieces` counts it |
| Preview, undo, the state `at` a feature | A warning of the step, like any other; `pieces` with `at` is the count there |
| The parts list, mass, print check | Unchanged: the body is one part of several pieces, as today |
| The Onshape converter | Reports features that are not `ok` in its notes (`tools/onshape/assembly.ts:83`, `convert.test.ts:50`); a converted part built bottom-up will show there |

## 5. Tests the implementation owes

- `packages/engine/test/loose-pieces.test.ts` (new), `loosePieces` and `sharesWith` on hand-made meshes with a stub kernel that counts the calls of `boolean` and of `intersectionAsComputed` apart: two boxes apart, one of old and one of new faces (loose; no call of either: the boxes); a new box inside the box of an old L-shaped body and apart from it (loose; one verified call, none as computed); the same with the verified call throwing (loose by the call as computed); both throwing (not loose); a shell of new faces the stub says holds 12 000 mm³ of the body (not loose); one shell only (no call); a crumb of new faces of 1e-9 mm³ beside a sound body (not loose, no call); a shell of new faces with a negative volume (no call). `packages/engine/test/modules.test.ts` stays as it is and passes.
- `packages/scenarios/test/not-joined.test.ts` (new), against the real adapters, the rows of the tables of sections 2 and 4: beside, above by 1 mm, by 0.002 mm and by 0.0001 mm, along an edge, at a vertex, at a face, around the plate, inside it, in a cavity, two regions of which one misses (the detail counts one), a second add that bridges (no warning on it, the first keeps its), a body of two pieces and a tool on one of them.
- The same file: a revolve that adds apart; a pattern of an add along a plate whose last copy passes the edge (`refs` `[{ copy, feature, targets }]`), the count lowered (no warning) and raised; a pattern with `noEffect` entries and `notJoined` entries, independent; a combine `union` with a tool apart, with `keepTools` true and false; tools `[a, b]` and `[b, a]` with `a` touching only `b` (no warning either way); three tools of which one is apart (only it in `refs`); the two halves of a split as tools, one apart (both named: the limit, pinned as such). A pattern of an add and a cut whose cut trims the loose copy: `refs` name the add only. A piece in a pocket of a body (its box inside the body's): warned, by the kernel.
- **The Gridfinity regression** in that file: three stacked adds from the bottom up warn on the first only, and a pattern of the three (2 × 1) does not warn; the same three from the top down do not warn at all; both give the same volume; `pieces` of the body is 2 `at` the first add and 1 at the end.
- `packages/scenarios/test/body-query.test.ts`: `pieces` is 1 for a block, 2 after an add apart, 1 for a body with a closed cavity, and present and the same with the filters `feature` and `only`.
- `packages/app/test/issue-text.test.ts`: the text with the body name; the refs of a pattern.
- `packages/mcp/test/tools.test.ts`: the warning with its refs in the answer of `execute` or `get_model`; `pieces` in `get_body`.
- **Existing tests.** A scenario that adds a piece apart on purpose turns from `ok` to `warning`. The implementer runs the whole suite once after the engine change, lists every test that changed, and for each either reorders the model or pins the warning; the list goes into the commit message. The reviewer found no candidate in three other saved models (a robot arm with 8 adds and a mirrored add, a planetary gearbox, a flange), so a handful at most is expected: **more than five changed test files stop the point for a second look at the rule**. The snapshots of `packages/app/test/app.test.ts` change only if one of their models has such an add, or prints the answer of the query `body`; the commit says which.

No numbered scenario of its own; `docs/requirements.md` gets none.

## 6. Docs to update

- `docs/architecture/recompute.md`: the code in the list of warnings, and the rule (judged once per step).
- `docs/architecture/extrude.md`: the table of results (the row beside "`add` adds nothing"), with the rule, the floor, the measurement and the limits.
- `docs/architecture/pattern.md` and `docs/architecture/combine.md`: judged after all copies and after all tools, and the refs; `docs/architecture/revolve.md`: one line.
- `docs/architecture/api.md`: `pieces` of the query `body`, and under "Interference" the second use of the measurement; `docs/ui/queries.md` if it lists the answer.
- `docs/architecture/ai.md:22`, the row of `get_body`: it lists what the tool prints and gets `pieces`.
- `docs/architecture/ports.md:99`: `sharedBy` is no longer "the only caller" but one of two functions of `interference.ts`, the only module; one line on `sharesWith` (the check of a loose piece asks the verified intersection first and the one as computed only when that threw, only to clear).
- `packages/engine/src/types.ts:1391-1393`, the port comment (the wording under "MCP").
- `docs/architecture/verification.md`, which lists the test files by area: `packages/engine/test/loose-pieces.test.ts` and `packages/scenarios/test/not-joined.test.ts`.
- `docs/ui/errors.md`: the row "`notJoined` (a warning) | move or lengthen the tool so that it reaches the body, or put the feature that joins it first | `updateFeature`, `moveFeature`".
- `docs/decisions.md`: D78 in the table and in full: the rule by what a piece holds and not by a count, judged once per step, why local in time and what `pieces` is for, why a union of a combine is in and a new body is out, and that D50's rule stands: the intersection as computed is still asked in `interference.ts` alone, now by the collisions and by this check, each only after the verified one threw.
- `packages/mcp/src/api.ts`: the four sentences of section 3, in `CONVENTIONS` (`:57`, `:58`) and `MODELLING` (`:104`, `:111`).
- `docs/backlog.md`: the row goes. A new row takes its place: "A `notJoined` withdrawn when a later feature joins the piece | **Why we want it:** a part built from the bottom up (the feet of the Gridfinity bin) keeps the warning on its first piece although the body is one piece at the end; today the author reorders the features or reads `pieces`. | It can be decided from the final mesh (the shell that holds the faces of the feature holds an older face too), but it makes the published warnings of a feature depend on the features after it, which nothing in the evaluator does: the result of a step is the state the next step starts from, and `getState(at)` would show the warning at the feature and not at the end. Needs a design: where the withdrawn form lives, the entries of a pattern, a body used up by a combine."

## 7. Risks and what was verified first

- **Probe (run, 2026-11-27, deleted; repeated by the reviewer):** the table of section 2, through the engine with the real adapters. A missed add is silent; the loose piece is a shell of tool faces only; the kernel joins within the band and not outside it; a swallowing tool gives a shell of tool faces too.
- **Probe (run, deleted; repeated by the reviewer):** the saved bin up to `feet`: `bin` is 1 shell after `bin`, 2 after `foot1` (427 054.8 and 1 059.1 mm³), 2 after `foot2`, 1 after `foot3` and after `feet`; both bodies of the whole model are 1 shell at the end. Judged per step, the warning lands on `foot1` only.
- **Probe (run, deleted):** a combine `union` of a plate with `[A, B]` and with `[B, A]`, `A` apart from the plate and `B` bridging them: one shell of 14 000 mm³ both ways. `pieceSolids` on the bin: 5.7 ms for 22 836 triangles (at `2478272`), on the baseplate 0.8 ms for 5 018.
- **The reviewer's probes:** `intersectionAsComputed(before, shell)` takes a shell over the positions of the whole result; crumbs of the adapter exist and are closed shells of 3e-9 mm³ or less.
- **Probe (run on this branch, deleted):** a plate 40 × 30 × 10 and an add beside it, touching it along one edge, and around it flush at the bottom; each shell of the result, as `pieceSolids` gives it (over the positions of the whole result), against the plate before the add. The verified intersection and the one as computed agree in every case and neither threw: 0 for the loose block (beside, and at the edge), 12 000 mm³ for the plate's own shell and for the one shell of the tool around it.
- **Probe (run on this branch, deleted):** the bin (27 824 triangles) against a box of 5 mm, the verified intersection and the one as computed: 49 and 36 ms far below the bin, 38 and 38 ms in the air of a pocket and 0.002 mm above its floor (both 0), 39 and 40 ms in a wall (both 31.25 mm³). Neither threw. So one loose piece that the boxes do not clear costs about 40 ms on a body of that size, and 99 of them about 4 s.
- **To measure first when implementing:** a pattern of 10 × 10 bosses below the bin (the boxes clear all) and inside one pocket of it (none cleared): the time of the pattern step with and without the test of the boxes. If the second case is felt in the app, the number of shells the kernel is asked about per step gets a bound and the message says how many were not measured; the design does not set one without the measurement.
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
- **A point-in-solid test instead of the kernel's intersection** for condition 3. It needs a point safely inside the body, away from the faces flush with the tool, and a ray test that is robust on them; the kernel's intersection, with the one as computed behind it, answers with a guarantee.
- **Asking the intersection as computed directly, in `services.ts`** (the first two forms of this design). It breaks D50's rule that one module asks it, which `modules.test.ts` pins and the owner approved for the collisions; and it skips the verified answer the kernel gives in every case measured.
- **Leaving out the union of a combine.** A union with a body apart is the same mistake, made by the same kind of author (OpenSCAD builds by `union()`), and it is one call of the same function.
- **Judging `new` with several regions.** Nothing was missed there: no target.
- **`pieces` on every body of the evaluation, or in `get_model`.** A pass over every body at every recompute or call; in the query it is paid once per mesh and only when asked.

## Review

The first independent review (`docs/gridfinity/reviews/fable-B.md`) found three major and four minor points. All are in the text above: the judgement once per step for a pattern and a combine (major 1), `pieces` in the query `body` and in the message (major 2), the volume floor (major 3), the top paragraph without the open question and the withdrawn variant as a backlog row (minor 4), `refs` holding only what has a loose piece (minor 5), the limit of five changed test files (minor 6), `pieceSolids` instead of a pass of its own (minor 7).

The second review (`docs/gridfinity/reviews/opus-B.md`) found one major and four minor points, all taken:

- Major 1: the measurement of condition 3 lives in `interference.ts` as `sharesWith` (the boxes, the verified intersection, the one as computed only when that throws), so D50's rule and `modules.test.ts` stay as they are; `ports.md`, the port comment and the text of D78 say so.
- Minor 1: the boxes clear a piece beside or below the body without the kernel; the cost of one that they do not clear is measured (40 ms on the bin) and the grid is the implementer's first measurement. A bound on the number of shells asked about is left to that measurement, not set here.
- Minor 2: the tools of a combine are named by the numbers one tool alone has, else every tool with a number of the shell; the limit is over-naming, and the fallback of the first revision, which could never fire, is gone. This also replaces the one point the first revision took another way than the first review (naming by an as-computed intersection per tool stays rejected: it would be a further call of the kernel for a name).
- Minor 3: a pattern names only applications that add.
- Minor 4: `ai.md`, `verification.md` and `ports.md` are in the docs list.
- The note on `pieces`: both places that build the answer of the query carry it.

## Implementation

Implemented 2026-11-27 as D78 on the branch `gridfinity/medium`, after the two measurements of section 7. What was measured and what was done differently:

- **The grid (section 7, first measurement).** No bin in the repository, so a body of the same order: a plate 220 × 220 × 20 with a pocket 200 × 200 from z 5 and 196 holes of radius 1.5 (22 764 triangles), a boss 5 × 5 × 4 and a pattern of it 10 × 10 at 18 mm (99 copies, all loose). The pattern step took about 17 s (99 unions). Without a bound the check took 2952 ms with the bosses below the plate and 2947 ms with them in the pocket; without the test of the boxes 2752 and 2915 ms (about 28 to 30 ms a call). **The boxes cleared none below the plate either**, against section 4: the body the pattern starts from holds the loose source boss, so its box spans the copies in that plane. Against the plate without the source boss the boxes cleared all 99 in 51 ms. So the boxes help only when the source is joined. Above a second, so a bound was added (`LOOSE_KERNEL_CHECKS` = 30 of `recompute/services.ts`): after 30 pieces of one body whose boxes overlap the body's, the others are not asked about, counted in `unmeasured`, and the detail reads "at least 30 pieces of 3000 mm³ together, the largest around (…); 69 more pieces were not measured (the kernel is asked about at most 30 per body, or refused)". Measured again: the check 899 ms below and 895 ms in the pocket, the pattern step about 15 s. Pieces the boxes clear do not count towards the bound; a piece whose two calls threw does, and it is counted among those not measured (after the review), so the loose pieces and the unmeasured add up to the pieces the boxes did not clear. When none of the measured pieces is loose, nothing is reported (never a guess).
- **Existing tests (second measurement).** Seven test files turned from `ok` to `warning`, two more than the limit of section 5. The point stopped for the second look; every one was a correct warning, no false alarm, so the rule stands. On purpose: `revolve.test.ts` (`takenByKernel` adds a box 500 mm away), `edge-blend-round-ends.test.ts` (pins and a post standing in a hole), `scenario17.test.ts` (`pin` in the void of a hole), `bodies.test.ts` (two cubes of 1 mm³ apart from a plate and a pin); these now assert the warning (status, code, refs) with a comment. **By accident, unnoticed until the warning:** `step0.test.ts` (a boss drawn at (2, 2) to (8, 8) on the bottom cap, whose sketch X runs along −X of the model, stood beside the plate at x −8 to −2), `gear.test.ts` (a boss on the mouth of a pocket of the same gear outline touches the housing only along the rim) and `upto.test.ts` (a post and a cover turned half a turn about the origin stood beside the box). Where the test pins nothing that depends on the place, the geometry was moved onto the body (the boss of the first test of `step0.test.ts`, the copy of the cover of `upto.test.ts`, now a linear pattern on the top of the box); where it does (the start cap of the boss of the second test of `step0.test.ts` is a face only while it is apart; the volumes of the gear boss; the length of a post under a tilted face), the geometry stays and the warning is asserted. In `edge-blend-round-ends.test.ts` the first two pins of R7 reach into the wall of the hole and are joined; the test now says which pin is apart. The app's snapshot `model.txt` shows `pieces` in the answer of the query body. The spike `spikes/edge-blend-round-ends.spike.ts` builds pins and a post in a hole at many places, joined or apart; its helper takes the warning of a pin apart as its one allowed issue.
- **Details the design left open.** `bodyPieces` (the shells above the threshold, shared by the check and `pieces`) and `boxOfTriangles` are exports of `interference.ts`, not of `solid.ts`. In a pattern, a piece whose faces name no adding application and whose copies have none either names every adding application of the target, so `refs` is never empty. In a combine only the tools that changed the target are candidates for naming (an idle tool is in `noEffect`, and it is not named: a tool that lands on its own copy in the target names the other tool only, which the test pins). `loosePieces` returns `{ pieces, unmeasured }`; the box of the body before is taken once per call and handed to `sharesWith` (its optional fourth argument). A union whose loose piece names no tool by its numbers names every tool that changed the target (after the review), as a pattern does, so `refs` is never empty.
- **Corrections of the text.** The table of section 4 on the grid below the plate and on the tools that share numbers (the halves of a split are no example) is corrected in place.

### Review of the implementation

An independent review of `b57dea8` probed about fifty cases with the real adapters and found no false warning, no missed loose piece and nothing serious. Its seven minor findings are fixed in the next commit: `ports.md` names the second use of the verified intersection; the comment of `looseTools` gives the construction of the test as the example of over-naming; the helper of `edge-blend-round-ends.test.ts` accepts only `ok` or exactly `notJoined` for its pins and post; a piece whose two calls the kernel refused counts among those not measured, and a single piece is not "together"; `looseTools` falls back to the tools that changed the target; the box of the body before goes to `sharesWith` once per call; the crumb of the stub test is the solid it measures. Its probes are pinned in `not-joined.test.ts` ("the probes of the review"): a pattern `[a, b]` whose copy of `a` only a later copy of `b` joins, a chain of copies, a mirror off the body, the floor at 0.0009 and 0.0011 mm³, bosses flush on a 7-sided prism, an add up to a tilted face, a tool sunk 0.0005 mm, a tool around the body flush nowhere, a tool on the floor of a cavity, and the bound in a real pattern (35 copies: 30 refs, 5 not measured).

