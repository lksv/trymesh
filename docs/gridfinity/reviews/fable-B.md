# Review B: M2, M5, M8 (read-only, with probes)

All three designs are ready after fixes; none has a blocker. The M8 reproduction reproduces exactly as claimed, but its diagnosis holds for only one assignment of target and tool. The M5 warning on `foot1` itself is acceptable; the warnings on the five copies of `feet` are not, and the fix belongs inside the point.

All probe files are deleted (`zz-probe-rb-rim`, `zz-probe-rb-flush`, `zz-probe-rb-loose`); nothing else was touched. The saved documents I read for M5 came from the session scratchpads (the bin, and three demo documents from another session's scratchpad).

---

## M2 `docs/gridfinity/m2-hole-mouth-chamfer.md`: ready after the fixes below

Checked and correct:
- **Shape validation:** `onlyFields` at `packages/engine/src/features/hole.ts:43` refuses the key on other kinds, so no `UPGRADES` step is needed (`packages/engine/src/schema.ts:8-10`).
- **Optional field rule:** `setField` (`packages/engine/src/document.ts:616-620`) and the merge of a same-variant patch (`mergePatch`, `document.ts:219-243`) behave as the design says.
- **Stack:** `buildStack` shares a ring between sections and names a side by the first ring's key (`packages/engine/src/recompute/tool-stack.ts:57-69`, `:108-113`). The cone formula matches the countersink's (`hole.ts:217`).
- **Geometry, by probe:** a plain hole with chamfer `c` is cut today as a countersink of 90° with `headDiameter = diameter + 2c`. On plates of 40, 200 and 400 mm with cones of 0.01 to 0.3 mm deep, every cone above δ came out with its face and the right volume; every one at or below δ was `invalidHole`. The δ of check 1 is therefore enough for the plain case.

No blocker, no major.

**Minor**

1. **Section 2, stale line numbers in `hole.ts`.** From the recompute half on they are about 26 lines off.

   | Cited | Design | At HEAD |
   |---|---|---|
   | `sections` | `:194-200` | `:220-226` |
   | the guards | `:150-161` | `:163-185` |
   | `build` | `:206-222` | `:232-251` |
   | the mouth at a plane | `:124-140` | `:140-158` |
   | `SHAPE_FIELD_SPECS` | `:71` | `:70` |

   Fix: re-cite.

2. **Section 3 "The document", `removable`.** As written it accepts `shape/chamfer` "also where there is none", without a condition. Then `{ shape: { chamfer: null } }` on a countersink or nut pocket succeeds and changes nothing, which is what `document.ts:601-604` exists to refuse. Fix: accept the path only when `checked.shape.type` is `plain` or `counterbore`, and add that to the tests (section 5 only has "also where there is none").

3. **Section 3 "MCP", wrong constant and incomplete paragraph.** The hole paragraph at `packages/mcp/src/api.ts:74` is in `MODELLING` (the list starts at `:69`), not `CONVENTIONS`. The same paragraph lists the faces ("`holeBore` and `holeHead` with `point`, …") and the causes of `invalidHole`. Fix: name `MODELLING`, add `holeChamfer` with `point` to the face list and the chamfer causes to the error list.

4. **Section 3 "The app", `shapeOfKind`.** It returns the remembered shape of a kind before anything else (`packages/app/src/features/hole.ts:47-48`). "Carried over when the draft has one" does not say which wins when the remembered shape has another chamfer or none. Fix: state it (I would let the draft's current chamfer win, as the diameter does) and add that step to the app test.

5. **Section 3 "The parts list", app view.** The engine query is rightly unchanged. The app's view selects a hole's faces by `holeBore` and `holeHead` (`packages/app/src/queries/parts-list.ts:80`), so the cone is not highlighted with its row. Fix: add the role there, or say it is left out.

6. **Section 7, the 0.002 mm row of the probe proves nothing.** That chamfer removes about 1.9e-5 mm³ (π·c²·R), which is the stated agreement of 2e-5 mm³. It would also be refused by check 1 on that plate (δ = 0.004 mm). Fix: drop the row, or cite the face list only.

7. **Section 4, change of kind through MCP.** A patch `{ shape: { type: "counterbore", … } }` without the key drops the chamfer silently. This is consistent with every variant change. Fix: one clause in the `MODELLING` sentence ("a change of `type` replaces the shape; repeat `chamfer`").

Size and decisions: one point, full review depth is right. Dropping the countersink from the backlog wording is sound and needs no owner decision.

---

## M5 `docs/gridfinity/m5-disconnected-add.md`: ready after the fixes below

Checked by probe (a kernel wrapped to apply conditions 1 to 3 to every union):
- **The table of section 2:** every row reproduces, plus "at a vertex only" (two shells, loose) and the closed cavity (loose, shared 0).
- **The "to verify first" item:** `intersectionAsComputed(before, piece)` takes a piece over the positions of the whole result. It gave 0 for loose pieces and 12 000 mm³ for the swallowing tool, so no compaction is needed.
- **The saved bin:** `bin` goes from 1 to 2 shells at `foot1` and back to 1 at `foot3`. The rule fires on `foot1` and on the five copies in `feet`, and on nothing else that the design judges.
- **Three other saved models** (robot arm with 8 adds and a mirrored add, planetary gearbox, flange): zero candidates.
- **Citations:** correct (`packages/engine/src/recompute/services.ts:119-161`, `:178-186`, `packages/engine/src/recompute/state.ts:107`, `packages/engine/src/features/pattern.ts:121-134`, `packages/engine/src/recompute/body-boolean.ts:217-237`, `packages/app/src/issue-text.ts:94`, `packages/mcp/src/tools.ts:167`, `tools/onshape/assembly.ts:83`).

**The judgement asked for: is the warning on the bin's own feet acceptable?**
- **`foot1`: yes.** It is true when it is made and matches what CAD users know. The cure is cheap here: all three feet use the sketch `sBase` on the base plane with `start` offsets, so they reorder freely. The sentence in `CONVENTIONS` reaches the AI before it builds. No noise appeared on the other three models.
- **The five copies in `feet`: no.** They come from the order of the recipes inside one step, not from the order of features. The message's cure ("put that feature first") does not name the pattern's `source.features` list. This is major 1 below.
- With majors 1 and 2 fixed, the local rule can ship without the "withdrawn" variant. The top paragraph should then stop saying the point "should wait" (minor 4).

**Major**

1. **Sections 3 "The code" and 4: the judgement depends on order inside one feature.**
   - Pattern: each application is judged alone (`packages/engine/src/features/pattern.ts:124-131`), so `feet` warns five times although the body is one piece after every copy.
   - Combine: with `tools: [a, b]` where `a` touches only `b`, my probe gave a tool-only shell at the first union and a final body of one shell. The design would warn on a feature whose result is joined. Section 4 only states the favourable order.
   - Fix for the pattern: judge once at the end of the step, per target an add recipe changed, with `loosePieces(kernel, state.bodies[t], model.bodies[t], state.faceNames.length)`. The copy and feature for `refs` come from the names of the loose shell's faces.
   - Fix for the combine: judge the final `current` against the target before the step. Face numbers cannot carry this, because they are put back after each tool and two bodies may share numbers. Condition 3 over the positive shells of the final result does, run only when there is more than one. Name the tools by an as-computed intersection with the loose shell, or name only the place.
   - Change the edge-case rows and the tests accordingly: the Gridfinity regression then expects one warning, on `foot1` only.

2. **Section 3 "The warning": no way to see that the piece was joined later.** The message says "if a later feature is meant to join them…", but an AI that sees `notJoined` on `foot1` cannot tell "closed by `foot3`" from "still loose". Section 8 rejects a `pieces` number in the evaluation for its cost and calls it "a candidate for the query `body`". Fix: make it part of this point, computed on demand in the query `body` (the count of positive shells via `pieceSolids`), and name it in the message and the `CONVENTIONS` sentence. This is a small addition that makes the local rule usable; if it is judged out of scope, the row should at least go to the backlog with this reason.

3. **Section 3 "The rule", condition 2 has no floor.** The adapter leaves closed crumbs in valid flush unions. In my M8 probe they were shells of 4 to 6 triangles with |volume| ≤ 3e-9 mm³, some exactly 0, up to 24 in one result. Those carried body faces, but nothing guarantees it. A crumb of tool faces with a tiny positive volume passes conditions 1 to 3 and prints "1 piece of 0 mm³" on a correct add. Fix: a loose piece needs a volume above `INTERFERENCE_THRESHOLD` (0.001 mm³), the threshold condition 3 already uses for the other side. Add a row to section 4 and a hand-made mesh to the `ownPieces` test.

**Minor**

4. **Top paragraph.** "If the noise … is not acceptable, … this point should wait for it" is an open owner question in a design meant to have none. Fix: decide it (see the judgement above) and move the withdrawn variant to the backlog row unconditionally.

5. **Section 3, `toolResult`: `issue('notJoined', targets, detail)`.** With several targets the tool may be loose in only some of them. Fix: `refs` are the targets of `loose`; say what the detail holds for several targets.

6. **Section 7, existing tests.** The number that turn to `warning` is unknown. My measurement over three saved models found none, so the risk looks small. Fix: keep the instruction of section 5 and add that a count above a handful stops the point for a second look.

7. **Section 3, `ownPieces`.** It is equivalent to filtering `pieceSolids(result)` for shells whose faces are all `>= first`. The separate function is justified only by cost in patterns; with major 1 the pattern judges once per step, so the filter over the existing function may be enough. Fix: decide after measuring.

Schema: nothing stored, no step needed (correct). Docs and tests are otherwise complete. Discoverability: the sentence is in `CONVENTIONS` (extrusion paragraph, `packages/mcp/src/api.ts:55`), which is read first. Size: one point, full review.

---

## M8 `docs/gridfinity/m8-flush-union-repro.md`: ready after the fixes below

**The reproduction reproduces as claimed.**

Kernel level, with the builder `rim` exactly as written in section 5 (joined / folded of 21):

| Row | Design | Measured |
|---|---|---|
| (80, 1.15, 24/40) | 0 / 21 | 0 / 21 |
| (80, 5, 50/59) | 0 / 21 | 0 / 21 |
| (80, 1.15, 24/44) | 10 / 11 | 10 / 11 |
| (80, 3, 32/44) | 3 / 18 | 3 / 18 |
| (80, 1.15, 44/44) | 20 / 1 | 20 / 1 |
| (160, 3, 32/64) | 19 / 2 | 19 / 2 |
| 24/24, 96/96, W = 40 24/44, both cylinders, 24/48, 32/64, 50/100 | 21 / 0 | 21 / 0 |

- 96/96 is within 0.001 mm³.
- `{ restore: false }` on 24/44 is closed, one component.
- Union first, then the hole: 5560.752 and 10360.752 mm³.

Engine level, the six features:
- All 18 cells of table c match.
- The volumes match: 4791.785, 5560.775 and 3160.775 mm³.
- Both failure texts match, including "0.00320 mm² … back to back" at W = 40, r = 3.
- `B` is still a body after the failure.

Also confirmed:
- The engine's counts are 24/40 for r = 1.15 and 50/59 for r = 5.
- The saved bin loads with `cutterFillet: blendDoesNotFit`.
- The citations are correct (`packages/kernel-manifold/src/index.ts:80-109`, `:161-168`, `packages/kernel-manifold/src/coplanar.ts:105/141/203`, `packages/kernel-manifold/src/geometry.ts:39-52`, `packages/engine/src/sketch.ts:935` at HEAD, `packages/engine/src/recompute/outline.ts:324-325`, `:424`, the quotes of `docs/architecture/ports.md:161`).

**Major**

1. **Section 3 "The diagnosis" and "Repairs": it holds for one assignment of the roles only.** I ran the same solids with the operands swapped: the block with the cone as the target, the plate with the straight hole as the tool (joined / folded of 21).

   | Row | Plate the target (the design) | Block the target |
   |---|---|---|
   | (80, 1.15, 24/40) | 0 / 21 | 0 / 21 |
   | (40, 1.15, 24/44) | 21 / 0 | **0 / 21** |
   | (80, 1.15, 24/44) | 10 / 11 | **0 / 21** |
   | (80, 1.15, 24/48), a multiple | 21 / 0 | **4 / 17** |
   | (80, 1.15, 24/24) | 21 / 0 | 21 / 0 |
   | (80, 1.15, 24/44), cylinder | 21 / 0 | 21 / 0 |

   Through the engine, `J` with target `B` and tool `P` is `kernelFailure` (folded) at W = 40 and at W = 80, r = 1.15. What this changes:
   - **Diagnosis step 1.** "The rim is held by the cone, so `moveVertices` slides the rim" is not the whole cause. With the plate as the tool, its shifted rim is held by a cylinder and does not move sideways, and the union is refused more often. What matters is the slope of either operand's face at the shared rim.
   - **The size claim.** "From a D of about 100 mm" and the passing neighbour W = 40 hold for the plate as target only.
   - **"Counts that nest".** The cure fails 17 of 21 with the roles swapped. Only equal counts and the cylinder pass both ways.
   - **"A skirt instead of a slide".** Its evidence ("with no sideways move there is no refusal") is contradicted by the swapped rows.
   - Fix: add the swapped column to table b and to the tests. `(40, 1.15, 24, 44)` swapped is a deterministic pin, 21 of 21. Add the swapped combine to the engine test. Restate step 1 and the four conditions for either operand. Rewrite both repair rows with this evidence before they go to the backlog. Drop the size threshold from the texts for `docs/architecture/ports.md` and the AI, or give it per role.

2. **Sections 3b and 5: "joined" results are not clean, and nested counts are the worst.** "Never open, never unsound" is true, but many joined results hold extra closed shells of 4 to 6 triangles with |volume| ≤ 3e-9 mm³, counted the same by the library's `decompose` and by the engine's `pieceSolids`.

   | Row | Joined results with crumbs | Note |
   |---|---|---|
   | (80, 1.15, 24/48) | 15 of 21 | |
   | (40, 1.15, 24/44) | 6 of 21 | |
   | (160, 3, 32/64) | 12 of 19 | up to 25 shells, also in `IDENTITY` |
   | (80, 5, 50/100) | 2 of 21 | |
   | (80, 1.15, 24/24) | 0 | |

   The multiples also lose the most volume: 24/48 between 0.018 and 0.025 mm³, 32/64 up to 0.040, and 50/100 up to 0.070, which is beyond the 0.05 bound used elsewhere in section 5. Only equal counts are exact (|Δ| ≤ 0.0013 mm³, no crumbs). Fix:
   - Record the crumbs in the diagnosis and in the rewritten backlog row; they are the "remnant" in another form.
   - In test 2 pin one component for the equal-count and cylinder rows.
   - For the multiples pin only "closed and sound", with their own measured bound, and say why.
   - Do not present nesting as a clean cure.

**Minor**

3. **Section 5, "IDENTITY and the 20 frames of `randomFrame(rng(11))`".** `randomFrame` returns `IDENTITY` for a fifth of its draws (`packages/kernel-manifold/test/fuzz.ts:24`). Three of the 20 are `IDENTITY`, so there are 18 distinct positions. Fix: say so, or draw until 20 are distinct.

4. **Sections 3 and 6, where the AI reads the advice.** The combine paragraph is in `MODELLING` (`packages/mcp/src/api.ts:111`), not `CONVENTIONS`. An AI meets the failure in the issue text, which carries no pointer. Section 8 rejects a better message "from the adapter", but the engine's combine step knows it is a union and already builds the detail (`packages/engine/src/features/combine.ts:72`). Fix: name `MODELLING`, and consider one clause appended there for a union ("join before the shared round edge is cut"). The pinned regexes still match. It contradicts "no change of the engine", so say which is chosen.

5. **Section 4, "An `add` of an extrusion … not run separately".** I did not run it either. Fix: make it a row of the engine test, or drop the claim "the same boolean" from the texts.

6. **Section 5, engine test at W = 40.** r = 1.15 passes only with `P` as the target (major 1). Fix: pin it with that stated, and add the swapped combine as the failing row.

7. **Section 7, review depth "light".** That is fine for tests and texts. But the diagnosis feeds a later repair design, and major 1 shows it was incomplete. Fix: the light review should rerun the tables, not only read the diff.

Schema: none. Size: one point once the tables carry both roles; no owner decision is left inside it. The two repairs remain backlog material, with weaker evidence than the design states.

Relevant files: `docs/gridfinity/m2-hole-mouth-chamfer.md`, `docs/gridfinity/m5-disconnected-add.md`, `docs/gridfinity/m8-flush-union-repro.md`.
