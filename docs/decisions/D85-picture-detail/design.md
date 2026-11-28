# D85 The picture of the server: a view of a detail, and a shade that shows a hollow

**State: designed 2026-11-28 on Fable 5.2 against `master` at `1ed7b8d` (schema version 10), on the branch `d77/picture`, after a spike of the same day ([spike.md](spike.md)). Not reviewed yet; nothing is implemented. Four questions wait for the owner ("Open", 59 to 62).** The types are in [contract.ts](contract.ts) and the design as calls in [calls.ts](calls.ts); both are type-checked by `npx tsc -p docs/decisions/D85-picture-detail/tsconfig.json`.

## What this design was asked for, and what it is

It was asked for as the design of the row "A picture of the model without the app" of the backlog, under the number D77, on a branch cut from `master` at `9b60193`. While its spike was measured, `master` merged the branch of the Gridfinity findings (`d0d5c30`, 2026-11-28), which had taken D77 to D84 and had **designed, reviewed twice and implemented that row as D82** ([gridfinity/m7-render-without-app.md](../../gridfinity/m7-render-without-app.md), [decisions.md](../../decisions.md), D82): `view_image` is drawn by the server when no app is connected. The owner's one question there, the compressor of the PNG, was answered the same day.

So the row is done, and a second design of it would be a design against code that is there. This branch was moved up to `master` (a fast-forward: it had no commit yet), its spike was run against the rasteriser of D82, and the design is of what is left:

- **Where the two designs agree**, D82 stands and nothing is proposed: one tool and no second one; `withoutApp` on the operation; the model of a picture shared by the app and the server; the cut filled from the loops of the query `section`; rows of the PNG without a filter; stored blocks without a compressor; four samples a pixel; `view: current` refused without an app; no bytes of a picture pinned in a test. The spike reached each of these on its own, and measured three of them (below).
- **Where the first draft of this design differed** (the rasteriser in the engine, the port `Deflater` with `pako`, an outline from the buffers), D82 decided, with its reasons and in one case with the owner, and this design does not reopen it ("Not proposed").
- **What D82 does not have**, and the spike shows is needed: a view of a detail, and a shade under which a round or hollow body reads as one. They are the two parts of this design. A third finding, the speed of the fill, is a question.

It is not a package of D36 and not a finding of the Gridfinity session, so it lives in neither `docs/d36/` nor `docs/gridfinity/`: it is a decision too long for the overview, with a contract and the record of a spike, and has a directory under `docs/decisions/`, beside D35 and D36, with a `tsconfig.json` of its own as the contract of D35 has (`docs/d35-contract/`).

## What D82 has, checked against the spike

The spike wrote a rasteriser of its own before D82 was on the branch (`draw` of `spikes/picture.spike.ts`) and then drew the same models with both (spike, K).

| D82 | What the spike measured |
|---|---|
| The picture | The two rasterisers, written apart, put the same things in the same pixels: 30 to 290 pixels of 480 000 differ in what is background, all on rims. The scales are equal to the last bit |
| The sizes | A count of pixels of D82's picture times `scale²`: the top view of a part 3922.6 mm² against 3921.5 by its outline, the colour of its cut 1115.8 mm² against 1116.1 by the query `section` |
| The cut from the loops of the section, not "from a count of front and back faces per sample" (rejected by D82 because the loops were at hand) | The other way is also wrong: a back face that is the nearest thing kept is not the inside of its body where two bodies touch. On the robot joint cut across its axis it disagrees with the loops on 39 % of the samples of the cut, 18 % in another view, 2 % on two threads that collide (spike, C) |
| Rows of the PNG with the filter 0 | `sub` and `up` are 15 to 35 % larger on the three flat shaded pictures; the least of three per row gains 4 % on a picture with a gradient and loses 16 to 22 % on a flat one (spike, F) |
| Stored blocks without a compressor | Valid for `file`, `sips`, Python's `zlib` and Node's; 1 921 032 characters at 800 by 600 |
| Two by two samples | One sample is jagged at every edge; nine were not told from four and cost three times the drawing (spike, E) |
| The time | 55 to 356 ms a picture at 800 by 600 on four models of the engine, 708 ms for the joint at 1600 by 1200. D82 measured 90 ms at 800 by 600 and 380 ms at 1600 by 1600 on its probe |
| The lines of a cosmetic thread (D76, through `pictureModel`) | In the model D82 draws; seen in a view of a detail drawn by the prototype (below) |

## What the picture of the server lacks

Each was looked at: the pictures were written as PNG files and read back as images (spike, B, I, K, L).

1. **A small thing on a large part cannot be judged.** A view is fitted to the bodies drawn. A plate of 120 mm with holes for M6, two with a cosmetic thread, one with a modelled one, one plain: at 800 by 600 the four holes look alike; at 1600 by 1200, cut through the holes, the modelled thread has teeth of 12 pixels a pitch and no more can be said. The same holes 30 mm across the picture show the helix lines of the cosmetic thread, their count and lead, and the profile, the flanks and the run-out of the modelled one. A bowl and its lid cut through the axis, 1600 by 1200: the two threads mesh, and the clearance cannot be seen; 16 mm across the picture the same threads show flank on flank, or, with the wrong phase, the outline of one body inside the colour of the other. `bodies` does not help: the detail is on the large body. This is the question that sent a session to a browser on 2026-11-28 ("was the thread cut?").
2. **A hollow reads as a solid.** D82 draws every face within 12 % of the brightness of its colour (`SHADE_FLOOR = 0.88`), so that "the edges carry the shape". A bowl has no edge between its inner wall and its outer wall but the two circles of its rim: drawn by D82 it is a blue cylinder with a ring on its top, and that it is hollow cannot be seen. With a floor of 0.5 the inside is dark on one side and light on the other, and the bowl is a bowl. The same holds for every round face: the side of a boss, the bore of a hole, a fillet. The floor was set on the Gridfinity bin, a prismatic part whose every step has an edge.
3. **Where faces lie over each other the fill is slow**: D82 walks the box about every triangle. A cut assembly at 800 by 600 takes 190 to 356 ms where a scan by rows takes 78 to 90 ms; the worst case D82 records (a hundred plates seen face on at 1600 by 1600) takes 8.2 s against 1.75 s.

## Decisions

### Part 1: a view of a detail

**The argument** `detail: { at: [x, y, z], span }` of `view_image` ([contract.ts](contract.ts), part 1): the point `at` of the model, in millimetres, in the middle of the picture, and `span` millimetres of the model across its width, seen from the direction of `view`. Without it nothing changes.

- **Both drawers.** The camera of a request gains the optional member (`ViewCamera.detail`). One function gives the camera of a view, `cameraOf(camera, bodies, width, height)`: the fitted camera of the direction, and with a detail the same three vectors with the point in the middle and `span / width` as the scale. The rasteriser calls it where it calls `fittedCamera` today; the view of the app calls it where it calls `fittedCamera` today (`viewport.ts`, `image`) and sets its eye and its zoom by the answer, as it does now. So the two pictures of one request show the same millimetres.
- **The answer** repeats `detail` in `about`; `scale` is `span / width`, in the member of today.
- **Not with `view: current`**: `invalidArguments: view_image: detail: not with view: current, which has the target and the scale of the camera of the app`. The check is the operation's, before a picture is asked for, so it is one text for both drawers.
- **A point, not a face or a feature.** The AI that built the model knows where its hole is; `get_body` and the query `measure` give the points of what it did not build. "Fit to this face" needs the box of a face in a pose and a rule for a face that goes all the way round; it can be another alternative of `at` later.
- **In a pose** the point is where it is given: a body the pose moves is seen where the pose puts it, as in every picture.
- **The cut and the bodies are those of the whole request.** The section is asked as today; a detail only moves the camera. What lies outside the picture is clipped by the picture.
- **The tolerances of the rasteriser.** D82 lets a line show when it lies no further behind the faces about it than a thousandth of the size of the model (`ALLOWANCE`), and draws a face over another only when nearer by a millionth of it (`SAME_DEPTH`). In a view of 16 mm of a model of 90 mm a thousandth of the model is nine samples of depth, and hidden lines would show. With a detail both become parts of the size of what the picture shows: the smaller of the diagonal of the model and the diagonal of the picture in millimetres. Without a detail they stay parts of the size of the model, so no picture of today changes. The prototype of the spike has another rule (tolerances in samples) and showed no wrong line at 16 and 30 mm; D82's rule at the new size has to be looked at ("To verify", 1).
- **`span` has no upper limit and no lower one but zero.** A span larger than the model is a small model in a large picture. A span of a hundredth of a millimetre is near what a mesh in float32 resolves at 100 mm from the origin (0.000 008 mm a step): the picture is then of the facets, which is the truth of the model.
- **The app** gains nothing on the screen: `detail` is an argument of the AI, and the button of the app saves the user's own view.

### Part 2: the shade

**A floor per colour, by the criterion D82 set** ([contract.ts](contract.ts), part 2). D82's rule is that no colour may take the name of another entry of the palette at any shade a face is drawn in, and its floor is the highest any entry needs: the palette's pink is called red below 0.87. So nine colours are drawn flat for the sake of one.

- `shadeFloor(color, others)` is the lowest factor, not under `LOWEST_SHADE` (0.5), from which the colour keeps a name that is none of `others` at every factor up to 1, in steps of 0.01. For the palette: 0.5 for eight entries, 0.63 for orange, 0.87 for pink (spike, L; D82's own design measured the same two borders).
- **`others`** are the names of the other entries of the palette and of the other bodies drawn. So the rule also holds for `colors: "model"`, where D82 has a known limit ("a colour of the model … just above the border of another name can cross it at its darkest shade"): a light red body beside a red one keeps a high floor.
- **Who computes it.** `pictureModel` knows the colours and the names, so it gives each body of the model its floor (`shadeFloor` beside `color`); the rasteriser reads it where it reads `SHADE_FLOOR` today, and the view of the app, which shades by its own material, does not read it. The formula stays D82's: `floor + (1 − floor) · max(0, n · l)`.
- **`LOWEST_SHADE` is 0.5** because the spike looked at 0.5: the bowl, the joint and the plain part read well there, and a face turned from the light is still its colour. D82 threw away a prototype shaded from 0.35 as too dark; nothing between was tried.
- **A name with "dark" is the body's own colour.** At 0.5 the palette's blue is called "dark blue" by `colorName`, and the legend says "blue". D82's test asks that a shade is not the name of *another entry*, which "dark blue" is not; a reader takes a dark blue face for the blue body. A body whose own colour is named "dark blue" puts that name among `others`, and blue then stops at the factor where it is still "blue".
- **Pink stays flat** (0.87), and orange nearly so (0.63). A picture with a pink cover on a purple housing shows the housing round and the cover as a flat shape with edges, as D82 shows everything today. Changing the pink of the palette would lift it; the palette is the app's too (D82 rejected it), and it is not proposed.
- **The cut** is not under the rule, as in D82: it is filled with the `cutColor` of the legend.
- **The legend is unchanged**: `color` and `colorName` are of the body, not of a face.
- **The tests of D82 that hold the floor** (`raster.test.ts`: every entry of the palette from the floor to 1 in steps of 0.01; a face turned from the light at exactly the floor) are asked of `shadeFloor` per entry.

### Not proposed

Weighed in the spike or in the first draft of this design, and left as D82 has them.

- **The rasteriser in the engine**, so that a test of a feature has it without the package of the server. D82 put it in `packages/mcp/src/picture/` with the model it draws, and rejected a renderer in the engine. A test gets a picture by `serverView({}).image(…)` from `@trymesh/mcp/picture`, which a scenario can import as scenario 11 imports the host. No case needs more.
- **The port `Deflater` with `pako` for the PNG.** The owner chose Node's own compressor on 2026-11-28.
- **An outline from the buffers** (a line where the body changes or the depth jumps: the rim of a round body against what is behind it). The prototype has it. On the bowl and on the plain part a picture with the outline and the named edges differs from one with the edges alone only by the rim of a round side against the background (spike, B), and on a smooth surface that folds over itself the line ends in the middle of it. With the shade of part 2 a round side has its rim in the shading. Not worth a pass over the samples and a threshold.
- **Bytes of pictures pinned in tests.** D82 pins none, because the stream of Node's compressor and the last bit of a camera may differ across versions. The spike agrees for a further reason: the points of an arc and of a helix come through `sin` and `cos`.
- **A free direction of view.** D82 left it as an argument that can be added for both drawers. With `detail` it is the next thing an AI will miss (nothing is seen from below at an angle, or from the back corner), and it stays a row of the backlog ("Rows for the indexes").
- **A second tool, a query, an export format.** D82, section 8 of its design.

### Texts for the AI

- **The argument `detail`**: the summary of [contract.ts](contract.ts).
- **The summary of `view_image`** gains, after "optionally cut by a plane": ", optionally a close view of a detail (`detail`)"; and at its end: "Start with the whole model, then leave bodies out or cut it to see inside, then `detail` for what is small on a large part (a thread, a chamfer, a gap). Take sizes from the queries (`measure`, `section`, `body`), not from pixels."
- **What it returns** gains: "With `detail`, the point and the span the picture shows (`detail`), and `scale` is the span over the width."
- **The sentence `withoutApp`** of the operation says "shaded" for "flat shaded" once part 2 is in: it describes what the server draws.

## Parts of the work

Each a point of its own by the procedure of CLAUDE.md.

| Part | What | Review |
|---|---|---|
| 1 | `detail`: the argument, `cameraOf`, the tolerances of the rasteriser by the size of the picture, the camera of the app's picture, `about.detail`, the refusal with `current`, the texts; the tests; scenario 20 | Full: an argument is light, but the tolerances of the hidden lines are a heuristic of the rasteriser |
| 2 | `shadeFloor`, the floor of a body in the model of a picture, the rasteriser reading it; the tests of the floor moved to it; the text | Light: one function and one constant, with D82's test as its test. The pictures before and after are looked at |
| 3 (question 61) | The fill of a triangle by rows | Full, if it is done |

## What it adds

| To | What |
|---|---|
| The document, the schema, commands, queries, export formats, issue codes, `Engine` | nothing |
| `HOST_OPERATIONS` | none; `view_image` gains the argument `detail` |
| `ViewCamera` (`view-image.ts`) | the optional `detail` |
| `@trymesh/mcp/picture` | `cameraOf`, `shadeFloor`, `LOWEST_SHADE`; `shadeFloor` on a body of `PictureModel`; `SHADE_FLOOR` goes |
| `AppHost`, `ViewCapability` | nothing |
| The app | `View.image` asks `cameraOf`; nothing on the screen |
| MCP | no tool; the description of `view_image` |
| Libraries | none |

Where the code changes: `packages/mcp/src/view-image.ts` (the argument, the request, the refusal, `about`, the texts), `packages/mcp/src/picture/camera.ts` (`cameraOf`), `model.ts` (the camera type, the floor of a body, `shadeFloor`), `raster.ts` (the camera, the tolerances, the floor), `index.ts`; `packages/app/src/viewport.ts` (`image`); the typed tables of `packages/mcp/test/host-operations.test.ts`.

## Rejected alternatives

- **A larger picture in place of a detail.** 1600 a side is the limit because a model that looks at the picture scales a larger one down (D43); a detail at a tenth of the part would need 8000.
- **`bodies` as the way to a detail.** It fits the view to bodies; the detail is a place on a body.
- **A zoom factor and a point of the picture** ("three times, about pixel 400, 300"). It depends on a picture taken before; a point of the model and a span are the same call in any state, in the units of the model.
- **A detail by a face or a feature**: later, as another alternative of `at` ("Part 1").
- **The tolerances of the rasteriser in samples**, as the prototype has them (a line is hidden when further behind than two samples' width; no part of the size of the model). It would move D82's known limits about steep faces and is a second change of a reviewed rule; the size of the picture in place of the size of the model, for a detail alone, changes no picture of today.
- **One lower floor for every colour** (0.5, or 0.75 "with pink recorded as a limit"). D82 rejected it: the legend would name a colour the picture does not show. The floor per colour keeps D82's rule whole.
- **Another pink in the palette.** Rejected by D82: the palette is the app's too.
- **A floor by the bodies drawn alone** (pink may go dark when no red body is in the picture). More contrast; and two pictures of one model, with and without the red body, would then shade the pink one differently.
- **Shading towards white** in place of towards black (a lit face lighter than the colour, an unlit one the colour itself). Red is called pink above a lightness of 0.7, so the palette's red would have a ceiling as its pink has a floor.
- **The shade of the app's material** (linear light, a rough surface). D82's review raised it and D82 kept the plain rule, which a test can state.

## Known limits

- **Pink and orange stay flat** (part 2), and so does any colour of the model that lies just above the name of another drawn body's colour.
- **A detail needs a point.** An AI that does not know where a thing is asks `get_body` or `measure` first.
- **No direction but the seven named views**, with or without a detail.
- **A thread seen along its axis** is two circles a little off centre, at any span; from the side or in a cut it is a thread.
- **A view along an axis of the model** gives every face across it one shade, at any floor: a step shows only by its edge. True of the app's picture too.
- **Two drawers.** The view of the app shades by its own material and does not read the floor; its picture of a pink body may show a face in a shade that is called red, as it may today (D82 set the floor for the server alone).
- **The limits of D82 stand**: hidden lines near a silhouette and behind steep faces, two bodies with faces in one plane, the cost by the depth of the picture, no cap, 87 MB for the largest picture.

## To verify before the implementation

1. **Hidden lines in a view of a detail with D82's rule** at the size of the picture: the threads of the bowl and the lid at 16 mm, the cosmetic and the modelled M6 hole at 30 mm, and a detail of 2 mm on a chamfer. The spike drew these with its own rasteriser, whose rule is another.
2. **The bowl by D82's rasteriser with a floor of 0.5**: the spike drew it with the prototype using D82's formula; the implementation looks at the real one, and at the Gridfinity bin of D82's own pictures in orange on pink, to see what part 2 changes there (orange gains shade, pink does not).
3. **What the app's picture shows of the same bowl.** A design session may not start the app. If the app's own shading hides the hollow as well, that is a finding for the app; if it shows it, the two pictures are closer after part 2 than before.
4. **`detail` in three.js**: an orthographic camera at a point with a zoom is what the user's view does all day; the width of the lines at a large zoom and the clipping planes of the camera (the eye stands 5000 mm back) are what to look at.
5. **The time of a detail**: most of a picture is then one face or one fill. The prototype took 78 to 162 ms for those at 800 by 600, most of it in its own fill of a cut; D82's fill of a cut is another.

## Tests the implementation owes

**Part 1.**

- Where `fittedCamera` is tested (`packages/app/test/camera.test.ts` today): `cameraOf` without a detail is `fittedCamera`; with one, the three vectors of the fitted view, the point as the middle, `span / width` as the scale, for each named view.
- `packages/mcp/test/raster.test.ts`: a box drawn with a detail on one of its corners lands where the arithmetic says (the corner in the middle pixel, an edge of known length the right count of pixels long); the edge behind the body stays hidden at a span of a tenth and of a hundredth of the model; the tests of today pass unchanged (no picture without a detail changes).
- `view-image.test.ts`: the request of `detail` (the camera carries it; the section and the bodies are those of the whole request); `about.detail` and `scale`; `detail` with `current` refused by name before the view is asked, for the app's view and the server's; `detail` with `at` and with `after`; a span of zero and a point of two numbers refused by the check of the arguments.
- The typed tables of `host-operations.test.ts`: the rows of the argument.
- `packages/app/test/app.test.ts`: one recorded step, a picture with `detail` taken over the bridge (the camera the view is asked for).
- **Scenario 20** (`packages/scenarios/test/scenario20.test.ts`; [calls.ts](calls.ts), a), against the real adapters, through `callHostOperation` on a host with `serverView`: the bowl and its screw-on lid of `thread-bowl.test.ts`.
  - Cut through the axis, from the front: the pixels in the colour of each cut times `scale²` against the area the query `section` gives for that body, within one per cent. (This also pins what the spike measured of D82.)
  - The threads 16 mm across: with the lid seated, no pixel of the rim of one body lies inside the fill of the other; with the default phase of the lid's thread, some do.
  - The bowl alone, from the front, with a detail on its threaded wall: along a row of pixels through the thread the silhouette goes in and out by the depth of the thread, once a pitch; on the plain wall below it is straight.

**Part 2.**

- `raster.test.ts`: `shadeFloor` of every entry of the palette against the names of the others (0.5, 0.63 for orange, 0.87 for pink; and for every entry, every factor from its floor to 1 in steps of 0.01 has a name no other entry has: D82's test, per entry); a colour of the model beside a body whose name it would take; a face turned from the light is drawn at exactly the floor of its body; two bodies of two floors in one picture.
- Where `pictureModel` is tested (`packages/app/test/picture.test.ts`): every body of the model has its floor; with `colors: "model"` the floors follow the bodies drawn.
- **A hollow shows**: a tube written by hand, seen from the `iso` view: the mean brightness of the inner wall on the side turned from the light is lower than that of the outer wall beside it by more than a tenth. (The number is set when part 2 is implemented, from the picture.)

## Open

Four questions for the owner. The numbers continue those of [7a](../../d36/7a-thread/design.md) (the last answer there is 58; the designs of the Gridfinity findings put theirs unnumbered at the top of each design).

59. **A view of a detail**: the argument `detail: { at, span }` of `view_image`, in both drawers, as part 1? *Recommendation: yes.* Without it the answer to "was the thread cut?" on a part of ordinary size is still a browser, with or without the app. The alternative is a row of the backlog; a free direction of view stays one either way.
60. **The shade of the server's picture.**
    - (a) *A floor per colour*, by D82's own criterion: 0.5 for eight entries of the palette, 0.63 for orange, 0.87 for pink.
    - (b) *As D82 has it*: 0.88 for every colour, the edges carry the shape.
    - (c) *One lower floor* and pink recorded as a limit, or another pink (both rejected by D82).

    *Recommendation: (a).* It keeps the rule D82 set (the picture never shows a colour under the name of another entry) and gives the shading back to the nine colours that never needed the floor of the tenth. The price: bodies in one picture are shaded unequally, and a pink one stays flat. With (b) a bowl is drawn as a disc.
61. **The fill of a triangle by rows**, in place of the box about it: two to four times faster where faces lie over each other, 8.2 s to 1.8 s on D82's worst case. Now, as a part 3 with a full review of the inner loop of a reviewed rasteriser, or a row of the backlog? *Recommendation: a row of the backlog.* A picture takes 55 to 356 ms at 800 by 600 today, which no session has found slow; the measurement and a prototype of the scan are in the spike for the day one does. Say so if D82's limit "no cap is set" should be met now instead: the scan is a cheaper answer than a cap.
62. **Scenario 20**, a validation scenario of pictures (the bowl and its lid through `view_image` with no app: the areas of a cut by its pixels, the threads seated and colliding in a detail)? *Recommendation: yes, with part 1.* D82's tests draw boxes and one plate; no test asks a picture what an AI asks it.

## Rows for the indexes

Written here and not applied to the shared files, but for the row of the overview of [decisions.md](../../decisions.md), which this branch adds so that the number is taken (a decision has its row from the day its design starts; D77, the number this work was asked under, was taken by `master` while it ran).

**`docs/decisions.md`**, the overview (applied on this branch):

| # | Topic | State | Decision |
|---|---|---|---|
| D85 | [The picture of the server: a view of a detail, and a shade that shows a hollow](decisions/D85-picture-detail/design.md) | designed 2026-11-28 after a spike of the same day ([decisions/D85-picture-detail/spike.md](decisions/D85-picture-detail/spike.md)), which was begun for the row D82 implemented and went on to what D82 lacks; not reviewed yet; the questions 59 to 62 wait for the owner | `view_image` gains `detail: { at, span }`: a point of the model in the middle of the picture and a span of the model across it, in both drawers through one function of the camera (`cameraOf`); the tolerances of the server's rasteriser go by the size of the picture. The shade of the server's picture gets a floor per colour by the criterion of D82 (no colour takes the name of another at any shade it is drawn in): 0.5 for eight entries of the palette, 0.63 for orange, 0.87 for pink, where D82 drew every colour from 0.88 and a bowl read as a disc. The spike confirms D82 otherwise (the same pixels from a rasteriser written apart, areas by a count of pixels, the cut from the loops: the back faces are wrong on 39 % of the cut of an assembly). No library, no schema step. Alternatives: a larger picture, a zoom of a picture, one lower floor, another pink, an outline from the buffers |

CLAUDE.md, which this branch does not edit: its table of the documentation says "decisions D1 to D84"; and the command of the type check, `npx tsc -p docs/decisions/D85-picture-detail/tsconfig.json`, belongs in its table of commands and in the list before a commit for as long as the contract is a draft.

**`docs/architecture.md`**: no new row. [architecture/ai.md](../../architecture/ai.md), "A picture of the model" and "The view of the server", gain the argument `detail`, `cameraOf`, the tolerances by the size of the picture, and the floor per colour in place of `SHADE_FLOOR`.

**`docs/ui.md`**: no row. [ui/model.md](../../ui/model.md), "A picture taken by the AI", gains one sentence on `detail`.

**`docs/requirements.md`**, the list of scenarios:

> 20. **Pictures of a bowl and its lid, with no app** (D85; tested in `packages/scenarios/test/scenario20.test.ts`, from [decisions/D85-picture-detail/calls.ts](decisions/D85-picture-detail/calls.ts)). The bowl and its screw-on lid with modelled threads, seen through the operation `view_image` on a host with no app, drawn by the server: cut through the axis (the area of each cut in the picture against the query `section`); the two threads 16 mm across the picture, seated (no rim of one body inside the fill of the other) and with the default phase (some); the threaded wall of the bowl in a detail (the silhouette goes in and out once a pitch, and is straight below the thread).

and [d36/README.md](../../d36/README.md), the row "Validation scenarios": "20 D85 | 21".

**`docs/backlog.md`**, new rows under "Queries and feedback for the AI":

| Feature | What it is for | What it builds on, why it locks nothing in |
|---|---|---|
| A free direction of a picture | The seven named views show nothing from below at an angle or from the back corner; with a view of a detail (D85) it is the next thing missed | `ViewCamera` is a direction already (D43); an alternative of the argument `view`, in both drawers (D82 left it so) |
| A view of a detail by a face or a feature | "Show me this hole" without knowing where it is | Another alternative of `detail.at` (D85): the box of a face in the pose |
| The fill of a triangle by rows in the server's rasteriser (if question 61 is answered so) | A picture of a cut assembly takes 190 to 356 ms, the worst case of D82 8.2 s | Measured with a prototype in `spikes/picture.spike.ts` (D85, spike K): two to four times faster where faces lie over each other; the inner loop of `rasterPicture`, nothing outside it |

## Reviews

None yet.
