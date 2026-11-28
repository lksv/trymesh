# M2: a chamfer at the mouth of a hole

Design of 2026-11-27 for the medium finding M2 of the Gridfinity session (backlog row "A chamfer at the mouth of a hole"). Decision number: D78. State: implemented 2026-11-27 (section "Implementation" at the end); revised before that, on 2026-11-27, after two independent reviews (`docs/gridfinity/reviews/fable-B.md` and `opus-B.md`, section "Review" at the end). Line numbers are of the branch `gridfinity/medium` at `d9fa76d`.

**Straightforward: yes.** The chamfer is a field of the shape of the hole, not an edge blend on its rim (decided here, reasons in section 3). Two deviations from the wording of the backlog row, both decided here, no question for the owner:

1. The row offers the field also for "the bore of `countersink`". A countersink has no chamfer: its mouth is a cone already, and a wider or flatter mouth is its `headDiameter` and `angle`. The field is on `plain` and `counterbore` only.
2. A hole from the hardware catalog carries the chamfer because the shape has the field; the query `hardwareHole` gets no argument for it (a chamfer is no catalog size, as the extent is none).

## 1. Goal and product view

The rim of nearly every printed or drilled hole is broken: a magnet hole so the magnet goes in, a screw hole against the elephant's foot, a bore deburred. Today that is a second feature (an edge chamfer that names the rim of every hole, or a tapered cut over drawn circles), which a pattern of features does not take along, so a change of the grid leaves the new holes without it and nothing says so (16 of the 24 holes of the Gridfinity bin). As a size of the hole the chamfer goes into every point and every copy at every count, in one call.

## 2. What the code says today

- **The shape** (`packages/engine/src/types.ts:994-1008`): four variants by `type`, every field required, "No field has a default". `HOLE_FIELDS` and `HOLE_SHAPES` (`packages/engine/src/features/hole.ts:20-35`) describe the numeric fields and list them per kind; `holeShape` (`:39-45`) refuses a field of another kind by `onlyFields` and reads every listed field through `fields.number`. `SHAPE_FIELD_SPECS` (`:70`) makes the registry entries from `HOLE_SHAPES`, one per kind and field, so `fieldsOf`, `setField`, the form and `describe_api` follow the two tables.
- **The tool** (`features/hole.ts:220-226`, `sections`): a stack of sections for `buildStack` (`packages/engine/src/recompute/tool-stack.ts:46`), which shares a ring between two sections that meet in it (`:57-69`). A countersink is already "a cone at the mouth, then the bore sharing that ring": `[{ rings: [at(heads, 0), at(bores, head)] }, bore(head, false)]`. A side face is named by the key of the loop of the *first* ring of its section (`tool-stack.ts:108-113`, `:148`).
- **The guards** (`features/hole.ts:79-90`, `:163-185`, `:232-251`): `measured` gives the depth of the head and the largest radius; a head and a blind bore have to be longer than the resolution `δ = 1e-4 · max(1, scale)`; two holes of one feature must not overlap (`2 · outer`); for "through all" a head as deep as the reach builds a tool marked `refuseChange`.
- **The mouth at a plane** (D66, `features/hole.ts:140-158`): the level of `from` is measured over the exact outline of the hole at the mouth (the circles of the bore and of the head, the corners of a hexagon).
- **The faces** (`packages/engine/src/types.ts:1289-1298`, `:1317-1320`; `packages/engine/src/face-roles.ts:32-35`): `holeBore`, `holeHead`, `holeFlat` with the point, `holeSeat`, and the caps. The parts list counts a hole by its `holeBore` and `holeHead` faces (`packages/engine/src/query/parts-list.ts:205`).
- **A pattern** repeats a hole through its recipe (`ToolRecipe.build`, `features/hole.ts:232`), so whatever the sections hold is in every copy.
- **The edge blend** (`packages/engine/src/recompute/edge-blend.ts`, [edge-blend.md](../architecture/edge-blend.md)): a chamfer takes the rim of a hole as a circular edge between a plane and a cylinder. Its "Known limits": "no pattern of a chamfer or a fillet", "names by the place in the list", "one body per feature".
- **An optional numeric field** (D44, [document.md](../architecture/document.md), "An optional field of a feature"): a field whose description has a `default` may be absent; absent means the default and is not stored; `setField` adds it; a patch removes it with `null` (`extent/taper`, `profile/offset`, `clearance` of a combine are the models: `packages/engine/src/features/extent.ts:11`, `packages/engine/src/features/combine.ts:16,30-32`).

**The claims of the backlog row, checked.**

- "The chamfer is a feature of its own that names the rim edge of each copy": confirmed, and it works for one hole. Probe: a plate with a hole and a `chamfer` feature on the edge `{ a: P/endCap, b: H/holeBore/p1 }`, sizes 0.3, 0.8, 1.4, 1.6 and 3.2 on a bore of 3 mm, and the same on the rim of a counterbore of 6.5 mm: all `ok` (0.8 on the bore takes 3.573 mm³; 3.2 on the counterbore 2.4 deep is `blendDoesNotFit`, rightly). Neither rule about the axis of a circular edge meets a rim: the blend of a rim lies between the radius of the hole and that radius plus the size, never near the axis. (`f741ad2` refused a blend within two lifts of the axis before the kernel; this branch, commits `a026873` and `5189134`, builds such a blend and reports a failure of the kernel there as `blendDoesNotFit`, and keeps only the refusal of a blend that reaches the axis.) So the edge blend is not broken here; what it lacks is structural.
- The saved bin did not use the edge chamfer but a second feature `holeCone` (a tapered cut over four circles `hr1` to `hr4` drawn around the hole points), patterned together with `magnetHoles`. That keeps the count right but needs a circle per hole in the sketch and repeats the diameter of the head.

## 3. The design

### Why a field of the shape and not an edge blend on the rim

| | A field of the shape | An edge blend on the rim |
|---|---|---|
| Every point of one hole feature | one number | one edge name per point, listed |
| A pattern of features | in the recipe, so in every copy at every count | a chamfer has no recipe; the edges of the copies are named one by one and a new copy has none, with no warning (the finding itself) |
| Several target bodies | all of them | one body per blend feature |
| The geometry | one more ring of the tool the hole cuts with: one boolean, no new tool | a tool of its own per edge (lift, overshoot, six checks, two booleans) |
| Stable names | `holeChamfer` by the point | `chamfer` by the place in `edges` |
| A hole from the catalog | the shape carries it | a second feature |

Making the blend follow copies is the backlog row "Blends that follow the copies of a pattern", which is hard and has open questions. The field needs none of it. The edge chamfer stays for what the field does not do (the far rim of a through hole, a fillet on a rim, another angle on a counterbore).

### The document

```ts
// - `plain` and `counterbore` may have a `chamfer`: a cone of 45° at the mouth that widens it by
//   that much on every side and is that deep (mm, 0 or more; absent and 0 mean none). On a
//   counterbore it is on the rim of the head. A countersink is its own chamfer and a nut pocket has
//   none.
export type HoleShape =
  | { type: 'plain'; diameter: number; chamfer?: number }
  | { type: 'counterbore'; diameter: number; headDiameter: number; headDepth: number; chamfer?: number }
  | { type: 'countersink'; diameter: number; headDiameter: number; angle: number }
  | { type: 'nutPocket'; diameter: number; acrossFlats: number; headDepth: number; rotation: number };

// FaceName gains
  | { feature: Id; role: 'holeChamfer'; point: Id }   // the cone of the chamfer at the mouth, at the point
```

- **The field** `shape/chamfer`: `HOLE_FIELDS.chamfer = { title: 'Chamfer at the mouth', unit: 'mm', min: { value: 0 }, default: 0 }`, an optional numeric field by the rule of D44. `HOLE_SHAPES.plain` and `.counterbore` list it last. `holeShape` reads a listed field whose description has a default only when it is given, and otherwise leaves it out; the sentence "No field has a default" of the comment and of [hole.md](../architecture/hole.md) becomes "the chamfer is the one optional field".
- **Zero is allowed** and means none, so an expression can switch it (`if(chamferHoles, 0.8, 0)`, the switch of the Gridfinity project). A stored zero is kept, as for the taper.
- **One number, 45°.** The cone widens the mouth by `chamfer` and is `chamfer` deep. Another angle on a plain hole is a countersink; no second field.
- **Refused structurally**: the key on `countersink` and `nutPocket`, by `onlyFields` as today for any field of another kind. The message gets a clause for this key, since an AI will try it: "a countersink has no chamfer: its mouth is a cone already (headDiameter and angle)"; "a nut pocket has no chamfer".
- **`updateFeature`**: a shape of the same kind merges by field, so `{ shape: { chamfer: 0.5 } }` sets it and `{ shape: { chamfer: null } }` removes it. The predicate `removable` of the module (`features/hole.ts:285`; it is given the merged feature, `packages/engine/src/document.ts:604`) accepts the path `shape/chamfer` where the shape has none **only when the merged shape is `plain` or `counterbore`**: on a countersink or a nut pocket `{ shape: { chamfer: null } }` stays the invalid command it is for any field the kind does not have. Another kind replaces the shape whole, the chamfer and its expression with it (`mergePatch`); a patch that changes `type` and should keep the chamfer has to repeat it.
- **`setField`** reaches `shape/chamfer` on a plain hole and a counterbore that do not have it (a field of the registry with a default whose `when` holds), and refuses it on the other two kinds.
- **Registry**: unchanged (`namesFaces: true`, `producesTool: true`). References: none new.
- **No upgrade step.** The validator of a shape lists the fields it allows, so a build without the field refuses a document with it ("a hole of the type plain has no such field"), which is the case `packages/engine/src/schema.ts:8-10` names as needing no step. Documents without the field are unchanged; nothing is rewritten on load.

### The recompute

`measured` returns the chamfer `c` (0 when absent or 0) beside `head` and `outer`; `outer` grows by `c`.

1. **Checks of the step** (`invalidHole`, each with the numbers; after the existing check that the head is wider than the bore, with the same `δ`):
   - `0 < c ≤ δ`: "the chamfer is 0.0005 mm, not more than the resolution of the kernel at the size of this model, 0.004 mm".
   - counterbore, `headDepth − c ≤ δ`: "the chamfer of 3 mm is not shallower than the head, 2.4 mm deep" (or, within `δ` of it, "the head below the chamfer has to be longer than 0.004 mm").
   - plain, extent of a distance, `|distance| − c ≤ δ`: "the chamfer is 5 mm deep and the hole 4.75 mm: the chamfer has to be shallower than the hole" (or the clause about the bore below it).
   - The overlap of two holes of one feature uses `outer`, so the chamfers count.
2. **"Through all" with a chamfer on a plain hole** follows the rule of a head: in `build`, a tool whose `c` is below the reach by more than `δ` is the reach and the overshoot long; otherwise it is `c` and the overshoot long and carries `refuseChange: { code: 'invalidHole', detail: 'the chamfer is … mm deep and the targets reach only … mm from the mouth: the chamfer has to be shallower than the hole' }`. The code generalises today's `head` in these two places to "what lies above the bore": `head` for a counterbore (its chamfer is inside the head, by check 1), `c` for a plain hole.
3. **The outlines**: every circle of the hole has the number of sides of its largest circle, which now includes the mouth of the chamfer: `segments(2π, max(boreR, headR) + c, chordTolerance)`. One more list of regions, the mouth circles, with the key `c/<point>`.
4. **The sections**, from the mouth (`at(regions, depth)` as today):

   | Shape | Sections | Faces |
   |---|---|---|
   | plain, `c > 0` | the cone (the mouth circle of radius `boreR + c` at 0, the bore circle at `c`); the bore from `c`, sharing that ring | `holeChamfer`, `holeBore` |
   | counterbore, `c > 0` | the cone (radius `headR + c` at 0, the head circle at `c`); the head from `c` to `headDepth`, sharing that ring; a step; the bore | `holeChamfer`, `holeHead`, `holeSeat`, `holeBore` |
   | `c = 0` | as today, triangle for triangle | |

   Nothing changes in `buildStack`: two sections that meet in one ring share it, and the side of a section is named by the key of its first ring (the cone by `c/<point>`).
5. **The surface** of `holeChamfer`: a cone with the half angle π/4, its apex beyond the mouth along the hole at `R + c` (`R` the radius below the chamfer), its axis back towards the mouth: `{ surface: 'cone', apex: [cx, cy, mouth + sign · (R + c)], axis: [0, 0, −sign], halfAngle: π/4, along: [0, 0, 1] }`, the formula of the countersink's cone with `headR → R + c`. Its two rims are circles (`circleBetween`: a plane and a cone, a cone and a cylinder), so a sketch can project them and a later fillet or chamfer feature can take them.
6. **The mouth at a plane** (D66): the outline `planeLevel` measures gets the mouth circle of the chamfer (radius `outer`) per point.
7. **Facts**: unchanged (`depth`, `headDepth`, `startLevel`). The chamfer is a field; nothing is measured that the document does not say.
8. **Issues**: no new code. `noEffect`, `emptyResult`, `kernelFailure`, `brokenReference` as for any hole.

### The parts list

The query counts `holeChamfer` beside `holeBore` and `holeHead` (corrected after the review of the implementation: the text said the query is unchanged because check 1 keeps a bore below every chamfer, which is true of the tool but not of the material left; a flange thinner than the chamfer, or a plate under a blind hole, may keep only the cone, and the hole was then not counted). The cone is keyed by the point and the copy tags as the bore is, so it joins the same cut and a hole is counted once. `holeChamfer` is a role of its own on purpose: under `holeHead` a chamfered plain hole would read as a headed one. A plain hole with a chamfer `c` cuts what a countersink of 90° with `headDiameter = diameter + 2c` cuts; what differs is the name of the cone, the label and that a counterbore can have it.

The view of the parts list in the app marks the faces of the holes of a row by their roles (`packages/app/src/queries/parts-list.ts:80`: `holeBore` and `holeHead`); `holeChamfer` joins that filter, so the whole hole is marked, cone included.

### The query `hardwareHole` and the catalogs

No change of the query, its arguments or the catalogs: it answers what the catalogs know, and the caller adds `chamfer` to the shape it got, as it adds the extent. The summary of the query says so (the sentence is under "MCP"), and so does the summary of the hole (`info.summary`, `features/hole.ts:263-268`): "A plain hole and a counterbore may have a `chamfer` at the mouth (45°, mm)."

### The app

`packages/app/src/features/hole.ts`; no change of `FEATURE_UI`.

- The fields of a kind come from the registry (`fieldsOfKind`), so the field shows by itself; it gets the label `FIELD_LABEL.chamfer = 'Chamfer at the mouth (mm or an expression; empty = none)'` and, like the taper of an extrusion (`packages/app/src/features/extrude.ts:168`), an empty input removes the key from the draft instead of sending `NaN`.
- `shapeOfKind` (`:46-51`) answers the shape this kind had last in the form, or else fills the fields of the new kind with `NaN` for the preview to ask for. The chamfer follows the rule of the diameter of a fresh shape, in both branches: **the chamfer of the draft wins**. When the new kind takes a chamfer, the answer has the draft's (also over another one a remembered shape holds, and none when the draft has none); when it does not, the key is left out. It is never `NaN`.
- `holeCommand` (`:74-78`) sends `chamfer: null` in the patch of the shape when the draft has none and its kind takes one (the patch of the same kind merges, so an absent key would keep the old chamfer).
- *Fill from the catalog* (`:191-209`) replaces the shape; it keeps the chamfer of the draft when the kind of the answer takes one (as it keeps the extent for a screw), and the status line says so.
- `shapeText` adds ", chamfer 0.8 mm" (`shownValue`, so an expression shows).
- `packages/app/src/issue-text.ts`: `ROLES.holeChamfer = 'chamfer of a hole'` (`:11-25`; the record is typed by the roles, so it does not compile without), and `wallPart` (`:31`) prints " (at p1)" for it.
- `packages/app/src/queries/parts-list.ts:80`: the role in the filter of the view (above).
- `ownsFace` is by feature, so the cone is highlighted with the hole.

### MCP

- `describe_api` prints the comments of `HoleShape` and `FaceName` (above) and the field from the registry.
- **`MODELLING`** of `packages/mcp/src/api.ts` (the list from `:69`; not `CONVENTIONS`), the paragraph of the hole at `:74`. Four changes of its text:
  - the shapes: "`{ type: "plain", diameter, chamfer? }`, `{ type: "counterbore", diameter, headDiameter, headDepth, chamfer? }`" in place of the two without the key;
  - after "the head is at the mouth.", the new sentence: "Break the rim of a plain hole or a counterbore with `chamfer` (mm, a cone of 45° at the mouth, on a counterbore at the rim of the head; absent or 0 is none) rather than with a chamfer feature or a tapered cut: it is then in every point and in every copy of a pattern. A countersink and a nut pocket take none, and a change of `type` replaces the shape, so repeat `chamfer` in that patch.";
  - the faces: "`holeBore`, `holeHead` and `holeChamfer` with `point`" in place of "`holeBore` and `holeHead` with `point`";
  - the errors: "invalidHole when the head is not wider than the bore, is as deep as the hole or deeper (for through all: as deep as the targets reach from the mouth), **when a chamfer is not shallower than the head of a counterbore or than a plain hole**, or two holes overlap (their chamfers count)".
- **`MODELLING`**, the paragraph of the chamfer and the fillet at `:76`, after "(kind circle: the rim of a hole, a boss, a bore, a turned part)": "The rim at the mouth of a hole feature is better broken by the `chamfer` of its shape, which a pattern repeats; an edge chamfer names one edge of one copy."
- The query `hardwareHole`: one sentence at the end of its `summary` (`packages/engine/src/query/hardware-hole.ts`), which `describe_api` prints with the queries: "A chamfer at the mouth is not a catalog size: add `chamfer` to the `shape` of a plain hole or a counterbore yourself."

## 4. Edge cases

| Case | Behaviour |
|---|---|
| No field, or `chamfer: 0` | The tool of today, triangle for triangle; the face `holeChamfer` does not exist |
| An expression that gives 0 for some parameters | No chamfer for those; a reference to `holeChamfer` (a projected rim, an axis) is then a `brokenReference` or `brokenProjection` of *that* feature, as for any face that goes |
| An expression that fails or gives a negative number | `invalidExpression`, an error of the hole (a command with such a value is invalid); the last valid number stays in the field |
| `0 < c ≤ δ` | `invalidHole` (check 1); never a face dropped by the adapter without a word |
| `c ≥ headDepth` of a counterbore, `c ≥` the depth of a blind plain hole | `invalidHole` with both numbers |
| Plain, through all, the targets thinner than `c` | `invalidHole` from the mark when the tool cut a target; `noEffect` when it only touched (the rule of a head) |
| Several points | The same chamfer at each; the overlap check counts it (`2 · (R + c)` apart at least) |
| Count of a pattern of features down and up, a grid | Every copy has it: the product goal. The copies carry `holeChamfer` with their copy tag |
| A mirrored copy (D53) | The cone is its own mirror image; `applyTool` turns the tool over as for every stack |
| A pattern of bodies (also of a copy another pattern made) whose body has the hole | The faces are copied with the tag of the pattern, `holeChamfer` among them. A pattern of features cannot take a pattern as its source (`packages/engine/src/features/pattern.ts:26`, `:254`), so there is no pattern of a pattern of holes to think of |
| A copy far from the origin | Its `δ` is larger and is not checked again (the existing limit of the hole) |
| Suppressed, in error | No tool and no recipe, as today; a pattern of it is `brokenReference` |
| Kind changed to `countersink` or `nutPocket` by a patch | The shape is replaced whole; the chamfer and its expression go. A patch that carries a value of `chamfer` to those kinds is an invalid command. `chamfer: null` in such a patch is accepted when the hole had a chamfer (a removal is refused only where the feature before the patch lacks the path, `packages/engine/src/document.ts:604`, and the nulls of a new variant are dropped, `:235`): harmless, it asks for what happens anyway. Where the hole had none it is an invalid command |
| `{ shape: { chamfer: null } }` on a plain hole or a counterbore without one | Accepted, changes nothing (a form sends it). On a countersink or a nut pocket: an invalid command |
| Kind changed between `plain` and `counterbore` | Another variant replaces the shape, so a patch without the key drops the chamfer without a word, as every change of a variant drops what is not repeated; `MODELLING` says so and the form repeats it |
| The form: a kind chosen whose remembered shape has another chamfer, or none | The chamfer of the draft wins (as its diameter does for a fresh shape) |
| Undo, redo | The document is immutable; nothing special |
| The mouth off the sketch plane (`start`, `from`) | The chamfer is at the mouth wherever it is. A mouth in the air above the part cuts no chamfer and says nothing (the existing limit of a head outside the targets) |
| The far end of a through hole | Not chamfered: the field is the mouth's. A second hole from the other face (`from`), or an edge chamfer |
| A hole from the hardware catalog | The caller adds the key; the form keeps it across *Fill from the catalog* |
| A heat-set insert (plain, blind) | The lead-in for the insert; the depth of the catalog (`length + 1`) counts from the mouth, the chamfer inside it |
| Combine with a clearance, split, section, print check | The body has one more cone, a kind of face they all take (a countersink has it) |
| A later chamfer or fillet feature on a rim of the cone | Taken as any circular edge between a plane, a cone and a cylinder |
| The parts list | Counts the cone with the bore and the head, one cut per point and copy; the chamfer is no head |
| Insertion of another document (D62) | The role and its `point` are prefixed and keyed by the catalog like the other hole roles |
| An older document | Loads unchanged. A document with the field in an older build: refused on load, loudly |
| The Onshape converter | Emits no feature of the type `hole` (`tools/onshape/` has none); no change |

## 5. Tests the implementation owes

- `packages/engine/test/hole.test.ts`: the field accepted on `plain` and `counterbore`, with an expression, absent, zero; refused on the other two kinds with the clause; negative refused; `setField` adds it; `{ shape: { chamfer: null } }` removes it, also where there is none, on a plain hole and a counterbore, and is an invalid command on a hole that is a countersink or a nut pocket already; a chamfered plain hole patched to a countersink with `chamfer: null` is accepted and has none; a change of kind drops it with its expression, and keeps it when the patch repeats it; `fieldsOf` lists it only while present; load of a document with and without it.
- `packages/engine/test/face-roles.test.ts`: the new role keys and labels (`H/holeChamfer/p1`).
- `packages/scenarios/test/hole.test.ts`: the volume of a chamfered plain hole and of a chamfered counterbore against the frustum of the polygons (the helper `polygon` is there); the faces by name; the surface of the cone (apex, half angle, axis) for a hole into a face and for one from a plane `from`; the two rims projected as circles; the refusals of check 1 and of the mark of "through all"; two holes that overlap only by their chamfers.
- The same file, the Gridfinity regression: a counterbore with a chamfer in a pattern of features 3 × 2, the count raised to 4 × 2 and lowered to 1 × 1: the number of `holeChamfer` faces equals the number of holes each time, and the cut volume is the count times one hole.
- A mirrored copy of a chamfered hole (`packages/scenarios/test/mirror.test.ts`): closed, the volume of the original.
- `packages/app/test/app.test.ts`: the steps of the hole form show one more input, so `snapshots/hole.txt` changes; the commit says so. Steps that type a chamfer, change the kind to one that takes it (the chamfer stays), to one that does not and back (the chamfer of the draft, not of the remembered shape), and fill from the catalog (it stays). The view of the parts list marks the cone.
- `packages/app/test/issue-text.test.ts`: the label of the role.
- `packages/mcp/test/`: the test of `describe_api` that pins the hole's fields, if it lists them; the texts of `MODELLING` are not pinned word by word.

No numbered scenario of its own: the chamfer joins the scenario of the hole.

## 6. Docs to update

- `docs/architecture/hole.md`: the type, the document rules (the optional field), the checks, the table of sections, the surface, the limits (the far end, the fixed angle, no nut pocket).
- `docs/architecture/naming.md`: the role `holeChamfer`.
- `docs/ui/hole.md`: the field, the kind change, the catalog fill.
- `docs/decisions.md`: D78 in the table and in full (the field against the edge blend, 45° only, why not on a countersink, why `hardwareHole` is unchanged).
- `packages/mcp/src/api.ts`, `MODELLING` (the paragraphs at `:74` and `:76`), and the summaries of the hole and of `hardwareHole`: the sentences of section 3, "MCP".
- `docs/backlog.md`: the row "A chamfer at the mouth of a hole" goes; the row "Blends that follow the copies of a pattern" keeps its sentence that the chamfer of a hole is covered.

## 7. Risks and what was verified first

- **Probe (run, 2026-11-27, deleted):** `buildStack` with the sections of section 3 as they stand, for a bore of 3 mm and a head of 6.5 mm × 2.4 mm, 4.75 deep, 48 sides, chamfers of 0.8, 0.3 and 0.05 mm, each cut from a plate 40 × 30 × 10 with the mouth circle lying exactly in the top face. Every stack built without a change of `buildStack`; the volume of the tool and of the cut agreed with the frustum formula within 2e-5 mm³ in all six cases (the smallest chamfer takes 0.012 mm³, so the agreement means something); the faces of the result were the cone, the head, the seat and the bore. So the three-section stack (cone, head sharing its ring, step, bore) is taken as it is. (A fourth size, 0.002 mm, built too, but it takes about as much as the agreement and check 1 refuses it on that plate, so it shows nothing.)
- **The reviewer's probe:** a plain hole with a chamfer `c` cut today as the equal countersink of 90°, on plates of 40, 200 and 400 mm with cones 0.01 to 0.3 mm deep: every cone above `δ` came out with its face and the right volume, every one at or below `δ` was `invalidHole`. So the `δ` of check 1 is enough for the plain case; for a counterbore the same guard is the head's.
- **Probe (run, deleted):** the edge chamfer on the rim, section 2.
- The count of sides grows with the mouth circle, so the bore of a chamfered hole can have a few more sides than the same hole without (as the bore under a head has). A pin that fits such a bore is judged by the fit rule of the collisions either way.
- Review depth: a geometry change of a tool, so a **full** review (the table of CLAUDE.md), although the construction is the countersink's.

## 8. Rejected alternatives

- **An edge blend on the rim**, chosen by a rule or following the copies: section 3; it is the hard backlog row.
- **A chamfer on every kind.** On a countersink it is a second cone on a cone (use `headDiameter`). On a nut pocket it is six planes and six new face names for a case nobody asked for; the rings would pair (six points each), so it can be added later without a change of the stack.
- **An angle field.** A second number on every chamfer for a rare need; a plain hole has the countersink for it.
- **A fillet at the mouth.** A torus section needs several rings per radius and its own surface; the edge fillet does it for the single hole.
- **`holeHead` as the role of the cone.** The parts list and the labels would take a chamfered plain hole for a headed one.
- **An argument `chamfer` of `hardwareHole`.** It would only copy its value into the answer and would need a refusal for two of the five uses.
- **A chamfer at both ends of a through hole.** The far end depends on the targets ("through all"); it is another face on another side and belongs to a second hole or to the edge chamfer.

## Review

The independent review (`docs/gridfinity/reviews/fable-B.md`) found no blocker and seven minor points. All seven are in the text above: the line numbers, the condition of `removable`, `MODELLING` with its four changes, the rule of `shapeOfKind`, the view of the parts list, the probe row that showed nothing, and the clause about a change of `type`. None was rejected.

The second review (`docs/gridfinity/reviews/opus-B.md`) found two wording points in section 4, both taken: `chamfer: null` in a patch to another kind is refused only where the hole had no chamfer, and the row about a pattern of a pattern described nothing that exists.

## Implementation

Implemented on 2026-11-27 as D78, as designed. What the design left open, the simplest choice consistent with the hole code, and what was measured:

- **The texts of check 1** follow the texts the step already has for a head, with the numbers in the same places: "the chamfer is 0.003 mm, not more than the resolution of the kernel at the size of this model is 0.004 mm", "the chamfer is 3 mm deep and the head 3 mm: the chamfer has to be shallower than the head" (within `δ`: "… the head below the chamfer has to be longer than 0.004 mm, …"), and the same for a plain hole with "the hole" and "the bore below the chamfer". The design's sample "the chamfer of 3 mm is not shallower than the head, 2.4 mm deep" says the same thing in another order. The checks run after those of the head, so a head that is already wrong is reported first.
- **The refusal on a countersink or a nut pocket** keeps the generic clause in front of the reason: "shape.chamfer: a hole of the type countersink has no such field; a countersink has no chamfer: its mouth is a cone already (headDiameter and angle)". It is tested before `onlyFields`, from a table `NO_CHAMFER` by kind.
- **`removable`** accepts `shape/chamfer` when `HOLE_SHAPES` of the merged shape's kind lists the chamfer, so the condition reads the table, not the two kind names.
- **"Through all"** generalises the head in `build` to the part above the bore: the head when there is one, otherwise the chamfer. The mark's text names which ("the chamfer is 0.8 mm deep and the targets reach only 0.5 mm from the mouth: the chamfer has to be shallower than the hole").
- **The sides of a tool** are sorted by key, so the cone (`c/<point>`) comes between the bores and the heads in the face table of a tool; nothing reads that order.
- **The app.** The field's change handler leaves the key out of the draft when the input is empty and the field has a default in the registry (`optionalOfKind`), so no name of a field is special-cased there; `shapeOfKind` and the fill from the catalog both go through one helper, `withChamfer`. The status line of the fill also says when the chamfer goes ("the chamfer of 0.4 mm goes, a countersink has none"), which the design did not ask for but which a user would otherwise not see. The sentence at the end of the summary of `hardwareHole` is the title of its entry in the query menu of the toolbar, so every app snapshot that records the toolbar changed by that line.
- **Measured** (`packages/scenarios/test/hole.test.ts`): the volume of a chamfered plain hole (bore 3.4, chamfer 0.8, two points) and of a chamfered counterbore (3.4 / 6 / 3, chamfer 0.5) through a plate 10 thick agrees with the frustum of the polygons within 0.01 mm³; a chamfer of 0 gives the counterbore without one in the same positions and triangles; the cone's apex is at `R + c` below the mouth both into a face and from a plane `from`. The Gridfinity case (a chamfered counterbore in a grid of features 3 × 2, then 4 × 2, then 1 × 1, counts as parameters) has one `holeChamfer` face per hole each time and the volume of the count within 0.05 mm³. A mirrored copy of a chamfered plain hole and of a chamfered counterbore (`packages/scenarios/test/mirror.test.ts`) changes the plate by what the source changed, on the surfaces of its faces.
- **Nothing in the design was found wrong against the code** before the review of the implementation. That review found one claim wrong: "a bore is below every chamfer" holds for the tool, not for the material left, so the parts list did not count a chamfered plain hole whose body keeps only the cone (a flange 0.6 mm thick under a pocket, a plate 0.5 mm thick under a blind hole). `holeCounts` now takes `holeChamfer` too (section "The parts list" above is corrected). The same review had pinned in `packages/scenarios/test/hole.test.ts` what it measured as right but found untested: the cone from a sketch at the bottom through all forward, a mouth above the face (part of the cone, or none and no message), the cone of a copy of a pattern of features and of bodies, a fillet and a chamfer on both rims of the cone, and two hole features whose chamfers overlap. `MODELLING` names the refusal of a chamfer not larger than the resolution of the kernel.
