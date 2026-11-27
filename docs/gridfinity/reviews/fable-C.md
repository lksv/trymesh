# Review C: M6 (sketch offset tool) and M7 (picture without the app)

Read-only. Two throwaway probes were run against the real solver as `packages/scenarios/test/zz-probe-rc-offset.test.ts` and deleted; nothing else in the tree was touched. The probes ran on the working tree, which holds the uncommitted D75 constraints.

Every `path:line` citation I checked in both designs holds against `HEAD` (`sketch-tools.ts:108/368/382/439/656/731/756/833/837`, `catalog.ts:133-201/182`, `analysis.ts:224-231`, `solver-planegcs/src/index.ts:407-416`, `recompute/outline.ts:62/78/254`, `references/world.ts:66`, `sketch-cut.ts:24/54`, `mcp/src/api.ts:321`, `view-image.ts:25/65/86/111/161/237/245`, `server.ts:506/547-549`, `host.ts:94/105`, `app/src/picture.ts:14/40/63`, `viewport.ts:48/91/97/411`, `camera.ts:33`, `types.ts:1418`, `engine/src/index.ts:51`, `mcp/src/main.ts:39`, `tools.ts:866`).

---

## M6: `docs/gridfinity/m6-sketch-offset-tool.md`

**Verdict: ready after the fixes below.** No blocker. The constraint set of step 5 is sound: the count is right, and the probes confirmed it on two shapes the design did not measure.

Probe results (real solver):
- **Slot, tangent only as drawn, ties of step 5** (1 parallel, 4 tangents, 1 dimension): degrees of freedom unchanged (0), `diagnoseSketch` reports nothing redundant, the copy follows a change of the distance from 2 to 3.5 exactly.
- **Concave arc between sharp joints** (rectangle with one side an inward arc; 3 dimensioned lines and the gauge on the arc), both sides: 0 added freedom, nothing redundant, follows d = 2, 4, 9, 11 and back. Outside at 9 and 11 has no solution: the status is `warning`, the last positions are kept, and it recovers at 2.

### Major

1. **Section 4, case 21: the claimed `sketchConflict` does not happen.**
   - Evidence: in the slot probe I moved the centre of one source arc along its line (x from 20 to 21, then 23), so the source joint is no longer tangent and the far source line tilts. The sketch stays `ok`, 0 degrees of freedom, `conflicting: []`, valid profile.
   - The copy stays a tangent slot with radius 8.5 around the moved centre, while the source arc has radius 5.10, then 5.83. The gap is 3.40, then 2.67, against a dimension of 3.5, and the copy's far line is no longer parallel to its source.
   - This follows from the count: the copy's system is square for any source position.
   - Fix: reword case 21 and the summary to "the copy stays tangent and silently stops being at the distance". Since the tool can see this at creation, return the vertices whose tangency is as drawn but not held by a `tangent` constraint (for example `ids.unheld`), with the advice to constrain them. Pin the real behaviour in the scenario test.

2. **Section 3 "MCP" and the discoverability texts: the index would not list the tool.**
   - "The description is generated" is not the whole truth. The summary of the section `sketch-tools`, which is what the index of `describe_api` prints, hard-codes the tools: `'The tools of sketch_tool that draw (rectangle, polygon, fillet, projectSketch)…'` (`packages/mcp/src/api.ts:619`).
   - The paragraph on tools that change features names only the fillet (`:621`).
   - The modelling text for `profile/offset` ends with "or the moved outline drawn in the sketch" and names no tool (`MODELLING`, the first entry). The cavity example there (`offset: "-wall"`) is exactly where an AI decides between the two offsets.
   - Fix: the design should name three edits. Add `offset` to the list at `:619`. Extend `:621` to say the offset also patches features. Add one sentence to the `profile/offset` text, and to the wall text, such as "to hold an outline and its offset as two loops of one sketch, with the ring as a region, use the sketch tool `offset`".

3. **Section 2 and choice 1: D75 changes the premise; build on `distanceLineLine`.**
   - "No distance between two lines" is true at `HEAD` but not in the tree (D75 adds `distanceLineLine`: parallel plus distance, value from 0, side kept).
   - Probe: the slot with one `distanceLineLine` in place of `parallel` plus `distancePointLine` gave identical results (0 freedom, nothing redundant, follows, same behaviour when the source changes). That is expected: the adapter emits the same two primitives.
   - Recommendation: if D75 lands first, tie the first line of each run with one `distanceLineLine` and no `parallel` on that line (D75's comment: a `parallel` beside it is redundant).
   - Gains: one constraint fewer per run (a rectangle gets 4 instead of 8); the dimension is drawn between the two lines; it no longer hangs on a vertex of the copy, so later fillets, trims and `setCurvePoint` on the copy cannot disturb it (case 19).
   - The rule "leave out the parallel of the last line when no joint is sharp" stays.
   - `distanceLineCircle` does not help. It measures the gap of a line and a circle, not the difference of two radii on one centre, so the gauge stays. Its only use would be a line of the copy against a source arc, which is the line dimension in another form.
   - Consequences to write down: M6 is then ordered after D75, and "Schema: nothing changes, an older build reads the document" becomes "inherits whatever D75 does for older builds".
   - If D75 does not land first, the design's ties are fine as they are.

### Minor

4. **Section 4, case 11: "inside a hole: no region held it" is wrong.** Every bounded face is a region (`packages/engine/src/sketch.ts:1410-1428`), so the inside of a hole loop is the region named by that loop, which a cut feature typically reads. The rule of step 7 already handles it (that feature gets patched); only the case text and its test expectation need correcting. "Outside an outermost outline" is right.

5. **`ids.curves` says "As a region: `{ outerLoop: curves }`".** With `side: 'inside'` that is the inner disc. The ring, which is the product goal of section 1, is `{ outerLoop: sources }`. The summary should state which name is the ring for each side, or `ids` should carry it.

6. **Step 1: reuse the existing walk.** `wallOfCurves` (`packages/engine/src/recompute/outline.ts:534-600`) already places curves, joins ends, detects branches, orients counter-clockwise by `areaOf`, and refuses a curve with no length or an arc with no radius. Extract that chain builder (a move with no change of behaviour) instead of writing a second walk. The refusal table then gains "a curve of the outline has no length", which it lacks today.

7. **Refusal "branches": the advice does not help.** An outline with dividers (the Gridfinity compartments, anything after `split`) branches at every T, and there is no input to choose a path. Either say so plainly ("draw the outline in a sketch of its own, or project it with `as: "own"`") or add a backlog entry for an explicit loop (`curves`, which could be a region's `outerLoop`). Not needed for this point.

8. **Step 6: a self-crossing source loop.** A sketch whose profile is already invalid is not checked, and the signed area of a figure-of-eight is meaningless. Refuse a source loop that crosses itself, or state that the result is unchecked there.

9. **MCP example.** `tools.test.ts:213-245` executes every example. `{ curve: 'c1', distance: 'wall', side: 'inside' }` needs a parameter `wall` set up in that test, and `c1` has to be a real line of the rectangle example. Mention it, or use a number.

10. **Tests.** Add an outline with a concave arc to the scenario list (measured here, not in section 7). Add the corrected case 21.

11. **Backlog line 324** also lists the rectangle from the centre as a candidate; fix it together with row 40.

**Size and decisions.** It is one point, about the size of the fillet (D52), and needs a full review because it rests on solver behaviour. Nothing is left for the owner. Patching features in the same batch follows the fillet's precedent. The silent inside-out copy of case 17 is recorded as a limit.

---

## M7: `docs/gridfinity/m7-render-without-app.md`

**Verdict: ready after the fixes below.** No blocker. The seam (`ViewCapability`), the server path and the PNG arithmetic are right, and choosing no second tool is the better design. The numbers of edge case 12 check out (about 1.44 MB stored, about 1.92 M characters of base64, under `MAX_IMAGE_BASE64`).

### Major

1. **Section 3, shading: the legend's colour names do not survive the shade.**
   - I applied the engine's own `colorName` to the palette at the design's factors. At 0.5, the floor of `0.5 + 0.5·max(0, n·l)`, orange reads as "brown" and pink as "red". Both are other palette entries (`packages/app/src/picture.ts:14-25`). Blue, teal, green and purple become "dark …".
   - At 0.62 orange is still brown and pink still red. At 0.75 only pink turns red. At 0.89 all names hold.
   - The legend is the only link from pixels to bodies, and with the light fixed to the camera the lower-left faces of every body sit at the floor.
   - The design says the prototype was "too dark for the legend's colour names" and settles on 0.5 without a criterion.
   - Fix: raise the floor (about `0.75 + 0.25·…`, or shade in linear light as the app does) and make the criterion a unit test: no palette colour at the darkest shade takes the name of another palette entry. Record what remains (pink) as a limit, or swap that palette entry.

2. **Section 3 "The registry and the server": the index of `describe_api` still says "only the app".**
   - The design edits "the heading of the operations (`api.ts:635`)". The text an AI reads first is the section summary at `:634`: `'What only the running app can do (a picture of the model, what the user selected), each a tool of its own.'`
   - Name both lines. The summary should read along the lines of "the selection needs the running app; a picture is drawn by the server when no app is connected".
   - `operationText`, the description entry of `hostOperations()` in `api.ts` and `AnyHostOperation` in `host.ts` need the new `withoutApp` field too, or `server.ts:506` cannot read it. The design lists only `HostOperation`.
   - `describe_api` cannot know whether the server has a view; state that its sentence is unconditional.

### Minor

3. **Tests pinned on today's text.** `packages/mcp/test/view-image.test.ts:334` expects `view_image` without an app to be `notAvailable: … no app is connected`. Say it stays as the case "a server without the option" and add its twin with a view. Do not pin whole-image bytes across Node versions: `fittedCamera` uses `Math.hypot`. The planned tests on pixels are right; "the same request twice gives the same bytes" belongs within one run only.

4. **Second use of `pako`.** D2 and `CLAUDE.md` record the approval as "compression of 3MF". The design changes that line without a question. That is reasonable (same library, same port), but `CLAUDE.md` says to record approvals only after the owner says so. A one-line acknowledgement from the owner before the docs commit is the only owner item in this design. Without `pako` the feature is not usable at the default size (edge case 12), so it is not optional.

5. **Edge case missing: large meshes.** An imported mesh (`import_mesh`) of a million triangles blocks the stdio server for seconds. The measurements stop at 28 k triangles. Measure one large import and state the bound, or the behaviour.

6. **Line test (step 6, case 9).** The leak is wider than "one sample along a silhouette". A hidden edge within about slope × 1.5 samples behind a steep face also passes. That is acceptable, but describe it that way in the limits, and add a test with an edge just behind a steeply sloped face.

7. **Part A.** Moving `pose.ts` whole and parts of `draw.ts` and `camera.ts` into `packages/mcp/src/picture/` puts code the app's scene uses every frame into the MCP package. The dependency app → mcp exists already (`@trymesh/mcp/view-image`), so this is fine. Note in `docs/architecture/repository.md` that `picture/` is shared arithmetic and not only the server's. The review rule for a pure move ("none when tests pass unchanged") applies, because the new `exports` entry is used by the app's re-exports.

8. **Section 6.** `docs/architecture/ai.md:81` says "it needs the app connected … the server has no renderer", and the bullet at `:78` says "Without a connected app the tool answers `notAvailable`: the server's own engine has no host". Both need rewriting, not only an addition. `packages/mcp/src/host.ts:1-5` and `view-image.ts:1-2` carry the same statement in comments.

**Size and decisions.** One point in two commits as planned. The rasteriser is new geometry and heuristics, so it gets a full review. Schema: nothing is stored. No clearly simpler alternative: a second tool or an export format would each cost more description for less.
