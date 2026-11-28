# M8: the near-flush union of the kernel adapter: a reproduction and a diagnosis

Design of 2026-11-27 for the medium finding M8 of the Gridfinity session (backlog row "A repair of the near-flush union of the kernel adapter", its note "medium, next: a minimal repro first"). Decision number: D77. State: reproduced and diagnosed by probes; implemented 2026-11-27 (tables b and c measured again by the implementer, section "Implementation" at the end). Revised 2026-11-27 after the independent review (`docs/gridfinity/reviews/fable-B.md`, section "Review" at the end), which repeated every table and found the first diagnosis one-sided. Line numbers are of `master` at `2478272`.

**Straightforward: yes, as what the item asks for** (a minimal reproduction pinned as a test, and a diagnosis). **No repair is part of it, and none is in sight that the measurements support.** Three things the owner should know, none of them a question for this point:

1. **The failure is not a few per cent.** The backlog row speaks of parts "refused in a few per cent of the cases". The construction the Gridfinity session met is refused **in every position tried**: two bodies that meet flush at a round rim both have, the rim divided into different polygons by the two, and a face of either that leaves the rim at a slope. A plate with a hole and a countersunk block joined under it is enough (six features).
2. **The cause is on the engine's side of the port as much as in the adapter**: the engine divides one circle into different polygons for different tools (a prism by the radius of its outline, a tapered tool by its largest ring), and the crescents between two such polygons are the "detail smaller than the kernel tolerance at flush faces" the adapter refuses by design ([ports.md](../architecture/ports.md), "Limits", "Resolution").
3. **The one thing that passed everywhere is the order**: join the two bodies first and make the shared rim afterwards with one cut through both (every try but one, and that one is another construction: section 4). Equal polygons help only partly, counts that are multiples of each other are not a cure, and the roles of target and tool matter: with the sloped face in the *target*, at 45° and steeper, the union is refused at every size tried, in nearly every position (a shallow slope mostly joins).

A side note on the saved bin: on `master` its `cutterFillet` (a fillet of `rf − 0.01` = 2.79 mm on corners of 2.8 mm) is `blendDoesNotFit`, by the refusal of `f741ad2` (a blend within two lifts of the axis of a circular edge). That refusal turned out to refuse a working model and is replaced on the branch `gridfinity/medium` (commit `a026873`: such a blend is built, and a failure of the kernel there is reported as `blendDoesNotFit`), where the fillet is `ok` again. The probes below ran on `master`, so with the cutter not filleted; the fillet is at the bottom of the pockets and does not touch the lip.

## 1. Goal and product view

A union of two parts that meet flush is the last step of many models (a lip on a bin, a boss on a plate, parts cut apart and joined again). When the kernel refuses it, the author sees `kernelFailure` and a text about a folded triangle, has no idea which of the faces is at fault, and moves things by half a millimetre until it passes, which changes the part. The item makes the failure reproducible in four primitives, says what causes it and what avoids it, and puts both where the AI and the next repair read them.

## 2. What the code says today

- **The adapter** (`packages/kernel-manifold/src/index.ts:80-109`): `prepareTool` shifts every planar face of the tool that lies in the plane of a face of the body by the overlap so that the tool grows (`src/coplanar.ts:141-181`); the vertices of the shifted face move **along the neighbouring faces** (`moveVertices`, `coplanar.ts:105-134`), so the neighbours do not tilt. After the boolean `restoreShifted` (`coplanar.ts:203-359`) puts every vertex back from the original geometry, and `verify` (`index.ts:161-168`) refuses a mesh that is open or has a triangle turned against its planar face: "the result of the boolean has a folded triangle (a detail smaller than the kernel tolerance at flush faces)". Only the tool is shifted, so the two operands are not treated alike.
- **The tolerances** (`src/geometry.ts:39-52`): from D, the diagonal of the box of both solids but at least twice their largest coordinate: one plane within 1e-5 D, the overlap 4e-5 D, a sliver 8e-5 D. For the bin 3 × 2 about the origin (D = 156 mm) the overlap is 0.0062 mm; for a plate from 0 to 80 mm (D = 160 mm) it is 0.0064 mm, from 0 to 40 mm 0.0032 mm.
- **The documented limit** ([ports.md](../architecture/ports.md), "Limits"): "A detail smaller than about 1e-4 D … right next to flush faces is not handled reliably … The result is then either right or the error `kernelFailure`"; "From 0.05 mm up all tried positions passed".
- **The polygons of the engine**: an arc is divided by its radius and the chord tolerance (`segments`, `packages/engine/src/sketch.ts:946-949`). An outline moved by an offset is divided "by the radius the curve has now" (`piecesOf`, `packages/engine/src/recompute/outline.ts:324-325`); every ring of a tapered tool has the largest count any of its rings needs (`taperRings`, `outline.ts:424`, [extrude.md](../architecture/extrude.md), "The tool: a stack of rings"). So one circle of a sketch (r = 1.15) is a polygon of 24 sides in a prism and of 40 sides in a cone that starts on it and widens by 2 mm; for r = 5 it is 50 and 59. At the chord tolerance 0.01 two such polygons differ by less than 0.01 mm everywhere.
- **The checks of the engine** (`packages/engine/src/recompute/body-boolean.ts:217-281`, `checkVolume` and `checkSheets`): a union of two bodies is held to the volume identity and to no new faces lying back to back; either refusal is a `kernelFailure` of the combine (`ResultCheckFailed`). The detail of a `kernelFailure` is the kernel's or the check's message as it is (`packages/engine/src/features/combine.ts:72`; for an `add`, `packages/engine/src/recompute/services.ts:155`).
- **The tests**: `packages/kernel-manifold/test/precondition.test.ts` pins the band; `test/review.test.ts` pins known refusals in tables with the instruction what to do "on the day the adapter answers it" (the table `SLIVERS`, case 3 of D51); the fuzz generators (`test/fuzz.ts`, `test/taper-fuzz.ts`) never make two polygons of one circle, so no seed of theirs can hold this case.

**The claims of the backlog row, measured on the saved bin** (`gridfinity-3x2.json` of the session; the lip support `lipRing` is a new body from the outline of the bin moved by `profile/offset`, cut by a cone of 45°, joined to `bin` by the combine `lipJoin` as its tool; the lip itself is cut by `lip1` to `lip4`). The session's cure was three changes at once; taken apart:

| `lipRing` offset | its top | `lipJoin` before `lip1` | `lipJoin` after `lip4` |
|---|---|---|---|
| 0 (flush on the outer faces) | flush under the lip (`fillTop`) | ok | **`kernelFailure`, folded triangle** |
| 0 | 0.5 mm higher | ok | **`kernelFailure`, 0.0196 mm² of faces back to back** |
| −wall/2 (inside the wall) | flush | ok | **`kernelFailure`, folded triangle** |
| −wall/2 | 0.5 mm higher (the file as saved has this, joined before) | ok | ok |
| −wall (flush on the pocket walls) | flush | ok | **`kernelFailure`, folded triangle** |
| −wall | 0.5 mm higher | ok | ok |

- Confirmed: the failure, its text, and that joining before the cuts of the lip avoids it (6 of 6).
- To correct: "faces lay flush on the faces of the bin" is not the cause by itself. With the lip cut by `lip1` alone the failure stays; with square corners instead of round ones it goes (below). What matters is the rim the ring and the cut share.
- The same model at 1 × 1 (71 mm) is refused by the engine's check instead ("0.0026 to 0.0053 mm² of faces lying back to back"): the adapter answered and left a remnant. Both are `kernelFailure`; none of the variants gave a wrong body without a word.

## 3. The reproduction and the diagnosis

### Three levels, each a probe that was run (2026-11-27, files deleted; b and c repeated by the reviewer and again for this revision)

**a. The lip by primitives** (`packages/kernel-manifold/test`, the frame `IDENTITY` only; the bin the target, the ring with its cone the tool): a rounded rectangle O(d) (half sizes 20.75 + d, corner radius 3.75 + d, each corner divided by `segments` at 0.01); the bin a prism of O(0) from z 4.75 to 45.55, less the pocket O(−0.95) from 7 to 40.8, less the lip cut O(−2.6) from 40.8 to 42; the ring a prism of O(−0.475) from 38.2 to 40.8 less a cone from O(0) at 38.2 to O(−3.6) at 41.8 with 11 sides a corner. The top of the ring lies flush under the ledge of the lip and ends at the rim of the lip cut, where the cone has the radius 1.15 too.

| Variant | 1 × 1 and 1.5 × 1 (D = 91 mm, overlap 0.0036) | 2 × 1 and longer (D ≥ 102 mm, overlap ≥ 0.0041) |
|---|---|---|
| as the engine divides it: the lip corner 6 sides, the cone 11 | joined | **folded** (2, 2.5, 3 and 4 units, and 3 × 2) |
| the lip corner 11 sides, as the cone | joined | joined (to 4 units; with every outline at 11 sides to 8 units) |
| the ring joined before the lip cut | joined (1 × 1) | joined (3 × 2) |

The ring flush on the pocket walls instead (O(−0.95), its knife edge on the wall) is a second way into the same limit, which depends on the position: at 1 × 1 it is folded with the engine's counts and with every outline at 11 or at 16 sides, and joins with 8 sides, with square corners, without the lip cut, with its top 0.3 mm below the ledge, and at 2 × 1 and 3 × 1 with 11 sides. The ring flush on the outer faces (O(0)) at 3 × 2 is folded in either order. Neither is pinned: the minimal case below is the deterministic one.

**b. The minimal case, four primitives** (`rim` of section 5): a plate W × 30 × 2 with a round hole of `n1` sides; under it, flush, a block 20 × 20 × 2 with a conical hole of 45° that ends in the same circle at the contact, of `n2` sides. The union **both ways**: the plate the target and the block the tool (the sloped face in the tool), and the block the target and the plate the tool (the sloped face in the target). In `IDENTITY` and in 20 other positions of `randomFrame(rng(11))` (the draws that are `IDENTITY` skipped), joined / refused:

| W | r | n1 / n2 | the cone | the plate the target | the block the target | Note |
|---|---|---|---|---|---|---|
| 80 | 1.15 | 24 / 40 | 45° | **0 / 21** | **0 / 21** | the counts the engine gives this hole |
| 80 | 5 | 50 / 59 | 45° | **0 / 21** | **0 / 21** (4 of them "not a closed surface") | the same for r = 5 |
| 40 | 1.15 | 24 / 40 | 45° | 1 / 20 (only `IDENTITY` joins) | **0 / 21** | half the size does not cure it |
| 40 | 1.15 | 24 / 44 | 45° | 21 / 0 | **0 / 21** | the roles decide |
| 80 | 1.15 | 24 / 44 | 45° | 13 / 8 | 0 / 21 | |
| 80 | 3 | 32 / 44 | 45° | 3 / 18 | 0 / 21 | |
| 80 | 1.15 | 24 / 44 | 72° from the axis | 1 / 20 | 0 / 21 | |
| 80 | 1.15 | 24 / 44 | 11° from the axis | 21 / 0 | 19 / 2 | |
| 80, 160 | 1.15 | 24 / 44 | none: a cylinder | 21 / 0 | 21 / 0 | flush faces and two polygons alone are fine, both ways |
| 40, 80 | 1.15 | 24 / 24 | 45° | 21 / 0 | 21 / 0 | equal polygons coarser than the overlap |
| 80 | 5 | 50 / 50 | 45° | 21 / 0 | 21 / 0 | the same |
| 160 | 1.15 | 24 / 24 | 45° | 21 / 0 | 14 / 7 | equal, the sagitta (0.0098) under the overlap (0.0128) |
| 80 | 5 | 96 / 96 | 45° | 21 / 0 | 1 / 20 | equal, the sagitta (0.0027) under the overlap (0.0064) |
| 80 | 1.15 | 44 / 44 | 45° | 20 / 1 | 21 / 0 | |
| 80 | 1.15 | 24 / 48 | 45° | 21 / 0 | 1 / 20 | one count a multiple of the other |
| 80 | 3 | 32 / 64 | 45° | 21 / 0 | 1 / 20 | |
| 80 | 5 | 50 / 100 | 45° | 21 / 0 | 4 / 17 | |
| 160 | 3 | 32 / 64 | 45° | 19 / 2 | 1 / 20 | |

What "joined" holds (closed and sound in every case; the volume against the two volumes together; the components the library's `decompose` counts):

| Rows | The volume | Crumbs |
|---|---|---|
| the cylinder; equal counts (24 / 24, 50 / 50, 96 / 96, 44 / 44) | within 0.0025 mm³ (W = 40 and 80: 0.0014); 24 / 24 at W = 160 with the block the target, where it joins, 0.008 | none: one component in every joined result, both ways |
| different counts that are no multiples, the plate the target (24 / 44) | low by up to 0.018 mm³ | in 6 of 21 results at W = 40 and 9 of 13 at W = 80: up to 3 components |
| multiples, the plate the target | low by up to 0.025 (24 / 48), 0.041 (32 / 64), 0.070 (50 / 100) and 0.079 mm³ (32 / 64 at W = 160) | 24 / 48: in 15 of 21, up to 7 components; 50 / 100: in 2; 32 / 64 at W = 160: in 11 of 19, up to 25 components, also in `IDENTITY` |

A crumb is a closed shell of 4 to 6 triangles with a volume of 3e-9 mm³ or less, some exactly 0 (the reviewer's measurement, the same count by `decompose` and by the engine's `pieceSolids`). It is the "remnant" of the backlog row in another form; an earlier run also saw about 1.5 mm² of the flush face kept in 5 results of 64 / 96 at r = 5. With `{ restore: false }` the refused case (24 / 44, the plate the target, `IDENTITY`) is closed, sound and one component: the fold is made by the restore. A countersink *cut* into a plate at the rim of its hole (a difference) passed in all 210 tries.

**c. The same through the engine** (the identity frame, as every model): sketches of a rectangle W × 30, a square 20 × 20 and a circle of radius r; the plate `P` (new, z 8 to 10); the hole `H` (the circle cut through); and the block, joined in three ways:

- *P joins B*: the block `B` (new, z 6 to 8), `K` (the circle cut from `B` from z 8 down 2 with a taper of 45°), `J` a combine `union` with the target `P` and the tool `B`;
- *B joins P*: the same with the target `B` and the tool `P`;
- *add*: one extrusion `J` with the operation `add` to `P`: the square with the circle as its hole, from z 8 down 2 with a taper of −45° (the hole widens).

| W, r | P joins B, the hole first | B joins P, the hole first | add, the hole first | the join first, then the hole (all three) |
|---|---|---|---|---|
| 40, 1.15 | ok | **`kernelFailure` (folded)** | ok | ok |
| 40, 3 | `kernelFailure` (0.0032 mm² back to back) | `kernelFailure` (folded) | **ok** | ok (all three) |
| 40, 5 | `kernelFailure` (folded) | `kernelFailure` (folded) | `kernelFailure` (folded) | ok |
| 80, 1.15 | **`kernelFailure` (folded)** | **`kernelFailure` (folded)** | **`kernelFailure` (folded)** | ok |
| 80, 5 | `kernelFailure` (folded) | `kernelFailure` (folded) | `kernelFailure` (folded) | ok |
| 80, 3; 160, 1.15 | `kernelFailure` (folded) | `kernelFailure` (folded) | `kernelFailure` (folded) | ok (all three) |
| 160, 3 and 5 | `kernelFailure` (folded) | not run | not run | ok (P joins B) |

After a failure the model is as before `J`: for W = 80, r = 1.15 `P` stays 4791.785 mm³ and `B` a body (768.989 mm³). With the join first the body is 5560.775 mm³ in both roles of the combine (W = 40: 3160.775) and one shell; for the add 5411.441 mm³ (W = 40: 3011.441; its outer sides slope too).

### The diagnosis

1. A planar face of the **tool** that lies flush on the body is shifted by the overlap into the body: the top of the block when the block is the tool, the underside of the plate when the plate is.
2. At the shared rim a face leaves that plane at a slope: the cone, **whichever operand it belongs to**. The shifted plane meets the cone to the side of the rim, by the overlap times the slope (one overlap at 45°, three at 72°, nothing along a cylinder). When the cone is the tool's, `moveVertices` slides the tool's rim along it; when the cone is the body's, the shifted face of the tool cuts the body's cone in a wider ring. Either way the two rims meet in the shifted geometry at other places than in the original.
3. The body and the tool have the rim as two polygons of one circle, within the difference of their sagittas of each other (0.0098 − 0.0035 = 0.0063 mm for 24 and 40 sides at r = 1.15), crossing many times around the rim. `restoreShifted` computes every vertex "from the original, unshifted geometry", where the crossings of the shifted rims do not exist ("an intersection that would lie outside the ends of the original edge … is pulled to the nearer end"), so neighbouring vertices pass each other and a triangle of a planar face turns over. `verify` refuses it: the safe outcome, by design.
4. The two roles are not alike, and the second is worse: with the cone in the target, at 45° and steeper, every pair of different polygons was refused at every size (W = 40 and 80) in nearly every position, a multiple too (1 to 4 of 21 joined; at 11° from the axis 19 of 21 join), and even equal polygons once their sagitta is under the overlap (96 / 96; 24 / 24 at W = 160). With the cone in the tool, equal polygons pass, multiples pass with crumbs and a lost sliver of volume, and W = 40 passes for one pair and not for the engine's own. Why the target's slope is harder for the restore was not taken further; the pins hold both.

So the refusal needs a flush planar contact, a round rim both operands have, and a face of either operand that leaves the rim at a slope; then different polygons for the rim may be refused (with the slope in the target at 45° and steeper, in nearly every position), and with the slope in the target equal ones that are finer than the overlap too. The engine supplies different polygons by itself whenever a tapered tool, an offset outline and a plain prism meet at one circle. This is the ordinary case, not a rare position, and it has no size below which it is safe: the passing neighbours are single pairs in one role.

### What this point delivers

- **The pinned tests** (section 5): the minimal case at the kernel in both roles and the features at the engine in both roles and as an add, each with its passing neighbours.
- **The texts**: the limit with its cause and its cure in [ports.md](../architecture/ports.md) and [combine.md](../architecture/combine.md), and for the AI the two places it reads:
  - **`MODELLING`** of `packages/mcp/src/api.ts` (not `CONVENTIONS`), the paragraph of the combine at `:111`. Its sentence "A result the kernel gets wrong (…) is kernelFailure; two parts cut apart and joined again by a union may be refused so or keep a remnant of the cut face." is followed by: "The usual cause of a refused union: the two bodies meet flush at a round edge both have, made by different features (a hole in one, a tapered cut or an offset outline in the other), and a face of one leaves that edge at a slope. Join first and make that edge afterwards with one cut through both; an `add` behaves the same."
  - **The issue itself**, which is where an AI meets the failure. One text change in the engine: a `kernelFailure` of a union (`features/combine.ts:72` when the operation is `union`) and of an `add` (`recompute/services.ts:155` when the recipe adds) gets one clause appended to its detail, from one constant in `services.ts`: "; if the bodies meet flush at a round edge that separate features made, join first and cut that edge through both afterwards". The kernel's own text stays in front of it, so the tests that match it still do.
- **No change of `packages/kernel-manifold/src`**, and none of the engine beyond that clause.

### Repairs (for the backlog row, not for this point)

None is supported by the measurements as a cure; the row should say what each would and would not do.

| Repair | Where | What the measurements say |
|---|---|---|
| **The same polygon for the same circle in every tool** (equal counts) | the engine, `segments`, `piecesOf` and the counts of `taperRings` | Passes both ways while the polygon is coarser than the overlap (24 / 24 at W = 40 and 80, 50 / 50 at W = 80: 21 of 21, exact, no crumbs). With the slope in the target it fails once the sagitta is under the overlap: 96 / 96 1 of 21, 24 / 24 at W = 160 14 of 21. The sagitta is at most the chord tolerance (0.01 mm) and the overlap 4e-5 D, so it holds up to a D of about 150 to 250 mm at best. And equal counts are not to be had in general: a cone crosses a plane at any level, an offset changes the radius. A partial cure with a wide change (every polygon of every model) |
| **Counts that nest** (one a multiple of the other, a power of two per quarter turn, say) | the same | **Not a cure.** With the slope in the tool it joins (21 of 21 at W = 80, 19 at W = 160) but leaves crumbs in up to 15 of 21 results and loses up to 0.08 mm³; with the slope in the target it is refused (1 to 4 of 21 joined) |
| **A skirt instead of a slide**: the shifted face is lifted along its own normal and joined to its old rim by a strip, so the tool's rim does not move sideways | the adapter, steps 3 to 5 of [ports.md](../architecture/ports.md) | **No evidence.** It would remove the slide of the tool's rim, but with the slope in the target the tool's rim does not slide today (its wall is a cylinder) and the union is refused more often, not less. The cylinder rows show only that no slope on either side is safe |
| **A restore that follows the shifted mesh** instead of rebuilding crossings from the original geometry | the adapter, step 5 | The one direction the diagnosis points to (the unrestored mesh is closed, sound and one component), with no measurement behind it. A rewrite of the part of the adapter the fuzz was tuned on; a design of its own |
| The second cleaning of D51 for unions | the adapter | Does not address the cause: the fold is not a cleaning matter |

The remnant of a flush face, the crumbs and the lost crescents (up to 0.08 mm³) belong to the same row.

## 4. Edge cases

| Case | What was measured |
|---|---|
| The roles of target and tool | Section 3, table b: the slope in the target is refused for every pair of different polygons at W = 40 and 80; the slope in the tool depends on the pair and the size |
| The position (the identity and 20 others) | The engine's counts (24 / 40, 50 / 59) at W = 80: refused in all, both ways. Other pairs: refused in some positions. At W = 40 with the plate the target the engine's counts join in the identity frame only, which is the frame of every model: the engine test at W = 40 passes for that reason alone |
| The size of the model | No safe size. With the slope in the tool: 24 / 44 joins at W = 40 (D = 80 mm, overlap 0.0032) and is mostly refused at W = 80; the lip by primitives turns between D = 91 and 102 mm in the identity frame. With the slope in the target: refused at W = 40 and W = 80 |
| Far from the origin | Not measured. D is at least twice the largest coordinate, so a small part far away has the overlap of a large one: expected refused |
| The chord tolerance | Not varied (0.01, the default). A finer one makes the crescents thinner (expected worse), a coarser one wider (expected better); neither was measured |
| The slope of the face at the rim, from the axis (W = 80, 24 / 44) | Refused of 21, the slope in the tool and in the target: 0°: 0 and 0; 11°: 0 and 2; 45°: 8 and 21; 72°: 20 and 21 |
| Equal polygons | Join exactly, without crumbs, while coarser than the overlap; with the slope in the target refused once finer (96 / 96; 24 / 24 at W = 160). 44 / 44 at r = 1.15: 1 of 21 refused with the slope in the tool |
| Counts that are multiples | The slope in the tool: joined, with crumbs and up to 0.08 mm³ lost. The slope in the target: refused |
| Square corners, straight rims | Join: a straight wedge under a ledge, flush on the wall, on the ledge and at its edge, passed in every variant and position tried |
| The join made before the rim is cut | Joins in 6 of 6 variants of the bin, in 21 of 21 through the engine in the implementer's run (three forms at seven sizes; the first run also had P joins B at W = 160 with r = 3 and 5) and in the kernel case at W = 80 and 160; of the lip by primitives in 5 of 6 (the ring flush on the outer faces at 3 × 2 is folded in either order) |
| The tool passing through the flush face by 0.5 mm | Helped in 2 of 3 variants of the bin; in the third the engine found faces back to back. Not a cure to promise |
| A difference at a shared rim | A countersink cut at the rim of a hole: 210 of 210 passed. Only the union is pinned |
| An `add` of an extrusion instead of a combine | Run: refused in 5 of 7 sizes with the hole first (joined at W = 40 with r = 1.15 and r = 3), joined in 7 of 7 with the add first (table c) |
| A refusal by the engine's checks instead of the adapter's | Seen at W = 40 (r = 3) and on the bin at 1 × 1: the remnant, as faces back to back. The engine test accepts either text for the rows that are not pinned to one |
| A refusal as "not a closed surface" | 4 of 21 for 50 / 59 with the block the target. The pins of test 1 match either refusal |
| A silent wrong body | None in any probe at the engine. At the kernel alone a joined result may hold crumbs, keep a strip of the flush face or miss up to 0.08 mm³; the engine's checks are there for the last two (D56), and a crumb is under every threshold of the engine |

## 5. Tests the implementation owes

**`packages/kernel-manifold/test/flush-rim.test.ts`** (new; not `review.test.ts`, which holds regressions of fixes, and not the fuzz seeds, whose generators cannot make the case). The builder, from the kit's own parts:

```ts
import { frustum } from './taper-fuzz';
import { type TestFrame, circle, kernel, prism, rect } from './testkit';
const box = (first: number) => ({ start: first, end: first + 1, sides: [first + 2, first + 3, first + 4, first + 5] });
const round = (first: number, n: number) => ({ start: first, end: first + 1, sides: Array.from({ length: n }, () => first + 2) });
// A plate W × 30 × 2 with a hole of n1 sides; under it, flush, a block with a conical hole that ends in
// the same circle at the contact, of n2 sides. `slope`: how much the cone widens per mm (1 = 45°, 0 = a cylinder).
function rim(frame: TestFrame, W: number, r: number, n1: number, n2: number, slope = 1) {
  const [cx, cy] = [W / 2, 15];
  const plate = kernel.boolean('difference', prism(frame, rect(0, 0, W, 30), 8, 10, box(1)), prism(frame, circle(cx, cy, r, n1), 7, 11, round(11, n1)));
  const block = kernel.boolean('difference', prism(frame, rect(cx - 10, 5, cx + 10, 25), 6, 8, box(21)), frustum(frame, circle(cx, cy, r + 3 * slope, n2), circle(cx, cy, r - 0.5 * slope, n2), 5, 8.5, 30));
  return { plate, block };
}
```

The positions: `IDENTITY` and 20 others, drawn from `randomFrame(rng(11))` until 20 are not `IDENTITY` (`randomFrame` answers `IDENTITY` for a fifth of its draws, `test/fuzz.ts:24`; the first form of this design counted three of them as positions). Every row is run **both ways**: `kernel.boolean('union', plate, block)` and `kernel.boolean('union', block, plate)`.

1. **The limit, pinned** (every position throws `/folded triangle|not a closed surface/`): `rim(frame, 80, 1.15, 24, 40)` and `rim(frame, 80, 5, 50, 59)` both ways; `rim(frame, 40, 1.15, 24, 44)` and `rim(frame, 40, 1.15, 24, 40)` with the block the target. The comment says what the rows are (the counts the engine gives these circles, and the role that has no safe size) and, as case 3 of D51 does, what to do on the day the adapter or the engine answers one: turn the row into the check of case 2.
2. **The neighbours that join cleanly**, both ways, in all 21: closed, sound, **one component** (`inspect` of the kit), the volume within 0.005 mm³ of the two volumes together: `(80, 1.15, 24, 24)`, `(40, 1.15, 24, 24)`, `(80, 5, 50, 50)`, `(80, 1.15, 24, 44, 0)` and `(160, 1.15, 24, 44, 0)` (the cylinder).
3. **The roles**: `(40, 1.15, 24, 44)` with the plate the target joins in all 21 (closed and sound; the volume within 0.02 mm³; components not pinned, 6 of the 21 hold crumbs), and is refused in all 21 the other way (case 1). `(80, 5, 96, 96)`: 21 joined with the plate the target (within 0.002), and with the block the target every position either throws or is closed and sound.
4. **Multiples are no cure**, pinned as what they are: `(80, 1.15, 24, 48)` and `(80, 5, 50, 100)` with the plate the target are closed and sound in all 21, the volume within 0.1 mm³ (measured up to 0.025 and 0.070; the crescents and crumbs are why the bound is not the 0.005 of case 2), components not pinned; with the block the target every position either throws or is closed and sound, and at least one throws.
5. **Never a wrong mesh**: for `(80, 1.15, 24, 44)`, `(80, 3, 32, 44)` and `(160, 3, 32, 64)`, both ways, every position either throws `/folded triangle|not a closed surface/` or is closed, sound and within 0.1 mm³. No count is pinned (they depend on the last bit).
6. **The fold is the restore's**: `rim(IDENTITY, 80, 1.15, 24, 44)`, the plate the target, with `{ restore: false }` is closed, sound and one component.
7. **The cure by order**: the plate joined with the block first and the hole of 24 sides cut through both after: 5560.752 mm³ at W = 80 (r = 1.15, the cone of 44 sides), measured with the plate the target. The other way was measured through the engine only (table c); the implementer ran it here too: both ways join in all 21 positions, closed, sound, one component, within 0.005 mm³ of 5560.752 (pinned within 0.01; also at W = 40 and 160 and with the cone of 40 sides).

A row whose outcome a later build changes without a change of the adapter or of the polygons is replaced by a neighbour from table b, as the note above `SLIVERS` says.

**`packages/scenarios/test/combine.test.ts`**, a `describe` "a known limit: a union at a round rim that two features divide differently (D77)": the features of level c.

- W = 80, r = 1.15, the hole first, in the three forms (P joins B, B joins P, the add): `J` is `error: kernelFailure`, its message matches `/folded triangle|back to back|not a closed surface/` and ends with the clause of section 3; the model is as before `J` (`P` 4791.785 mm³, and `B` still a body in the two combines).
- The same three with the join first: every feature `ok`, the body 5560.775 mm³ (the add: 5411.441) within 0.01, one piece.
- W = 40, r = 1.15: *B joins P* with the hole first is `kernelFailure` (the pin of the role); with the join first `ok`, 3160.775 mm³. *P joins B* with the hole first is `ok` with the same volume, and the comment says that this holds in the identity frame for this role only (1 of 21 positions at the kernel).

No numbered scenario in `docs/requirements.md`. The app snapshots change only if one of them holds a `kernelFailure` of a union or an add (the clause); the commit says so.

## 6. Docs to update

- `docs/architecture/ports.md`, "Limits": under "Resolution", the ordinary case of it (two polygons of one circle at a flush rim, a sloped face of either operand), that it has no safe size, the roles, the crumbs a joined result may hold, the cure by order, and the pointer to the test. The sentence "From 0.05 mm up all tried positions passed" stays true and gets its counterpart: the chord tolerance puts the engine's own polygons below it.
- `docs/architecture/combine.md`, known limits: the same in two lines, from the author's side, and the clause of the issue.
- `docs/architecture/extrude.md`, "The tool: a stack of rings": that the count of a tapered ring differs from the count of a prism of the same circle, and what follows; the clause on an `add`.
- `docs/decisions.md`: D77 in the table and in full: the diagnosis, the tables with both roles, that no repair was made and what the measurements say about each.
- `docs/backlog.md`: the row "A repair of the near-flush union of the kernel adapter" rewritten: not "a few per cent" but "every union at a shared round rim that two features divide differently, where a face of either leaves the rim at a slope; no safe size"; the note "medium, next: a minimal repro first" replaced by the pointer to the tests and to D77; the crumbs beside the remnant and the band left as material; the repair rows of section 3 with their evidence as it is (equal counts partial, nested counts not a cure, the skirt without evidence, the restore as the open direction).
- `packages/mcp/src/api.ts`, `MODELLING` `:111`: the two sentences of section 3. `packages/engine/src/recompute/services.ts` and `features/combine.ts`: the clause.

## 7. Risks and what was verified first

All of sections 2 and 3 are probes that were run against the real adapters on `master` (the first at `e18f119`; tables b and c again at `2478272`, by the reviewer and for this revision), and their files are deleted. What the implementer still has to check:

- **The pinned counts are of this build.** A refusal "depends on the last bit of a coordinate" (the note in `review.test.ts`). The rows of test 1 were refused in 21 of 21 positions; if one moves on another machine or Node version, it is replaced, not loosened.
- **`frustum` of `taper-fuzz.ts`** numbers its faces `id + 1`, `id + 2` and `id + 3` (one number for all sides when the outline is not a rectangle); the probes used it with `id = 30`.
- **The clause** changes the message of every `kernelFailure` of a union and an add. A test that compares such a message whole has to be found (`grep` for the kernel's texts in the tests) before it is appended.
- **The engine test** pins a `kernelFailure`. Should the M5 point (a warning when added material is not joined) land first, nothing changes here: `J` is in error either way, and joined bodies are one piece.
- Review depth: tests and texts: **light**, but the reviewer reruns tables b and c rather than only reading the diff, because the diagnosis feeds a later repair design and its first form was one-sided.

## 8. Rejected alternatives

- **A fuzz seed.** The generators make boxes, frustums of rectangles and cones of regular polygons, each circle once; a case with two polygons of one circle is not in their range, and widening a generator changes what every pinned seed means.
- **The saved bin as a fixture.** 35 features and 26 s to recompute for a refusal that four primitives show.
- **Repairing the adapter in this point** by letting unions reach the second cleaning, by a smaller overlap, or by welding the two rims before the shift. The first does not touch the cause; the second trades this refusal for the ones the overlap was sized against (the fuzz); the third moves vertices of the body by up to the chord tolerance without a word.
- **Changing the counts of arcs in this point**, to equal or to nested ones. An engine-wide change of every polygon, and by the measurements at most a partial cure (section 3, "Repairs").
- **The advice in the message of the adapter.** The adapter does not know features or which operand is a union's; the clause is appended by the engine, which does.
- **A size in the texts** ("from about 100 mm"). True for one role in one frame only.
- **Pinning the refusal only at the engine.** The engine test shows what an author meets, in the identity frame; the kernel test is the one a repair will be developed against (the file takes about 26 s on an idle machine; a row of 21 positions both ways 2 to 9 s).

## Review

The independent review (`docs/gridfinity/reviews/fable-B.md`) repeated every table and found two major and five minor points. All are in the text above: the swapped roles in table b, in the engine table, in the tests and in the diagnosis, with the size claim dropped and the repair rows rewritten (major 1); the crumbs and the volumes of the multiples, the pin of one component for the clean rows, and nested counts no longer a cure (major 2); the 20 positions that are not `IDENTITY` (minor 3; the tables were measured again with them, so some counts differ from the first form: 24 / 44 at W = 80 is 13 / 8, not 10 / 11); `MODELLING` named and the clause in the issue taken, as the one text change of the engine (minor 4); the `add` run and pinned (minor 5); the engine test at W = 40 pinned per role (minor 6); the light review that reruns the tables (minor 7). None was rejected.

Beyond the review, the rerun found that equal polygons are not safe either with the slope in the target (96 / 96 and 24 / 24 at W = 160), that the engine's own counts at W = 40 join in the identity frame only, and refusals as "not a closed surface"; they are in tables b and "Repairs".

## Implementation

Implemented 2026-11-27 as the design says, with the number D77. The implementer ran table b again (all 20 rows, both ways, the same 21 positions) and table c (seven sizes, three forms, both orders) before pinning. Every number of table b and every cell of table c that the design had measured came out the same. New: the cells "not run" of table c for W = 40, r = 3, for W = 80, r = 3 and for W = 160, r = 1.15 (filled in above; the add at W = 40, r = 3 joins with the hole first), and test 7 the other way (it joins in every position).

Four things differ from the text above (the last three after the review of the implementation):

- **The builder is part of the pin.** With the hole of the plate cut from z 5 instead of 7 (the same plate, another mesh of it, because the tolerances of that difference come from the size of both operands), 24 / 48 joins with the block the target in all 21 positions, and 24 / 44 at W = 40 with the plate the target is refused in 2. The test keeps the builder of section 5 exactly and says so in its header; test 7 cuts its hole from z 7 too.
- **The clause of an add** is appended only to a failure of the boolean of the add in `applyTool`, not to every `kernelFailure` of a recipe that adds (a failure of the build of the tool, such as a triangulation, is not about a shared rim).
- **The wording.** The clause reads "if the bodies meet flush" ("the two" had no antecedent in the detail), and `MODELLING` opens with "The usual cause of a refused union:".
- **Fewer positions where no count is pinned.** To keep the kernel test near 25 s, the row 50 / 100 of test 4 is dropped, and the 96 / 96 row of test 3, test 4 and test 5 run on the identity frame and the next 6 positions (in them 96 / 96 with the block the target is refused in 6, 24 / 48 joins in all 7 with the plate the target and is refused in 6 the other way). Test 1, the other rows of tests 2 and 3, and test 7 keep all 21. "At least one refused" is a lower bound on purpose, and the header of the test says which checks are robust and which are measured, and what to do when a measured one flips.
