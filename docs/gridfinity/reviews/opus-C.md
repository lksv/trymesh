# Review C, second round: M6 and M7

This was a read-only review. I created no file in the worktree and ran no tests; I read the code with `git show HEAD:`. HEAD moved to `3b3b08b` (M8, which took **D76**) while I was reading. That commit only reworded one line of `MODELLING` in `api.ts`, so the line numbers the designs cite in `api.ts` (`:619/:621/:634/:635`) still hold.

---

## M6: `docs/gridfinity/m6-sketch-offset-tool.md`

**Verdict: ready after the fixes below.** There is one major finding; the rest are minor.

I worked through the constraint scheme myself, and it is sound:
- With L lines, A arcs and n = L + A curves, there are 2n unknowns. The equations are A arc rules + L directions + T tangencies + R run distances. Equating gives R = n − T = S, the number of sharp joints, so there is one run per stretch between sharp joints.
- With no sharp joint there is one equation too many, which is why one `parallel` is left out.
- In every run, the dLL on its first line fixes that line. The tangencies then carry the position to the arcs before and after it, and the `parallel`s carry it to the later lines. The last line of an all-tangent loop is fixed by the tangencies to the two arcs beside it, so leaving its `parallel` out is right.
- Both gauges are square: the arc gauge adds 2 unknowns and 3 equations, the circle gauge 5 and 5.
- `distanceLineLine` with the copy as `a` makes the adapter hang the distance on `a.a` of the copy (`packages/solver-planegcs/src/index.ts:294-301`). That point follows `setCurvePoint`, so case 21 holds.
- The claim "the batch adds exactly one region name" holds whenever the profile is valid. A crossing makes the profile invalid (`packages/engine/src/sketch.ts:1110-1118`), and in a valid profile the source loop is its own component.

### Major

1. **Steps 6–7: in a sketch whose profile is already invalid, nothing is patched. The body then changes silently when the profile is repaired.**
   - Evidence: step 6 says "In a sketch whose profile is invalid already only the test of step 2 runs". Step 7 patches only "when a point of the copy lay inside a region before the batch". An invalid profile has no regions (`packages/engine/src/sketch.ts:1118`, `regions: []`).
   - Effect: an inside copy made while a stray line makes the profile invalid patches nothing. Once the profile is repaired, the feature on `{ outerLoop: sources }` gets the ring and the plate becomes a frame without a message. That is exactly what step 7 exists to prevent, and an AI's sketches are often invalid for a moment while it builds them.
   - Fix, simplest: refuse when the profile is invalid and any feature reads regions of this sketch (`profileSourceOf(f)?.type === 'regions' && sketch === id`). Text: "the profile of the sketch is invalid, so the features over it cannot be kept: repair it first (query sketchContacts)".
   - Fix, alternative: patch by name for `inside` (every list holding `{ outerLoop: sorted sources }` also gets `{ outerLoop: sorted curves }`) and refuse only `outside`.
   - Either way: add it to the refusal table and a unit test.

### Minor

2. **Step 7: name the test of "inside a region" exactly, and make the test of case 12 able to catch it.**
   - Evidence: the design says "`inside` … over the exact loops of the profile before". If that is read loop by loop, an inside copy of a hole L of a plate R lies inside R's outer loop too. R would be patched with C, and the plate would get material back inside its hole.
   - `regionHas` already does the right thing: inside the outer loop and outside every hole (`packages/engine/src/sketch-cut.ts:2243`, not exported). Export it and use it.
   - The planned test of case 12 ("a cut that reads the inside of a hole") hides this mistake when the cut removes the same area again. Assert instead that the plate feature's region list is unchanged and its body keeps its volume before the cut.
   - Also say which point is tested. A circle has no vertex: take the middle of `curves[0]` (`midpoint` of `recompute/outline.ts`).

3. **Case 20 (a distance of 0) was measured only on the rectangle. The gauges behave differently at 0.**
   - Evidence: the analysis makes a point–point `distance` of 0 into two equations (`packages/engine/src/analysis.ts:225-228`). With P = Q, the gauge's `pointOnCurve` (P on the line from C to Q) is then dependent.
   - So for a circle or a one-arc run at 0 the sketch is over-determined by one. The expected outcome is a redundant constraint or a `sketchConflict`, not only "the profile is invalid".
   - The implementer must first measure the circle and the concave-arc shape at 0 and back to 3, then record the result in case 20 and in the summary.
   - Possible fix: give the circle gauge a signed `horizontalDistance` P→Q (the tool writes `-(<expr>)` for `inside`). It is one linear equation at 0 and keeps the side across 0. The cost is a negative value in `ids.distances`.

4. **Case 19 and the "Afterwards" cases: removing the copy later breaks the patched features.** After `removeEntity` on the copy curves, the features patched in step 7 still list `{ outerLoop: <copy> }`, a region that no longer exists, and go into error. Add this as a case in "Afterwards" and a line in the summary: remove the copy's region from `ids.patched` together with the copy, or undo.

5. **Step 5: define where a run starts.** "The first line of every run (in the order of the walk)" is ambiguous when `curve` lies in the middle of a run, because the list is rotated to start at `curve`. Case 5's claim "the same whichever curve is named" holds only if a run starts at its sharp joint, cyclically. Write that, and move the measured "same set from each of three start curves" into a unit test of section 5.

6. **`ids.unheld`: the advice can make things worse.** "Add a `tangent` to the source for each" makes a redundant constraint when other constraints already hold the joint tangent (the design admits such joints are listed). The summary should say: "unless the joint is held tangent otherwise; diagnoseSketch then reports the added tangent redundant, and it should be removed again."

7. **Step 3: nearly tangent joints are classified "sharp" with a tolerance of `1e-4` rad** (`packages/engine/src/util.ts:8`).
   - A hand-drawn or imported line–arc joint a little off tangent gets a copy vertex at the intersection of two nearly tangent curves. A line meets a circle in two points, and here the two lie close together, so a change of the distance can make the solver jump to the other one or report a conflict.
   - Measure one joint at about 0.5° and one at 2°, then either refuse "nearly tangent" joints below a stated angle or record it as a known limit.

8. **Refusals: no check of the coordinate range.** The fillet refuses geometry beyond `MAX_NUMBER` (`packages/engine/src/sketch-tools.ts:689`). `distance` has no `max` and the copy is not checked. Add the same check on the copy's points and radii.

9. **The first review's point 5 is taken.** `ring` is now in `ids`, and its definition for both sides is correct (for `inside` the ring keeps the source's region name).

10. **Housekeeping.**
    - D76 is taken by M8; keep `D7x` until the merge.
    - Section 5 should state that the wall's refusal texts stay word for word after the chain builder is moved out (the noun becomes a parameter), or "the tests of the wall pass unchanged" cannot hold.

### The choices in the design's "Review" section
- **Collecting the curves before the chain builder runs:** right. The collection is the only thing that can see a branch into curves outside the list.
- **"Held" means a `tangent` constraint names the two curves:** an acceptable rule, given the wording fix of finding 6.

### Settled and correctly carried over
The first review's points 1–11 are carried into the sections, the edge cases, the tests and the docs list (corrected case 21 → 23, `unheld`, the three `api.ts` texts, D75, the hole region in case 12, `ring`, reuse of the wall's walk, branch advice, refusal of a self-crossing loop, a numeric MCP example, the concave-arc test, backlog `:323`).

---

## M7: `docs/gridfinity/m7-render-without-app.md`

**Verdict: ready after the fixes below.** No blocker and no major finding.

The seam checks out against the code:
- `ViewCapability` is the right place for a second implementation (`packages/mcp/src/view-image.ts:86`).
- `callHostOperation` already takes any `Host` (`packages/mcp/src/host.ts:105`).
- `respond` refuses before the operation is looked at (`packages/mcp/src/server.ts:547-549`).
- The description reaches the tool list only through `hostOperations()` (`packages/mcp/src/api.ts:444`), so the field `withoutApp` is needed in all four places the design lists.

Part A is feasible as a pure move:
- `pose.ts` imports only engine types.
- `camera.ts` needs only `placePoint`.
- `picture.ts` needs `cutOf` from `view-image.ts`, which does not import the picture modules, so no cycle arises.
- `BACKGROUND` is not exported today (`packages/app/src/viewport.ts:91`), so the move adds an import; that is still a move.

### Minor

1. **Owner question: "if the answer is no" is overstated.**
   - The design says a "no" means stored blocks only, 1.9 M characters and a smaller default size. But the PNG takes a `Deflater` through the port. An adapter of that port over `node:zlib` (`deflateRawSync`) in `main.ts` is not a third-party library and needs no approval.
   - The rejection in section 8 ("it would tie a shared module to Node") applies to a shared module importing `node:zlib`. It does not apply to an adapter injected in `main.ts`.
   - Fix: state the real fallback at the top so the owner decides on the true trade-off.

2. **Section 3, step 4 and its test: the criterion is broken by the fills.**
   - The criterion reads "no colour of the palette may take the name of another entry at any shade a picture uses". Fills are drawn at colour × 0.7 (`packages/app/src/picture.ts:26`). By the design's own measurement, pink is named "red" below 0.87, so a pink body's cut is filled in a "red" colour.
   - It is the app's behaviour today too, and `cutColor` gives the hex.
   - Fix: restrict the criterion to the faces of bodies and say the cut is identified by `cutColor`. The floor test of section 5 then matches the criterion.

3. **Section 6: two stale texts are missing from the docs list, and one edit is wrongly tied to the owner's answer.**
   - `docs/architecture/ai.md:74` ("Something only a running app can do … the engine has no renderer") is missing; the design lists `:78` and `:81` only.
   - `docs/onshape-import.md:178` ("The MCP tool `view_image` needs the app connected …") is missing too.
   - The design lists `CLAUDE.md:65` (the exception to "what only the running app can do") under "after the owner's answer". That edit is needed whatever the owner says; only the pako lines (D2, D54, `CLAUDE.md:130`) depend on the answer.

4. **`picture/server-view.ts`: base64.** The design exports the private helper of `packages/mcp/src/tools.ts:866`. The engine already exports `toBase64` (`packages/engine/src/mesh.ts:85`, through `packages/engine/src/index.ts`). Use it and leave `tools.ts` alone.

5. **The registry: `withoutApp` is free text, not a contract.**
   - The server runs an operation with `withoutApp` in the host `{ engine, view }`.
   - A later operation that sets `withoutApp` but needs another member of `AppHost` (such as `selection`) would compile, and then answer `notAvailable` from its own check while the description promises otherwise.
   - Fix: one sentence in the comment of `HostOperation`: "set only when the operation runs with the server's host, `{ engine, view }`". Add a test in `host-operations.test.ts` that runs every operation with `withoutApp` against `{ engine, view: serverView({}) }` and expects no `notAvailable`.

6. **Part A and the review rule.** The rule of "no review for a pure move" also requires "no public type changes". The new export path `@trymesh/mcp/picture`, which now holds the picture types, arguably is one. Plan for a light review of commit 1 rather than none; it is cheap.

### The choices in the design's "Review" section
- **A floor in plain sRGB rather than linear light:** agreed. The darkest shade is the bound either way.
- **No palette swap:** agreed, since at 0.88 nothing is left over.
- **Pako put to the owner:** right. See the opinion below.

### Settled and correctly carried over
The first review's points 1–8: the floor at 0.88 with its test, both `describe_api` lines and the four places of the field, the twin of the test at `view-image.test.ts:334`, no pinned bytes, large meshes measured, the leak of the line test described and tested, `repository.md` noting that `picture/` is shared, and the rewrites of `ai.md :78/:81` and of the comments of `host.ts` and `view-image.ts`.

---

## Opinion on the owner's question (a second use of `pako`)

Yes: it is the same library behind the same port, with the instance `main.ts` already creates, so it adds no new dependency, no new code path and nothing new to trust.

The strongest argument for "no": an adapter of the port over Node's built-in `node:zlib` in `main.ts` would need no approval at all and would keep pako's approval scoped to 3MF. That is also why the design's "if no, stored blocks only" is wrong (M7 finding 1).
