# M6: the offset of an outline as a sketch tool

Design of 2026-11-27 for the medium finding M6 of the Gridfinity session (backlog row "More sketch tools", the part "The offset of an outline"); revised the same day after the independent review (`docs/gridfinity/reviews/fable-C.md`) and after D75 landed (commit `2478272`). Decision number: `D7x`. State: designed, not implemented. Line numbers are those of `HEAD` at `2478272`.

**Straightforward: yes**, in the variant designed here, with three choices made in the design (no question for the owner):

1. **No constraint beyond those of D75.** The backlog row says the offset "may want a new constraint". D75 brought the one it wanted for lines: `distanceLineLine` holds a line of the copy parallel to its source at the distance, as one dimension. An arc shares the centre point of its source and gets its radius through tangency to its neighbours; a circle, or an arc with no tangent neighbour, gets a small gauge of existing constraints (below). A dimension of the difference of two radii would replace the gauge with one constraint, but it is a change of the catalog, the solver adapter, the analysis and the drawing of dimensions, so a point of its own; it goes to the backlog. The item is ordered after D75.
2. **Closed outlines of own lines, arcs and circles only.** An open or branching chain, a spline, a projected curve or a copy in the outline, an outline that crosses itself, two lines in one straight line, and two arcs that meet tangent are refused with a text that says why.
3. **One dimension where the geometry allows it, one per straight side otherwise.** The outline of a rounded rectangle or a slot gets one dimension; an outline with sharp corners gets one per stretch between sharp corners, all with the value given. One place to change such an outline is an expression over a parameter (`distance: "wall"`), which the summary of the tool says.

## 1. Goal and product view

A wall, a gasket groove or the lip of a lid is an outline and its offset. Today a sketch cannot hold both tied together, so the Gridfinity bin got its stacking lip as a second body from the offset of a profile (D44) and a combine. With the tool the two loops live in one sketch, the copy follows every change of the original and of the distance, and the ring between them is a region like any other.

## 2. What the code says today

- **The tools** are pure functions that return a batch of commands (`packages/engine/src/sketch-tools.ts:108` `SKETCH_TOOLS`, `:833` `sketchTool`). The inputs are checked against the catalog (`:382` `inputProblem`); the kinds this tool needs exist: `curve` (an own curve that is no copy and no spline, `:368`), `number` with `expression` (its value through `sizeOf`, `:439`) and `option`. A tool with much code lives in a module of its own (`sketch-cut.ts`, `sketch-project.ts`) and is one line of the catalog and of the table in `sketchTool` (`:837-845`).
- **The fillet** (`:656-771`) is the model for a tool that reads the document: it applies its commands in memory (`applyCommand`, `:731`), builds the sketch after the batch (`toolBase`, `packages/engine/src/references/world.ts:66`) and patches the features that read the sketch in the same batch (`:755-765`, through `profileSourceOf` of `sketch-cut.ts:54`).
- **The constraints** (`packages/engine/src/catalog.ts:133-228`). `distanceLineLine` (`:203`, D75) holds two lines parallel with their infinite lines a distance apart: two equations (`packages/engine/src/analysis.ts:241`), two primitives of the solver (`packages/solver-planegcs/src/index.ts:289`), so a `parallel` beside it is redundant. Its value is not signed (from 0); the analysis keeps the side the lines were drawn on, and the solver stays on it. Between two radii there is only `equalRadius` (`:186`); `distanceLineCircle` measures a line against a rim, not two radii on one centre.
- **A tangency of a line and an arc at a common end** is sent to the solver as "the radius to the common end is square to the line" (`packages/solver-planegcs/src/index.ts:433-442`), the form without a double root that the fillet relies on. A tangency of two arcs has no such form in the adapter (`tangent_aa`, `:446`).
- **The arithmetic of an offset** is there: `movedChain(chain, d, closed, move)` (`packages/engine/src/recompute/outline.ts:254`) moves a loop of exact curves (`OutlineCurve`, `packages/engine/src/sketch.ts:336`) to the right of its travel, every curve to one curve, neighbours joined at the intersection of their carriers, and refuses with a text that names the curves when an arc gets no radius, neighbours no longer meet or a curve has no length left. `touchingCurves` (`sketch.ts:1447`) says whether loops of exact curves touch or cross where they are not joined. `sketch-cut.ts` imports that module already (`inside`, `:24`), so the direction of the imports allows it.
- **A walk of a chain exists** inside the wall: `wallOfCurves` (`recompute/outline.ts:534`) places the curves at their joined vertices, refuses a curve with no length and an arc or a circle with no radius, finds a vertex where more than two curves meet, walks the chain and turns a closed one counter-clockwise by `areaOf` (`:62`).
- **Every bounded face of a sketch is a region named by its outer loop** (`sketch.ts:1410`), and a loop inside it is its hole without a change of the name. So the inside of a hole is a region too (the one a cut feature reads), and a closed curve added inside any region a feature reads changes that feature (measured below).
- **The app** has its own table of tools (`packages/app/src/sketch-tools/index.ts:23`); a tool that runs an engine tool is a file there (`fillet.ts`, 57 lines) and one line.
- **MCP.** The description of a tool is generated from the catalog, with one entry of the typed table of examples (`packages/mcp/src/api.ts:321` `TOOL_EXAMPLES`); `packages/mcp/test/tools.test.ts:213-245` runs every example. Three texts are written by hand and name tools: the summary of the section `sketch-tools`, which the index of `describe_api` prints (`api.ts:619`), the paragraph about tools that change features (`:621`), and the modelling texts of the profile offset (`:70`) and of the wall (`:72`).

**Claims of the backlog, checked.** `docs/backlog.md:150` says the offset inside the sketch "needs the solver": it needs no change of the solver, only constraints it has. The row "More sketch tools" (`:40`) and the note at `:323` still list the rectangle from the centre, which D73 implemented.

## 3. The design

### The tool

A module `packages/engine/src/sketch-offset.ts` (after `sketch-cut.ts` in the order of the imports; a row in the table of `docs/architecture/repository.md`), one entry `offset` of `SKETCH_TOOLS`, its line in `SketchToolInputs` and in the table of `sketchTool`.

```ts
offset: { curve: Id; distance: number | Expr; side?: 'outside' | 'inside' }
```

| Input | Kind | Meaning |
|---|---|---|
| `curve` | `curve` | Any curve of the outline. The tool takes the whole closed outline it belongs to |
| `distance` | `number`, `expression: true`, mm, above 0 | The distance of the copy from the outline; becomes the value of the dimensions |
| `side` | `option`, optional | `outside` (the default): the copy encloses the outline. `inside`: the outline encloses the copy. It is meant of the loop itself, whether it bounds material or a hole |

The sign is an option and not the sign of `distance` (as `profile/offset` of D44 has it) because the value of `distanceLineLine` cannot be negative: an expression such as `-wall` could not be stored in the dimension.

### Steps

1. **The outline.** The own curves with the construction flag of `curve` that are reached from it through joined ends (`pointJoins`: the same point, or a `coincident`) are handed to the chain builder of the wall, which is moved out of `wallOfCurves` into an exported function of `recompute/outline.ts` with no change of behaviour (the wall calls it; its texts take the word "wall" or "outline"). It gives the loop as `OutlineCurve` in the order of travel that runs counter-clockwise, or the refusals of the table below. The tool turns the list so that `curve` is first, and refuses an open chain and a loop that `touchingCurves([loop])` reports (it crosses or touches itself, so its inside means nothing).
2. **The geometry of the copy**: `movedChain(loop, side === 'outside' ? d : -d, true, move)`, with `d` the value of `distance`. Its refusals are the tool's, with `move.subject` "The offset of 7 mm to the inside" and `move.cure` "Give a smaller distance.". Then `touchingCurves([loop, copy])`: a copy that touches or crosses itself or its source is refused, whatever the state of the rest of the sketch.
3. **The joints** of the outline, each by the directions of travel of its two curves at the vertex: *tangent* when they agree within `ANGLE_TOLERANCE`, else *sharp*. A tangent joint of two lines or of two arcs is refused (below). A tangent joint whose two source curves no `tangent` constraint names is *unheld* (`ids.unheld`): it is tangent as drawn only. A *run* is a maximal stretch of curves joined tangent; in what is left a run alternates lines and arcs, and a run without a line is one arc.
4. **The entities.** One new point per vertex, at the corner `movedChain` gave. A line of the copy between the copies of its ends, in the direction of its source (`a` to `b`). An arc of the copy on **the centre point of its source** (the same ID, no constraint), from the copy of its start to the copy of its end. A circle on the centre point of its source with the new radius. The copies have the construction flag of their sources.
5. **The constraints**, which hold the copy with no freedom of its own and no surplus:

| What | Constraint |
|---|---|
| The first line of every run (in the order of the walk) | `distanceLineLine { a: <the copy>, b: <its source> }` with `distance` as its value. It holds the line parallel too. The arcs of the run get their radii through the tangencies |
| Every other line of a run | `parallel` with its source. In an outline with no sharp joint, not for the last line of the walk: the tangencies give its direction (with it the set has one constraint too many) |
| Every tangent joint | `tangent` between the two copies (a line and an arc at their common end) |
| A run that is one arc | A gauge: a new point `Q` on the copy (`pointOnCurve`), a construction line from the centre to `Q`, the start point `P` of the source arc held on that line (`pointOnCurve`), and `distance` between `P` and `Q` with `distance` as its value |
| A circle | A gauge without a line: a new point `P` on the source circle and a new point `Q` on the copy (`pointOnCurve` each), both level with the centre (`horizontalPoints` with the centre, D75), and `distance` between `P` and `Q` |

   The count holds for every outline: with n vertices the copy has 2n unknowns; the rule of each arc, the direction of each line, a `tangent` per tangent joint and one distance per run are 2n equations when a sharp joint exists, and 2n + 1 when none does, which is why the direction of one line is left out there.
6. **The check.** The batch is applied in memory (`applyCommand`) and the profile of the sketch after it is computed (`toolBase` with the new positions and radii, `sketchWorld`, `profileOf`, as the cuts do). When the profile was valid before and is not after, the tool refuses: "the copy would touch or cross <curve> …" with the place of `profileProblem` (`sketch.ts:1033`). In a sketch whose profile is invalid already only the test of step 2 runs: the copy against its source, not against the other curves.
7. **The features keep their bodies.** The batch adds exactly one region name, `{ outerLoop: <the curves of the copy> }`. When a point of the copy lay inside a region before the batch (`inside` of `recompute/outline.ts:78` over the exact loops of the profile before; a loop through a spline by its polyline), every feature whose profile lists that region gets the new region added (`updateFeature` with its list of regions, in the same batch, `ids.patched`). Without it an inside copy silently turns a plate into a frame.

### What it returns (`ids`)

| Name | Content |
|---|---|
| `sources` | The curves of the outline in the order of the walk, `curve` first |
| `curves` | The copies: `curves[i]` is the copy of `sources[i]` |
| `ring` | The outer loop of the two: `curves` with `outside`, `sources` with `inside`. The region between the outline and its copy, the wall or the groove, is `{ outerLoop: ring }`; the region inside the inner loop is named by the other list |
| `points` | The vertices of the copy: `points[i]` is the copy of the vertex where the walk enters `sources[i]` (empty for a circle) |
| `distances` | The dimensions that hold the distance: a `distanceLineLine` per run, the `distance` of a gauge. Change them all together (`setField` at `constraints/<id>/value`), or give `distance` as an expression |
| `constraints` | The other constraints the tool added: the parallels, the tangencies, those of the gauges |
| `helpers` | The points and construction lines of the gauges (empty when there is none) |
| `unheld` | The vertices of the source whose joint is tangent as drawn while no `tangent` constraint names its two curves. The copy is held tangent there; when the source stops being tangent the copy stays tangent and is no longer at the distance, with no message. Add a `tangent` to the source for each (empty when every such joint is held; a joint held tangent by other constraints is listed too) |
| `patched` | The features that read a region the copy lies in and were given the region of the copy, in the order of the timeline, so their bodies did not change |

### What is refused

| Case | Text (the gist) |
|---|---|
| The outline is open | "the outline of c1 is open at p3: an offset needs a closed outline" |
| Three or more curves at a vertex | "the outline of c1 branches at p3 (c1, c2, c7), and the tool cannot choose a way through: an outline with dividers has no one loop. Draw the loop in a sketch of its own, or project it there (projectSketch with `as: "own"`)" |
| A curve of the outline with no length, an arc with no radius | the texts of the chain builder, with "of the outline" |
| The outline crosses or touches itself | "the outline of c1 crosses itself (c2 and c5): it has no inside to offset" |
| A spline | named as `curve`: the refusal of the kind `curve`, which no tool takes a spline through. Elsewhere in the outline: "the outline of c1 passes the spline s1, which has no offset that is a curve of the sketch" |
| The outline closes only through a projected curve or a copy | as "open", with "projected curves and copies are not part of an outline here; draw an own outline over them (projectSketch with `as: "own"`)" |
| Two lines in one straight line joined at a point | "c2 and c5 lie in one straight line and meet at p4: the copy of p4 would have no place of its own; join them into one line first" |
| Two arcs that meet tangent (an oval, an S bend; also two arcs of one circle) | "c3 and c4 are arcs that meet tangent at p5: the solver does not hold such a joint of a copy when the distance changes" |
| An arc whose radius the distance uses up, neighbours that no longer meet, a curve with no length left | the texts of `movedChain` |
| The copy touches or crosses itself, its source, or another curve that forms regions | from steps 2 and 6 |
| `distance` that is an expression in error, or not above 0 | the text of `sizeOf` |
| The sketch is in conflict (`result.conflicting` is not empty) | "the sketch is in conflict: its positions are not a solution to copy; resolve the conflict first", as the cuts refuse it |

### Schema, recompute, names

No step of `UPGRADES`: the batch is existing commands (`addPoint`, `addCurve`, `addConstraint`, `updateFeature`). What D75 says of its kinds holds for a sketch with a copy: a build older than D75 refuses the document by the name of the constraint (`distanceLineLine`, `horizontalPoints`), and does not read it without them. The copies are ordinary own curves: their side faces are `side/<curve>`.

### The app (light)

A file `packages/app/src/sketch-tools/offset.ts` and its line in the table after `fillet`: `picks: 'curve'` with `eligible` letting own lines, arcs and circles through, one click, `atClick`. The options panel holds the distance (a number or an expression, as the radius of the fillet) and the side (two radio buttons). The click runs `sketchTool('offset', …)` and sends the batch with `host.run`, as the fillet does (the switch of construction curves does not apply: the copy follows its source). The status line says what was made, names the patched features, and says when joints are unheld. No preview of the copy while the pointer moves.

### MCP (`packages/mcp/src/api.ts`)

- **`TOOL_EXAMPLES` (`:321`)** gets `offset: { curve: 'c1', distance: 2, side: 'inside' }`, with the comment "the first line of the rectangle of its example; `distance: "wall"` with a parameter is the usual form". A number, because `tools.test.ts:213-245` runs every example in a document with no parameter; that test draws the rectangle first for `offset`, as it does for `fillet` (`:227`).
- **The index (`:619`)**: `'The tools of sketch_tool that draw (rectangle, polygon, fillet, projectSketch): …'` becomes `'The tools of sketch_tool that draw (rectangle, polygon, fillet, offset, projectSketch): …'`.
- **The paragraph on tools that change features (`:621`)**: after "…changes the features of the document that read them in the same batch (`updateFeature`);" add "the offset draws a copy of a closed outline held at a distance from it and adds the region of the copy to every feature that reads the region the copy lies in, so their bodies stay as they were;". The rest of the sentence ("its `ids` say which features it changed…") becomes "their `ids` say…".
- **The profile offset (`:70`)**: the end of the sentence about its errors, "(a smaller offset, a larger corner radius, or the moved outline drawn in the sketch)", becomes "(a smaller offset, a larger corner radius, or the moved outline drawn in the sketch with the sketch tool `offset`)", and one sentence follows it: "To hold an outline and its offset as two loops of one sketch, with the ring between them as a region of its own (a wall to extrude, a groove to cut, a lip), use the sketch tool `offset` instead of this field: the field moves the profile of one feature and leaves the sketch as it is."
- **The wall (`:72`)**: one sentence at its end: "A ring whose two sides should be curves of the sketch (to dimension against, to round, to read as regions) is drawn with the sketch tool `offset` and extruded as the region `{ outerLoop: ids.ring }`."
- The summary of the catalog entry carries the rest: the ties, what `distances` holds and the advice to give an expression, `ring`, `unheld`, `patched`, the refusals, and the limits of "Afterwards" below.

## 4. Edge cases

**The outline**

1. *One curve*: a circle. A copy on the same centre and a gauge of two points and five constraints, no line. Measured for radii 8 and 200 and distances 0.05 to 5, both sides.
2. *Two curves*: an arc and its chord. Two runs of one curve each: the line by its dimension, the arc by a gauge. Measured, both sides; the gauge point may lie beside the sweep of the copy (`pointOnCurve` holds a point on the whole circle of an arc).
3. *Many, all tangent* (a rounded rectangle, a slot): one run, one dimension.
4. *Many, all sharp* (a rectangle, a polygon): a `distanceLineLine` per side and nothing else.
5. *Mixed* (two of four corners rounded): two runs, two dimensions, the same whichever curve is named.
6. *A concave arc between sharp joints* (a rectangle with a dent): the arc is a run of its own with a gauge, and its radius shrinks with an outside copy. Measured, both sides.
7. *Vertices of two points joined by a `coincident`*: one vertex, one point in the copy.
8. *A construction outline*: copied as construction curves; no region, so no check of the profile and no patch.
9. *An under-determined source*: the copy adds no freedom and none is taken from the source.
10. *An outline with dividers* (the compartments of a bin, anything after `split`): it branches at every T and is refused; there is no input that chooses a loop. An explicit list of curves goes to the backlog.

**The features**

11. *A feature reads the region of the source and the copy is inside*: patched. Measured without the patch: a plate of 24 000 mm³ becomes a frame of 3 840 mm³ with no message, and an extrusion with `profile/offset: -1` and a taper goes into `invalidProfile` ("makes the curves … touch"). With the region of the copy added the body is the one of before in both cases (the same volume and number of faces).
12. *The source is the outline of a hole.* The inside of the hole is the region named by the hole's loop, which a cut feature typically reads: an `inside` copy lies in it, and that feature is patched. An `outside` copy lies in the material around the hole, so the features on that region are patched and keep the hole they had.
13. *The copy is outside an outermost outline*: no region held it, nothing is patched.
14. *A wall or a generated profile over the sketch*: reads curves, not regions; untouched.
15. *A suppressed feature, or one in error*: patched like any other; the patch is of the document.
16. *A mirror or pattern of the sketch that lists the outline*: the copy is not added to its sources (it is a new shape, not a piece of a listed curve). To repeat it too, add `ids.curves` to the entry (`updateExternal`). A copy of a mirror or pattern cannot be named as `curve` (the refusal of the kind `curve`).
17. *A later sketch that projects the outline*: unchanged; the copy is projected only when asked.

**Afterwards** (nothing keeps the copy an offset beyond its constraints; the summary says so, as the fillet's does)

18. *The distance changes* (a parameter, or `setField` on each of `ids.distances`): the copy follows. Changing one of several dimensions gives a copy with unequal distances, which is a valid sketch.
19. *The distance grows past what fits.* Measured: an inside copy of a rounded rectangle with corners of 6 mm is a `sketchConflict` at 6 and an invalid profile (no regions) at 7; an inside copy of a plain rectangle 60 × 40 is a `sketchConflict` at exactly 20 and **turns inside out at 25 with a valid profile and no message**; a circle whose radius was lowered to 0.8 under an inside copy at 1 folds through the centre to a radius of 0.2. Going back to a value that fits recovers each. A known limit, in the decision and in the summary.
20. *A value of 0 loses the side.* The copy lies on its source and the profile is invalid; measured on the rectangle, back at 3 one of the four lines returned on the outside (an invalid profile). The dimensions are not signed, so the side is the one of the last solution. Undo, or remove the copy and make it again.
21. *The source changes*: a dimension of the source moves the copy with it (measured). A corner of the source filleted later is not rounded in the copy: the topology of the copy is that of the moment it was made. A fillet, a trim or `setCurvePoint` on the copy leaves its dimension alone: `distanceLineLine` names the two lines, not a vertex of the copy.
22. *A source curve removed* (`removeEntity`): the constraints that name it go with it, and the copy stays as free geometry. *A source curve trimmed or split*: its constraints follow the rules of the cuts (D65, D75: the distance stays on the keeper); the copy is not cut.
23. *An unheld joint of the source stops being tangent.* Measured on a slot held by fixed points, with the centre of one arc moved by 1 and by 3 mm: the sketch stays solved with no conflict and no freedom, the copy stays a tangent slot around the moved centre, and the gap between the two arcs is 1.9 and then 1.2 mm against a dimension of 2. The count says why: the copy's system is square whatever the source does. Hence `ids.unheld` and its advice.
24. *An expression that fails later*: `invalidExpression` of the sketch, the last value kept, as for any dimension.
25. *The tool run twice with the same inputs*: the second copy lies on the first; refused by the check of the profile. *The tool run on a copy*: an offset of an offset, tied to the first copy.
26. *Undo*: one batch, one step, with the patches of the features in it.

## 5. Tests the implementation owes

- `packages/engine/test/sketch-offset.test.ts` (unit, no adapters): the walk (closed, open, a branch, a joined vertex, a circle, construction, a curve with no length, a loop that crosses itself), the runs, the commands and `ids` of each shape of section 4 with `ring` for both sides and `unheld` with and without a `tangent` on the source, every refusal with its text, the input checks of the catalog. The tests of the wall pass unchanged after its chain builder is moved out.
- `packages/scenarios/test/sketch-offset.test.ts` (real solver): for the seven shapes of the table of section 7, both sides: the sketch has the degrees of freedom it had, `diagnoseSketch` reports nothing redundant, the points of the copy are where the arithmetic puts them, and they follow a change of the parameter and of a dimension of the source. The patch: the plate of case 11, plain and with a profile offset and a taper; a cut that reads the inside of a hole (case 12). The measured limits of cases 19, 20 and 23 pinned as they are. One multi-step scenario: a tray whose wall is the region `{ outerLoop: ids.ring }` between an outline and its offset, with `wall` as a parameter stepped through three values (to be numbered in `docs/requirements.md`).
- `packages/mcp/test/tools.test.ts`: the example of `offset` with its rectangle drawn first (`:227`); the index of `describe_api` lists `offset`, and the texts of the profile offset and of the wall name the tool.
- `packages/app/test/sketch-tool-table.test.ts` (the list of tools) and `packages/app/test/sketch-tools.test.ts` (the click and the panel). The snapshots of `app.test.ts` change by the new button of the sketch bar; the commit says so.

## 6. Docs to update

- `docs/architecture/sketch.md`, "Sketch tools": a paragraph **Offset** with the table of constraints, the count and the measured limits. `docs/architecture/repository.md`: the row of `sketch-offset.ts`, and the chain builder in the row of `recompute/outline.ts`.
- `docs/ui/sketch.md`: the tool of the bar and its panel.
- `docs/decisions.md`: `D7x`, with the three choices at the top of this file, the measurements of section 7 and the known limits (cases 19, 20 and 23, the refusals of two tangent arcs, of collinear lines and of a branching outline).
- `docs/backlog.md`: the offset leaves the row "More sketch tools" (`:40`), and so does the rectangle from the centre, there and in the note at `:323`. New entries: a dimension of the gap between two round curves (the difference of radii) in place of the gauge; an offset of an explicit list of curves (a loop of an outline with dividers, such as the `outerLoop` of a region) and of an open chain; projected curves in the outline; a joint of two tangent arcs. The line "Deferred: … the offset as geometry inside the sketch" under "Profile offset" (`:150`) becomes done.
- `docs/requirements.md`: the scenario.

## 7. Risks and what to verify first

Measured on 2026-11-27 against the real solver at `2478272`, with a prototype of steps 1 to 5 built on `movedChain`, and thrown away. Each shape got an outside and an inside copy in one sketch; the distance was a parameter stepped through three values.

| Shape | Entities of one copy | Constraints of one copy |
|---|---|---|
| Rectangle 60 × 40 | 4 points, 4 lines | 4 `distanceLineLine` |
| Rounded rectangle, corners of 6 mm | 8 points, 8 curves | 1 `distanceLineLine`, 2 `parallel`, 8 `tangent` |
| Slot | 4 points, 4 curves | 1 `distanceLineLine`, 4 `tangent` |
| Rectangle with two round corners | 6 points, 6 curves | 2 `distanceLineLine`, 2 `parallel`, 4 `tangent` |
| Arc with its chord | 2 points, 2 curves; a gauge point and a construction line | 1 `distanceLineLine`; 2 `pointOnCurve`, 1 `distance` |
| Circle (radius 8 and 200) | 1 circle; 2 gauge points | 2 `pointOnCurve`, 2 `horizontalPoints`, 1 `distance` |
| Rectangle with a concave arc for one side | 4 points, 4 curves; a gauge point and a construction line | 3 `distanceLineLine`; 2 `pointOnCurve`, 1 `distance` |

For every row: the degrees of freedom of the sketch are those of before, `diagnoseSketch` reports no redundant and no removable constraint, the result of the solver lists none of the tool's constraints as redundant, and the points and radii of both copies are those of the arithmetic at every value of the distance (from 0.05 or 0.2 up to 5). The rectangle with two round corners gave the same set from each of three start curves.

| Other probe | Result |
|---|---|
| A distance on every line of a rounded rectangle (measured before D75, as `parallel` with `distancePointLine`, the two primitives `distanceLineLine` sends) | Solved, but `diagnoseSketch` calls 4 parallels and 4 dimensions redundant, 4 of them removable. Hence one distance per run |
| An oval of four tangent arcs | Solved when made; the solver calls three of its four tangencies redundant and a change of the distance ends in `sketchConflict`. Hence the refusal of two tangent arcs. A single such joint inside a run with lines was not probed; it is refused with the rest |
| The gauge of a circle as two points level with the centre, and as a construction line from the centre | Both hold; the design takes the first, which draws no line |
| The limits of cases 19, 20 and 23 | As written there |
| The region of the copy added to a feature | The body of before, also under a profile offset and a taper |

What the implementer verifies first: that moving the chain builder out of `wallOfCurves` leaves the tests of the wall unchanged; that the check of step 6 costs what a cut costs on a sketch of a few hundred curves (it computes one profile); and the wording of the summary against a run through MCP on the saved Gridfinity bin (the lip as two loops of the sketch of the wall).

Interaction with M3 (`docs/gridfinity/m3-region-per-loop.md`): if validity per connected part lands first, step 6 reads the faults of the part that holds the copy in place of the one flag; the refusal is the same.

## 8. Rejected alternatives

- **A new dimension, the difference of two radii.** One constraint in place of a gauge, and the right tool in the long run; but it touches `types.ts`, the catalog, the solver adapter, the analysis, `measure` and the drawing of dimensions in the app, with a full review of its own. The gauge needs nothing new and was measured to hold. Backlog.
- **`parallel` with `distancePointLine`** (the design before D75): two constraints where `distanceLineLine` is one, and a dimension that hangs on a vertex of the copy, which a later fillet or `setCurvePoint` on the copy moves.
- **`distanceLineCircle` for the gauge.** It is the gap of a line and a rim; tying two radii with it needs a construction line tangent to one circle and three more constraints to hold that line, more than the gauge.
- **One constraint "offset of" over a whole outline** (as Fusion and Onshape have): it does not fit the catalog, whose constraints have a fixed list of operands, and it would hide the count of equations from the analysis.
- **A distance on every line and a radius tie on every arc** (the uniform rule): redundant wherever joints are tangent, measured above; the surplus would show in every `get_sketch`.
- **Pruning a uniform set by the engine's analysis inside the tool**: gives the same set as the rule on the shapes probed, but a tool would have to build the input of the solver, which is the recompute's.
- **One dimension for a sharp outline through helpers** (a perpendicular construction line per side, all `equalLength`, as FreeCAD does): a point, a line and three constraints per side in place of one dimension. An expression gives the one place to change without them.
- **A signed `distance`** as `profile/offset` has it: the dimension cannot hold a negative value.
- **A walk of its own in the tool**: the wall has one; a second would differ from it in the cases neither tests.
- **Not patching the features** and only listing them: the measured result is a body that changes with no message, or a feature in error.
- **A frozen copy** (curves with plain dimensions): not an offset once anything changes, which is the point of the item.

## Review

The independent review (`docs/gridfinity/reviews/fable-C.md`, M6) had 3 major and 8 minor findings. All eleven are taken into the sections above; none is rejected. Two are taken with a difference:

- Finding 6 (reuse the wall's walk): the chain builder takes a list of curves, so the tool still collects the curves reached from `curve` before it calls it; that collection is what tells an outline that branches into curves outside the loop.
- Finding 1 (`ids.unheld`): "held" is read as "a `tangent` constraint names the two source curves". A joint held tangent by other constraints is listed too, and the summary says so; telling those apart would need the analysis, which a tool does not run.
