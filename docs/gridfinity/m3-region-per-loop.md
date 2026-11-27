# M3: a region of a sketch survives a fault elsewhere in the sketch

Design of 2026-11-27 for the medium finding M3 of the Gridfinity session (backlog row "A region of a sketch survives a faulty loop elsewhere in the sketch"); revised the same day after the independent reviews `docs/gridfinity/reviews/fable-A.md` and `docs/gridfinity/reviews/opus-A.md`. Decision: [D79](../decisions.md#d79-the-regions-of-a-sketch-apart-from-a-fault-elsewhere-in-it). State: implemented 2026-11-27 (section "Implementation" at the end says what was measured and what was done differently). Lines are cited against `HEAD` `d9fa76d` of the branch `gridfinity/medium`.

**Straightforward: yes**, in the narrow variant designed here: the recompute, the queries and the drawing read the regions that stand; **the cut tools (`trim`, `split`, `extend`) keep treating a sketch with any fault as invalid as a whole**. Their region following (`packages/engine/src/sketch-cut.ts`) rests on "an invalid profile has no regions" in several places, and changing that is a design of its own with a full review of that module. This point changes three lines there, each a guard or a parameter: the regions read from the published result, the condition of the tight place handed in by the caller, and the refusals of `extend` applied to an outline that stands. What the cut tools then do to a feature that is alive again is measured and stated (section 3, "The cut tools").

Nothing here needs the owner's decision. One accepted consequence is named for the decision text: a part of a sketch with no extent inside a region (a circle of radius 0) leaves that region standing without a hole (section 3, "A part with no extent").

## 1. Goal and product view

One sketch often holds several unrelated profiles (the scoop and the label tab of a bin). When one degenerates at some value of a parameter, every feature over the sketch fails today, the unrelated ones included. With validity judged per connected part of the sketch, a failure stays where it is: the user, or an AI stepping a parameter, sees the one feature whose shape is truly broken, and a profile switched off by a size of 0 leaves the rest of the model standing.

## 2. What the code says today

- **`buildProfile`** (`packages/engine/src/sketch.ts:1059-1434`) has three checks, and each makes the whole profile `{ valid: false, regions: [] }`:
  1. a curve without a usable shape (`:1067-1108`): a circle without a radius or with one within the length tolerance, a line or an arc of no length, an arc of a radius within the tolerance, a spline of no length, **and a spline that touches itself** (`:1099`), which has a shape but is not pushed either;
  2. a pair of curves that meet away from a joined end; the loop stops at the first such pair (`:1110-1118`);
  3. after the regions are found, the check of the polygons a body would be built from (`tessellationProblem`, `:967-1014`, called at `:1431`): a loop of fewer than three points (`:984`), or two polygon edges that cross though their curves do not (`:1007`). It returns the first problem, the crossings in the order of the sweep along x.
- Between 2 and 3 the planar graph is built from the shapes; curves with one face on both sides are dropped as useless (`:1206-1209`), and only then the connected parts of the graph are found by the joined ends (`:1378-1415`); a part nested in a face of another is its hole (`:1418-1429`).
- **Readers of `Profile.valid`**: the recompute of a profile of regions, `invalidProfile` with the sketch in `refs` before any region is looked up (`packages/engine/src/recompute/profile.ts:19`); the published result of the sketch, `valid` and `regions` (`packages/engine/src/features/sketch.ts:277-278`, `SketchResult` at `packages/engine/src/types.ts:1860-1861`); the query `sketchRegions`, `status: 'invalid'` and no regions (`packages/engine/src/query/sketch-regions.ts:84`); the query `sketchContacts` (`packages/engine/src/query/sketch.ts:91-93`), whose `tight` place is computed only when there is no contact, no lying pair and no degenerate curve (`contactPlaces`, `sketch-cut.ts:3203`); and the cut tools (`sketch-cut.ts:2165`, `:2359`, `:2456-2461`, `:2492`, `:2501`, `:2539`, `:2575`, `:2643`, `:3091`, `:3117`, `:3247`), of which `:2460` reads the regions of the published result and `:2492` reads `Profile.regions` without asking `valid` itself. The cut tools call `profileOf` several times a batch (`:2358`, `:2455`, `:2490`).
- **Two things of the cut tools hang on the validity of the whole sketch.** `contactPlaces` and `sketchContactsOf` are not only the query: `invalidReason` (`sketch-cut.ts:3246-3250`) calls them for the text `split` without a curve refuses with when nothing can be cut (`:3089-3094`), and the chain of reasons (`:3231-3239`) reads `tight`. And `extend` refuses an extension that would leave a contact no tool can cut only "in a profile that was valid": the three named cases of `extendSpec` under `world.result.valid` (`:2165-2175`), and the rest by the profile after the batch (`:3117`).
- A wall and a generated profile do not read the validity at all (`recompute/profile.ts:60-73`).
- **The app** fills regions only when `valid` (`packages/app/src/sketch-mode.ts:312`) and says "The profile is invalid" in the panel (`packages/app/src/panels/sketch.ts:52-54`) and in its view of `sketchContacts` (`packages/app/src/queries/sketch-contacts.ts:17`, `:46`); the forms of an extrusion and a revolve choose a region by themselves among the regions of the result (`packages/app/src/features/extrude.ts:31`, `revolve.ts:190`, `:211`); the cure of `invalidProfile` in `docs/ui/errors.md:17` is "open the sketch and remove the crossings of curves". **MCP** reports `profileValid` and the count of regions in `get_model` (`sketchBrief`, `packages/mcp/src/tools.ts:299`) and in `get_sketch` (`:795`, `:836`). **The Onshape converter** records `regions.length` of every sketch in its summaries (`tools/onshape/sketch.ts:619`, `tools/onshape/probe.ts:154`); its uses of `valid` are strict.
- The dimensions `radius` and `diameter` refuse 0 (`packages/engine/src/catalog.ts:226-227`): an expression that gives 0 is a field error and the sketch keeps the last radius. A curve reaches no extent by other constraints (points placed by `fixed`, a `distance` of 0), as the scoop does.

**The claim of the backlog row, measured** on the saved bin (`sSide` holds the scoop outline `sc_*` and the tab outline `tb_*`, apart from each other; `scoopW = 0` makes the scoop radius 0):

- `scoop` and `tab` both end in `invalidProfile ["sSide"]`. Confirmed.
- `sketchContacts` names the cause already: `degenerate: ["sc_arc"]`, "the curve \"sc_arc\" has no length", and the two lines whose ends now lie on one place without being joined (`sc_l1`, `sc_l4`).
- `profileOf` over the curves of the tab alone, at the same solved positions, is valid and gives the region `tb_l1 … tb_l5` with the very polygon it had before; over the curves of the scoop alone it is invalid. So the parts can be judged apart, and the sound one is unchanged by it.

The row says "the regions are found per connected set of curves". That is the design; what the row does not say and the design adds is the region a faulty part lies **in** (section 3, "Lost regions").

## 3. The design

### Parts and faults

A **part** of a sketch is a set of curves that form regions, connected through joined ends (the vertex keys `joins(point)`, the same keys the graph uses; a circle is a part by itself). Dangling curves belong to the part they are joined to, so a part is wider than a connected part of the graph of today, which is formed after the useless curves are dropped: two loops joined by a dangling line are one part.

A **faulty curve** is one of:

- **a curve with no extent** (check 1 without the last case): it has no shape;
- **a spline that touches itself**: it is faulty and **keeps its shape** (its polyline), for the pair test and for the samples below;
- either curve of a pair of check 2. Every pair is tested, the faulty spline with the others; the loop no longer stops at the first;
- a curve named by a problem of check 3, **among all the regions of the sound parts**: also in a region that is lost for another reason (rule 2 below). So what a faulty part is does not depend on which regions are lost.

A **faulty part** is a part with a faulty curve. Two parts that cross or touch are therefore both faulty.

### Lost regions

A region is lost, and its features end in `invalidProfile`, when a faulty part reaches it:

1. **A region of a faulty part**: its outer loop holds curves of the part. A faulty part makes no regions at all.
2. **A region a faulty part lies in.** The part would be its hole, and a hole cannot be made of loops that are not valid; the region without the hole would be a silently different body (a plate without its slot). So the smallest sound region that holds the part is lost too.

What stands: every region of a sound part whose holes are sound. In particular a sound part **inside** a face of a faulty part stands (its region does not depend on what surrounds it), and a region that holds a sound part whose own face is lost stands (its hole is the sound outer boundary of that part).

**A part with no extent spoils nothing.** A faulty part whose every curve has no extent (a circle of radius 0, a line of no length on its own) is a point: it is faulty, its own region does not exist, and the region around it stands without a hole. That is the limit of the geometry (a hole of radius 0 is no hole) and the case the backlog row names: an option switched off by a size of 0 keeps the rest.

- When a feature cuts that circle's own region, it fails with `invalidProfile`, so the switch is visible on a feature.
- When the hole is only a hole of the plate's region (derived, the usual way), **no feature fails**: the plate is built without it. This is accepted and goes into the decision by name. It is not silent in the sketch: `valid` is false and `invalidCurves` names the circle, in the app, in `get_sketch` and in `get_model`. The case is narrow: a radius or diameter dimension cannot be 0 (section 2).
- A part that has any curve with a shape is not such a part: a slot whose arcs have no length but whose lines remain, and a spline that touches itself, lose the region they lie in.

### The algorithm (`buildProfile`, when the partial result is asked for)

1. Shapes as today. A curve with no extent goes to the set of faulty curves without a shape; a spline that touches itself goes there **with** its shape.
2. Parts by a union of the joined ends, over every curve that forms regions (those without a shape included, by their ends).
3. Every pair of the broad phase over the shapes is tested; both curves of a failing pair are faulty.
4. The graph, the faces, the parts of the graph and the holes are built **from the shapes of the sound parts only**. Those shapes are pairwise compatible, so this is the code of today over fewer curves.
5. For every faulty part, the middle of each of its curves that has a shape (the middle of the polyline of a spline) is tested against the sound faces with the ray test the holes use (`crossings`, with the box filter); the smallest face that holds it is lost. A curve of a faulty part that has a shape touches no sound curve (the pair would have failed), so its middle lies strictly inside or outside. A part with no shape at all has no sample (above).
6. **The check of the polygons, one pass that collects every problem** over **every region the graph of step 4 gave**, those lost in step 5 included: every loop of fewer than three points is named and its segments are left out of the sweep; the sweep does not return at the first crossing. The parts of all the named curves are faulty, and every region with a loop (outer or hole) that holds a curve of those parts is lost: the regions of such a part by their outer loops, the region it lies in by its hole. No graph is rebuilt and nothing repeats: the segments of the regions that remain are a subset of those tested, and every crossing among them was found. The result depends neither on the order of the sweep nor on step 5 (a sliver region that step 5 already lost still makes its part faulty, so the other regions of that part do not stand and `invalidCurves` names it).

**Only on request.** `profileOf` takes an option `{ partial: true }`, which the step of the sketch gives. Without it the function is the one of today to the letter (it returns at the first fault), so the cut tools, which call it several times a batch and never read the partial result, pay nothing. `profileProblem` (D65) is likewise the function of today unless it is asked to collect: then it returns the first tight place of the collecting path, in the order of today (the loops of fewer than three points in the order of the regions, then the first crossing of the sweep). Who asks is said under "The cut tools" and "Queries".

The result:

```ts
export interface Profile {
  valid: boolean;      // as today: false when any curve is faulty
  regions: Region[];   // as today: every region when valid, none when not (the cut tools read this)
  // Present when asked for and the profile is not valid: what of it stands.
  partial?: {
    regions: Region[]; // the regions no fault reaches, in the order of a valid profile
    curves: Id[];      // the curves of the faulty parts, sorted
    lost: RegionRef[]; // regions of sound parts that hold a faulty part: found by a sample (step 5) or by a hole loop (step 6), sorted
  };
}
export const standingRegions = (profile: Profile): Region[] => profile.partial?.regions ?? profile.regions;
```

`valid` and `regions` keep their meaning to the letter. A valid profile takes the path of today plus the union of step 2.

### Recompute (`recompute/profile.ts`)

For a profile of regions, in place of the test at `:19`: look every selected region up in `standingRegions(sketch.profile)`. For those not found:

- when the profile has `partial` and the region holds one of `partial.curves` in its outer loop, or is one of `partial.lost`: **`invalidProfile`**, `refs` the sketch and then the faulty curves of its outer loop (for a lost region the sketch alone), with the detail "the part of the sketch with these curves makes no valid loops; the query sketchContacts says where";
- otherwise **`noProfile`** with the regions, as today.

`invalidProfile` wins when both occur. The offset, the side shapes and the outline work on the selected regions only and do not change. A wall and a generated profile are untouched.

### What is published

`SketchResult` (`types.ts:1860-1861`):

- `valid`: unchanged in value; its comment says "false: some curves make no valid loops".
- `regions`: **the regions that stand** (all of them when valid). A sketch that is partly invalid shows, offers and lists its sound regions.
- `invalidCurves?: Id[]`: present when `valid` is false: the curves of the faulty parts.

`features/sketch.ts:277-278` publishes `standingRegions(profile)` and `partial.curves`. The status of the sketch feature does not change (an invalid profile is no warning today, and stays none: an open or unfinished outline is a legitimate sketch).

### The cut tools

**Pinned to today's behaviour, with one refusal added.** Three lines of `sketch-cut.ts` change; everything else there reads `Profile.valid` and `Profile.regions`, which did not change, and calls `profileOf` without the option.

1. **The regions before the batch** (`:2460`) become `world.result.valid ? world.result.regions.map(...) : []`: the published result now lists regions for an invalid sketch, and the tools go on as if it listed none.
2. **The tight place is looked for when the caller says** (`:3203`). `contactPlaces` gets a parameter: `'alone'` (the condition of today: the profile is not valid and there is no contact, no lying pair and no degenerate curve; the default) or `'always'` (whenever the profile is not valid, by the collecting path of `profileProblem`). `invalidReason` keeps `'alone'`, so **every text `split` without a curve refuses with stays word for word**; the query passes `'always'`. Without the parameter the chain of reasons (`:3231-3239`) would answer with the tight place where `master` says "the curves come too close to each other for the chord tolerance…": a sketch whose contacts are all left out by `contactFix` (the image of a contact of two sources, D68) with a sliver elsewhere.
3. **The named refusals of `extend` hold for an outline that stands** (`:2165`), below.

A test asserts that the result of a `split` and a `trim` over a partly invalid sketch (the commands and the lists of IDs) is what it is on `master`, and that the reason of `split` without a curve on the sketch of item 2 is the text of `master` (pinned on `contactPlaces` and `sketchContactsOf`: the sketch of item 2 cannot be made from a document, "Implementation").

**What the pin means for a feature that is alive again.** While any part is faulty, the cut tools do not follow regions by geometry (the face rule); they rewrite the regions that name a changed curve by names and list the feature in `pending` (`sketch-cut.ts:2501-2513`). Before M3 every feature over such a sketch was in `invalidProfile`, so this showed nowhere; after M3 a feature over a standing region builds a body. Measured on the bin at `scoopW = 0` (the scoop faulty, the tab sound), with two construction lines across the top side of the tab, and with a circle `qc` under a feature and a line `ql` that points at it:

| The tool, in the sound outline | What the tool does today | After M3 |
|---|---|---|
| `split` of `tb_l3` at a construction line (twice) | The region becomes `tb_l1 … tb_l5` plus the new pieces, `pending: ["tab"]` | The region exists with the same polygon: **the body is unchanged**; the side face of each new piece is named by the piece |
| `trim` of the middle piece (the outline is opened) | The region is rewritten to the curves that remain, `pending: ["tab"]`, not `dropped` | The loop is no region: **`noProfile`** (today `invalidProfile`), where a valid sketch drops the region from the feature |
| `trim` of a bar between two standing regions (by the code, not measured) | The outer loop without the bar, `pending` | `noProfile`, where a valid sketch follows into the merged region |
| `extend` of `ql` onto the circle `qc` | **Accepted**: `ql` ends on the circle, `uncut: ["qc"]`, `pending` and `patched` empty. With the sketch valid the same call is refused: "the extension of \"ql\" would end on the circle \"qc\", which would then have that one point and cannot be cut: the profile would become invalid; draw across the circle and trim instead" | **Refused with that text** (item 3). Without the guard the feature over `qc`, alive before, would be `invalidProfile` after, and nothing in the answer would name it |

So in a partly invalid sketch a `split` keeps the bodies, and a `trim` that opens or merges a standing region leaves its feature in `noProfile` until the regions are picked again; the tool says so in `pending`. This is the limit the decision records, and the reason for the backlog row "The cut tools on a partly invalid sketch".

**The guard of `extend`, and why a guard and not a row of the limit.** `extendSpec` refuses three cases by name when the profile was valid (`:2165-2175`): the stretch would meet a curve no tool cuts (`reach.stuck`), would pass a place where it only touches one (`reach.passed`), or would end on a circle that then has one point (`reach.target`). Each names one curve. The condition `world.result.valid` becomes **"the curve the refusal names or the extended curve is sound": the result is valid, or the result lists `invalidCurves` and that curve is not among them** (the extended curve added after the review of the implementation; a dangling curve is in the part it is joined to); of several curves met (`stuck`, `passed`) the first sound one is named. (Corrected in the implementation: a result without the list, one made before D79, knows no curve to be sound and behaves as before; the first draft read a missing list as "every curve sound".)

- A `trim` or a `split` that costs a live feature its region says so (`pending`), and the feature ends in `noProfile`, which names the cure. This `extend` says nothing about the feature (measured: `pending` empty) and turns a sound outline into a faulty one: the very loss, without a word, that M3 is there to prevent, made by a tool.
- The rule is the owner's of today ("in a profile that was valid, an extension that would leave a contact no tool can cut is refused"), applied to the part that is valid. The texts do not change.
- It is one condition over a list M3 publishes: no profile is computed, nothing changes in a valid sketch, and where both the curve met and the extended curve are faulty the tool stays as on `master` (an `extend` there is a repair of a broken outline). (Corrected after the review of the implementation: the first text asked only whether the curve met is sound, so a sound line of a standing outline, a dangling line at its corner included, extended onto a faulty spline was accepted and its outline lost without a word.)
- **What stays a limit:** the fourth refusal, for whatever the named cases do not cover, compares the profile after the batch with a valid one before (`:3117`). For a partly invalid sketch that would need the partial profile after the batch and a rule for which newly faulty curves count, which is the region following of the backlog row. Such an `extend` into a standing outline is accepted as today and its feature drops to `invalidProfile`; a row of section 4 and of the decision.

### Queries, the app, MCP

- **`sketchRegions`**: reads `standingRegions(state.profile)` for the holes (`sketch-regions.ts:85`) and lists the regions of the result; `status: 'invalid'` stays the answer for a profile that is not valid and now comes with the regions that stand and `invalidCurves`. The texts `summary` and `returns` and the comment of `SketchRegionsResult` (`:34-35`, "then it has no regions") say so ("invalid: some curves make no valid loops; `regions` are those that stand"). The `index` of a row is its place among the regions that stand, which is the place `get_sketch` gives it, since both list the regions of the result; both texts say "among the regions listed".
- **`sketchContacts`**: the contacts, the lying pairs and the degenerate curves as today. **`tight` is in the answer of the query whenever the profile has a tight place** (the query asks `contactPlaces` with `'always'`, "The cut tools", item 2): with M3 a polygon fault in one part is found next to a contact in another, `invalidCurves` names its curves, and the error of the feature sends the reader here. The chain of `reason` is the code of today (a degenerate curve, a lying pair, a contact that cannot be cut, the tight place, "too close"); in the query it can now end at the tight place where contacts exist, and in the refusal of `split` it cannot.
- **The app** (light): fills the regions whatever `valid` is (`sketch-mode.ts:312`); draws the curves of `invalidCurves` in the error colour; the panel says "Part of the profile is invalid (N curves); closed regions: M" with the hint of the contacts as today (`panels/sketch.ts:52-54`), and the view of `sketchContacts` says "Part of the profile is invalid" in its two texts (`queries/sketch-contacts.ts:17`, `:46`). The profile picker works on the regions of the result and needs nothing; the forms of an extrusion and a revolve, which choose a region by themselves (`features/extrude.ts:31`, `revolve.ts:190`, `:211`), now choose among the regions that stand of an invalid sketch, where they found none.
- **MCP** (`packages/mcp/src/tools.ts`): `get_model`'s `sketchBrief` (`:299`) adds `invalidCurves: <count>` when the profile is not valid, so `profileValid: false, regions: 3` is not read as a contradiction; `get_sketch` adds the list `invalidCurves` next to `profileValid` (`:836`) and lists the regions that stand; the advice at `:795` becomes "Part of the profile is invalid: invalidCurves are the curves of the parts that make no valid loops (some of them cross, touch, lie on each other or have no length, or their polygons are too thin for the chord tolerance); the query sketchContacts says which and where. The regions listed can be extruded; a region those curves bound, or one they lie in (unless their part has no extent: a point is no hole), cannot." (corrected after the review of the implementation: `invalidCurves` holds every curve of a faulty part, and a part with no extent is no hole) `describe_api` takes the comments of `SketchResult`.
- **The text for the AI** (`packages/mcp/src/api.ts`), in **`CONVENTIONS`, the sentence on regions (`:55`)**: after "…where `regions` is a list of `{ outerLoop }` taken from get_sketch." add: "A sketch may hold several outlines: when some of its curves make no valid loops (`profileValid: false`, the curves in `invalidCurves`), the regions get_sketch still lists can be extruded, and only a feature over a region those curves bound, or that they lie in (unless their part has no extent: a point, such as a circle of radius 0, is no hole), ends in invalidProfile (the query sketchContacts says where)." Nothing of `MODELLING` changes; the sentence of the section on the sketch tools about a profile with crossing curves (`:626`) stays true.

### Schema, commands

None. Nothing of the document changes; `valid`, `regions` and `invalidCurves` are results.

## 4. Edge cases

| Case | Behaviour |
|---|---|
| Two outlines apart, one degenerate (the bin at `scoopW = 0`) | `scoop` is `invalidProfile` (sketch, `sc_arc`, `sc_l1` …); `tab` is built as before |
| No fault | The path of today; `partial` absent |
| Every part faulty | `valid: false`, no regions, as today |
| Two outlines that cross or touch each other | Both faulty; the rest stands |
| A circle tangent to an edge of a rectangle | Both faulty (the strict rule of `docs/architecture/naming.md` holds per pair of parts) |
| A faulty slot inside a plate outline (arcs of no length, the lines remain) | The plate region is lost (`invalidProfile`), as today; outlines elsewhere stand |
| A closed spline that touches itself (a figure of eight) inside a plate | The spline keeps its shape: its middle is sampled and the plate region is lost; where it crosses a sound outline, that outline is faulty too |
| A sound hole inside a faulty outline | The hole's region stands; the outer region does not exist |
| A circle of radius 0 inside a plate | The plate stands without the hole; a feature over the circle's own region is `invalidProfile`; with no such feature nothing fails, and `invalidCurves` names the circle (accepted, above) |
| A radius dimension whose expression gives 0 | Not this case: the field refuses 0, the sketch warns and keeps the last radius |
| A line of no length joined to an outline | It is in that outline's part: the outline is faulty |
| A stray line of no length apart from everything | Its own faulty part with no extent: nothing is lost, `valid` is false and `invalidCurves` names it |
| Two loops joined by a dangling line, one of them faulty | One part: both loops are lost (today's graph would count them as two parts; the part is the wider, the conservative, rule) |
| A faulty construction curve | Not a curve of the profile; ignored, as today |
| Faults of the polygon check (a region thinner than the chord tolerance; a near miss of an arc), one or many | All found in one pass; the parts of the named curves are faulty. When the polygon of P1 crosses those of P2 and of P3, all three are faulty, whatever the order |
| A sliver region of a sound part, which a faulty part lies in | The region is lost by rule 2 and is still checked: its part is faulty, its other regions do not stand, `invalidCurves` names it |
| A polygon fault in one part and a contact in another | Both in `invalidCurves`; `sketchContacts` gives the contact and the tight place |
| A region selected that never existed, in a partly invalid sketch | `noProfile`, unless it names a faulty curve |
| A feature over several regions, one lost | The whole feature is `invalidProfile` (no partial result, the rule of `noProfile`) |
| An offset of a standing region | Unchanged; the offset works on the selection |
| Copies of a sketch pattern (D68), projections with `regions` (D69), an imported outline (D72) | Curves like any other: a copy that crosses another part makes both faulty; copies apart from a fault stand |
| The sketch in `sketchConflict` | The profile is judged on the positions used, as today |
| A sketch on a face, a revolve, a hole over points | Unaffected (a revolve reads `profile()` like an extrusion; a hole reads points) |
| A pattern of features over a standing region | Its source has a tool again, so the pattern runs |
| Suppression by an expression (M4) | The other cure for a profile that degenerates: `suppressed: "scoopW == 0"` on the feature. M3 makes the model right without it for the features that are not concerned |
| The parameter back to a sound value | The part is sound again; nothing is remembered. (On the bin, `scoopW` 0 → 0.001 left `sSide` in `sketchConflict`: the backlog row "A sketch that does not always come back", not this item) |
| `split` in a sound outline while another part is faulty | The body is unchanged; the feature is in `pending` (table above) |
| `trim` that opens or merges a standing region while another part is faulty | The feature is `noProfile` and in `pending` (table above) |
| `split` without a curve | As on `master`: it repairs what can be cut in the whole sketch, and refuses with the texts of `master` when nothing can be cut |
| `extend` onto a curve of a standing outline where no cut can be made (a circle that would get one point, a copy, a spline, a touch) while another part is faulty | Refused with the text of a valid sketch (the guard) |
| `extend` onto a curve of a faulty part | Refused with the text of a valid sketch when the extended curve is sound (its outline would become faulty); as on `master`, accepted, when it is faulty too: it may be the repair |
| `extend` that spoils a standing outline in a way the three named cases do not cover | Accepted as on `master`; the feature over that outline is `invalidProfile` and no list names it (limit) |
| Undo, the memo | Nothing to do: the profile is derived |
| A large broken import (2000 curves that cross) | In the step of the sketch every pair of the broad phase is tested, which is the cost of a valid sketch of that size, and the polygon check is one pass; the cut tools take the short path of today |
| The Onshape converter | Its summaries record the regions that stand for an invalid sketch (`regions`, `areas`), so a comparison with a baseline of before shows a difference there once; its checks by `valid` do not change |

## 5. Tests the implementation owes

- `packages/engine/test/profile.test.ts`: each row of section 4 that is about the profile, on small sketches: `valid`, `regions` (unchanged), `partial.regions`, `partial.curves`, `partial.lost` (by a sample and by a hole loop); that a valid profile is identical to the one of `master` (regions, loops, order); the standing region of a partly invalid sketch has the polygon it has alone; the figure-of-eight spline inside a plate and across an outline; the two loops joined by a dangling line; three parts whose polygons cross in two pairs, in both orders along x; many slivers and a sound region beside them; a sliver region with a faulty part inside it, whose part has another region; `profileOf` without the option answers as on `master` for each of these.
- `packages/engine/test/profile-broad.test.ts`: the broad phase with the loop that no longer stops (the same pairs, all of them).
- `packages/engine/test/contacts.test.ts`: `tight` next to a contact of another part in the query; `profileProblem` without the request to collect answers as on `master`, also for a sketch with a contact and a sliver.
- `packages/engine/test/sketch-cut.test.ts`: the pin: `split` and `trim` over a partly invalid sketch give the commands and the lists of `master`; **the refusal text of `split` without a curve** on a sketch whose only contact `contactFix` leaves out, with a sliver elsewhere, is word for word the one of `master`; `extend`: the three named refusals in a partly invalid sketch when the curve named is sound (the texts of a valid sketch), accepted when it is faulty, and unchanged in a valid and in a wholly invalid sketch.
- A new `packages/scenarios/test/partial-profile.test.ts` (real adapters):
  - two outlines in one sketch, each extruded; a parameter makes one degenerate (an arc of radius 0 between two lines, as the scoop), the other body keeps its volume and face names, the failed feature is `invalidProfile` with the curves; back again both stand;
  - the plate with a slot that degenerates partly (lost) and with a circle of no extent (stands);
  - **the cut tools on a live feature**: the sound outline split at a construction line while the other part is faulty, the body before and after equal and the feature in `pending`; the trim that opens it, `noProfile`; the `extend` of a line onto a circle under a feature, refused, the feature and its body as before.
- `packages/mcp/test/queries.test.ts` and `tools.test.ts`: `sketchRegions`, `get_sketch` and `get_model` on a partly invalid sketch; the sentence of the conventions.
- `packages/app/test/app.test.ts`: the panel text, the text of the view of `sketchContacts`, the fills of a partly invalid sketch and the region a new extrusion chooses there (a snapshot changes only if an existing step has an invalid sketch; the commit says so).
- `tools/onshape`: no test; the summary of one converted model is compared with its baseline once and the difference in `regions` of invalid sketches noted in `docs/onshape-import.md`.

## 6. Docs to update

- `docs/architecture/naming.md`, "Profiles and regions": the part, the faulty part, the two rules of a lost region, the part with no extent; "The graph" no longer says "the profile of the whole sketch".
- `docs/architecture/recompute.md` (`sketch.valid`, `regions`, `invalidCurves` in `FeatureResult`), `docs/architecture/extrude.md` (the table of errors: `invalidProfile` per region), `docs/architecture/sketch.md` (the cut tools: any fault is an invalid sketch; what `pending` then means for a live feature; the refusals of `extend` for an outline that stands and the one that stays a limit; the parameter of `contactPlaces`), `docs/architecture/api.md` (`sketchRegions`, `sketchContacts` and its `tight`), `docs/architecture/ai.md` (the sentence of the conventions, `get_sketch`, `get_model`).
- `docs/ui/sketch.md` (the fills, the error colour, the text), `docs/ui/queries.md` (the view of `sketchContacts`), `docs/ui/extrude.md` and `docs/ui/revolve.md` (the region a form chooses by itself in a partly invalid sketch), `docs/ui/errors.md:17` (the cure of `invalidProfile`: "open the sketch and repair the curves shown in the error colour; the other regions of the sketch are not concerned").
- `docs/onshape-import.md` (the counts of regions of invalid sketches).
- `docs/decisions.md`: D79, with the limit of the cut tools (the `trim`, and the `extend` the named cases do not cover), the guard of `extend` and its reason, the rule of a part with no extent and its accepted consequence.
- `docs/backlog.md`: remove the row; add "The cut tools on a partly invalid sketch (region following over the regions that stand)".

## 7. Risks and what to verify first

- **Probes run** (temporary tests over the saved bin with the real adapters, deleted): the measurements of section 2, and the rows of the table of "The cut tools" that say "measured" (the `extend` in the worktree at `d9fa76d`, with the sketch valid and at `scoopW = 0`). The batch of that `trim` also added a `coincident` between the two ends of the degenerate scoop that lie on one place (`sc_1`, `sc_5`), though the trim was in the tab; that is today's behaviour, was not looked into, and is not changed here.
- **The guard of `extend` changes what a tool answers on a partly invalid sketch**, the only such change: a call `master` accepts is refused. The review of the point reads it against the three cases of `:2165-2175` and their curves.
- **The largest risk is `sketch-cut.ts`**, which is why it is pinned: the implementer runs `packages/engine/test/sketch-cut.test.ts`, `packages/app/test/sketch-cut.test.ts` and `packages/scenarios/test/trim*.test.ts` unchanged first after the change of `buildProfile`, before anything reads `partial`.
- **Rule 2 by a sample point.** The middle of a curve of a faulty part is tested against sound faces. It is sound when the curve has a shape and touches no sound curve; an arc of a sketch that is not solved is read as the circle of its first end, so its middle may be off the drawn curve. That affects only which region is lost in a conflicting sketch. A test with an unsolved arc records what happens.
- **Performance**: a valid sketch pays one union over the ends more (to measure on the 200 slots of `profile-broad.test.ts`, 9 ms today); an invalid one pays the graph of its sound parts once a step, where today it returns early.
- **Review depth**: full (geometry and a heuristic).

## 8. Rejected alternatives

- **`regions` of `Profile` become the standing ones** (no `partial`): the cut tools read `regions` unguarded (`sketch-cut.ts:2492`) and build region patches from them; their behaviour on a broken sketch would change without a design.
- **A faulty part is left out and the region around it keeps no hole**: a plate would be built without the slot that broke, and its feature would say `ok`.
- **Any fault inside a region loses it, the part with no extent too**: then a hole switched off by a size of 0 breaks the plate, the very case the row wants to work.
- **A warning of the sketch for a faulty part with no extent**: a switch meant so would warn for ever, and an invalid profile is no warning of a sketch for any other fault; the sketch result, `get_sketch` and `get_model` name the curve instead.
- **The polygon check in rounds, each taking the first problem**: the result would depend on the order of the sweep, and a limit of rounds would lose every sound region of a sketch with many slivers.
- **The partial result computed always**: the cut tools call `profileOf` on invalid sketches several times a batch and would build a graph they never read.
- **`extend` into a standing outline as a row of the limit only**: the tool would turn a sound outline into a faulty one and name the feature in no list; a `trim` at least says `pending`. The guard is one condition over a published list.
- **The fourth refusal of `extend` (`:3117`) extended too**: it needs the partial profile after the batch inside the cut tools, which is the backlog row.
- **`tight` whenever the profile is not valid, for every caller**: the refusal of `split` without a curve would change its text for a sketch with filtered contacts and a sliver.
- **The polygon check over the regions that stand only**: what a faulty part is would depend on rule 2 (a sliver in a lost region would not count), and `invalidCurves` would leave out a part that cannot be built.
- **Judging each part by its own run of `profileOf`**: simple, but pairs of different parts would need a second pass and the hole nesting a third; one pass with a set of faulty curves is less code.
- **A warning on the sketch feature for a partly invalid profile**: an unfinished or open sketch is legitimate and would warn all the time; the features over the lost regions carry the error.
- **Regions made by crossing curves** (two overlapping circles give three regions): a different feature (the limit of the PoC in `naming.md`), repaired today by `split`.

## Review

Every finding of `docs/gridfinity/reviews/fable-A.md` and of `docs/gridfinity/reviews/opus-A.md` on M3 is taken into the design; none is rejected. Where a review offered a choice, or the design fixes a finding another way:

- First review, finding 7 (name the vanishing hole as accepted, or warn): named as accepted, for the reason in section 8. Finding 9 (behind an option, or lazily): the option of `profileOf`.
- Second review, major 1 (`tight` reaches `invalidReason`): the condition is passed by the caller, and the refusal text is pinned. Major 2 (`extend`): the guard for the three named cases, and a row of the limit for the fourth; the reasons are in section 3.
- Second review, finding 3 (step 6 depends on step 5), **another fix than proposed**: the review would define a polygon fault "among the regions that stand"; the design checks every region of the graph instead, so that what a faulty part is does not depend on rule 2 at all.

## Implementation

Implemented 2026-11-27 as D79 on the branch `gridfinity/medium`. What was measured and what was done differently:

- **Existing tests (section 7, the measurement first).** The whole suite before the change: 3156 tests, all passing. After the change of the engine (the profile, the step, the recompute, the queries and the three changes of `sketch-cut.ts`) and before any test was touched: 28 tests in two files changed their result. `packages/scenarios/test/trim-revision.test.ts`, 3 tests: its helper `expectWorldAsStep` (and one test of the world) compared the profile of the tools' world, computed without the partial result, with the regions the step publishes, which are now the regions that stand of an invalid sketch; the helper now asks for the partial result and compares `standingRegions`, a stronger check. `packages/app/test/app.test.ts`, 25 snapshot tests: the summary of the query `sketchRegions`, which the menu of queries shows as a title in every step, and in `trim.txt` the message of `invalidProfile` of the extrusion over the crossed sketch. With the app's change `trim.txt` also shows the panel text and the curves in the error colour, and `packages/app/test/sketch-cut.test.ts` the two texts of the view of `sketchContacts`. **No test of the cut tools or of the wall changed**: `packages/engine/test/sketch-cut.test.ts`, `packages/app/test/sketch-cut.test.ts` and `packages/scenarios/test/trim*.test.ts` passed unchanged right after the change of `buildProfile` (section 7) and after the whole engine change.
- **Performance (section 7).** A valid sketch pays nothing more: the parts are found only when a fault is (not "one union more"). On the 200 slots of `profile-broad.test.ts` with one slot degenerate, `profileOf` takes 0.7 ms without the option (the early return of before) and 14 ms with it (the graph of 199 slots and the plate).
- **The guard of `extend`, corrected.** The design read a result without `invalidCurves` as "every curve sound", which made a result of before D79 (the hand-made result of `sketch-cut.test.ts`, as on `master`) refuse where `master` accepts. A curve is sound when the result is valid, or when the result lists `invalidCurves` and the curve is not among them. Of the curves met before the stop (`stuck`) and of the touches passed (`passed`) the first sound one is named, so a faulty curve met first does not hide a standing outline behind it; in a valid sketch that is the first, as before. Corrected in section 3.
- **The pin of the refusal of `split` without a curve.** The sketch the second review named (its only contact left out by `contactFix` as the image of a contact of two sources, with a sliver elsewhere) cannot be made from a document: the contact of the two sources is listed beside the image of it, so `split` cuts it and refuses nothing. The parameter of `contactPlaces` is pinned on `contactPlaces` and `sketchContactsOf` directly, over a world with two copies of one entry and one copy number that cross and a sliver: `alone` gives "the curves come too close to each other…", `always` the tight place. The refusal of `split` without a curve on a partly invalid document is pinned by comparing the answer over the result of before and over the result of the step (the same text).
- **Back again (section 5, the scenario).** The parameter back to a sound value does not bring the sketch back: the solver leaves the arc of no radius in `sketchConflict` (at 5 as at 0.001; the backlog row "A sketch that does not always come back", which section 4 named). The scenario goes back by undo, which restores the document, and both stand.
- **A circle of no extent in the scenario.** A circle whose radius is held by a point on it is a conflict of the solver at the radius 0, and a radius dimension refuses 0, so the scenario makes the round hole of two half arcs whose points are placed by `fixed` with the radius as an expression; at 0 it is a part with no extent and the plate stands without it. The circle of radius 0 itself is tested in `profile.test.ts` over a geometry with that radius.
- **Details the design left open.** The middle of a circle as a sample is its rightmost point, the sample of its hole; of a spline the point at half the length of its polyline. A curve without a position (a circle without a radius) is a part by itself, keyed by its ID. `invalidProfile` of a region that holds faulty curves has `refs` the sketch and the faulty curves of the outer loops of the missing regions, in their order and without repeats; of a lost region the sketch alone; each with a message that the other regions are not concerned (the general text of the code is kept for a profile with no partial result, which the step never makes). The panel says "Part of the profile is invalid (N curves); closed regions: M" also when no region stands. `sketchBrief` adds `invalidCurves` only when the profile is not valid, also in the answers of `execute` and `sketch_tool`, which share it. The app's new case is a step of its own (`partial-profile.txt`): no existing step had a partly invalid sketch.
- **The Onshape converter.** No model was at hand to convert (no dump and no baseline in the worktree; fetching needs the owner's account), so the comparison with a baseline of section 5 was not run; `docs/onshape-import.md` says what such a comparison will show once. The converter's code did not change; it type-checks with `tsconfig.json`, which includes `tools/`.

### Review of the implementation

An independent review of `4f53f19` found no wrong body built silently: an oracle over 50 000 random sketches (the regions that stand are those of the sketch without the faulty curves, less the lost ones, and hold no point of a faulty curve) had no violation, and the profile without the option was the one of before on 20 000. Its findings are fixed in the next commit:

- **The guard of `extend` (serious).** It asked only whether the curve met is sound. A sound line of a standing outline (the review's case: a dangling line joined at a corner of the tab's rectangle, in its part) extended onto a faulty spline was accepted with `pending` empty, and the tab ended in `invalidProfile`. The refusal now holds when the curve met **or the extended curve** is sound; the tool accepts as before only when both are faulty. Pinned for the three named refusals and for the review's case.
- **Texts.** The description of `extend` for the AI (`sketch-tools.ts`) has the clause of D79. The sentence of `CONVENTIONS`, the advice of `get_sketch` and the comment of `SketchResult.regions` say that a part with no extent is no hole. The advice and the panel no longer say that every curve of `invalidCurves` crosses or touches: they are the curves of the parts that make no valid loops, and the query `sketchContacts` says which and where.
- **Known limits named and pinned.** Rule 2 loses a region also for a faulty part that could never be its hole (an open chain with a line of no length, two crossing lines): conservative, kept, and pinned in `profile.test.ts`. Arcs whose start is at their centre and whose ends are apart, in a sketch that is not solved, make a faulty part with extent but no shape, so no sample: the region around stands.
- **The review's probes, pinned.** The oracle in `profile-broad.test.ts` (4000 sketches; an arc read on the circle of its start, as the profile reads it, since in a sketch that is not solved its end vertex may lie off that circle and inside another region); a sample whose ray passes through two vertices of a sound region, outside and inside; and in `partial-profile.test.ts` a triangle that collapses at `h = 0` and comes back at `h = 10` by the parameter, beside a tab added into a base, a pattern of the tab, a hole on a point of the sketch and a projection of the tab extruded in another sketch: only the triangle fails, with its curves, and every face name stays.

