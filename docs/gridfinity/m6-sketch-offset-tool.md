# M6: the offset of an outline as a sketch tool

Design of 2026-11-27 for the medium finding M6 of the Gridfinity session (backlog row "More sketch tools", the part "The offset of an outline"); revised the same day after two independent reviews (`docs/gridfinity/reviews/fable-C.md`, `docs/gridfinity/reviews/opus-C.md`) and after D75 landed (commit `2478272`), and again after the full review of the implementation. Decision number: D81. State: implemented as D81; the hold of the first design (section "Implementation") was replaced by the hold of sections 3 to 8 after the review of the implementation, as the section "Revision after the review of the implementation" lists and the section "Implementation of the revision" reports. Line numbers are those of `HEAD` at `d9fa76d`; those of the last section are of `4f06419`.

**Straightforward: yes for outlines whose lines are held horizontal or vertical (with or without round corners) and for circles; the tilted outlines work with more helpers and fail earlier, always with a message.** Four choices are made in the design (no question for the owner):

1. **Nothing silent.** The review of the implementation measured copies on the wrong side of their source, or off their distance, with a valid profile and every feature `ok`, after ordinary changes of a parameter. The requirement of this revision: after a large single step (a dimension of the outline, several together, the outline moved, the distance) the copy is right, or the sketch says that it is not (a conflict, an invalid profile). The sweep of section 7 is the measure and becomes a test. One limit is left, and it is named (case 20).
2. **Every curve of the copy is held by its own source, by oriented constraints.** No constraint beyond those of D75 is needed, but `distanceLineLine` is not used: it has no sign. A line is held by an oriented distance of its own (`verticalDistance` or `horizontalDistance` where its source is held to an axis, else a `distance` along a construction line whose direction an `angle` holds), a tangent joint by the normal of its line, an arc by its two ends, a circle by a gauge held to the X axis. There are no runs and no chains of tangencies: nothing of the copy is placed through another curve of the copy.
3. **Closed outlines of own lines, of arcs joined tangent to lines at both ends, and circles.** Refused with a text that says why: an arc that meets a line or another arc in a corner (new: the copy of such a corner has two places and no constraint chooses between them), two arcs that meet tangent, an open or branching chain, a spline, a projected curve or a copy in the outline, an outline that crosses itself, two lines in one straight line, and a sketch whose profile is invalid while a feature reads its regions. The refusals of a shape name the offset of the feature (`profile/offset`), which needs no second loop.
4. **One dimension per line**, all with the value given (a rounded rectangle has four, where the first design had one). One place to change them is an expression over a parameter (`distance: "wall"`), which the summary of the tool says.

## 1. Goal and product view

A wall, a gasket groove or the lip of a lid is an outline and its offset. Today a sketch cannot hold both tied together, so the Gridfinity bin got its stacking lip as a second body from the offset of a profile (D44) and a combine. With the tool the two loops live in one sketch, the copy follows every change of the original and of the distance, and the ring between them is a region like any other.

## 2. What the code says today

- **The tools** are pure functions that return a batch of commands (`packages/engine/src/sketch-tools.ts:108` `SKETCH_TOOLS`, `:833` `sketchTool`). The inputs are checked against the catalog (`:382` `inputProblem`); the kinds this tool needs exist: `curve` (an own curve that is no copy and no spline, `:368`), `number` with `expression` (its value through `sizeOf`, `:439`) and `option`. A tool with much code lives in a module of its own (`sketch-cut.ts`, `sketch-project.ts`) and is one line of the catalog and of the table in `sketchTool` (`:837-845`).
- **The fillet** (`:656-771`) is the model for a tool that reads the document: it applies its commands in memory (`applyCommand`, `:731`), builds the sketch after the batch (`toolBase`, `packages/engine/src/references/world.ts:66`) and patches the features that read the sketch in the same batch (`:755-765`, through `profileSourceOf` of `sketch-cut.ts:54`).
- **The constraints** (`packages/engine/src/catalog.ts:133-228`). `distanceLineLine` (`:203`, D75) holds two lines parallel with their infinite lines a distance apart: two equations (`packages/engine/src/analysis.ts:241`), two primitives of the solver (`packages/solver-planegcs/src/index.ts:289`), so a `parallel` beside it is redundant. Its value is not signed (from 0); the analysis keeps the side the lines were drawn on, and the solver starts from it (how far that holds is measured in section 7). `horizontalDistance` is signed (`b.x − a.x`), and a `distance` of two points at 0 is two equations (`analysis.ts:225-228`). Between two radii there is only `equalRadius` (`:186`); `distanceLineCircle` measures a line against a rim, not two radii on one centre.
- **A tangency of a line and an arc at a common end** is sent to the solver as "the radius to the common end is square to the line" (`packages/solver-planegcs/src/index.ts:433-442`), the form without a double root that the fillet relies on. A tangency of two arcs has no such form in the adapter (`tangent_aa`, `:446`).
- **The arithmetic of an offset** is there: `movedChain(chain, d, closed, move)` (`packages/engine/src/recompute/outline.ts:254`) moves a loop of exact curves (`OutlineCurve`, `packages/engine/src/sketch.ts:336`) to the right of its travel, every curve to one curve, neighbours joined at the intersection of their carriers, and refuses with a text that names the curves when an arc gets no radius, neighbours no longer meet or a curve has no length left. `touchingCurves` (`sketch.ts:1447`) says whether loops of exact curves touch or cross where they are not joined. `sketch-cut.ts` imports that module already (`inside`, `:24`), so the direction of the imports allows it.
- **A walk of a chain exists** inside the wall: `wallOfCurves` (`recompute/outline.ts:534`) places the curves at their joined vertices, refuses a curve with no length and an arc or a circle with no radius, finds a vertex where more than two curves meet, walks the chain and turns a closed one counter-clockwise by `areaOf` (`:62`).
- **Every bounded face of a sketch is a region named by its outer loop** (`sketch.ts:1410`), and a loop inside it is its hole without a change of the name. So the inside of a hole is a region too (the one a cut feature reads), and a closed curve added inside any region a feature reads changes that feature (measured below). Whether a point lies in a region, inside its outer loop and outside every hole, is `regionHas` of `sketch-cut.ts:2243` (not exported); the middle of a curve of an outline is `midpoint` of `recompute/outline.ts:58` (not exported).
- **An invalid profile has no regions** (`sketch.ts:1118`), and a feature that reads regions of such a sketch is in `invalidProfile` with no body until the profile is repaired.
- **The other tools refuse geometry out of range**: the fillet checks its new points against `MAX_NUMBER` (`sketch-tools.ts:689`). Two directions count as one within `ANGLE_TOLERANCE`, 1e-4 rad (`packages/engine/src/util.ts:8`).
- **The app** has its own table of tools (`packages/app/src/sketch-tools/index.ts:23`); a tool that runs an engine tool is a file there (`fillet.ts`, 57 lines) and one line.
- **MCP.** The description of a tool is generated from the catalog, with one entry of the typed table of examples (`packages/mcp/src/api.ts:321` `TOOL_EXAMPLES`); `packages/mcp/test/tools.test.ts:213-245` runs every example. Three texts are written by hand and name tools: the summary of the section `sketch-tools`, which the index of `describe_api` prints (`api.ts:619`), the paragraph about tools that change features (`:621`), and the modelling texts of the profile offset (`:70`) and of the wall (`:72`).

- **What is oriented, and what has two solutions.** `horizontalDistance` and `verticalDistance` are differences of coordinates (`catalog.ts:218-219`), and `angle` is the angle from the direction of one line to that of the other in (−π, π] (`:220`); it takes an axis of the origin (`origin/x`) as a line. `distance`, `distancePointLine` and `distanceLineLine` have no sign, a point held on a circle and level with its centre has two places, and so has a line tangent to a circle of a given radius, or the crossing of a line with a circle.
- **The solver solves the whole sketch at once**, from the positions of before. A solve that does not succeed is a `sketchConflict` and the sketch keeps its last positions (`packages/engine/src/features/sketch.ts:234-241`), so a failed step is seen and loses nothing. Where a constraint has two solutions, a step larger than their distance apart can end in the other one with no message: that is what the review measured.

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

The sign is an option and not the sign of `distance` (as `profile/offset` of D44 has it) because the dimensions of the copy hold a positive value (the tool orders their two points, and the `distance` of a tilted line cannot be negative): an expression such as `-wall` could not be stored in them.

### Steps

1. **The state of the sketch, then the outline.** A sketch in conflict is refused. So is a sketch whose profile is invalid while any feature of the document reads regions of it (`profileSourceOf(feature)` is of the type `regions` and names this sketch): step 7 could not find the region the copy lies in, and the feature would change its body with no message once the profile is repaired. Then the own curves with the construction flag of `curve` that are reached from it through joined ends (`pointJoins`: the same point, or a `coincident`) are handed to the chain builder of the wall, which is moved out of `wallOfCurves` into an exported function of `recompute/outline.ts` with no change of behaviour (the wall calls it; its texts take the word "wall" or "outline"). It gives the loop as `OutlineCurve` in the order of travel that runs counter-clockwise, or the refusals of the table below. The tool turns the list so that `curve` is first, and refuses an open chain and a loop that `touchingCurves([loop])` reports (it crosses or touches itself, so its inside means nothing).
2. **The geometry of the copy**: `movedChain(loop, side === 'outside' ? d : -d, true, move)`, with `d` the value of `distance`. Its refusals are the tool's, with `move.subject` "The offset of 7 mm to the inside" and `move.cure` "Give a smaller distance.". Then `touchingCurves([loop, copy])`: a copy that touches or crosses itself or its source is refused, whatever the state of the rest of the sketch. A copy with a point or a radius beyond `MAX_NUMBER` is refused as the fillet refuses its own ("the copy reaches out of the range ±1e9").
3. **The joints** of the outline, each by the directions of travel of its two curves at the vertex: *tangent* when they agree within `ANGLE_TOLERANCE`, else a *corner*. Refused (table below): a tangent joint of two lines or of two arcs, and a corner with an arc on either side, so every arc of the outline is joined tangent to a line at both ends. A tangent joint whose two source curves no `tangent` constraint names is *unheld* (`ids.unheld`): it is tangent as drawn only.
4. **The entities.** One new point per vertex, at the corner `movedChain` gave. A line of the copy between the copies of its ends, in the direction of its source (`a` to `b`). An arc of the copy from the copy of its start to the copy of its end, on **a centre point of its own**, drawn on the centre of its source. A circle on the centre point of its source with the new radius. The copies have the construction flag of their sources. The helpers of step 5 are construction lines and points.
5. **The constraints.** `L` is a line of the outline and `L'` its copy; at an end of `L`, `V` is the end point of `L` there and `V'` the vertex of the copy. A line is *held to an axis* when a `horizontal` or `vertical` constraint of the sketch names it (a line that only lies along an axis, through other constraints, is not: it may turn later).

| What | Constraint |
|---|---|
| The direction of `L'` | With a corner at either end: `angle { a: L, b: L', value: 0 }`, the same direction with its sense, so a copy that would run backwards (an inside copy larger than the outline) is a conflict and not a loop turned inside out. With a tangent joint at both ends: `parallel { a: L', b: L }` (both ends are placed across the line, so it cannot turn round, and the plain constraint solved larger steps) |
| The distance of `L'`, `L` held `horizontal` | `verticalDistance { a, b, value: distance }` between `V` and `V'` at one end of the line: the first end in the walk that is a tangent joint, else its first end. `a` is the lower of the two as drawn, so the value is positive |
| The distance of `L'`, `L` held `vertical` | `horizontalDistance` likewise, `a` the one to the left |
| The distance of `L'`, `L` not held to an axis, a tangent joint at an end | A construction line `N` from `V` to `V'` at the first such end, `angle { a: L, b: N, value: ±π/2 }` (the sign as drawn: the side of the copy) and `distance { a: V, b: V', value: distance }`. The angle has a sense, so the distance cannot be taken to the other side |
| The distance of `L'`, `L` not held to an axis, a corner at both ends | A helper point `H` at the foot of the perpendicular from `L.a` on `L'`, a construction line `N` from `L.a` to `H`, `pointOnCurve { point: H, curve: L' }`, `angle { a: L, b: N, value: ±π/2 }`, `distance { a: L.a, b: H, value: distance }` |
| A tangent joint, its line held to an axis | `verticalPoints { a: V', b: V }` for a horizontal line, `horizontalPoints` for a vertical one: the vertex stays across the line from the vertex of the source |
| A tangent joint, its line not held to an axis | The `N` of the distance when it stands at this end; else a construction line from `V` to `V'` with `angle { a: L, b: <it>, value: ±π/2 }` |
| An arc | Its own centre `C'` on the normal of the line before it (in the walk) at their joint: `verticalPoints { a: C', b: V' }` after a horizontal line, `horizontalPoints` after a vertical one, else `pointOnCurve { point: C', curve: <the construction line at that joint> }`. The rule of the arc (both ends as far from the centre) gives the rest, and puts `C'` on the centre of the source |
| A circle | A gauge: a point `P` on the source and a point `Q` on the copy (`pointOnCurve` each), a construction line from the centre to each, both with `angle { a: "origin/x", b: <it>, value: 0 }` (on the ray to +x, not only level with the centre), and `horizontalDistance` from the point on the smaller circle to the one on the larger, with `distance` as its value. A copy larger than its circle on the inside is then a conflict, not a circle folded through its centre |

   The count holds for every outline: with n vertices the copy has 2n unknowns; a line brings two equations (a helper point brings two unknowns and two more), a tangent joint one, and the own centre of an arc two unknowns with the rule of the arc and its one constraint. With `L` lines and `A` arcs that is 2L + 2A = 2n. Every equation but the rule of an arc has one solution: it is linear, or an angle with a sense. The rule of an arc is linear in its centre once the two ends stand.

   An arc keeps a centre of its own because the two ends of the copy are placed by their lines: on the centre of the source the rule of the arc would then be one equation too many (measured for the first design: every such surplus shows in `diagnoseSketch`).
6. **The check.** The batch is applied in memory (`applyCommand`) and the profile of the sketch after it is computed (`toolBase` with the new positions and radii, `sketchWorld`, `profileOf`, as the cuts do). When the profile was valid before and is not after, the tool refuses: "the copy would touch or cross <curve> …" with the place of `profileProblem` (`sketch.ts:1033`). In a sketch whose profile is invalid already (one that no feature reads regions of, or step 1 refused) only the test of step 2 runs: the copy against its source, not against the other curves. (As implemented after D80, the check reads the faults per part: section "Implementation".)
7. **The features keep their bodies.** The batch adds exactly one region name, `{ outerLoop: <the curves of the copy> }`. The point tested is the middle of the first curve of the copy (`midpoint` of `recompute/outline.ts:58`, exported for it; a circle has no vertex). When it lay in a region of the profile before the batch, by `regionHas` of `sketch-cut.ts:2243` (exported for it): inside the outer loop of the region and outside every hole, never loop by loop, or a copy inside a hole of a plate would give the plate its hole back as material. Every feature whose profile lists that region gets the new region added (`updateFeature` with its list of regions, in the same batch, `ids.patched`). Without it an inside copy silently turns a plate into a frame. *Addition 2026-11-30 (the external reviews, codex 02 and carbon 9):* a place of the copy tested against the regions before the batch did not do. `regionHas` does not decide a place within twice the chord tolerance of a loop that passes a spline, so a copy that came that near such a loop at the place tested found no holder and the feature lost the ring between the outline and the copy, with the tool answering ok (a circle of 5 copied to within 0.001 to 0.019 mm of the spline side of a plate: 23 481 to 20 468 mm³). The holder is read from the profile after the batch now, which step 6 computes: the region that has the loop of the copy as a hole, the nesting the features are built from. `midpoint` and `regionHas` are no longer exported for this step. A first repair that asked more places of the copy and refused where none was decided was replaced after its review: it refused a copy beside a spline that divides two regions when only the other region was read.

### What it returns (`ids`)

| Name | Content |
|---|---|
| `sources` | The curves of the outline in the order of the walk, `curve` first |
| `curves` | The copies: `curves[i]` is the copy of `sources[i]` |
| `ring` | The outer loop of the two: `curves` with `outside`, `sources` with `inside`. The region between the outline and its copy, the wall or the groove, is `{ outerLoop: ring }`; the region inside the inner loop is named by the other list |
| `points` | The vertices of the copy: `points[i]` is the copy of the vertex where the walk enters `sources[i]` (empty for a circle) |
| `distances` | The dimensions that hold the distance: one per line of the outline, in the order of `sources` (`verticalDistance`, `horizontalDistance` or `distance`), and the `horizontalDistance` of the gauge of a circle. Every value is positive. Change them all together (`setField` at `constraints/<id>/value`), or give `distance` as an expression |
| `constraints` | The other constraints the tool added (the directions, those of the joints, of the centres, of the helpers and of the gauge) |
| `helpers` | What the tool added besides the copy: its construction lines first, then its points (the helper point of a tilted line, the two of a gauge, the centre of every arc of the copy). Empty for an outline of lines held to an axis |
| `unheld` | The vertices of the source whose joint is tangent as drawn while no `tangent` constraint names its two curves. When the source stops being tangent there, the lines of the copy stay at their distance and the arc of the copy still joins them, but it is no longer the arc of the source moved, with no message. Add a `tangent` to the source for each, unless the joint is held tangent otherwise (such a joint is listed too): `diagnoseSketch` then reports the added `tangent` redundant, and it should be removed again. Empty when every such joint has its `tangent` |
| `patched` | The features that read a region the copy lies in and were given the region of the copy, in the order of the timeline, so their bodies did not change |

### What is refused

| Case | Text (the gist) |
|---|---|
| The profile of the sketch is invalid and a feature reads its regions | "the profile of the sketch is invalid, so the features over it (Plate, Pocket) cannot be kept as they are: repair it first (the query sketchContacts says where)" |
| The outline is open | "the outline of c1 is open at p3: an offset needs a closed outline" |
| Three or more curves at a vertex | "the outline of c1 branches at p3 (c1, c2, c7), and the tool cannot choose a way through: an outline with dividers has no one loop. Draw the loop in a sketch of its own, or project it there (projectSketch with `as: "own"`)". `p3` is the end point of a curve of the outline at that vertex, never the key of the joined vertex, which is `origin` for a vertex joined to the origin; the same holds for the open end |
| A curve of the outline with no length, an arc with no radius | the texts of the chain builder, with "of the outline" |
| The outline crosses or touches itself | "the outline of c1 crosses itself (c2 and c5): it has no inside to offset" |
| A spline | named as `curve`: the refusal of the kind `curve`, which no tool takes a spline through. Elsewhere in the outline: "the outline of c1 passes the spline s1, which has no offset that is a curve of the sketch" |
| The outline closes only through a projected curve or a copy | as "open", with "projected curves and copies are not part of an outline here; draw an own outline over them (projectSketch with `as: "own"`)" |
| Two lines in one straight line joined at a point | "c2 and c5 lie in one straight line and meet at p4: the copy of p4 would have no place of its own; join them into one line first" |
| Two arcs that meet tangent (an oval, an S bend; also two arcs of one circle) | "c3 and c4 are arcs that meet tangent at p5: the tool holds an arc by the lines it is joined to. Use the offset of the feature (`profile/offset`)" |
| An arc that meets a line or another arc in a corner | "c2 and c3 meet in a corner at p4 (at 37°): the tool holds an arc only where it is joined tangent to a line at both its ends, or is a whole circle. The copy of this corner would have two places, the two crossings of its line and its circle, and no constraint chooses between them. Make the joint tangent (a `tangent` constraint), or use the offset of the feature (`profile/offset`), which needs no second loop in the sketch". Under 5° the text says "nearly tangent" with the angle |
| A point or a radius of the copy beyond ±1e9 | "the copy reaches out of the range ±1000000000" |
| An arc whose radius the distance uses up, neighbours that no longer meet, a curve with no length left | the texts of `movedChain` |
| The copy touches or crosses itself, its source, or another curve that forms regions | from steps 2 and 6 |
| `distance` that is an expression in error, or not above 0 | the text of `sizeOf` |
| The sketch is in conflict (`result.conflicting` is not empty) | "the sketch is in conflict: its positions are not a solution to copy; resolve the conflict first", as the cuts refuse it |

### Schema, recompute, names

No step of `UPGRADES`: the batch is existing commands (`addPoint`, `addCurve`, `addConstraint`, `updateFeature`). What D75 says of its kinds holds for a sketch with a copy: a build older than D75 refuses the document by the name of the constraint (`horizontalPoints`, `verticalPoints`), and does not read it without them. A copy made by the first implementation (with `distanceLineLine`) stays as it is: it is plain entities and constraints, and nothing reads how it was made. The copies are ordinary own curves: their side faces are `side/<curve>`.

### The app (light)

A file `packages/app/src/sketch-tools/offset.ts` and its line in the table after `fillet`: `picks: 'curve'` with `eligible` letting own lines, arcs and circles through, one click, `atClick`. The options panel holds the distance (a number or an expression, as the radius of the fillet) and the side (two radio buttons). The click runs `sketchTool('offset', …)` and sends the batch with `host.run`, as the fillet does (the switch of construction curves does not apply: the copy follows its source). The status line says what was made, names the patched features, and says when joints are unheld. No preview of the copy while the pointer moves. The hint of the panel says what holds and what to do when a step fails (its text is in the last section).

### MCP (`packages/mcp/src/api.ts`)

- **`TOOL_EXAMPLES` (`:321`)** gets `offset: { curve: 'c1', distance: 2, side: 'inside' }`, with the comment "the first line of the rectangle of its example; `distance: "wall"` with a parameter is the usual form". A number, because `tools.test.ts:213-245` runs every example in a document with no parameter; that test draws the rectangle first for `offset`, as it does for `fillet` (`:227`).
- **The index (`:619`)**: `'The tools of sketch_tool that draw (rectangle, polygon, fillet, projectSketch): …'` becomes `'The tools of sketch_tool that draw (rectangle, polygon, fillet, offset, projectSketch): …'`.
- **The paragraph on tools that change features (`:621`)**: after "…changes the features of the document that read them in the same batch (`updateFeature`);" add "the offset draws a copy of a closed outline held at a distance from it and adds the region of the copy to every feature that reads the region the copy lies in, so their bodies stay as they were;". The rest of the sentence ("its `ids` say which features it changed…") becomes "their `ids` say…".
- **The profile offset (`:70`)**: the end of the sentence about its errors, "(a smaller offset, a larger corner radius, or the moved outline drawn in the sketch)", becomes "(a smaller offset, a larger corner radius, or the moved outline drawn in the sketch with the sketch tool `offset`)". The sentence after it must not steer away from the field, which is arithmetic at every recompute and has nothing to solve: "This field is the robust way to a wall, a cavity or a clearance from one outline: use it whenever the second loop is not needed in the sketch itself. The sketch tool `offset` is for the case that needs it there (the ring as a region of its own, a curve to dimension against or to project): its copy is held by constraints, takes fewer shapes, and a change too large for one step ends in a conflict of the sketch."
- **The wall (`:72`)**: one sentence at its end: "A ring whose two sides should be curves of the sketch (to dimension against, to round, to read as regions) is drawn with the sketch tool `offset` and extruded as the region `{ outerLoop: ids.ring }`."
- The summary of the catalog entry carries the rest; its text after the revision is in the last section.

## 4. Edge cases

**The outline**

1. *One curve*: a circle. A copy on the same centre and a gauge: two points, two construction lines, five constraints.
2. *All corners, lines held to an axis* (a rectangle of the tool `rectangle`, an L): per line a direction and a `verticalDistance` or `horizontalDistance`, no helper. The Gridfinity bin.
3. *All tangent, lines held to an axis* (a rounded rectangle): per line a `parallel` and its distance, per joint a `verticalPoints` or `horizontalPoints`, per arc a centre and one such constraint. No construction line.
4. *Mixed* (two of four corners rounded): each line and each joint by its own rule; the set does not depend on the curve that was named.
5. *Lines not held to an axis* (a polygon of the tool `polygon`, a triangle): a helper point and a construction line per line with corners at both ends; where such a line joins an arc (a slot drawn at an angle, a triangle with round corners), construction lines from the vertices of the source to those of the copy.
6. *A line that lies along an axis but is not held to it* (the horizontal sides of a hexagon held by a vertex level with its centre): taken as tilted, so the copy stays right when the outline turns.
7. *Vertices of two points joined by a `coincident`*: one vertex, one point in the copy; a constraint of a line names the line's own end point.
8. *A construction outline*: copied as construction curves; no region, so no check of the profile and no patch.
9. *An under-determined source*: the copy adds no freedom and none is taken from the source.
10. *An arc at a corner* (an arc with its chord, a D, a keyhole, a capped slot whose cap is not tangent, a lens): refused. Measured before the refusal was decided, with the lines and the gauge of this design: 448 trials of five such shapes had no silent fault, and a sixth shape had one, in a step of three dimensions together (section 7). One is enough: the corner has two places by its geometry.
11. *The profile is invalid for a moment* (a stray line while an AI builds the sketch): the tool is refused while a feature reads regions of the sketch, and works when none does yet.
12. *An outline with dividers* (the compartments of a bin, anything after `split`): it branches at every T and is refused; there is no input that chooses a loop. An explicit list of curves goes to the backlog.

**The features**

13. *A feature reads the region of the source and the copy is inside*: patched. Measured without the patch: a plate of 24 000 mm³ becomes a frame of 3 840 mm³ with no message, and an extrusion with `profile/offset: -1` and a taper goes into `invalidProfile` ("makes the curves … touch"). With the region of the copy added the body is the one of before in both cases (the same volume and number of faces).
14. *The source is the outline of a hole.* The inside of the hole is the region named by the hole's loop, which a cut feature typically reads: an `inside` copy lies in it, and that feature is patched. An `outside` copy lies in the material around the hole, so the features on that region are patched and keep the hole they had.
15. *The copy is outside an outermost outline*: no region held it, nothing is patched.
16. *A wall or a generated profile over the sketch*: reads curves, not regions; untouched.
17. *A suppressed feature, or one in error*: patched like any other; the patch is of the document.
18. *A mirror or pattern of the sketch that lists the outline*: the copy is not added to its sources (it is a new shape, not a piece of a listed curve). To repeat it too, add `ids.curves` to the entry (`updateExternal`). A copy of a mirror or pattern cannot be named as `curve` (the refusal of the kind `curve`).
19. *A later sketch that projects the outline*: unchanged; the copy is projected only when asked.

**Afterwards** (nothing keeps the copy an offset beyond its constraints; the summary says so, as the fillet's does)

20. *The distance changes* (a parameter, or `setField` on each of `ids.distances`): the copy follows. Changing one of several dimensions gives a copy with unequal distances, which is a valid sketch. **The limit that is left:** a step of the distance larger than about three times the smallest radius of an arc of the outline can turn over an arc of the *source* (a fillet of the tool `fillet` has that limit of its own, and the step of the copy pushes it there): the outline itself is then wrong with a valid profile and no message, and the copy follows it. Measured in 9 of the 1 569 trials of the sweep, all of them a distance raised to 25 or 50 in one step outside an outline with fillets of 3.75 to 6 mm; no smaller step did it. The summary says so; undo restores it.
21. *The distance grows past what fits*: a conflict of the sketch or an invalid profile, never a copy turned inside out. Measured: the inside copy of a rectangle 60 × 40 at 25 and at 50, of the L at 10, of the polygons at 25 and 50, the circle of radius 8 under an inside copy of 10 and more, a rounded rectangle inside past its radius.
22. *A value of 0*: the copy lies on its source and the sketch says so (an invalid profile; a conflict where a helper line has no length left). Every value above 0 afterwards is right again, on the side of before: measured through 0, 3, 0, 1, 0.001, 2 on eight shapes, both sides.
23. *The source changes*: a dimension of the source, several together, or its place move the copy with it; the sweep of section 7 says how far in one step. A corner of the source filleted later is not rounded in the copy: the topology of the copy is that of the moment it was made (the fillet keeps the corner point on both lines, so the dimension of the copy still stands on the line). A fillet or a trim of the copy leaves its dimensions on the points they name.
24. *The hold of a source line to its axis is removed afterwards* (the `horizontal` of a side deleted). The copy of that line keeps the direction of its source and its side, but its distance is measured along the other axis, from an end of the line to the corner of the copy: it is the distance across the line only while the line is held. Measured: a side turned by 0.3 rad under a copy at 2 has its copy parallel at 1.32, with no message. Remove the copy and make it again after such a change; the summary says so.
25. *A source curve removed* (`removeEntity`): the constraints that name it go with it, and the copy stays as free geometry. *A source curve trimmed or split*: its constraints follow the rules of the cuts (D65, D75); the copy is not cut.
26. *The copy removed later.* The features of `ids.patched` still list its region and go into `noProfile` ("The selected region is not in the sketch.") with no body. Measured; taking the region off the feature brings the body of 24 000 mm³ back. So a copy is removed in one batch: `removeEntity` of `ids.curves`, of `ids.helpers` in their order (the lines before the points) and of `ids.points`, with the region of the copy taken off the features of `ids.patched` (`updateFeature`); or by undo.
27. *An unheld joint of the source stops being tangent.* The lines of the copy stay at their distance, since each is held by its own source, and its arc still joins them through the two vertices; it is then not the arc of the source moved. Not measured with the new hold; the test pins it. Hence `ids.unheld` and its advice.
28. *An expression that fails later*: `invalidExpression` of the sketch, the last value kept, as for any dimension.
29. *The tool run twice with the same inputs*: the second copy lies on the first; refused by the check of the profile. *The tool run on a copy*: an offset of an offset, held by the first copy; its lines are held to an axis only where a `horizontal` or `vertical` names them, which a copy never has, so they take the helpers of a tilted line.
30. *Undo*: one batch, one step, with the patches of the features in it.

## 5. Tests the implementation owes

- `packages/engine/test/sketch-offset.test.ts` (unit, no adapters): the walk (closed, open, a branch, a joined vertex, a circle, construction, a curve with no length, a loop that crosses itself); the commands and `ids` of each shape of the table of counts in section 7, with `ring` for both sides; the rule that chooses the hold of a line (a `horizontal` or `vertical` that names it; a line that only lies along an axis takes the helper; the first tangent end carries the distance); the same set of constraints from every curve of an outline; `unheld` with and without a `tangent` on the source; every refusal with its text (an arc at a corner, also under 5° with "nearly tangent"; two tangent arcs; the branch and the open end named by a point of the outline when the vertex is joined to the origin; the invalid profile with a feature over it and without one; a copy out of range); the input checks of the catalog.
- `packages/scenarios/test/sketch-offset.test.ts` (real solver): for every shape of the table of counts, both sides: the sketch has the degrees of freedom it had, `diagnoseSketch` reports nothing redundant and nothing removable, the points of the copy are where the arithmetic puts them, and the arcs of the copy lie on the centres of their sources. The distance through 0 and back (case 22); a distance past the fit is a conflict or an invalid profile (case 21); the limit of case 20 pinned as it is; cases 24 and 27 pinned as they are; the copy removed (case 26). The patch: the plate of case 13, plain and with a profile offset and a taper; the hole of case 14 with both sides. The scenario of the tray (numbered in `docs/requirements.md`) stays. The tests that pinned the limits of the first hold (a line on the other side after 0, after a large reduction, after its source moved past it; the rectangle turned inside out; the circle folded) go: each is replaced by its opposite above.
- `packages/scenarios/test/sketch-offset-sweep.test.ts`: the sweep of section 7, with its assertion.
- `packages/mcp/test/tools.test.ts`: the example of `offset` with its rectangle drawn first; the index of `describe_api` lists `offset`; the text of the profile offset names the tool and says that the field is the robust way.
- `packages/app/test/app.test.ts`: the snapshot `sketch-offset.txt` changes by the commands of the batch and by the hint; the commit says so.

## 6. Docs to update

- `docs/architecture/sketch.md`, "Sketch tools", **Offset**: rewritten with the table of constraints of step 5, the count, the numbers of the sweep and the limits (cases 20, 24, 27). `docs/architecture/repository.md`: unchanged rows.
- `docs/ui/sketch.md`: the hint of the panel.
- `docs/decisions.md`, D81: the four choices at the top of this file in place of the three of the first design, the sweep with its numbers for both holds, the refusal of an arc at a corner, and the known limits.
- `docs/backlog.md`: the row "A signed distance of two lines" stays, with its reason changed (it would replace the helper point and the construction line of a tilted line, not cure a silent fault). New rows: an arc at a corner in the offset of an outline (the vertex needs a hold between the two crossings of its line and its circle; not probed); a turned-over fillet shown in a status (the limit of case 20 is the fillet's). The rows of the first design stay: a dimension of the gap between two round curves, an offset of an explicit list of curves and of an open chain, projected curves in the outline, a joint of two tangent arcs.
- `docs/requirements.md`: the scenario is unchanged.

## 7. Measurements

Measured on 2026-11-27 against the real solver at `4f06419`, with a prototype that takes the batch of the implemented tool, drops its constraints and adds those of step 5, and was thrown away. The measurements of the first design (the constraint sets with `distanceLineLine`, the gauges at 0, the nearly tangent joints) are in the history of this file and, as far as they were pinned, in the section "Implementation".

### The sweep

**The shapes**, each fully constrained, with its sizes and its place as expressions over parameters. `R` stands for the steps of the rectangle.

| Shape | Built as | Base | Steps of the outline (each one batch of `setParameter` from the base) |
|---|---|---|---|
| rectangle | four lines held `horizontal` and `vertical`, width and height as `horizontalDistance` and `verticalDistance`, the first corner at (`mx`, `my`) from the origin | w 60, h 40, mx 0, my 0 | `R`: w → 61, 65, 70, 90, 160, 260, 40, 20; h → 45, 80, 240, 20; (w, h) → (90, 60), (160, 140), (260, 240), (30, 20); mx → ±5, ±30, ±500, ±1000; (mx, my) → (30, 30), (500, −500), (−1000, 1000); (mx, w, h) → (500, 160, 140) |
| rounded rectangle | the rectangle with the tool `fillet` on all corners, radius `r` | r 6 | `R`; r → 3, 12; (r, w, h) → (12, 160, 140) |
| two round corners | the rectangle with `fillet` on its two right corners | r 6 | `R`; r → 3, 12 |
| bin, bin from 3 | the tool `rectangle` from the origin, width and height `42*u-0.5` | u 1; u 3 | u → 2, 3, 5, 10; from 3: u → 4, 1, 10 |
| rounded bin, rounded bin from 3 | the bin with `fillet` of 3.75 on all corners | u 1; u 3 | as the bin |
| L | six lines held to the axes, both arms `t` thick | w 60, h 40, t 15 | `R`; t → 5, 30 |
| hexagon | the tool `polygon`, circumscribed, size `s`, centre at (`mx`, `my`), the first vertex level with the centre (`horizontalPoints`); no line is held to an axis | s 50 | s → 55, 60, 75, 100, 200, 500, 30, 20; mx → 5, 30, 500, −1000; (mx, my) → (500, −500); (s, mx) → (100, 30); (s, mx, my) → (200, −500, 500) |
| hexagon with a side held | the same with `horizontal` on its second side in place of the level vertex | s 50 | s → 60, 100, 200, 20; mx → 30, 500, −1000; (s, mx, my) → (200, −500, 500) |
| triangle | a base held `horizontal`, `w` wide, the apex at (`a`, `h`) from its start | w 60, h 50, a 20 | w → 65, 70, 90, 160, 30; h → 80, 200, 20; a → 50, −30, 100; (w, h) → (90, 80); (w, h, a) → (160, 200, 100); mx → 5, 30, 500, −1000; (mx, my) → (500, −500); (mx, w, h) → (500, 160, 200) |
| quad of tilted lines | four vertices by coordinates from the first: (a, b), (c, e), (f, g) | (50, 10), (60, 45), (15, 35) | a → 55, 80, 150, 30; e → 60, 145; (c, e) → (160, 145); (a, c, e, g) → (150, 160, 145, 135); b → −10, 30; mx → 5, 30, 500, −1000; (mx, my) → (500, −500); the move by 500 with (a, c, e, g) |
| triangle with round corners | the triangle with `fillet` on its three corners, radius `r` | r 4 | w → 65, 90, 160; h → 80, 200; a → 50; (w, h) → (90, 80); (w, h, a) → (160, 200, 100); r → 2, 8; the moves of the triangle |
| slot | two arcs on centres level with each other (`horizontalPoints`) and `l` apart, two lines, four `tangent`, `equalRadius`, radius `r` | l 20, r 5 | l → 25, 40, 120, 8; r → 6, 12, 3; (l, r) → (120, 12); mx → 5, 30, 500, −1000; (mx, my) → (500, −500); (l, mx) → (120, 500) |
| tilted slot | the same with the centres (`lx`, `ly`) apart | lx 20, ly 12, r 5 | lx → 25, 40, 120; ly → 30, −12; r → 6, 12, 3; (lx, ly) → (120, 60); (lx, r) → (120, 12); the moves of the slot; (lx, mx) → (120, 500) |
| circle | radius `r` at (`mx`, `my`) | r 8 | r → 9, 12, 30, 100, 4; mx → 5, 30, −30, 500, −1000; my → 30, −500; (mx, my) → (500, −500); (r, mx) → (30, 100); (r, mx, my) → (100, −500, 500) |

**Both sides, and the distances** 1 and 5 (the bins: 0.95, 1.2 and 2), as the parameter `d`. **The steps of the distance:** from 1 to 0.2, 1.5, 3, 5, 10, 19, 25, 50; from 5 to 0.2, 1, 6, 10, 19, 25, 50; of the bins to 0.2, 1, 3, 5, 10, 19, 25, 50. One step more per shape: its first step of two or more parameters, with the distance to 3 in the same batch. Every step starts from the base (undo after it). That is 1 569 trials; a copy the tool refuses to make at the base is one trial.

**The verdict of a trial.** The truth of the source is the same step taken in 16 equal parts in a sketch without the copy.

- *Right*: the sketch is `ok`, its profile valid; the points of the source are where the truth has them (to 1e-5); both ends of the copy of every line are at the distance from the line of its source (to 1e-5 of the larger of 1 and the distance), on the side of the base, and the copy runs the way of its source; the copy of every arc has its centre on the centre of its source, the difference of the radii is the distance, on the side of the base, and each of its ends lies from the centre the way the end of the source does; the copy of a circle has its radius.
- *Visible*: the sketch is not `ok` (a `sketchConflict`) or its profile is not valid. Three groups: *no copy exists* (the truth has no valid source, or the tool refuses a copy of the source of the truth at the new distance); *the source alone fails* (the same single step without the copy does not reach the truth); *not followed* (neither: a right copy exists and the solver did not reach it).
- *Silent*: anything else.

**The assertion of the test:** no trial is silent, but for the class of case 20 (a step of the distance alone, after which points of the source are off the truth), whose trials are listed in the test. The counts of the table below are pinned with it (an inline snapshot), so a change of the solver or of the tool shows; they need not be these numbers to the trial, since the path of the solver depends on the order of the entities.

**The result**, both sides together; "implemented" is the tool as committed in `4f06419`, under the same verdict:

| Shape | Trials | Right | No copy exists | The source alone fails | Not followed | Silent | Implemented: right / not followed / silent |
|---|---|---|---|---|---|---|---|
| rectangle | 146 | 142 | 4 | 0 | 0 | 0 | 65 / 72 / 7 |
| rounded rectangle | 158 | 115 | 10 | 28 | 3 | 2 | 109 / 0 / 15 |
| two round corners | 154 | 122 | 12 | 4 | 15 | 1 | 90 / 37 / 9 |
| bin | 72 | 66 | 6 | 0 | 0 | 0 | 48 / 18 / 6 |
| bin from 3 | 66 | 66 | 0 | 0 | 0 | 0 | 57 / 9 / 0 |
| rounded bin | 72 | 51 | 15 | 0 | 4 | 2 | 39 / 1 / 17 |
| rounded bin from 3 | 66 | 48 | 15 | 0 | 2 | 1 | 41 / 0 / 10 |
| L | 154 | 145 | 9 | 0 | 0 | 0 | 55 / 90 / 2 |
| hexagon | 94 | 70 | 4 | 20 | 0 | 0 | 67 / 3 / 8 |
| hexagon with a side held | 66 | 46 | 4 | 16 | 0 | 0 | 47 / 5 / 6 |
| triangle | 110 | 98 | 6 | 0 | 6 | 0 | 58 / 34 / 14 |
| quad of tilted lines | 98 | 85 | 6 | 0 | 7 | 0 | 47 / 45 / 6 |
| tilted slot | 75 | 43 | 8 | 16 | 8 | 0 | 46 / 4 / 3 |
| triangle with round corners | 75 | 48 | 6 | 12 | 6 | 3 | 50 / 2 / 5 |
| circle | 94 | 85 | 9 | 0 | 0 | 0 | 62 / 0 / 32 |
| slot | 69 | 41 | 10 | 14 | 4 | 0 | 42 / 3 / 3 |
| **All** | **1 569** | **1 271** | **124** | **110** | **55** | **9** | **923 / 323 / 143** |

- **The nine silent trials** are all of the class of case 20: the distance raised to 50 (the rounded rectangle from 1 and from 5, the rounded bins from 0.95 and from 2, the triangle with round corners from 1 and from 5) or to 25 (two round corners and the triangle with round corners from 1), outside. In each the source has an arc turned over; no line of the copy is on the wrong side of the source as it then is.
- **Not followed** (55): 33 are moves of the outline by 500 or 1 000, 6 the distance raised to 50, and 16 are other steps: the rounded bin grown to u 10 (2 of 6) and to u 5 (1 of 6, the inside copy at 2); the inside copy at 5 of the rounded rectangle grown by 200 (3); the slot lengthened from 20 to 120 (3), and the tilted slot moved by 30 (1); the triangle with round corners at a distance of 1, in 5 steps of its sizes (the smallest is h from 50 to 80) and one move by 30. So outlines of corners between lines held to an axis (the rectangle, the bins, the L) follow every step they can. With round corners they fail first at moves of 500 and at a size about five times larger in one step. Lines that are not held to an axis fail at moves of 500, and with round corners already at ordinary steps. Each failure is a conflict or an invalid profile, and undo restores it.
- **The source alone fails** (110): the polygon folds at a move of 500 (its own limit, in the summary of the tool `polygon`), and outlines with fillets or tangent arcs turn an arc over at the largest moves. These are not the copy's.

**Where the cases of the review ended:**

| Case of the review (silent with the implemented hold) | With the new hold |
|---|---|
| Hexagon, 1 outside, size 50 → 100 | right, as every step of the hexagon that the polygon itself takes |
| Triangle, 1 outside, width 60 → 90 | right |
| Bin of the tool `rectangle`, walls 0.95, 1.2 and 2, u 1 → 2, 3, 5 and 3 → 4 | right; also 1 → 10, 3 → 1 and 3 → 10 |
| The same with corners of 3.75 | right for 1 → 2, 1 → 3 and every step from 3; 1 → 5 right but for the inside copy at 2 (a conflict); 1 → 10 a conflict in 2 of 6 |
| Circle of radius 8 moved by 30 | right; also by 500 and 1 000 |
| Rounded rectangle at 1 moved by 500 | a conflict (the rounded rectangle alone does not take that step either) |
| A 1 mm copy of a rectangle, the outline moved by 5 | right; every trial of the rectangle is right, or the distance does not fit |

### What decided each choice

| Variant, measured under the same verdict | Result | Taken |
|---|---|---|
| `parallel` as the direction of every line | Every inside copy past its fit turned inside out with a valid profile (15 trials: the rectangle and the bin at 25 and 50, the L at 10, the hexagons at 50, the triangle at 19) | `angle` of 0 on a line that has a corner |
| `angle` of 0 also on a line between two tangent joints | The rounded bin grown to u 5 a conflict in 4 of 6 and to u 10 in 6 of 6, against 1 and 2 with `parallel`; such a line cannot turn round, both its ends being placed across it | `parallel` there |
| The copy of an axis line held `horizontal` or `vertical` itself (all linear) | Fewer conflicts, but 13 silent of 888, ten of them copies turned inside out | no |
| Arcs on the centre of the source, the first line of a run by the new hold, the rest through `parallel` and `tangent` (the chain of the first design) | 11 silent of 519 on the round shapes, ordinary steps among them (the rounded bin from u 1 to 5) | no |
| Arcs on the centre of the source, the far end of each arc on a ray from the centre held by an `angle` | 7 silent of 519, a distance from 5 to 10 among them | no |
| Arcs on centres of their own, every line by its own source | 6 silent of 519, all of the class of case 20 | yes |
| The distance of an axis line at its corner end, or at its tangent end | Two round corners: 19 against 15 not followed | the tangent end |
| A tilted line between two tangent joints with a distance at both ends (two dimensions, no `parallel`) | 31 against 37 not followed on 373 trials | no: one dimension per line |
| The gauge of a circle level with the centre (implemented); with one ray held by an `angle` (the repair of the review); with a ray to each point | 32 silent of 94; 9 silent (an inside copy larger than its circle folds through the centre); 0 silent, the 9 a conflict | two rays |
| Arcs at corners, with the lines and the gauge of this design: an arc with its chord, a concave arc, caps 6°, 20° and 45° off tangent | 0 silent of 448 | |
| The same on a cap tangent at one end with a corner at the other | 1 silent with a sound source: (w, r, h) from (20, 5, 8) to (120, 12, 16) left an end of the arc of the copy on the far side of its centre, with a valid profile. A corner of a line and a circle has two crossings and nothing of the catalog chooses between them | an arc at a corner is refused |
| The distance through 0 and back (0, 3, 0, 1, 0.001, 2), eight shapes, both sides | At 0 an invalid profile or a conflict; every other value right | |

### The constraints of one copy

Measured; for every row the degrees of freedom of the sketch are those of before, `diagnoseSketch` reports nothing redundant and nothing removable, and the solver names none of the tool's constraints.

| Shape | Entities besides the vertices and curves | Constraints |
|---|---|---|
| Rectangle | none | 4 `angle`, 2 `verticalDistance`, 2 `horizontalDistance` |
| L | none | 6 `angle`, 3 `verticalDistance`, 3 `horizontalDistance` |
| Rounded rectangle | 4 centres | 4 `parallel`, 2 `verticalDistance`, 2 `horizontalDistance`, 6 `verticalPoints`, 6 `horizontalPoints` |
| Two round corners | 2 centres | 3 `angle`, 1 `parallel`, 2 `verticalDistance`, 2 `horizontalDistance`, 3 `verticalPoints`, 3 `horizontalPoints` |
| Hexagon, no line held | 6 helper points, 6 construction lines | 12 `angle`, 6 `pointOnCurve`, 6 `distance` |
| Triangle, base held | 2 helper points, 2 construction lines | 5 `angle`, 2 `pointOnCurve`, 2 `distance`, 1 `verticalDistance` |
| Slot, lines not held | 2 centres, 4 construction lines | 2 `parallel`, 4 `angle`, 2 `distance`, 2 `pointOnCurve` |
| Triangle with round corners | 3 centres, 4 construction lines | 3 `parallel`, 4 `angle`, 2 `distance`, 2 `pointOnCurve`, 1 `verticalDistance`, 3 `verticalPoints` |
| Circle | 2 gauge points, 2 construction lines | 2 `pointOnCurve`, 2 `angle`, 1 `horizontalDistance` |

What the implementer verifies first: the counts of this table and the base of every shape of the sweep (right, the freedom of before, nothing redundant), before the sweep is run; then the sweep, whose silent trials must all be of the class of case 20.

## 8. Rejected alternatives

- **A new dimension, the difference of two radii.** One constraint in place of a gauge, and the right tool in the long run; but it touches `types.ts`, the catalog, the solver adapter, the analysis, `measure` and the drawing of dimensions in the app, with a full review of its own. The gauge needs nothing new and was measured to hold. Backlog.
- **`distanceLineLine`, or `parallel` with `distancePointLine`** (the first design and the one before D75): neither has a sign. Measured on the implementation: 143 silent trials of the 1 569 of the sweep, copies of sharp outlines holding only two to three times the distance per step.
- **An unsigned gauge** (a `distance` of the two gauge points, level with the centre or on a construction line from it; the form of the earlier drafts): after a value of 0 the sketch stays in `sketchConflict` with the copy on its source, measured. The signed `horizontalDistance` comes back.
- **Patching by the name of the region when the profile is invalid** (an `inside` copy lies in the region its source names, so only `outside` would need the refusal): two rules where one does, and a feature over an invalid profile has no body to keep at that moment.
- **`distanceLineCircle` for the gauge.** It is the gap of a line and a rim; tying two radii with it needs a construction line tangent to one circle and three more constraints to hold that line, more than the gauge.
- **One constraint "offset of" over a whole outline** (as Fusion and Onshape have): it does not fit the catalog, whose constraints have a fixed list of operands, and it would hide the count of equations from the analysis.
- **A distance on every line with the arcs on the centres of their sources**: redundant wherever joints are tangent (measured for the first design); the surplus would show in every `get_sketch`. The distance on every line is kept, and the arc gets a centre of its own.
- **One dimension per run, the rest through tangencies** (the first design): a line placed through a `tangent` has two places, on either side of its arc. Measured: the rounded bin from u 1 to 5 silent with the first line held by the new hold and the rest in a chain.
- **The helper of a tilted line for every line** (no rule to choose): it measures across the line whatever happens to the source later (case 24), but it costs a point, a construction line and four constraints per side, and it is the hold that is not followed first (the moves of 500).
- **An arc at a corner kept as a known limit**: the requirement of this revision is that nothing is silent, and a refusal that names `profile/offset` loses little. A hold of the vertex between its two crossings (a chord from the other crossing with an `angle`) was not probed; backlog.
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

The second review (`docs/gridfinity/reviews/opus-C.md`, M6) had 1 major and 9 minor findings. All ten are taken into the sections above; none is rejected. Three were decided by a measurement or a choice:

- Major 1 (an invalid profile leaves the features unpatched): the tool is refused while a feature reads regions of the sketch, the simpler of the two fixes the review names.
- Minor 3 (the gauges at 0): the signed gauge, by the measurement of section 7. The lines keep their limit, since `distanceLineLine` is not signed.
- Minor 7 (a nearly tangent joint): refused under 5°, by the measurement; above it a known limit.

The hold these two reviews read was replaced after the review of the implementation: what they say of the runs, of the gauge of an arc and of the nearly tangent joint is of the first design.

## Implementation

*The state as committed in `4f06419`, with the hold of the first design; what the revision changes is in the next section. Its references to section 7, to the cases and to "Interaction with M3" are to the first design, in the history of this file.*

Implemented on 2026-11-27 as D81, on the branch `gridfinity/medium` after D80 (M3). The chain builder was moved first, in a commit of its own (`chainOfCurves` of `recompute/outline.ts`; the tests of the wall unchanged, its texts word for word, the noun a parameter).

**Measured first.** The tool was built and run on the seven shapes of the table of section 7, both sides, with the real solver, before the other tests were written. The counts of entities and constraints of every row are those of the table, to the constraint. For every row and side: the degrees of freedom of the sketch are those of before, `diagnoseSketch` reports nothing redundant and nothing removable, the result of the solver names none of the tool's constraints, every line of the copy is at the distance from the infinite line of its source and every round curve at the difference of radii, and the ring is on the side asked for, for the distance a parameter at 1, then three or four values between 0.05 or 0.2 and 5 (a slot up to 4.5, an arc with its chord up to 3.5, the concave arc up to 4), and back. The shapes of the implementation are its own (`packages/scenarios/test/sketch-offset.test.ts`): a rectangle 60 × 40 fully constrained, the rounded rectangle and the rectangle with two round corners filleted from it at 6, a slot 20 long and 10 wide, an arc of radius 20 over 240° with its chord, a circle of radius 8, and a rectangle 60 × 40 whose right side is a concave arc of radius 28.28 on a centre 20 outside it.

**The measured limits against the design.**

| Case | The design | Measured |
|---|---|---|
| 21, a distance that no longer fits | rounded rectangle inside: a conflict at 6, an invalid profile at 7; rectangle inside: a conflict at 20, inside out with a valid profile at 25; a circle lowered to 0.8 under a copy at 1 folds to 0.2 | the same, each recovered by a value that fits (pinned) |
| 22, a value of 0 | the gauges come back; a line can come back on the other side (the rectangle, the concave shape) | the same: the circle through 0.05, 5, 0, 3, 0, 1 exact on both sides, with no conflict and nothing redundant at 0; the rectangle and the concave shape outside lost a side through 0 (the rectangle inside and the arc with its chord came back) |
| 22, a large reduction in one step | the rectangle and the rounded rectangle held all (19 to 0.05, 10 to 0.001, 5 to 0.01); the arc with its chord lost its line from 3 to 0.001 | **different:** the rectangle outside lost two lines from 19 to 0.05, from 19 to 1 and from 5 to 0.01, and held from 19 to 5 and from 10 to 0.001; the rounded rectangle held all; the arc with its chord and the concave shape held from 3 to 0.001 (other sizes than the design's) |
| 23, a dimension of the source | the copy moves with it | **qualified:** it does for steps of the source up to 5 under a copy at 2; a width of the rectangle from 60 to 70 in one step left its right line on the inside (the same unsigned distance); the rounded rectangle held both |
| 26, an unheld joint | gaps of 1.9 and 1.2 against 2 | 1.901 and 1.169 |
| 13, 25, the patch and a copy removed | 24 000 mm³ kept (3 840 without the patch); `invalidProfile` under an offset and a taper without the patch; `noProfile` when the copy is removed | the same |
| A distance with no solution | the inside copy of the arc with its chord at 4, the outside copy of the concave arc at 5 and 8 | not reached on the shapes of the implementation (a larger arc, a larger concave radius): they solve there |

No scheme was changed by a measurement: the differences are all the unsigned `distanceLineLine` of case 22, which no local change of the scheme removes (a signed gauge for a line would need helpers per side, a rejected alternative). They are pinned in the scenario test, written into the summary of the tool, D81 and `architecture/sketch.md`, and the backlog has the row "A signed distance of two lines".

**What was done differently from the design, and why.**

- **M3 landed first (D80).** As the section "Interaction with M3" says, the check of step 6 reads the faults per part: the batch is applied in memory and the profile after it is computed with the partial result; when the outline stands before the batch (the profile is valid, or no curve of the outline is in `invalidCurves`), a curve of the copy or of the outline in a faulty part after it refuses the tool, naming the curves that form regions which the copy touches, or the tight place of `profileProblem`. Where the outline is in a faulty part already, only the test of the copy against its source runs. A result without `invalidCurves` (made before D80) counts as faulty. Step 1 keeps the design's simpler rule, where the clause is silent on how step 7 would find the region the copy lies in among the regions that stand and those lost: the tool is refused while the profile of the sketch is invalid (any faulty part) and a feature reads regions of it; its text names the curves of the faulty parts. Relaxing it would take the profile over the curves of the sound parts (the regions that stand with the lost ones), which the patch could read.
- **A construction outline** is not refused for an invalid profile under a feature (the design is silent): its copy forms no region, so nothing is patched and nothing can be lost.
- **The branch and the open outline** are found by the tool while it collects the curves (it knows the vertex and the curves there), so the chain builder's own texts for them ("meet in one point", "not connected") are not reached for an outline; its texts for a curve with no length and an arc or a circle with no radius are the tool's, with "of the outline".
- **The texts** are those of the design's table in substance; a copy that crosses another curve reads "The offset of 6 mm to the outside makes the copy touch or cross "ci", which forms regions: the profile of the sketch would be invalid there. Give a smaller distance.", and the self-crossing copy "… makes the copy touch or cross itself (the copies of …)" or "its source (…)".
- **The gauge** stands at +x of the centre, where `horizontalDistance` from the smaller circle to the larger is the difference of the radii; `ids.helpers` are `[P, Q]` per gauge, the point on the source first.
- **`ids.ring`** keeps the order of the walk (`curves` or `sources`); the validator of a profile sorts an outer loop, so `{ outerLoop: ids.ring }` names the region as it is.
- **The distance** is evaluated by `sizeOf` of `sketch-tools.ts` and handed to the module, which reads only the types of `sketch-tools.ts`, so the modules import one way.
- **The order of the catalog**: `offset` follows `fillet` in `SKETCH_TOOLS`, as on the sketch bar.
- **The app.** The click and the panel are tested by a case of `packages/app/test/app.test.ts` (snapshot `sketch-offset.txt`), which drives the tool as a user does, in place of `sketch-tools.test.ts`; `sketch-tool-table.test.ts` has the entry. The other snapshots change by the button of the bar only.

## Revision after the review of the implementation

The full review of the implementation measured, in 731 trials of large single steps, copies on the wrong side of their source or off their distance with a valid profile and every feature `ok`: sharp outlines held only two to three times the distance per step, the gauge of a circle turned to −x when the circle moved by more than its width, and the last line of a rounded rectangle went tangent on the far side of its arcs. The hold of the copy is redesigned above (step 5, section 7). What changes, and nothing else:

**`packages/engine/src/sketch-offset.ts`**

1. *The joints* (`:122-148`). A corner with an arc on either side is refused with the text of the table, which says "nearly tangent" with the angle under `NEARLY_TANGENT`; the refusal of that constant alone goes. The texts of two tangent arcs and of the corner name `profile/offset`.
2. *The entities* (`:164-182`). An arc of the copy gets a centre point of its own at the place of the centre of its source, added before the curve; a circle keeps the centre of its source. The gauge points and the other helpers are added before what names them.
3. *The constraints* (`:184-232`). The function `gauge`, the runs and the loop of tangencies are replaced by the table of step 5: per line its direction and its distance, per tangent joint its constraint, per arc that of its centre, for a circle the gauge with two rays. No run is computed any more; `sharp` stays as the kind of each joint. The signs of the angles and the order of the two points of a distance are read from the positions as drawn (the solved source and the copy of `movedChain`).
4. *`ids`* and `OFFSET_IDS` (`:41-51`): `distances` one per line in the order of `sources`, then that of the gauge; `constraints` the rest; `helpers` the construction lines, then the points (helper points, gauge points, centres of arcs); the text of `unheld` as in the table.
5. *The texts of the branch and of the open end* (`:102-111`) name the end point of a curve of the outline at that vertex (the first by ID), not the key of the joined vertex, which is `origin` when the vertex is joined to the origin; `ids.unheld` lists such points too (`:133`).
6. *The comment at the top of the module* says what holds, by this section.
7. Unchanged: the state of the sketch (step 1), the walk, the geometry of the copy and its range (step 2), the check of the profile and the patch of the features (steps 6 and 7), `ids.sources`, `curves`, `ring`, `points`, `patched`.

**The summary of the tool** (`packages/engine/src/sketch-tools.ts:180`) says what really holds; its text:

> A copy of a closed outline held at a distance from it by constraints (D81). `curve` is any curve of the outline: the tool takes the whole closed outline it belongs to (the curves with its construction flag joined to it end to end). The outline is own lines, arcs joined tangent to a line at both their ends (round corners, the ends of a slot), or one circle. `side`: `outside` (the default) puts the copy around the outline, `inside` within it; it is meant of the loop itself, whether it bounds material or a hole. `distance` above 0, a number or an expression: every line of the copy has a dimension of its own (`ids.distances`), so give an expression over a parameter (`distance: "wall"`) to change them in one place. What holds the copy, with no freedom of its own and no constraint too many: every curve is held by its own source. A line of the copy has the direction of its source (an angle of 0 with it; parallel between two round corners) and a distance with a side: where the source is held horizontal or vertical by a constraint, a verticalDistance or horizontalDistance from an end of the source to the vertex of the copy there; otherwise a distance along a construction line square to the source (an angle of ±π/2 holds its side), to a helper point on the copy, or to the vertex of the copy at a round corner. At a round corner the vertex of the copy stays across the line from the vertex of the source (verticalPoints, horizontalPoints, or such a construction line), and the arc of the copy has a centre point of its own, which lies on the centre of the source. A circle gets a gauge: a point on it and a point on its copy, each on a construction line from the centre at an angle of 0 to `origin/x`, a horizontalDistance apart. The construction lines and points are in `ids.helpers`. The region between the outline and its copy is `{ outerLoop: ids.ring }`, a region like any other (a wall to extrude, a groove to cut, a lip). Every feature that reads the region the copy lies in gets the region of the copy added in the same batch (`ids.patched`), so its body stays as it was: an inside copy would otherwise turn a plate into a frame. A copy of a construction outline is construction too, and forms no region. Remove a copy in one batch: removeEntity of `ids.curves`, of `ids.helpers` in their order and of `ids.points`, and its region taken off the features of `ids.patched` (updateFeature), or by undo: otherwise those features lose their profile. Afterwards the copy follows the outline, its place and the distance. A change too large for one step ends in a conflict of the sketch (the sketch keeps its last positions) or an invalid profile, not in a copy on the wrong side: undo it and take the step in parts. Outlines of corners between lines held horizontal or vertical took every step tried; with round corners a size about five times larger in one step and moves of 500 failed; lines that are not held to an axis fail earlier, with round corners already at a size half as large again. A distance the outline cannot take (an inside copy larger than the outline, a radius used up) is such a conflict or an invalid profile too, and so is a value of 0, after which every larger value is right again. Three things the sketch does not say. Raising the distance in one step by more than about three times the radius of the smallest arc of the outline can turn over a round corner of the outline itself (a limit of the fillet): raise it in steps and look at the sketch. A line whose horizontal or vertical is removed later keeps a copy with its direction but not its distance, which was measured along the axis: remove the copy and make it again. `ids.unheld`: vertices where the source is tangent as drawn but no tangent constraint names its two curves; when the source stops being tangent there the arc of the copy still joins its lines but is no longer the arc of the source moved; add a tangent to the source for each, unless the joint is held tangent otherwise (such a joint is listed too): diagnoseSketch then reports the added tangent redundant, and it should be removed again. A corner of the source filleted later is not rounded in the copy. Refused: an arc that meets a line or an arc in a corner (an arc with its chord, a D, a keyhole: make the joint tangent) and two arcs that meet tangent; for these, and for every wall, cavity or clearance that needs no second loop in the sketch, the offset of the feature (`profile/offset`) is the robust way. Also refused: an open outline (projected curves and copies are no part of it: draw an own outline over them, projectSketch with `as: "own"`), an outline that branches (dividers: draw the loop in a sketch of its own), a spline in it, an outline that crosses or touches itself, two lines in one straight line joined at a point, a curve with no length or an arc with no radius, a distance the outline cannot take, a copy that would touch or cross itself, its source or another curve that forms regions, a copy beyond ±1e9, a sketch in conflict, and a sketch whose profile is invalid while a feature reads its regions (repair it first; the query sketchContacts says where).

**`packages/mcp/src/api.ts`**: the sentence of `MODELLING` at `:70` that begins "To hold an outline and its offset as two loops of one sketch" is replaced by the two sentences of the section MCP above ("This field is the robust way …"). The line of the section `sketch-tools` (`:624`) and the example (`:329`) stay.

**`packages/app/src/sketch-tools/offset.ts`**: the hint of the panel becomes "Click a curve of a closed outline of lines, round corners or a circle. The whole outline is copied at the distance and held by constraints, every line by a dimension of its own: a parameter as the distance changes them all at once. A change too large for one step ends in a conflict of the sketch: undo it and take it in parts. The features that use the region the copy lies in get the region of the copy, so their bodies stay as they were. A wall that needs no second loop in the sketch is simpler as the offset of the profile of its extrusion." The status line and the picks stay (an arc at a corner is refused by the engine with its text).

**Tests and docs**: sections 5 and 6. The review of the change is a full one (new heuristics of the solver).

**What is not straightforward**

- The dimensions of the copy are more: a rounded rectangle has four where it had one, and a line with a corner carries an `angle` of 0, which the app shows as a label of 0° beside the label of the distance. A tilted outline also shows a construction line per side.
- Outlines of lines that are not held to an axis are right or visibly not, but with round corners they are not followed at steps a user takes (a height from 50 to 80). If that is too little, the choice is to refuse an arc beside a line that is not held to an axis; the design keeps them, since every failure is seen.
- The limit of case 20 is in the source, not in the copy, and nothing of the tool can show it.
- An offset of an offset takes the helpers of a tilted line, since a copy is never held to an axis by a constraint of its own.
- The shapes with an arc at a corner, which the first implementation took and tested, are refused now.

## Implementation of the revision

Implemented on 2026-11-27 on the branch `gridfinity/medium`, as the commit after `4f06419`, by the list of the section above.

**Measured first.** The bases of the 16 shapes of the sweep, both sides, before any other test (`packages/scenarios/test/offset-kit.ts` builds them, as section 7 says): the freedom of the sketch unchanged (0), nothing redundant, and the constraints of one copy those of the table of counts of section 7, to the constraint, for every row (the rectangle, the L, the rounded rectangle, two round corners, the hexagon, the triangle, the slot, the triangle with round corners, the circle). Then the sweep, as a test (`packages/scenarios/test/sketch-offset-sweep.test.ts`, with the trials and the verdict in `offset-sweep.ts`):

| | Trials | Right | No copy exists | The source alone fails | Not followed | Silent | Silent of case 20 |
|---|---|---|---|---|---|---|---|
| The design | 1 569 | 1 271 | 124 | 110 | 55 | 0 | 9 |
| The implementation | 1 569 | 1 271 | 132 | 102 | 55 | 0 | 9 |

The right, the not followed and the silent trials are those of the design shape by shape, and the nine silent trials are the nine the design names (the rounded rectangle from 1 and 5 to 50, two round corners from 1 to 25, the rounded bin from 0.95 and 2 to 50, the rounded bin from 3 from 2 to 50, the triangle with round corners from 1 to 25 and 50 and from 5 to 50). Eight visible trials fall into "no copy exists" here where the design has "the source alone fails" (two round corners 2, the slot 2, the tilted slot 4); the order of the two tests decides it, not the tool. Every case the review found silent with the first hold is right. The whole sweep takes about 12 s alone, so it runs by default, with no subset behind a variable; its counts by shape are pinned in the test.

**What was done differently, or found.**

- **The hint of an open outline at the origin.** The first implementation added "projected curves and copies are not part of an outline here" to an open outline whose free end is joined to the origin, since the axes of the origin end there; the axes are left out of that test now.
- **A value of 0 on the slot** (case 22). On eight shapes, both sides, every value after 0 is right, as the design says, and also on the tilted slot, the quad and the triangle with round corners. The slot (tilted lines between two arcs) is solved at the second value of 0 with its construction lines of no length, and the values after it are conflicts until undo: visible, never silent, and pinned in `sketch-offset.test.ts`.
- **Case 27**, not measured in the design: a slot held by fixed points with no `tangent`, the centre of an arc moved by 1: the profile valid, the lines of the copy at 2, its arc still on its own centre at the old place with radius 7; by 3: an invalid profile. Pinned.
- **Case 24** measured as the design says: 1.3196 (1.32).
- **Case 26**: a test removes a copy of a rounded rectangle in one batch as the summary says (`ids.curves`, `ids.helpers`, `ids.points`, the region taken off) and gets the points, curves and constraints of before with the body of before.
- **The tests of the first hold** that pinned its limits (a line on the other side after 0, after a large reduction, after its source moved past it; the rectangle turned inside out; the circle folded) are replaced by their opposites (case 21: a conflict or an invalid profile, and back; case 22). The shapes that are refused now (an arc with its chord, a concave arc, a cap off tangent) are tests of the refusal.
- **The app**: the snapshot `sketch-offset.txt` changes by the hint and by the constraints of the batch (four `angle` and four oriented distances in place of four `distanceLineLine`); no other snapshot changes.

**The second review** (2026-11-27) found no silent fault outside case 20 and asked for its class to be stated exactly. Its own sweep: about 2 980 independent trials, 2 845 right, 92 conflicts, 7 invalid profiles and 6 silent, all of case 20; the 240 trials over the bins gave 231 right and 9 visible conflicts. It traced case 20 on the rounded rectangle of 60 by 40 with fillets of 6, outside, the distance from 1 to 31 in one step: all four fillets of the fully constrained source sweep 270° with their centres 12 mm outside their corners, the status stays ok, the plate over the outline grows from 4 738 to 5 765 mm³, and the copy does not follow (the centre of its arc 14.9 mm from the turned centre of the source); a raise of 18 held and one of 30 turned them. What changed after it:

- **The texts of case 20** (the summary of the tool, D81, the known limits of `docs/architecture/sketch.md`, the hint of the panel): the outline the user drew changes, the features built over it change with it, and the copy does not follow, where they said that the copy follows a wrong outline. The summary gives a check an AI can run after a large change (the area of the region of the outline by `sketchRegions` before and after, every round corner under 180° by get_sketch) and the measure of a step (no more than about three times the smallest radius of a round corner).
- **The tilted lines measured** for the summary, where it said they fail earlier: a hexagon 50 across took a move of its centre by 75 in one step with its copy and ended in a conflict at 100 (outside at a distance of 1: 100 held and 150 did not); a hexagon with a side held conflicted at 100; a tilted slot took 50 and conflicted at 75.
- **The sweep classes case 20 by its mechanism**: a trial is of case 20 only when an arc of the source turned over, its sweep changed by more than π/2 against the truth. The review asked for more than π; a turned fillet grows by π exactly (90° to 270°, 120° to 300°, 129° to 309° measured), so the test takes half that. The copy is checked against the source as the step left it, and the pinned list says the copy follows in none of the nine. Any other silent trial fails the test, a step of the distance alone too. The counts by shape are a floor of the right trials and a ceiling of the visible ones summed, and the header of the test says what a failure of each assertion means.
- **The backlog**: a warning when a solved arc turned over (the cheap guard, in place of the row of a turned fillet shown in a status), the sketch fillet holding the side of its centre (the root fix), and quieter labels of the offset's directions and helpers.
