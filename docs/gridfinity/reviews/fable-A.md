# Review A: M1, M3, M4 (read-only)

All three designs are **ready after the fixes below**; none has a blocker. The cited `path:line` are correct against `HEAD` in all three (the working tree of `packages/engine/src/types.ts` and `sketch.ts` is shifted by 11 lines by the other session). One probe was run and deleted (`packages/scenarios/test/zz-probe-ra-shared-face.test.ts`); nothing else was changed.

---

## M1 — `docs/gridfinity/m1-pattern-bodies.md`

**Verdict: ready after the fixes below.** The no-upgrade-step claim holds: `packages/engine/src/features/combine.ts:24` reads each tool with `string(...)`, so an older build refuses the document.

**Probe result (settles "to verify first" of section 7).** A box, a linear pattern of it (count 3), a cut with `targets: ["p/1", "p/2"]`, then a difference with `clearance: 0.2` and both copies as tools:
- The cut's faces have one number on both copies: `25:k/endCap`, `26:k/side/kL0`, `28:k/side/kL2` on `p/1` and on `p/2`.
- The moved faces of today, `…/@c:1` and `…/@c:2`, have identical surfaces (for example `plane origin [0,0,11.8] normal [0,0,1]` for both end caps).
- So the shared-number rule of section 3 rests on a true assumption, for planar faces. Round faces were not probed.

### Major

1. **Discoverability: the sentence is in the wrong place (section 3, "MCP").**
   - Evidence: the design adds its sentence only to the combine paragraph, `packages/mcp/src/api.ts:111`, which is in `MODELLING`. The text an AI reads first is `CONVENTIONS`, and `api.ts:57` tells it the opposite: "a copy of a body made by a pattern has the ID `<pattern>/<number>` … read them from `bodies` of the pattern in get_model".
   - Fix: add to `api.ts:57` "as tools of a combine name them all at once with `{ copiesOf: "<pattern>" }`". Add the same half sentence to the pattern paragraph (`api.ts:103`, "a copy of a body is the body as it is at the pattern").

2. **The shared-face rule is under-specified (section 3, "Names of faces with a clearance").**
   - Evidence: a tool's `added` faces enter the table only when `result.changed` (`combine.ts:75-84`), and the first free number handed to `booleanOfBodies` is `faceNames.length + added.length` (`combine.ts:70`). The design does not say what happens when the first copy is idle and the second is not, nor what is asserted about the two `FaceInfo`.
   - Fix: state the rule per entry as a map from the original face number to the new number, filled when a tool of the entry changed the target. State that the moved `FaceInfo` of a reused number must equal the first, and fail with `kernelFailure` if it does not, rather than silently keep the first. Count the first free number over the new faces only.
   - Tests to add in section 5: copy 1 idle and copy 2 hitting; a shared cylinder face.

### Minor

3. **`bodyRefs` has a reader the design does not name (section 3, "Validation").** `packages/app/src/features/split.ts:84` (`stillOnBody`) lists the later features that name a split body by `bodyRefs`. A combine that reaches `p/1` only through `{ copiesOf: "p" }` is not listed. That is the very case of the edge row "A copy split after the pattern". Fix: have `stillOnBody` also count an entry `copiesOf` whose pattern owns the body, or record it as a limit.

4. **`copiesBody` duplicates a registry member.** `bodySource` of the pattern (`packages/engine/src/features/pattern.ts:252`) is already "defined exactly for a pattern of a body", but the split has one too (`features/split.ts:76`). Say in the design why a new member is needed, so the review does not ask.

5. **Docs owed but not listed (section 6).**
   - `docs/architecture/naming.md:46` states the tag index as "the place of the tool in tools"; it needs the entry rule and the shared number.
   - `docs/architecture/ai.md` for the changed texts.

6. **Tests owed but not listed (section 5).**
   - `packages/engine/test/insert.test.ts`: a stored document with `copiesOf` loads and recomputes, and a host pattern with the same ID as a pattern of the inserted document is not confused. The inner state is separate (`features/insert.ts:106-107`), so this passes today; pin it.
   - In the scenario: the parts list or the mass after the count goes up, which is the product claim of section 1.

7. **Decision to confirm, not blocking.** Leaving the source out deviates from the backlog row. The reasoning is sound, since the target is often the source. The row's owner should see it in the decision text, as the design already plans.

**Size.** One point, but the largest of the three: a new reference kind, a registry member, a state slot, the expansion, the face rule, the app form. Full review is right. The state slot is the simplest way; a step cannot see the document.

---

## M3 — `docs/gridfinity/m3-region-per-loop.md`

**Verdict: ready after the fixes below.** The narrow variant (cut tools pinned) is the right cut. `Profile.valid` and `Profile.regions` keeping their meaning does protect `packages/engine/src/sketch-cut.ts`: the only reader of the published regions there is `:2460`.

### Major

1. **A part "with no shape" is not always a part with no extent (section 3, "Lost regions" and algorithm step 5).**
   - Evidence: check 1 also drops a spline that touches itself (`packages/engine/src/sketch.ts:1088-1091` at `HEAD`, `continue` without pushing a shape). A closed figure-eight spline alone inside a plate is then a part with no sample, so by step 5 the plate stands without the hole and its feature says `ok`. That is the silent wrong body rule 2 exists to prevent. Such a spline is also never pair-tested, so it may cross a sound outline unnoticed.
   - Fix: split check 1 into "no extent" (a zero length, a radius within tolerance, a circle without a radius) and "faulty with a shape" (a self-touching spline). Keep the polyline of the latter for the pair test and for the sample; leave it out of the graph only.
   - Add the row to section 4 and a test in `packages/engine/test/profile.test.ts`.

2. **The polygon check in rounds depends on order and has a cliff (algorithm step 6).**
   - Evidence: `tessellationProblem` returns the first problem in the order of `minX` (`sketch.ts:988-1000`). If P1 crosses P2 and P1 crosses P3 after the division, whichever pair is found first decides whether P2 or P3 stands. That is inconsistent with step 3, where both curves of every failing pair are faulty. And 17 unrelated slivers lose every sound region.
   - Fix: one pass that collects every problem. Skip the segments of a collapsed loop and go on; do not return at the first crossing; mark the parts of all named curves. Problems among the remaining regions are a subset of problems among all, so no repetition and no limit of 16 is needed. `profileProblem` keeps returning the first.

3. **The pin tests the tool's output, not what happens to features that are now alive (section 3, "The cut tools are pinned"; section 5).**
   - Evidence: with a sketch still invalid after the batch, regions that name a changed curve are rewritten by names (`sketch-cut.ts:2501-2513`). Before M3 those features were all in `invalidProfile`. After M3 a feature over a standing region builds a body, and a `split` or `trim` in its own sound outline while another part is faulty goes down this path.
   - Fix: add a scenario test of exactly that: the tab outline split while the scoop is degenerate, with the tab body before and after. State the outcome in section 4 and in the limit of the decision.

### Minor

4. **"`sketchContacts`: unchanged; it is the place that says where and why" is not true for mixed faults.** `sketch-cut.ts:3203` computes `tight` only when there is no contact, no lying pair and no degenerate curve. A polygon fault in part B next to a contact in part A is then named in `invalidCurves` but explained nowhere, while the error detail sends the reader to `sketchContacts`. Fix: report `tight` whenever the profile has one.

5. **`partial.lost` is not fully defined (section 3, result).** Say that it holds the regions lost through a hole in step 6 as well. Otherwise the recompute reports them as `noProfile`.

6. **Parts are wider than the graph's components.** Today dangling curves are dropped before the components are formed (`sketch.ts:1195-1198`, `:1388`). In M3 two loops joined by a dangling line are one part, so a fault in one loses the other. This is conservative and fine, but it is a row section 4 lacks.

7. **A hole of radius 0 disappears with nothing on the feature.** When holes are derived from the plate region (the usual way), no feature fails, and an invalid profile is not a warning of the sketch. The backlog row asks for this, but it is a silent change of a body. Name it in the decision as accepted, or give the sketch a warning only for a faulty part with no extent.

8. **Places the design forgets.**
   - The Onshape converter: `tools/onshape/sketch.ts:619` and `tools/onshape/probe.ts:154` record `regions.length` of invalid sketches, so summaries and `ONSHAPE_BASELINE` comparisons change. Its uses of `valid` stay strict (`sketch.ts:427`, `check.ts:253`).
   - `get_model`'s `sketchBrief` (`packages/mcp/src/tools.ts:299`) will say `profileValid: false, regions: 3`; add the count of `invalidCurves`.
   - `docs/ui/errors.md:17` (the cure of `invalidProfile`) and `docs/architecture/ai.md`.

9. **Cost.** `profileOf` is called repeatedly on invalid sketches inside the cut tools (`sketch-cut.ts:2358`, `:2455`, `:2490`), which never read `partial`. Compute it behind an option or lazily.

**Size.** One point with a full review. Fixes 1 and 2 make it simpler, not larger.

---

## M4 — `docs/gridfinity/m4-suppression-expression.md`

**Verdict: ready after the fixes below.** This is the cleanest of the three.
- The no-upgrade-step claim is right: `Fields.expressions()` refuses an unread address on load (`packages/engine/src/validation.ts:125`), for the sketch too, through `validated`.
- The `withConstraints` trap is real (`packages/engine/src/document.ts:417-423`). I found no other place that rebuilds a feature's `expressions` by known prefixes: `withEntryExpressions` and `updateExternal` keep the rest, and `sketch-cut.ts` goes through commands.
- Write-back, undo, the memo and `rehang` work as described (`packages/engine/src/evaluate.ts:105-116`, `:144-147`; `settle` in `packages/engine/src/engine.ts:92-107`).

### Major

1. **The rule for dependents is the product decision the backlog row leaves open; the owner should confirm it (section 3, "Dependents").**
   - Evidence: the row names "what depends on a feature suppressed by a value". The design decides `brokenReference` plus the same condition on every member (seven features for the lip).
   - A cost the design does not state: an optional tool must move to a combine of its own, which changes the tag index, and so the names, of pocket faces with a clearance (`…/@pockets:<index>`).
   - The reasoning against propagation is good. Record it as decided by the owner, not only by the design.

2. **`setSuppressed` with a boolean silently removes the condition, and the conventions sentence does not say so (section 3, "The input form and the command"; "MCP").**
   - Evidence: an AI that sees `status: "suppressed"` and sends `{ suppressed: false }` to switch a feature back on deletes the switch. The app button does the same (`packages/app/src/panels/model.ts:38` sends `!f.suppressed`).
   - Fix: add to the sentence for `packages/mcp/src/api.ts:60` "a boolean removes the condition; to switch a feature, change the parameter". In the app, ask before the button removes a condition, or disable the button while one is set and leave removal to the emptied field.

### Minor

3. **Mislabel.** `api.ts:60` is in `CONVENTIONS`, not "the modelling text". That is the right place, since it is read first; correct the wording. `api.ts:49` ("`suppressed` (false) may be left out") should add "or a condition".

4. **Inserted documents (section 4).** "A host switches a variant of an inserted part by `parameters`" fails when the insertion lists `bodies` that include a switched body: `packages/engine/src/features/insert.ts:110-111` makes the whole insertion `brokenReference`. Add the row and a test.

5. **`Input<T>` by key name is fragile.** Mapping every key called `suppressed` at any depth works today (the only such property is `FeatureBase.suppressed`), but `Input` is also applied to `ExternalRef`, constraints and joints. Simpler: `Omit<Input<F>, 'suppressed'> & { suppressed: boolean | Expr }` at the level of a feature (`featureInput`, `NewFeature`).

6. **`values` in `resolve`.** `Resolution.values` is `Record<FieldPath, number>` and is published as `FeatureResult.values` (`evaluate.ts:174`). Say that the flag is carried in its own member of the resolution and enters the key `JSON.stringify([values, errors])`, so the implementer does not put a boolean into `values`.

7. **A sketch whose condition is in error cannot be opened or drawn** (no `state.sketches` entry). The design says so; add it to `docs/ui/sketch.md` in section 6.

8. **Tests.** Add "`setSuppressed` in a batch after the `setParameter` its condition uses" (evaluated against the document inside the batch), and a preview or `query` with `after: setParameter` that flips a condition (no settle, the stored boolean is stale, the status is right).

**Size.** One point with a full review. The snapshot churn (one line per step that shows the model panel) is the main cost; the design names it.
