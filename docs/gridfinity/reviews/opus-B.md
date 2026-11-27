# Review B, second round: M2, M5, M8

This review was read-only. I read code with `git show HEAD:` and file reads, created no file and ran no test. I checked every finding the designs say they took from `docs/gridfinity/reviews/fable-B.md` against their sections, edge cases, tests and docs lists. All of them are carried, with one exception: M5's naming of the tools of a combine, which needs correcting (below). The findings below are new or come from the revision. I do not repeat settled points.

---

## M2 `docs/gridfinity/m2-hole-mouth-chamfer.md`: ready after two wording fixes

What I checked holds:
- The three-section stack is the countersink's construction. `buildStack` needs equal counts within a section (`packages/engine/src/recompute/tool-stack.ts:53`), which the shared count from `max(boreR, headR) + c` gives. A shared ring needs `sameOutline` (`:57-60`), which the `bores` and `heads` arrays give. A side is named by the first ring's keys (`:108`), so the cone is `c/<point>`.
- `setField` finds the field through the per-kind registry entries (`packages/engine/src/document.ts:619`).
- No upgrade step is needed (`packages/engine/src/schema.ts:8-10`, `onlyFields` at `packages/engine/src/features/hole.ts:43`).
- `tools/onshape/` emits no hole.

**Minor**
1. **Section 4, row "Kind changed to `countersink` or `nutPocket` by a patch".** The row says `chamfer: null` in such a patch is an invalid command. That holds only when the old shape had no chamfer.
   - `document.ts:604` refuses a removal only when the feature *before* the patch lacks the path: `!hasPath(f, path) && !removable(...)`.
   - `mergePatch` drops the nulls of a new variant (`document.ts:235`).
   - So a chamfered plain hole patched to `{ type: 'countersink', …, chamfer: null }` is accepted, harmlessly.
   - Fix: say so in the row. Test the refusal only on a countersink or nut pocket that already is one, which section 5 already does.
2. **Section 4, row "A pattern of a pattern".** A pattern of features cannot take a pattern as its source: `producesTool: () => false` (`packages/engine/src/features/pattern.ts:254`), and a source has to be of kind `tool` (`:26`). "The first repeats the recipe again" describes nothing that exists. Fix: drop the clause, or reword it as a pattern of bodies of a body that has the hole.

---

## M5 `docs/gridfinity/m5-disconnected-add.md`: ready after the fixes below

My own view of the five points you asked about:
- **The rule of a loose piece is sound.** Condition 2 has the right predicate for each caller. Condition 3 is the real test and is robust where face numbers are not: renamed flush faces, split halves, a tool that swallows the body. The port's guarantee is one-sided in the right direction: a small as-computed volume really means apart, so the warning can be trusted, and a large one at worst misses a warning.
- **Judging once per step** is right for all three: the add has one target, the pattern judges over `state.faceNames.length`, the combine over `onlyTarget`.
- **The floor** of 0.001 mm³ is consistent with the collisions and with the crumbs M8 measured.
- **`pieces`** fits the memo of the query `body` (`packages/engine/src/query/body.ts:130`). The filtered path builds its own answer (`:160`), so `pieces` has to be added there too; the design says "always there".
- **The naming of the tools of a combine:** see minor 2.

**Major**
1. **Section 3 "The code" puts a call of `intersectionAsComputed` into `services.ts`. That breaks a pinned rule of D50, and neither the author nor the first review saw it.**
   - Evidence:
     - `packages/engine/test/modules.test.ts:116-121`: "the intersection as computed is asked in interference.ts alone". The regex matches `kernel.intersectionAsComputed(`.
     - `docs/architecture/ports.md:99`: "`sharedBy` in `interference.ts`, the only caller".
     - The port comment `packages/engine/src/types.ts:1391-1392` says "the collisions ask it when `boolean('intersection')` threw". The AI reads that text through `describe_api`'s ports section.
     - The owner approved the method "so that the collisions can take a second opinion" (`docs/decisions.md:61`).
   - As written, the point fails its own test suite, and it silently widens an owner-approved boundary.
   - Fix, which keeps D50 as it is and leaves no question for the owner:
     - Put the measurement into `interference.ts`, beside `sharedBy`. For example `sharesWith(kernel, before, shell): number | undefined`, done the way `sharedBy` does it:
       - First `boxesApart` (`interference.ts:159`): boxes apart means 0, with no kernel call. This also bounds the cost of minor 1.
       - Then the verified `boolean('intersection')`.
       - `intersectionAsComputed` with `volumeOfPieces` only when that throws.
       - `undefined` when both throw.
     - `loosePieces` calls it. `services.ts` may import `interference.ts`: `recompute/body-boolean.ts` already does.
     - Add one line about the new use to `ports.md:99` and to the port comment in `types.ts`.
     - Say it in the text of D7x.
     - Add `ports.md` and `types.ts` to section 6.
     - Make the stub-kernel test of section 5 count the calls of both methods.

**Minor**
1. **Sections 3 and 7, cost when many shells are loose.** One kernel intersection per candidate shell against the whole `before` is unbounded. A wrong 10 × 10 grid of bosses (below the plate, or past its edge) makes 99 intersections with a large body at every recompute of that pattern. The box test of major 1 clears the beside and below cases with no kernel call; only a piece in a cavity still asks. Measurement the implementer should run first: that grid on the saved bin, timing the pattern step with and without the box test.
2. **Section 3 `combine.ts` and the closing "Review": the tool naming and its fallback.**
   - The fallback ("where that names none … the halves of a split") can never fire. Condition 2 leaves only shells with no face in `onlyTarget`, so every face of a loose shell is a face of some tool, and the rule always names at least one tool.
   - The real imprecision is the other way: **over-naming**. A joined tool that shares numbers with the loose one is named too, for example two halves of a split as tools, one touching the target and one apart.
   - Fix:
     - Name a tool when the shell holds a number that tool alone has among the tools.
     - Otherwise name every tool that has one of its numbers.
     - Describe that as the limit, and drop the unreachable fallback.
   - The same correction applies to the edge-case row "A combine whose tool and target share face numbers".
3. **Section 3 `pattern.ts`, naming the applications from faces.** A loose shell can hold faces of *cut* applications of the same pattern (edge-case row "A pattern with cuts and adds"). Naming "every face's `feature` and copy tag" then lists cuts in `refs`, against the comment's "every application whose material is in such a piece". Fix: name only applications whose recipe is `add`. If that leaves none, name every add application of that copy that changed `t`.
4. **Section 6, docs list.** Three files are missing:
   - `docs/architecture/ai.md:22`, the `get_body` row, which lists what it prints and now gets `pieces`.
   - `docs/architecture/verification.md`, which lists the test files by area: add `loose-pieces.test.ts` and `not-joined.test.ts`.
   - `docs/architecture/ports.md`, from major 1.

---

## M8 `docs/gridfinity/m8-flush-union-repro.md`: ready (the fixes are text only)

I reviewed the design as written, not the uncommitted implementation. Its arithmetic checks out: the counts 24/40 and 50/59, the overlap of 4e-5 D (0.0064 at W = 80, 0.0128 at W = 160), the sagittas 0.0098 and 0.0027, and slope × overlap. Section 4's row on the slope agrees with table b.

**Minor**
1. **Diagnosis 4, the closing paragraph of section 3, and the top paragraph, point 3, overclaim.** "With the cone in the target every pair of different polygons was refused at every size … a multiple too" is contradicted by table b:
   - the cone at 11° from the axis, with the block (the sloped face) the target, joins 19 of 21;
   - 24/48 joins in 1 of 21, 32/64 in 1, 50/100 in 4.

   Fix: qualify it as "at 45° and steeper, in nearly every position". `ports.md` and the backlog row should carry the same qualifier, because they are written from this paragraph.
2. **Diagnosis 3.** The difference of the sagittas for 24 and 40 sides at r = 1.15 is 0.0098 − 0.0035 = **0.0063 mm**, not 0.007.
3. **Section 5, runtime.** The design gives about 3 s per row (21 positions, both ways). The pins add up to about 15 row-pairs, so roughly 45 s in the default suite, which the design never states. Measurement first: time `packages/kernel-manifold/test/flush-rim.test.ts` alone. If it is well over about 10 s, keep `IDENTITY` and a few positions by default and put the 20 behind an environment variable, as the fuzz files do with `FUZZ_COUNT`.
4. **Section 6, docs list.** It is missing `docs/architecture/verification.md`, which lists the kernel-manifold test files (`:35`, `:66`, `:112`, `:123`). The new test file belongs there.
5. **Sections 3 and 6, where the clause reaches.** The clause is appended in `applyTool`, which the pattern also calls (`packages/engine/src/features/pattern.ts:126`), so a failed add copy of a pattern carries it too. That is right, but neither `extrude.md` nor `pattern.md` says it. One clause in the docs is enough.

No blockers in any of the three designs. Schema: none of the three needs an upgrade step.
