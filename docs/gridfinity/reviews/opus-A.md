# Review of M1, M3 and M4 (second round, read-only)

I read the code with git and file reads only. I created or changed no file in the worktree and ran no tests. HEAD moved while I worked to `3b3b08b`: M8 is committed and took D77. That commit appends `FLUSH_RIM_ADVICE` to the kernelFailure of the combine step (`packages/engine/src/features/combine.ts:72-73`), adds one sentence at the end of the combine paragraph (`packages/mcp/src/api.ts:111`) and shifts `types.ts` by one line after 1768. Every citation the designs make against `2478272` still points to the right code. The placeholders stay `D7x`, but D75 and D77 are now both taken.

Every finding of `fable-A.md` that the designs say they took is carried into their sections, edge cases, tests and docs lists. That includes the M1 sentence in `CONVENTIONS`, the shared-face map, `namesBody`; the M3 self-touching spline, the one-pass polygon check, the cut-tool table, `tight`, `lost`, the Onshape converter, `sketchBrief`; and the M4 owner question, the boolean rule with the disabled button, `Resolution.suppressed`, the insertion with `bodies`, and the tests. I do not repeat them. One choice in M4's Review section changes a fix: the `Input<T>` branch `T extends FeatureBase` in place of an `Omit<…>` type. I agree with it: no non-feature type has `id`, `name` and `suppressed`, and `featureInput` keeps its return type.

---

## M1: `docs/gridfinity/m1-pattern-bodies.md`

**Verdict: ready after the fixes below.** There is no blocker and no major finding. I checked the shared-face rule against `booleanOfBodies` and it is safe. `packages/engine/src/recompute/body-boolean.ts:204-220` gives every face of the tool a temporary number from `firstFree` for the call. So a reused table number on copy 2 cannot clash with the same number already in the target after copy 1. Say this in section 3 as the reason the reuse is safe.

### Minor

1. **The `noEffect` detail counts entries, not bodies** (section 3, "The step of the combine").
   - Evidence: `combine.ts:88` adds "only the tools in refs" when `idle.length < feature.tools.length`. With one `{ copiesOf }` entry and one idle copy out of three, `1 < 1` is false, so the detail is lost.
   - Fix: write that the comparison is against the number of expanded bodies, and add the case to the scenario test "noEffect for a copy outside the target".

2. **The app would decide "a pattern of a body" itself** (section 3, "The app").
   - Evidence: the design has the form test `source.type === 'body'`. That is the module's question; the design gives it to `copiesBody` itself, and CLAUDE.md says the app computes nothing.
   - Fix: export a `copiesBody(f)` reader beside `producesTool` and `bodyRefs` (`features/index.ts:36-38`) and have the form use it.

3. **"A step does not see the document" is not quite true** (sections 2 and 3, "The state").
   - Evidence: D55 gives a module `input(feature, doc)` (`evaluate.ts:137-139`).
   - The state slot is still the better choice: the memo compares `input` by identity (`remembered.input === input`), and several `copiesOf` entries would need a fresh array on every run.
   - Fix: say this in section 8, so the next review does not propose `input`.

4. **A name collision.** `pattern.ts:88` already has a function `copiesOf(feature.transform, state)`, and the design adds both a key `copiesOf` and a state slot `copies`. Rename the function (for example `placesOf`) as part of the point.

5. **An intersection with a set.**
   - Evidence: the comment at `types.ts:803-806` says an intersection is "what the target shares with every tool", one after another. Disjoint copies therefore end in `emptyResult`.
   - Fix: add half a sentence to the combine text of `api.ts`: `copiesOf` is for a union or a difference.

### Owner question

I agree that the entry stands for the copies only. The target is often the source, and the step cannot know the source.

The strongest argument for including the source: the entry would then follow `updateFeature { source: { body } }` of the pattern. A source listed beside the entry silently stays the old body while the pattern copies another one. It is also the literal translation of OpenSCAD's `for`, which includes i = 0.

---

## M3: `docs/gridfinity/m3-region-per-loop.md`

**Verdict: ready after the fixes below.**

### Major

1. **The change to `tight` reaches the cut tools, which the design says are pinned** (sections 3 "Queries" and "The cut tools").
   - Evidence: `contactPlaces` and `sketchContactsOf` are not only the query. They are also `invalidReason` (`packages/engine/src/sketch-cut.ts:3246-3249`), which is the refusal of `split` without a curve when nothing can be cut (`:3089-3094`).
   - The design makes the condition at `:3203` `!valid` and turns `profileProblem` into the collecting path. Then the reason chain at `:3231-3239` returns the tight-place text where master gave "the curves come too close…". That happens when the contacts exist but `contactFix` filters all of them, as for images of a contact of two sources (D68).
   - The pin of section 3 compares only the commands and the lists of IDs, so it would not see the changed refusal.
   - Fix: pass the condition in from the caller. The query passes `!valid`; `invalidReason` passes today's condition. Alternatively, name the change, and add the refusal text to the pin in `packages/engine/test/sketch-cut.test.ts`.

2. **`extend` has no guard for a partly invalid sketch, and neither the author nor the first reviewer noticed** (section 3, "The cut tools"; section 4).
   - Evidence: the refusal of "an extension that would make the profile invalid" runs only when `world.result.valid` is true (`sketch-cut.ts:2165`, `:3117`).
   - While another part is faulty, an `extend` into a standing outline is not refused. It makes that outline faulty too, and a feature that M3 has just brought back to life drops to `invalidProfile` without a word. Before M3 this was invisible, because every feature was already in error.
   - Fix: add a row for `extend` to the measured table and to the limits of the decision, and add a scenario test for it. Or extend the guard to the regions that stand, but that touches `sketch-cut.ts` and is the backlog row, not this point.

### Minor

3. **The result of step 6 depends on step 5** (algorithm, step 6).
   - Evidence: step 6 sweeps only the regions that stand. A sliver region of part PA that step 5 already lost (a faulty part lies in it) is not checked, so PA is not marked faulty. Its other regions then stand and `invalidCurves` leaves PA out.
   - The bodies are still sound, but the definition of a faulty part now depends on rule 2.
   - Fix: write the definition as "a polygon fault counts among the regions that stand", and add a test.

4. **Places the design does not list.**
   - The app's view of `sketchContacts` (`packages/app/src/queries/sketch-contacts.ts:17`, `:46`, "The profile is invalid") needs the partial wording.
   - The automatic choice of regions in the forms (`packages/app/src/features/extrude.ts:31`, `revolve.ts:190`, `:211`) now picks among the standing regions of an invalid sketch. That is fine, but name it in `docs/ui/extrude.md` and `docs/ui/revolve.md`.
   - In `packages/engine/src/query/sketch-regions.ts`, the comment of `SketchRegionsResult` ("then it has no regions") must change. The `index` of a row now counts the standing regions, which matches `get_sketch` only if both say so.

5. **Line drift.** `SketchResult.valid` and `regions` are now `types.ts:1860-1861` at HEAD.

---

## M4: `docs/gridfinity/m4-suppression-expression.md`

**Verdict: ready after the fixes below.** No upgrade step is needed: `Fields.expressions()` refuses an address it did not read on load (`validation.ts:125`). `withConstraints` (`document.ts:409-425`) is the only place that rebuilds a feature's expressions by prefixes; `removeExternal` also goes through it (`document.ts:866`). The write-back, `rehang` and the memo work as written (`evaluate.ts:105-116`, `:144-147`, `:157-163`).

### Minor

1. **A forgotten member of a group shows only in the variant where the switch is off** (section 3, "Dependents"; the MCP texts).
   - Evidence: an AI that builds and checks only the variant with the switch on never sees the `brokenReference` the design relies on to find the mistake.
   - Fix: add to the `MODELLING` entry "step each switch through its values and read get_model". The scenario in `packages/scenarios/test/parameters.test.ts` already does this; the AI text should say it too.

2. **A compound condition has to be repeated on every member of the group** (section 3, the table).
   - Evidence: `gz < 3 || tabs == 0` written on several features must be edited together. `renameParameter` rewrites names, not logic.
   - Fix: have the `MODELLING` entry advise one derived parameter (`tabOn = if(gz >= 3 && tabs != 0, 1, 0)`) with conditions `tabOn == 0`. It costs nothing and removes most of the cost of the rule for dependents.

3. **How `setSuppressed` with a string is implemented** (section 3, "The input form and the command").
   - Evidence: today the command writes the field without any reader (`document.ts:567-570`).
   - Fix: say that it goes through `Fields.flag` (mode `add` for the one path) rather than a second evaluation written in the command. Then the refusals (a number, the kind, the hint `n != 0`) are one code path.

4. **The condition in `expressions` with the field left out.** `newFeature` fills `suppressed: false` (`document.ts:108`), so `addFeature` with only `expressions.suppressed` arrives as a boolean plus an entry. That must evaluate the entry, as `number` does (`validation.ts:101-102`). Add this exact case to the tests in `packages/engine/test/parameters.test.ts`.

5. **Inside an inserted document nothing is written back** (`evaluate.ts:189-202`). The stored boolean of a feature there stays stale for ever. The status is still right. Say this in `docs/architecture/insert.md`.

### Owner question

I agree with `brokenReference`, provided the two cheap mitigations above (findings 1 and 2) go into the AI texts.

The strongest argument for spreading suppression to dependents: with this rule a model is consistent only in the variants someone has evaluated. With spreading, every variant is consistent by construction, and the lip of the bin needs one condition instead of seven.
