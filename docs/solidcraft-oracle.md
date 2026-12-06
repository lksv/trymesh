# SolidCraft's reference parts built in trymesh (2026-12-06)

A record of one run: the 91 reference parts of the open-source CAD SolidCraft (`tangency-labs/solidcraft` at its commit `fd83670f53`, `tests/oracle/`, MIT or Apache-2.0) were built in trymesh through its MCP tools and measured against SolidCraft's expected numbers. What it found sits in [backlog.md](backlog.md) (the section "Now"), and each bug gets its own decision when it is fixed. Nothing of SolidCraft was built or run; its recipes and its expected numbers were only read.

## How it was run

- **The parts.** Each case of `tests/oracle/` has a recipe in SolidCraft's own format, which served as the brief, and `expected.json`. The expected numbers are the body count, the volume, the area, the centre of mass and the bounding box, mostly worked out by hand in closed form and a few from FreeCAD. SolidCraft's tolerances are 1e-3 relative on the volume and the area, and 1e-3 of the diagonal of the box on the centre of mass and on the box.
- **The modeller.** Seven agents (Opus 5.5) built the parts in parallel, each a group of themed cases (01–12, 13–24, 25–37, 38–50, 51–66, 67–83, 84–96 and six of SolidCraft's kernel regressions). Each agent used only the MCP tools, as an AI client does (`describe_api`, `execute`, `sketch_tool`, `get_sketch`, `get_body`, `query`), and was told to note every time it had to read the source instead.
- **The build.** The bundle `packages/mcp/dist/server.js` was built from `master` at `aa36c55`. A small driver started a server of its own (`--no-bridge`) for every run, so the agents did not share a document. It replayed a list of tool calls and compared the totals of all bodies with `expected.json` (the volume and area from `get_body`, the centre of mass from the query `mass`).
- **Where the files are.** The list of calls of every part, the minimal repros of the bugs and the reports of the groups were kept outside the repository (`../trymesh-solidcraft-oracle/`). The rows of the backlog restate what they need.
- **Checking the bugs.** Every bug below was run again from its repro after the agents had finished.

## Results

| | All 91 | Without sheet metal and variable fillets (74) |
|---|---|---|
| Pass as built | 48 | 48 |
| Pass by a workaround | 37 | 20 |
| Fail on geometry | 1 (07) | 1 |
| Not supported | 5 (17, 35, 37, 49, 51) | 5 |

- **No wrong numbers without a word.** No part that trymesh can build directly gave a wrong number silently, apart from O5.
- **Parameters.** Parameter changes were checked in about 20 parts and the model followed every time. This includes `sweep.json` of case 24 and the edit path 84 → 85 → 86 → 87 → 88 of the workshop plate in one document: a parameter set, a feature removed, features added, undo and redo.
- **Speed.** At the default chord tolerance of 0.01 mm a call took 1 to 150 ms, the slowest about 1 s. At 0.001 mm booleans and fillets took 0.4 to 6 s, and at 0.0001 mm a fillet took 22 to 31 s.

| Cases | Outcome |
|---|---|
| 01–06, 08, 10–15, 19, 20, 22–28, 32, 34, 36, 39–42, 48, 54, 57, 58, 60–66, 84–88, 94 | Pass |
| 02, 42, 61, 83 | Pass with half the tolerance or less to spare, all of it faceting |
| 38 | Pass only at a finer chord tolerance (−1.3e-3 at 0.01) |
| 33, 95 | The chamfer of a loop of lines and arcs hits O2 at some chord tolerances; 95 at the default |
| 07 | Fail on the area: where three fillets of one feature meet, the corner is a crease, not a ball. The workaround of two features with radii 3.05 and 3 is approximate and hits O4 at a finer tolerance |
| 09, 30, 44, 45, 46, 59 | Shell: a cut with the outline offset by the wall. Only for prismatic parts; a body rounded by a fillet feature cannot be done so |
| 16, 50 | Sweep: an extrusion, a revolve and an extrusion. 50 hits O2 and O5 |
| 21, 47 | Draft: the taper of an extrusion |
| 18, 55, 56 | The point of a drill: a revolved cone cut, which hits O2 when flush with the floor of the bore; 56 also needs a plane tangent to the cylinder |
| 29, 06 | A two-sided or symmetric extent: `start: -a, distance: a + b` |
| 31, 36 | Equal radii meeting in a corner are refused (a ball corner); radii different by 0.04 mm |
| 43 | A cut that splits the bar leaves one body in two pieces (O7); a split by a plane gives two bodies |
| 52 | A pattern does not repeat a fillet; every copy of the edge is named in one fillet |
| 53 | A pattern along a path: a circular pattern about the centre of the arc, its radius worked out by hand |
| 67–76 | Sheet metal: a `wall` along a chain of lines and arcs. It works well, but the setback, the bend allowance and the corner rules are computed by hand, and there is no flat pattern |
| 77, 78, 80, 81 | A variable fillet: 6 features per linear law, about 100 calls per spline law from a script; not parametric |
| 79, 82, 83 | A chord-length fillet by an expression, an asymmetric thin extrude by two features, a thicken as an extrusion |
| 96 | Frame members: 18 walls and 14 combines |
| 17, 51 | Not supported: loft |
| 35 | Not supported: a fillet of an edge between two cylinders (kind `other`) |
| 37 | Not supported: a fillet of a vertex where four edges meet (the pyramid itself was built by two cuts) |
| 49 | Not supported: a helical sweep |

The kernel regressions (no expected numbers; judged by hand):
- **Passed:** `partial_face_contact_pattern`, `tangent_cylinders_one_body_intersect`, `oblique_cut_of_cylinder` and `oblique_cuts_through_chamfered_ring`.
- **Failed on O2:** `cut_whole_face_after_bottom_chamfer` and `join_struts_on_bore_wall`.

## Bugs

- **O1. The chord tolerance cannot be set.** Fixed by D93: the command `setSettings` (`{ type: "setSettings", chordTolerance: 0.001 }`, 0.0001 to 1 mm) changes it in one undo step, the messages that advise another tolerance name it, `get_model` shows it, and the app has the field.
  - Every group met it. `settings.chordTolerance` is in the document, but no command changes it. The only way is `save_document`, an edit of the file and `open_document`, which loses the undo history.
  - Messages and `describe_api` say "raise the chord tolerance" without saying how. All seven agents had to read the source to find out.
  - At 0.01 mm a cylinder of a radius below about 13 mm misses 1e-3 on its volume.
- **O2. `kernelFailure` "folded triangle … at flush faces" beyond unions.** The class of the row "A repair of the near-flush union", met in four more operations. Whether it fails depends erratically on the size and on the chord tolerance: one chamfer passes at 0.003 mm and fails at 0.004.
  - **A chamfer of a loop of lines and arcs**, such as the top edge of a rounded box or of an obround. On a box with corners of R10, the sizes 0.5, 0.9, 1.2 and 1.5 pass, and 1.4 and 1.6 to 4 fail.
  - **A revolved cone cut whose base lies flush on the floor of a bore**, as the point of a drill. With a radius of 2.9 instead of 3 it passes.
  - **A revolve that continues an extrusion of the same circle**, with a cylinder added flush on its end.
  - **Two successive cuts that share a face.**
  - **A union of two struts on the wall of a bore**, where the order of the tools decides: `[StrutH, StrutV]` fails, `[StrutV, StrutH]` gives the right volume.
- **O3. A false `blendDoesNotFit`.** On that rounded box a chamfer of 0.95 to 1.01 is refused with "the face in refs would vanish", naming a side face of 100 by 20.
- **O4. The guard of a ball corner is a fixed margin.**
  - A fillet beside a corner rounded 0.05 mm larger fails with "not a closed surface" at a chord tolerance of 0.001 mm. At 0.0001 mm a margin of 0.1 mm fails too, after 22 to 31 s.
  - The refusal promises it works beyond 0.03 mm from the axis, and `describe_api` advises a radius 0.1 mm smaller. The failure grows as the tolerance gets finer.
- **O5. Extra area without a word at a pinched torus.**
  - A circle of r 5 revolved about a line tangent to it, with a cylinder of r 5 added flush on its end, gives the side face of the cylinder 636.79 mm² instead of 627.91. The volume is right and `pieces` is 1.
  - Crescents of 0.115 and 0.011 mm² stay on the flush caps in every variant, because the revolve and the extrusion divide the same circle into different polygons (78.437 and 78.333 mm²).
- **O6. A false `sketchConflict` on an arc.**
  - An arc whose centre and both ends are fixed at consistent places, sweeping 90°, is a conflict when the estimates of its points are rough. It solves with exact estimates, and 60°, 89° and 120° solve. In a part, setting the angle of a flange to 90° meets it.
  - The agent reported that the extrusion then keeps the geometry of before without a problem of its own; that part was not checked.
- **O7. A cut that splits a body is silent.**
  - The result is one body in two pieces, with `problems` empty. `get_model` does not show the pieces; only `get_body` does.
  - An `add` that leaves a loose piece warns (`notJoined`).
  - No feature turns the pieces into bodies of their own.

## Gaps and friction, by how often they were met

| Gap | Cases | Effect |
|---|---|---|
| Shell | 09, 30, 44, 45, 46, 59 | Workaround for prismatic parts only |
| Fillets: a ball corner, an edge between round faces, a vertex of four edges, a tangent chain, a pattern of a fillet | 07, 31, 36, 35, 37, 28–36, 95, 52 | 07 fails, 35 and 37 blocked; the chain is verbosity |
| Sweep and helix | 16, 49, 50 | 49 blocked; the workaround meets O2 and O5 |
| Loft | 17, 37, 51 | Blocked |
| The point of a drill on `hole` | 18, 55, 56 | About 15 commands per hole, and O2 on the way |
| A symmetric or two-sided extent | 06, 15, 22, 23, 29, 83 | Convenience |
| Sketch tools for a circle, an arc (also by three points) and a slot | every round part, 04 | Each circle is three or four commands; a three-point arc needs `pointOnCurve` |
| The frames of the base planes in `conventions` (XZ: x = +X, y = +Z, normal −Y) | five groups | Found only through `get_sketch.frame`; the frame of a sketch on a face likewise |
| Draft of faces of a body | 21, 47 | Taper covers one extrusion only |
| An expression that reads a measure of a sketch; a pattern along a path | 53 | Computed by hand |
| Long answers | all | `execute` repeats every sketch, `locate` has no limit, the section `modelling` is 45 kB |
| Inconsistent shapes | repeated mistakes | `addPoint` takes `x, y` where `get_sketch` and `sketch_tool` give `at`; `addCurve` and `addConstraint` take `id` beside the curve, `addFeature` inside the feature; `setParameter` takes `expr`; the holes of a region are implied by `outerLoop`, unstated |
| The IDs of `sketch_tool` (`p1`, `c1`, `k1`) meet the IDs a caller picks | 12, 31, 96 | `prefix` exists, but no agent noticed it |
| Sheet metal, a variable fillet, frame members, an asymmetric `wall` | 67–83, 96 | The folded shape is reachable, the flat pattern is not |

What the agents named as good: the error messages (they name the field and the index in the batch), the lookups of `describe_api` by `type`, `command`, `tool` and `query`, the query `locate` for naming an edge by a point, `upTo` with `gap`, `profile.offset`, `taper`, grids of patterns, and parameters that drive everything, counts included.
