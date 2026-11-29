# D85 The picture of the server: a view of a detail, and a shade that shows a hollow

**State: designed 2026-11-28 on Fable 5.2 against `master` at `1ed7b8d` (schema version 10), on the branch `d85/picture-detail`, after a spike of the same day ([spike.md](spike.md)). The owner chose to go on with it (2026-11-28). Reviewed once, by three reviewers on the commit `06f098d`, and revised on 2026-11-29 with new measurements ("Reviews", round 1): part 2 is put anew, part 1 gained its limits. Nothing is implemented. Four questions wait for the owner ("Open", 59 to 62).** The types are in [contract.ts](contract.ts) and the design as calls in [calls.ts](calls.ts); both are type-checked by `npx tsc -p docs/decisions/D85-picture-detail/tsconfig.json`.

## What this design was asked for, and what it is

It was asked for as the design of the row "A picture of the model without the app" of the backlog, under the number D77, on a branch cut from `master` at `9b60193`. While its spike was measured, `master` merged the branch of the Gridfinity findings (`d0d5c30`, 2026-11-28), which had taken D77 to D84 and had **designed, reviewed twice and implemented that row as D82** ([gridfinity/m7-render-without-app.md](../../gridfinity/m7-render-without-app.md), [decisions.md](../../decisions.md), D82): `view_image` is drawn by the server when no app is connected. The owner's one question there, the compressor of the PNG, was answered the same day.

So the row is done, and a second design of it would be a design against code that is there. This branch was moved up to `master` (a fast-forward: it had no commit yet), its spike was run against the rasteriser of D82, and the design is of what is left:

- **Where the two designs agree**, D82 stands and nothing is proposed: one tool and no second one; `withoutApp` on the operation; the model of a picture shared by the app and the server; the cut filled from the loops of the query `section`; rows of the PNG without a filter; four samples a pixel; `view: current` refused without an app; no bytes of a picture pinned in a test. The spike reached each of these on its own, and measured three of them (below).
- **Where the first draft of this design differed** (the rasteriser in the engine, the port `Deflater` with `pako`, an outline from the buffers), D82 decided, with its reasons and in one case with the owner, and this design does not reopen it ("Not proposed").
- **What D82 does not have**, and the spike shows is needed: a view of a detail, and a shade under which a round or hollow body reads as one. They are the two parts of this design. A third finding, the speed of the fill, is a question.

It is not a package of D36 and not a finding of the Gridfinity session, so it lives in neither `docs/d36/` nor `docs/gridfinity/`: it is a decision too long for the overview, with a contract and the record of a spike, and has a directory under `docs/decisions/`, beside D35 and D36, with a `tsconfig.json` of its own as the contract of D35 has (`docs/d35-contract/`).

## What D82 has, checked against the spike

The spike wrote a rasteriser of its own before D82 was on the branch (`draw` of `spikes/picture.spike.ts`) and then drew the same models with both (spike, K). After the reviews it drew with a copy of D82's own rasteriser, patched at run time for what D85 asks about (spike, "Round 2").

| D82 | What the spike measured |
|---|---|
| The picture | The two rasterisers, written apart, agree on the silhouettes: 30 to 290 pixels of 480 000 differ in what is background, all on rims. That is what was counted; the shades and the lines inside a silhouette were looked at, not counted, and one function of the camera fits both, so the agreement says nothing of that function |
| The sizes | A count of pixels of D82's picture times `scale²`, **with the lines left out of the model**, which no call of `view_image` can ask: the top view of a part 3922.6 mm² against 3921.5 by its outline, the colour of its cut (a rectangle) 1115.8 mm² against 1116.1 by the query `section`. **As the operation draws a cut, with its outline, the colour of the cut is 3 to 9 % short at 800 by 600**: a strip one pixel wide along the outline (0.87 to 1.03 pixels on three models at two sizes, 0.75 to 1.14 on the six cut bodies of the joint; spike, R) |
| The cut from the loops of the section, not "from a count of front and back faces per sample" (rejected by D82 because the loops were at hand) | The other way is also wrong: a back face that is the nearest thing kept is not the inside of its body where two bodies touch. On the robot joint cut across its axis it disagrees with the loops on 39 % of the samples of the cut, 18 % in another view, 2 % on two threads that collide (spike, C) |
| Rows of the PNG with the filter 0 | `sub` and `up` are 15 to 35 % larger on the three flat shaded pictures; the least of three per row gains 4 % on a picture with a gradient and loses 16 to 22 % on a flat one (spike, F) |
| Stored blocks where no compressor is given (D82's fallback: the server compresses with Node's own) | Valid for `file`, `sips`, Python's `zlib` and Node's; 1 921 032 characters at 800 by 600 |
| Two by two samples | One sample is jagged at every edge; nine were not told from four and cost three times the drawing (spike, E) |
| The time | 55 to 377 ms a picture at 800 by 600 on four models of the engine, 708 ms for the joint at 1600 by 1200 and 1.5 s for it cut. D82 measured 90 ms at 800 by 600 and 380 ms at 1600 by 1600 on its probe |
| The lines of a cosmetic thread (D76, through `pictureModel`) | In the model D82 draws; seen in a view of a detail drawn by D82's rasteriser (spike, P) |

## What the picture of the server lacks

Each was looked at: the pictures were written as PNG files and read back as images (spike, B, I, K, L, and N to P of round 2).

1. **A small thing on a large part cannot be judged.** A view is fitted to the bodies drawn. A plate of 120 mm with holes for M6, two with a cosmetic thread, one with a modelled one, one plain: at 800 by 600 the four holes look alike; at 1600 by 1200, cut through the holes, the modelled thread has teeth of 12 pixels a pitch and no more can be said. The same holes 30 mm across the picture show the helix lines of the cosmetic thread, their count and lead, and the profile, the flanks and the run-out of the modelled one. A bowl and its lid cut through the axis, 1600 by 1200: the two threads mesh, and the clearance cannot be seen; 16 mm across the picture the same threads show flank on flank, or, with the wrong phase, the outline of one body inside the colour of the other. `bodies` does not help: the detail is on the large body. This is the question that sent a session to a browser on 2026-11-28 ("was the thread cut?").
2. **A hollow reads as a solid.** D82 draws every face within 12 % of the brightness of its colour (`SHADE_FLOOR = 0.88`), so that "the edges carry the shape". A bowl has no edge between its inner wall and its outer wall but the two circles of its rim: drawn by D82 it is a blue cylinder with a ring on its top. The darkest of its pocket and the lightest of its outer wall are 7 % apart. With a lower floor the inside is dark on one side and light on the other, and the bowl is a bowl: 15 % apart at 0.75, 24 % at 0.64 (spike, N). The same holds for every round face: the side of a boss, the bore of a hole, a fillet. The floor was set on the Gridfinity bin, a prismatic part whose every step has an edge.
3. **Where faces lie over each other the fill is slow**: D82 walks the box about every triangle. A cut assembly at 800 by 600 takes 190 to 377 ms where a scan by rows takes 80 to 100 ms. The worst case D82 records (a hundred plates seen face on at 1600 by 1600) takes 8.2 to 9.0 s against 1.8 to 1.9 s, and cut 13.2 s against 2.1 to 3.3 s (D82 records 16.3 s with a cut). One part of it is cheap to take: the triangles a cut removes whole are walked to the end and every sample of them thrown away (spike, Q).

## Decisions

### Part 1: a view of a detail

**The argument** `detail: { at: [x, y, z], span }` of `view_image` ([contract.ts](contract.ts), part 1): the point `at` of the model, in millimetres, in the middle of the picture, and `span` millimetres of the model across its width, seen from the direction of `view`. The height of the picture shows `span × height / width`. Without it nothing changes.

**The camera.**

- **Both drawers.** The camera of a request gains the optional member (`ViewCamera.detail`), and so does the camera a view is asked to draw with (`PictureCamera` of `picture/model.ts`, the type of `View.image` in the app and of `StubView.image` in its tests: the copy of `ViewCamera` in that module). One function gives the camera of a view, `cameraOf(camera, bodies, width, height)`: the fitted camera of the direction, and with a detail the same three vectors with `span / width` as the scale. The rasteriser calls it where it calls `fittedCamera` today; the view of the app calls it where it calls `fittedCamera` today (`viewport.ts`, `image`) and sets its eye and its zoom by the answer, as it does now. So the two pictures of one request show the same millimetres.
- **The point aims the picture; it is not a place in depth.** A parallel picture does not depend on where along the view its camera stands. So `cameraOf` takes the point across the view only: the middle of the camera is `at` moved along the view to where the fitted camera has its middle (the middle of the bodies along the view). Two points on one line of sight give the same camera and the same bytes. What stands between the camera and the point hides it: a point inside a body shows the face in front of it. To see inside, the model is cut (`section`) or bodies are left out (`bodies`), as in every picture; the summary of the argument says so.
- **Depth, in both drawers, is that of a fitted view of the same bodies.** This is what the middle on the line of sight buys. The view of the app stands 5000 mm back from the middle with planes at 1 and 10 000 mm; a model less than 10 m deep along the view is never clipped, with a detail or without, wherever the point is given. The server clips nothing in depth, and its depths (32 bits, measured from the middle) are as large as in a fitted view, so the rule that takes two faces at one depth for one (`SAME_DEPTH`, below) holds as it does today. With the middle at the point itself, as the first draft had it, a point given far from the model along the view would have emptied the app's picture and coarsened the server's depths (spike, P: 140 800 to 420 000 pixels of 480 000 in the wrong body with the point 90 mm behind two faces in one plane, under the first draft's rule; none now).
- **In a pose** the point is where it is given, in the coordinates of the state asked about (`at`, `after`): a body the pose moves is seen where the pose puts it, as in every picture.
- **A point, not a face or a feature.** The AI that built the model knows where its hole is; `get_body` and the query `measure` give the points of what it did not build. "Fit to this face" needs the box of a face in a pose and a rule for a face that goes all the way round; it can be another alternative of `at` later.

**What the picture holds.**

- **The cut is that of the whole request.** The section is asked as today; a detail only moves the camera.
- **A body the frame does not reach is not drawn and not listed**, as a body the cut removes whole is not (D82). `pictureModel` asks `reachedBy(camera, width, height, corners)`: the eight corners of the box of the body, where the pose puts it, across the view, their rectangle against the rectangle of the picture. It is the test of a box, as the test of a cut is: it can keep a body that shows nothing (hidden behind another, or its box reaches where its shape does not), never drop one that shows. Both drawers take the model from `pictureModel`, so the legend is one. A body keeps its colour: the colour goes by its place in the state.
- **The answer**: `about.detail` repeats the point and the span as given; `scale` is the span over the width, rounded to six digits as every `scale` of the operation is (16 mm over 600 pixels is answered as 0.0266667). `bodies` lists the bodies the frame reaches and `section.cut` those of them the plane goes through. **No body listed means the frame shows nothing of the model**: the picture is the background, the point is off the part. A frame between two bodies lists both and may show only background too; that is a picture of a gap.

**What is refused.**

- **Not with `view: current`**: `invalidArguments: view_image: detail: not with view: current, which has the target and the scale of the camera of the app`. It is the first line of the operation, before the host is asked for a view or a camera: an error of the arguments is the same whoever draws. Without an app `view: current` alone stays `notAvailable` (D82), and with `detail` it is `invalidArguments`, as it is with an app. (D82's check of `noUserCamera` comes before `imageRequest` today, `view-image.ts`; the check of the detail goes before both.)
- **The other way was weighed**: `view: current` with a `detail` taking only the direction of the user's camera, with the point and the span of the detail. It would give a free direction of view, the next thing an AI will miss. But only with an app connected, and only by a person turning the view first: the server has no camera of a user, and the AI cannot turn the app's. `current` would then mean two things ("only the camera" and "only its direction"). A free direction is an alternative of the argument `view` in both drawers, which D82 left open and the backlog keeps; question 59 names the choice.
- **A span under 0.1 mm** is refused by the check of the arguments (`invalidArguments: view_image: detail.span: …`, with the smallest value), as a width under 64 is. There is no largest span: a span larger than the model is a small model in a large picture.

**The smallest span: which limits there are, and which binds.** Measured on the threads of the bowl and the lid, cut, with a point on a flank (spike, P).

| Limit | Where it lies | Binds? |
|---|---|---|
| The time of the lines | D82 walks every segment sample by sample over its whole length on the screen, in or out of the picture: 0.4 M steps and 6 ms at a span of 16 mm, 63 M and 0.37 s at 0.1 mm, 313 M and 1.9 s at 0.02 mm, without end below | Not after this design: **a segment is clipped to the picture before it is walked** (1 200 steps and 1 ms at any span of 0.1 mm or less; the same bytes as D82 at every span tried, down to 0.02 mm) |
| The time of the faces | 350 ms at 800 by 600 at any span of 0.5 mm or less: a few large triangles, each walked over the whole picture. The box of a triangle is clipped to the picture already | No: it does not grow as the span shrinks |
| The depths of the server | 32 bits from the middle of the bodies: the size they have in a fitted view, at any span | No |
| The depth buffer of the app | 24 bits over 10 000 mm, a step of 0.0006 mm along the view. A step in depth is not a size across the picture: what it merges it merges at every zoom, as in the user's own view | No (not run: the app may not be started by a design session) |
| The coordinates of a mesh | 32 bits: steps of 0.0000076 mm at 64 to 128 mm from the origin | At a pixel of that size: a span of 0.006 mm at 800 pixels |
| **The precision of the coordinates** as the engine means it (`coordinatePrecision`: a millionth of the largest coordinate of the bodies, 0.0001 mm at 100 mm): the query `section` drops a point of a loop that lies that near the line of its neighbours, and takes the cut that far under the plane | A pixel of that size: a span of 0.08 mm at 800 pixels and 0.16 mm at 1600, for a model of 100 mm. Under it the outline of a fill may stand pixels off the faces it bounds. (Computed. At the one place measured, the middle of a flank, the loops and the faces agree to the sample down to a span of 0.003 mm.) | **Yes, the first to bind** |
| The chord tolerance of the document (0.01 mm by default) | A pixel of that size: a span of 8 mm at 800 pixels, 16 mm at 1600. Under it a round face shows the flats of its mesh (seen: the rim of a hole of 5 mm at a span of 8 mm is a polygon, and the edges of the flanks of a thread 4 mm across are broken lines) | Not a limit: the picture is true to the mesh. **A sentence for the AI**, in the summary of the argument |

So the smallest span is set by what a model holds: **0.1 mm**, a fixed number in the description of the argument, where the AI reads it. At 1600 pixels it is a pixel of 0.06 µm, the precision of the coordinates of a model of 60 mm. A rule by the model in hand (a pixel not under `coordinatePrecision` of the bodies drawn) would be exact and is not worth its code: no question of a part is asked at a span of a tenth of a millimetre, and what is drawn there is one line across two colours (seen: spike, P).

**The rasteriser.**

- **`SAME_DEPTH` stays a millionth of the size of the model, in every picture.** It stands for the rounding of a depth held in 32 bits, which goes by how deep the model is, not by how much of it the picture shows. (The first draft scaled it with the picture; two reviewers showed it wrong and the spike repeats one of them: bands of two bodies over a face they share.)
- **The allowance of a line, in a detail, is one pixel as a depth.** D82 lets a line show when it lies no further behind the faces about it than a thousandth of the size of the model (`ALLOWANCE`), and a fill likewise. In a fitted view of 800 by 600 that is 1.5 to 2.2 samples of depth (on the ten requests of the spike; twice that at 1600 by 1200), which is what D82 was looked at with; in a detail it is 8 to 420 samples (13 for the threads of the bowl at 16 mm across 800 pixels). In a detail the allowance is `detailAllowance(size, scale)`: the scale of the picture as millimetres of depth (two samples), not more than D82's thousandth of the model and not less than its millionth. A fitted view keeps D82's rule, so no picture of today changes.
  - **The change is small, and that was measured**: of 46 details drawn both ways by D82's rasteriser (23 at 800 by 600 and the same at 1600 by 1200), 34 are the same picture to the pixel (the threads at 16 mm across 800 pixels among them), and 12 differ by 3 to 327 pixels. Where they differ, D82's allowance shows a stub of a line that is hidden: the helix of a cosmetic thread through the top face of the plate beside its hole (seen, spike, P). In a model with thin gaps it would be more: 0.13 mm behind a face is nothing on a bowl of 130 mm and the whole clearance of a thread seen 4 mm across.
  - The first draft's rule (a thousandth of the diagonal of the picture) is the same number at 800 by 600 and twice it at 1600 by 1200 (one detail of 23 differs there, by 5 pixels); a rule in samples does not move with the size of the picture.
- **A neighbour of a line outside the picture is left out of the nine.** D82 tests a line against the farthest of the nine samples about it and counts a neighbour outside the picture as the background, the farthest there is. No fitted view has a body at its border; a detail always has, and every hidden line that crosses the border shows as a tick of one or two pixels (seen at the lower border of a detail of the tapped plate; 0 to 75 pixels of a picture). With the rule the ticks are gone.
- **A segment is clipped to the picture before it is walked** (above), and **a triangle whose three corners are cut away is not walked** (question 61). These two and the rule of the border change no pixel of a fitted view (the spike holds two pictures to the same bytes) and are in every picture.
- **What a detail costs**: 45 to 343 ms at 800 by 600 on the 23 details (the faces 20 to 309 ms, the lines 0 to 28, the fills 0 to 37), and 177 to 1 290 ms at 1600 by 1200. A detail is not cheaper than the whole view (55 to 377 ms at 800 by 600): fewer triangles are in it, and each is walked over more of the picture. The slowest are of the plate with holes, whose flat faces are long thin triangles.

**The app** gains nothing on the screen: `detail` is an argument of the AI, and the button of the app saves the user's own view.

### Part 2: the shade, and the colour of a cut

As the first draft had it, part 2 did not stand: its lowest shade (0.5) put the colour of a cut (0.7 of the colour of its body) inside the range of the shades of faces; its floor read the names of the other bodies drawn, so a body changed its shade between two pictures; and by its rule the light greys a part usually has were drawn flatter than D82 draws them. It is put anew here, on measurements made with D82's rasteriser (spike, M to O).

**The floor of a colour, by its own name.** `shadeFloor(color)` ([contract.ts](contract.ts), part 2) is the lowest hundredth, not under `LOWEST_SHADE` and not above D82's 0.88, from which the colour keeps **its own name** (`colorName`) at every factor up to 1.

- **It reads the colour alone**: no other body, no palette. A body has one shade in every picture, whatever else is drawn. The rasteriser asks once a body; `PictureModel` gains no member.
- **Never above 0.88.** A colour that loses its name sooner (silver `#c0c0c0` is "light grey" down to 0.997 and "grey" below; the palette's pink is "red" below 0.87) is drawn from 0.88, or from its own floor if that is lower: as D82 draws it, with D82's known limit for it. **No picture is flatter than D82's.** By the first draft's rule 8.6 % of a grid of 140 608 colours were (silver had no shade at all).
- **Exact.** "Every factor" is every colour the factors give: a byte c of a colour changes at the factors (k + 0.5) / c, and between two of them the colour is one. The first draft scanned by steps of 0.01 and passed `#00b6d9`, which is "teal" at 0.71 and at 0.72 and "blue" at 0.7168 (and at 0.7444 and 0.7719); its floor is 0.78.
- **Weighed against the first draft's criterion** (no name of another entry of the palette or of another body drawn, D82's own test asked of one colour). That one allows "dark blue" for the blue body, and needs the argument that a reader takes dark blue for blue; it has the list of the others, the dependence on what is drawn, and a member of `PictureModel` that 13 hand-built models of `raster.test.ts` would have to gain. The own name has none of these and is the stricter of the two. At a lowest shade of 0.64 or more the two give the same floors for the whole palette: every entry at the lowest shade but pink, at 0.87 (by its own name blue and orange hold from 0.63, green from 0.64, the other six from lower). So D82's test of the palette (no entry takes the name of another at any shade it is drawn in) holds as it is. The proposal of the internal reviewer is taken.

**The lowest shade and the cut are one choice.** D82 fills a cut with 0.7 of the colour of its body and draws no face under 0.88: the cut is darker than every face by 0.18 of the colour (30 of 255 for the palette's blue). Under 0.7 a face can have the colour of its cut exactly. Measured with D82's rasteriser on the bowl and the lid cut through the axis, from `iso` and from the front (spike, O; "near" is within 8 of 255 in every byte):

| The lowest shade, the cut | The hollow bowl: pocket against wall | Pixels of faces in the colour of a cut: exactly, near | The cut from the darkest face of its body | The cut from the colour of a line | Looked at |
|---|---|---|---|---|---|
| 0.88, 0.7 (D82) | 7 % | 0, 0 | 30 of 255 | 57 | A disc with a ring; the cut plain |
| 0.80, 0.7 | 12 % | 0, 0 | 17 | 57 | The hollow can be found by one who looks for it |
| 0.75, 0.7 | 15 % | 0, 580 to 13 305 | 8 | 57 | The hollow reads. The wall of the cut and the inner wall beside it are one colour on the dark side, told by the line alone |
| 0.72, 0.7 | 18 % | 0, 4 320 to 23 220 | 3 | 57 | The bowl alone: the hollow plain |
| 0.64, 0.7 | 24 % | 1 179 to 2 329, 15 041 to 19 559 | 0 | 57 | |
| 0.50, 0.7 (the first draft) | 35 % | 358 to 1 326, 14 224 to 20 879 | 0 | 57 | The inside darker than the cut on one side and lighter on the other |
| **0.75, 0.6** | 15 % | 0, 0 | 25 | 40 | The hollow reads; the cut plain in the bowl and in the joint of eight bodies; the teeth of the threads show on it |
| 0.64, 0.5 | 24 % | 0, 0 | 23 | 24 | The hollow plain; the cut very dark, and the lines on it hard to see |
| 0.64, the cut half way to white | 24 % | 0, 0 to 26 | 89 | 151 | The hollow plain; the cut a pale band no face can be taken for, the lines on it the clearest of all |

- **Either the lowest shade stays above the cut**: 0.80 with the cut as it is. Its price is the least (the constant, and the tests of the shade), and its gain is small: the hollow is there for one who looks for it.
- **Or the cut moves.** One constant of `pictureModel` (`SHADE`, 0.7), which the app's picture and the server's share: the cut of both changes at once, with four literals of two tests and one line of a snapshot of the app.
  - *Darker* (0.6, with a lowest shade of 0.75) keeps what the answer says of it ("a darker shade of its colour") and nearly the distance D82 has between a cut and a face (25 of 255 against 30). A line is 40 of 255 from the cut, against 57. Three cuts of the palette change the word `colorName` would give them: blue and green become "dark", and orange "brown"; the answer gives a cut as `#rrggbb`, not as a word, and pink's cut is "red" in D82 already.
  - *Lighter* (half way to white) can go with any lowest shade and is furthest from every face and every line. It turns round what a cut looks like in every picture drawn so far; the cut of a grey body is 33 of 255 from the background and of a pink one 38; the cut of the red body is, by name, pink.
  - *A hatch* is the drawing-office answer and is not laid out: it is a pattern to rasterise in the server and a texture or a shader in three.js, for the same gain.
- **Recommended: 0.75 with the cut at 0.6** (`LOWEST_SHADE`, `CUT_SHADE` of the contract; question 60). Lower than 0.75, the hollow gains and the cut has to sink towards the colour of the lines to stay under the faces (24 of 255 from a line at 0.5); higher, the hollow fades.

**What part 2 changes.** Every picture the server draws (the faces of every body but a pink one go as dark as 0.75), and the cut of every picture of both drawers. The legend is unchanged: `color` and `colorName` are of the body, not of a face. The view of the app shades by its own material and does not read the floor.

**What is pinned to the one floor and to the cut today**, all of which part 2 edits:

- `packages/mcp/test/raster.test.ts`: the import of `SHADE_FLOOR` (7); `shadeOf` (56), which every assertion of a face's colour goes through (86, 98, 111, 112, 120, 138, 139, 210, 247) and which becomes a function of the colour too; the test of the palette (61 to 67: `SHADE_FLOOR` is 0.88, and every entry from it to 1 in steps of 0.01); a face turned from the light at exactly the floor (72 to 85); the lower bound of a face seen through a cut (258).
- `packages/mcp/test/server-view.test.ts`: the import (8), `topFace` (66) and the assertions that go through it; the literal of the cut `#375575` (94).
- `packages/app/test/picture.test.ts`: the literals of cuts `#b30000` (54), `#375575` and `#a9631e` (147, 148). `packages/app/test/snapshots/model.txt`: one line with the two fills of a picture (3232), so the commit says what changed in a snapshot and why.
- `spikes/picture.spike.ts`, one of the checks before a commit: the import (26) and two uses in test 9, and the copy of `raster.ts` it patches for tests 10 to 15, which is made by replacements of its text (the line of the shade among them) and is skipped with a notice when one no longer hits. The implementation of either part edits `raster.ts`, and replaces those tests' copy by the real functions or retires them with a note in [spike.md](spike.md).
- The texts: `withoutApp` ("flat shaded"), [architecture/ai.md](../../architecture/ai.md) ("The shade", "Known limits").

### Not proposed

Weighed in the spike or in the first draft of this design, and left as D82 has them.

- **The rasteriser in the engine**, so that a test of a feature has it without the package of the server. D82 put it in `packages/mcp/src/picture/` with the model it draws, and rejected a renderer in the engine. A test gets a picture by `serverView({}).image(…)` from `@trymesh/mcp/picture`, which a scenario can import as scenario 11 imports the host. No case needs more.
- **The port `Deflater` with `pako` for the PNG.** The owner chose Node's own compressor on 2026-11-28.
- **An outline from the buffers** (a line where the body changes or the depth jumps: the rim of a round body against what is behind it). The prototype has it. On the bowl and on the plain part a picture with the outline and the named edges differs from one with the edges alone only by the rim of a round side against the background (spike, B), and on a smooth surface that folds over itself the line ends in the middle of it. Not worth a pass over the samples and a threshold.
- **Bytes of pictures pinned in tests.** D82 pins none, because the stream of Node's compressor and the last bit of a camera may differ across versions. The spike agrees for a further reason: the points of an arc and of a helix come through `sin` and `cos`.
- **A free direction of view.** D82 left it as an argument that can be added for both drawers. With `detail` it is the next thing an AI will miss (nothing is seen from below at an angle, or from the back corner), and it stays a row of the backlog ("Rows for the indexes").
- **A second tool, a query, an export format.** D82, section 8 of its design.

### Texts for the AI

- **The argument `detail`**: the summary of [contract.ts](contract.ts). It says what the reviews asked to be said: the height the picture shows; the coordinates of the point (the state asked about, in its pose); that the point only aims the picture and what stands before it hides it; that a body out of the frame is not listed and what a picture of background means; that round faces show their flats once a pixel is under the chord tolerance; not with `current`. The smallest span is in the description of the number.
- **The summary of `view_image`**: "a named view fitted to the bodies drawn" becomes "a named view, fitted to the bodies drawn or, with `detail`, close on a point of the model"; and at its end: "Start with the whole model, then leave bodies out or cut it to see inside, then `detail` for what is small on a large part. Take sizes from the queries (`measure`, `section`, `body`), not from pixels."
- **The summary of `bodies`**: "a named view is fitted to them" gains "(without `detail`)". **Of `view`**, at `current`: "not with `detail`".
- **What it returns**: "`bodies`: the bodies of which something is drawn" becomes "the bodies drawn (with `detail`, those the frame of the picture reaches; none listed: the frame shows nothing of the model)"; and gains "With `detail`, the point and the span as given (`detail`); `scale` is then the span over the width, and `section.cut` lists the cut bodies the frame reaches." The cut stays "a darker shade of its colour".
- **The sentence `withoutApp`** says "shaded" for "flat shaded" once part 2 is in: it describes what the server draws.

## Parts of the work

Each a point of its own by the procedure of CLAUDE.md.

| Part | What | Review |
|---|---|---|
| 1 | `detail`: the argument and its smallest span, `cameraOf`, `reachedBy` and the bodies of a detail in `pictureModel`, the camera of the app's picture, `about.detail`, the refusal with `current`; in the rasteriser the allowance of a detail, the lines clipped, the neighbours outside the picture, the triangles cut away whole; the texts; the tests; scenario 20 | Full: new rules of hidden lines, a heuristic of the rasteriser |
| 2 | `shadeFloor`, `LOWEST_SHADE`, the rasteriser reading the floor of a body, the cut at 0.6; the tests and the snapshot named above; the texts; the hollow of scenario 20 | **Full.** It changes every picture the server draws and the cut of every picture of both drawers, and adds a rule by the names of colours: "anything else" and a heuristic by the table of CLAUDE.md. (The first draft said "light"; two reviewers corrected it.) The pictures before and after are looked at, in the app as well |
| 3 (question 61, if asked for) | The fill of a triangle by rows | Full |

Part 1 changes no picture without `detail`; that promise is part 1's alone.

## What it adds

| To | What |
|---|---|
| The document, the schema, commands, queries, export formats, issue codes, `Engine` | nothing |
| `HOST_OPERATIONS` | none; `view_image` gains the argument `detail` |
| `ViewCamera` (`view-image.ts`), `PictureCamera` (`picture/model.ts`) | the optional `detail` |
| `@trymesh/mcp/picture` | `cameraOf`, `reachedBy`, `shadeFloor`, `LOWEST_SHADE`; `SHADE_FLOOR` stays, as the highest floor |
| `PictureModel`, `AppHost`, `ViewCapability` | nothing |
| The app | `View.image` asks `cameraOf`; nothing on the screen |
| MCP | no tool; the description of `view_image` |
| Libraries | none |

Where the code changes.

- **Part 1.** `packages/mcp/src/view-image.ts` (the argument, the request with the detail in its camera, the refusal as the first line of `run`, `about.detail`, `section.cut` by the bodies drawn, the texts). `packages/mcp/src/picture/camera.ts` (`cameraOf`, `reachedBy`), `model.ts` (`PictureCamera`; `pictureModel` leaving out the bodies a detail does not reach), `raster.ts` (the camera, the allowance of a detail, the clipping of a segment, the neighbours of a line, the triangle cut away), `index.ts` (the exports); `server-view.ts` passes the camera on as it does. `packages/app/src/camera.ts` (the re-export of `cameraOf`), `viewport.ts` (`image`). `packages/app/test/app-kit.ts`: `StubView.image` writes the detail of a camera into its record when there is one, so no record of today changes. The typed tables of `packages/mcp/test/host-operations.test.ts`. The docs: [architecture/ai.md](../../architecture/ai.md), [ui/model.md](../../ui/model.md).
- **Part 2.** `packages/mcp/src/picture/model.ts` (`shadeFloor`, `LOWEST_SHADE` beside `colorName`; `SHADE` 0.6), `raster.ts` (the floor of a body in place of `SHADE_FLOOR`, which stays exported as the highest floor), `index.ts`; `view-image.ts` (`withoutApp`); the tests, the snapshot and the spike named under part 2.

## Rejected alternatives

- **A larger picture in place of a detail.** 1600 a side is the limit because a model that looks at the picture scales a larger one down (D43); a detail at a tenth of the part would need 8000.
- **`bodies` as the way to a detail.** It fits the view to bodies; the detail is a place on a body.
- **A zoom factor and a point of the picture** ("three times, about pixel 400, 300"). It depends on a picture taken before; a point of the model and a span are the same call in any state, in the units of the model.
- **A detail by a face or a feature**: later, as another alternative of `at` ("Part 1").
- **The middle of the camera at the point itself** (the first draft). The point would then also say how far the camera stands, which a parallel picture does not show and both drawers would pay for ("The camera").
- **`detail.at` as a cut**: what lies before the point is not drawn. It would make one argument do the work of `section`, with a plane nobody named, across the view.
- **`view: current` giving its direction to a detail**: weighed under "What is refused"; question 59.
- **No smallest span, or one by the model in hand**: "The smallest span".
- **The whole request in the legend of a detail** (the first draft, unsaid). The legend would name bodies and cuts the picture does not show, and a picture of background would list the whole model.
- **The two tolerances of the rasteriser by the size of the picture** (the first draft): `SAME_DEPTH` is not a size on the screen ("The rasteriser").
- **One rule in samples for every picture**, fitted views too. It would move D82's known limits about steep faces in the pictures of today; the rule of a detail changes none of them.
- **A floor by the names of the other bodies** (the first draft): "Part 2".
- **One lower floor for every colour, pink too.** D82 rejected it: the legend would name a colour the picture does not show. The floor by the own name keeps D82's rule whole.
- **Another pink in the palette.** Rejected by D82: the palette is the app's too.
- **Shading towards white** in place of towards black (a lit face lighter than the colour, an unlit one the colour itself). Red is called pink above a lightness of 0.7, so the palette's red would have a ceiling as its pink has a floor.
- **The shade of the app's material** (linear light, a rough surface). D82's review raised it and D82 kept the plain rule, which a test can state.

## Known limits

- **Pink stays flat** (from 0.87), and so does a colour of the model that loses its name within 12 % of its own brightness: 13.5 % of a grid of colours, the light greys among them. They are drawn as D82 draws them.
- **A colour of the model drawn from 0.88 can still cross into another name at its darkest shade**: D82's limit, for the colours the clamp holds at 0.88.
- **A detail needs a point.** An AI that does not know where a thing is asks `get_body` or `measure` first.
- **What stands before the point hides it.**
- **A body listed in a detail may show nothing**: the test is of its box.
- **Under a span of about 10 mm a round face shows its flats**; under the precision of the coordinates (a span of 0.1 to 1 mm for a model of 100 mm to 1 m) the outline of a cut may stand pixels off its faces.
- **No direction but the seven named views**, with or without a detail.
- **A thread seen along its axis** is two circles a little off centre, at any span; from the side or in a cut it is a thread.
- **A view along an axis of the model** gives every face across it one shade, at any floor: a step shows only by its edge. True of the app's picture too.
- **Two drawers.** The view of the app shades by its own material and does not read the floor; its picture of a pink body may show a face in a shade that is called red, as it may today (D82 set the floor for the server alone).
- **The limits of D82 stand**: hidden lines near a silhouette and behind steep faces in a fitted view, two bodies with faces in one plane, the cost by the depth of the picture, no cap, 87 MB for the largest picture; a model deeper than 10 m along the view is clipped by the app's camera (D43).

## To verify at the implementation

What a design session could not do. The first draft's points 1, 2 and 5 are done (spike, N to P).

1. **`detail` in three.js**: an orthographic camera at a point with a zoom is what the user's view does all day; what to look at is the width of the lines at a large zoom, the picture of the same request beside the server's (the same frame), and a point given far along the view (the same picture).
2. **What the app's picture shows of the bowl, and of a cut at 0.6.** If the app's own shading hides the hollow as well, that is a finding for the app; and the darker cut has to read beside the faces of the app's material as it does beside the server's.
3. **The Gridfinity bin of D82's own pictures** in orange on pink at a lowest shade of 0.75: orange gains shade, pink does not.
4. **A model made to break the hidden lines of a detail**: a thin plate seen nearly edge on, a hole behind a wall a pixel thick. The details of the spike are of four models.
5. **A place where the query `section` dropped a point**, at a span of 0.1 to 1 mm: how far the outline of the fill stands from the faces there. The one place measured had no such point.

## Tests the implementation owes

**Part 1.**

- Where `fittedCamera` is tested (`packages/app/test/camera.test.ts` today): `cameraOf` without a detail is `fittedCamera`; with one, the three vectors of the fitted view and `span / width` as the scale, for each named view, at 64 by 1600 and 1600 by 64 too; the middle lies on the line of sight of the point and at the depth of the fitted middle, and a point moved along the view gives the same camera. `reachedBy`: a box in the frame, one beside it, one that only its rectangle across a turned view reaches (kept), a posed one; without a detail every box.
- `packages/mcp/test/raster.test.ts`:
  - a box drawn with a detail on one of its corners lands where the arithmetic says (the corner in the middle pixel, an edge of known length the right count of pixels long);
  - the edge behind the body stays hidden at a span of a tenth and of a hundredth of the model, and a line a tenth of a millimetre behind a face is hidden in a detail and shown in the fitted view of the same model;
  - two bodies with faces in one plane, seen askew, in a detail on that plane with the point given on it and 90 mm behind it: one colour over the face, and the same bytes (the case of the internal reviewer and of codex);
  - a hidden line that crosses the border of a detail leaves no pixel on it;
  - a segment that only passes outside the picture draws nothing, and a model whose lines are far longer than the picture is wide draws the same bytes as with those lines cut to the picture by hand; a detail at the smallest span on a model of long edges returns within a bound of time set from the measurement (1 ms of lines);
  - a triangle whose corners are cut away changes no byte (the same picture with it and without it in the mesh);
  - a section in a detail, straight on and from `iso`, of a posed body too, with the offset and with the flip: the fill meets the faces it bounds (no background and no face of the body between them along a row);
  - the tests of today pass unchanged (no picture without a detail changes).
- `view-image.test.ts`: the request of `detail` (the camera carries it; the section is that of the whole request); `about.detail`, `scale` to six digits at a width where the division is not exact; `bodies` and `section.cut` of a detail that reaches one body of two, and of one that reaches none; `detail` with `current` refused as `invalidArguments` for the app's view and for the server's, where `current` alone is `notAvailable`; `detail` with `at` and with `after`; a span under the smallest, a span of zero and a point of two numbers refused by the check of the arguments.
- The typed tables of `host-operations.test.ts`: the rows of the argument.
- `packages/app/test/app.test.ts`: one recorded step, a picture with `detail` taken over the bridge (the camera the view is asked for, with its detail; the bodies it is given).
- In a browser, by hand or by the Playwright server when the implementation runs the app: point 1 of "To verify".
- **Scenario 20** (`packages/scenarios/test/scenario20.test.ts`; [calls.ts](calls.ts), a, written out to the last assertion), against the real adapters, through `callHostOperation` on a host with `serverView`: the bowl and its screw-on lid of `thread-bowl.test.ts`. Every number below was measured on a picture drawn by D82's rasteriser (spike, R).
  1. *The cut from the front.* For each body, the pixels in the colour of its cut times `scale²` are short of the area the query `section` gives by a strip along the outline of the cut between half a pixel and a pixel and a half wide (the length of the outline from the loops of the same query). Measured: 0.87 to 1.02 pixels. The first draft asked for one per cent of the area, which the picture misses by 4 to 9 %: the outline of a cut is a line a pixel and a half wide, half of it over the fill, and its pixels are blends. And no pixel of the same view without its section has the colour of a cut (part 2).
  2. *The threads 16 mm across.* Along every row of the picture, the fewest pixels between a pixel of the cut of the bowl and one of the cut of the lid: seated, not under the clearance of the thread less five pixels (0.3 mm is 15 pixels; measured 17); with the default phase of the lid's thread (`after`, not written), four or fewer in at least 50 rows (measured: 2, in 179 rows). The oracle beside the picture is the query `interference` in the same two states: no pair, and one. (The first draft asked for "no pixel of the rim of one body inside the fill of the other", which has no oracle: every rim is one colour.)
  3. *The threaded wall of the bowl alone, 24 mm across.* The first pixel of a row that is not background goes in and out by the depth of the thread within three pixels (0.94 mm; measured 0.96) three times over the 9.5 mm of thread in the picture, and is one column on the plain wall below. The same call with its point 300 mm behind the bowl gives the same bytes.
  4. *What a detail answers.* `drawnBy`, `detail`, `scale`, the two bodies and the two cuts; a point off the model: only background and no body listed; `detail` with `current` and a span under the smallest refused as `invalidArguments`, `current` alone as `notAvailable`.
  5. *The bowl is hollow* (part 2): in the `iso` view of the bowl alone, the darkest of five pixels across its pocket is more than 12 % darker than the lightest of five across its outer wall (measured: 15 % at 0.75; 7 % by D82).

**Part 2.**

- `raster.test.ts`: `shadeFloor` of every entry of the palette (pink 0.87, the others `LOWEST_SHADE`); for every entry, every colour its factors give from its floor to 1 (by the bytes, not by steps) has its own name, so D82's test of the palette holds; a colour of the model that loses its name sooner is drawn from 0.88 and no higher (silver, a light blue); `#00b6d9` stops at 0.78; a dark colour and black; the floor is never under `LOWEST_SHADE` nor above 0.88, over a grid of colours; a face turned from the light is drawn at exactly the floor of its body; two bodies of two floors in one picture.
- **No face of a body is drawn in the colour of its cut**: for every entry of the palette, no colour its faces can take (from its floor to 1, by the bytes) is its `cutColor`; and a cut beside a wall turned from the light, seen askew: the two colours differ by more than 20 of 255.
- Where `pictureModel` is tested (`packages/app/test/picture.test.ts`): the cut of a body is 0.6 of its colour; the model of a picture has no new member.
- **A hollow shows**: a tube written by hand, from `iso`: the inner wall on its dark side against the outer wall on its lit side, more than a tenth apart.

## Open

Four questions for the owner. The numbers continue those of [7a](../../d36/7a-thread/design.md) (the last answer there is 58; the designs of the Gridfinity findings put theirs unnumbered at the top of each design). Each has what it costs.

59. **A view of a detail**: the argument `detail: { at, span }` of `view_image`, in both drawers, as part 1? *Recommendation: yes.* Without it the answer to "was the thread cut?" on a part of ordinary size is still a browser, with or without the app. The price: one argument, one function of the camera for both drawers, three rules in the rasteriser (the allowance of a detail, the border, the clipped lines) with a full review; no picture of today changes. The alternative is a row of the backlog. Three things in it are yours to turn round:
    - *The smallest span*: 0.1 mm, fixed (recommended); or by the model in hand (a pixel not under the precision of its coordinates: exact, more code, a refusal the AI cannot foresee); or none (with the lines clipped it costs no time, and gives pictures of nothing).
    - *`view: current` with `detail`*: refused (recommended); or the direction of the user's camera with the point and the span of the detail, which is a free direction of view only while an app is connected and a person turns it. A free direction for both drawers stays a row of the backlog either way; say so if it should be part of this work.
    - *The legend of a detail*: the bodies the frame reaches (recommended); or the whole request, as the first draft had it.
60. **The shade of the server's picture, and the colour of a cut.** The floor of a colour is by its own name and never above D82's 0.88 in every option but (d). The measurements are the table of part 2.
    - (a) *The lowest shade 0.75, the cut at 0.6.* The bowl reads as hollow (15 % against 7); a cut is as far from the faces as today. The price: the cut of every picture changes, the app's too (one shared constant; four literals in two tests, one line of a snapshot of the app); three cuts of the palette would be named "dark" or "brown" by one who names them.
    - (b) *The lowest shade 0.80, the cut as it is* (0.7). The least change: nothing of the app's. The hollow is weak (12 %), and a cut is 17 of 255 from the darkest face where it is 30 today.
    - (c) *The lowest shade 0.64, the cut lighter than its body* (half way to white). The hollow plain (24 %), the cut unmistakable. The price: a cut looks the other way round from every picture drawn so far, in both drawers and in the text of the answer; the cut of a grey or a pink body is close to the background.
    - (d) *As D82 has it*: 0.88 and 0.7. A bowl is drawn as a disc with a ring.

    *Recommendation: (a).* It is the lowest shade at which a cut can stay a darker shade with its lines readable on it. Not offered, because measured and found wrong: a lowest shade of 0.75 or less with the cut left at 0.7 (hundreds to thousands of face pixels within 8 of 255 of the cut; the wall of a cut merges with the wall beside it), and a cut at 0.5 (the lines sink into it).
61. **The speed of a cut**, restated after a reviewer's hypothesis was measured. D82 walks the box of every triangle, also of the triangles a cut removes whole. Leaving those out is one line, changes no byte (held on nine pictures and six stacks) and takes 3 to 23 % off a cut view of a real model (377 to 321 ms on the joint, 1.5 to 1.2 s at 1600 by 1200) and a third off a stack with half its plates cut away (13.2 to 9.0 s for a hundred), nothing where every triangle is crossed. It is not what makes a cut slow: the same views take 70 to 100 ms by a scan of rows (the joint at 1600 by 1200 0.38 s, the hundred plates 2.1 to 3.3 s), because a cut also draws the faces turned from the camera, and where faces lie over each other the box walk costs two to five times a scan.
    - (a) *The one line with part 1, the scan a row of the backlog* (recommended). A picture takes 55 to 377 ms at 800 by 600 today, which no session has found slow; a detail at 1600 by 1200 takes up to 1.3 s.
    - (b) *The fill by rows now*, as a part 3 with a full review of the inner loop of a reviewed rasteriser. It is faster, not a bound: "no cap is set" stays a limit of D82 either way.
    - (c) *Neither.*
62. **Scenario 20**, a validation scenario of pictures (the bowl and its lid through `view_image` with no app), with the assertions as restated above: the cut within a pixel of its outline, the two cuts apart or touching in a detail with the query `interference` beside them, the silhouette of the thread, what a detail answers, the hollow? *Recommendation: yes, with part 1; its fifth assertion with part 2.* D82's tests draw boxes and one plate; no test asks a picture what an AI asks it.

## Rows for the indexes

Written here and not applied to the shared files, but for the row of the overview of [decisions.md](../../decisions.md), which this branch adds so that the number is taken (a decision has its row from the day its design starts; D77, the number this work was asked under, was taken by `master` while it ran).

**`docs/decisions.md`**, the overview (applied on this branch):

| # | Topic | State | Decision |
|---|---|---|---|
| D85 | [The picture of the server: a view of a detail, and a shade that shows a hollow](decisions/D85-picture-detail/design.md) | designed 2026-11-28 after a spike of the same day ([decisions/D85-picture-detail/spike.md](decisions/D85-picture-detail/spike.md)), which was begun for the row D82 implemented and went on to what D82 lacks; the owner chose to go on with it; reviewed once by three reviewers and revised 2026-11-29 with new measurements; the questions 59 to 62 wait for the owner | `view_image` gains `detail: { at, span }`: a point of the model in the middle of the picture and a span of the model across it (not under 0.1 mm), in both drawers through one function of the camera (`cameraOf`); the point aims the picture and says nothing along the view; a body the frame does not reach is not drawn or listed. In a detail the server's rasteriser lets a line lie one pixel of depth behind the faces about it, clips its lines to the picture and leaves the neighbours outside it out of its test of a hidden line. The shade of the server's picture gets a floor per colour: the lowest shade at which the colour keeps its own name, not under 0.75 and not above the 0.88 at which D82 drew every colour and a bowl read as a disc; the cut of a body moves from 0.7 to 0.6 of its colour, in both drawers, to stay darker than every face. The spike confirms D82 otherwise (the same silhouettes from a rasteriser written apart, the cut from the loops: the back faces are wrong on 39 % of the cut of an assembly). No library, no schema step. Alternatives: a larger picture, a zoom of a picture, one lower floor, a floor by the names of the other bodies, a lighter cut, an outline from the buffers |

CLAUDE.md, which this branch does not edit: its table of the documentation says "decisions D1 to D84"; and the command of the type check, `npx tsc -p docs/decisions/D85-picture-detail/tsconfig.json`, belongs in its table of commands and in the list before a commit for as long as the contract is a draft.

**`docs/architecture.md`**: no new row. [architecture/ai.md](../../architecture/ai.md), "A picture of the model" and "The view of the server", gain the argument `detail`, `cameraOf` and `reachedBy`, the rules of a detail in the rasteriser, the floor by the name of a colour in place of the one `SHADE_FLOOR`, and the cut at 0.6.

**`docs/ui.md`**: no row. [ui/model.md](../../ui/model.md), "A picture taken by the AI", gains one sentence on `detail`.

**`docs/requirements.md`**, the list of scenarios:

> 20. **Pictures of a bowl and its lid, with no app** (D85; tested in `packages/scenarios/test/scenario20.test.ts`, from [decisions/D85-picture-detail/calls.ts](decisions/D85-picture-detail/calls.ts)). The bowl and its screw-on lid with modelled threads, seen through the operation `view_image` on a host with no app, drawn by the server: cut through the axis (the area of each cut in the picture against the query `section`, within a pixel along its outline); the two threads 16 mm across the picture, seated (the two cuts keep the clearance apart) and with the default phase (they touch; the query `interference` beside both); the threaded wall of the bowl in a detail (the silhouette goes in and out once a pitch, and is straight below the thread); a detail off the model, and what is refused; the pocket of the bowl darker than its wall.

and [d36/README.md](../../d36/README.md), the row "Validation scenarios", in the form its last entry has: "20 the pictures of the threaded bowl and lid (D85, outside the packages) | 21".

**`docs/backlog.md`**, new rows under "Queries and feedback for the AI":

| Feature | What it is for | What it builds on, why it locks nothing in |
|---|---|---|
| A free direction of a picture | The seven named views show nothing from below at an angle or from the back corner; with a view of a detail (D85) it is the next thing missed | `ViewCamera` is a direction already (D43); an alternative of the argument `view`, in both drawers (D82 left it so) |
| A view of a detail by a face or a feature | "Show me this hole" without knowing where it is | Another alternative of `detail.at` (D85): the box of a face in the pose |
| The fill of a triangle by rows in the server's rasteriser (if question 61 is answered so) | A picture of a cut assembly takes 190 to 377 ms, a detail at 1600 by 1200 up to 1.3 s, the worst case of D82 9 s and 13 s with a cut | Measured with a prototype in `spikes/picture.spike.ts` (D85, spike K and Q): two to five times faster where faces lie over each other; the inner loop of `rasterPicture`, nothing outside it |

## Reviews

### Round 1 (2026-11-28): the internal reviewer on Fable, `codex` and `agy`, on the commit `06f098d`

Three reviews, read-only, of the design, the contract, the calls and the record of the spike: 13, 12 and 8 findings. The internal reviewer measured with a copy of D82's rasteriser patched for a camera, a floor and the sizes of the tolerances; the revision took that way of measuring into the spike (tests 10 to 15) and repeated what it doubted. Verdicts: not ready as written (internal: part 1 sound after four corrections, part 2 to be put anew, the first assertion of scenario 20 fails as specified); correct the major findings before the owner approves (`codex`); two blockers, both in part 2 (`agy`). Every finding and what became of it:

**The internal reviewer.**

| # | Finding | Disposition |
|---|---|---|
| 1 | The colour of a cut (0.7) lies inside the range of the shades once the floor is under it: 1 962 face pixels exactly the cut colour on the bowl cut from `iso`, 28 904 near | Fixed: the lowest shade and the cut are one choice (part 2, question 60); recommended 0.75 with the cut at 0.6. Measured again with the floor by the own name: 1 179 to 2 329 exact at 0.64, 358 to 1 326 at 0.5, none at 0.75 with the cut at 0.6. The test "no face in the colour of its cut" is owed |
| 2 | With `colors: "model"` bodies get flatter than today (silver 1.00, light greys 0.90 to 0.94; 8.2 % of a grid above 0.88), and the floor depends on the bodies drawn | Fixed: the floor is never above 0.88 and reads the colour alone. Measured again exactly: 8.6 % of the grid by the first draft's rule |
| 3 | `span` has no lower limit; lines are walked over their whole length (1 s at 0.02 mm); two other limits near | Fixed: segments are clipped (the same bytes; 1 ms at any span), the smallest span is 0.1 mm, and the limits are laid out with the one that binds. Measured again: 1.9 s at 0.02 mm as D82 walks. Rejected in part: the depth buffer of the app does not limit the span (a step in depth is not a size across the picture; not run) |
| 4 | The first assertion of scenario 20 fails as specified (−8.7 % as drawn) | Fixed: restated by the outline of the cut. Reproduced to the digit (−8.74 %, −6.90 %, −2.85 %); the strip is 0.87 to 1.02 pixels |
| 5 | `SAME_DEPTH` by the picture gives bands (140 800 to 399 200 pixels) | Fixed: it stays by the model. Reproduced to the pixel; and the middle of the camera no longer follows the point along the view |
| 6 | 0.5 is not supported against the values between; a simpler criterion (the own name, clamped) | Fixed: the criterion is taken, and question 60 offers the lowest shades with their prices. Reproduced: 7, 15, 24, 35 % at 0.88, 0.75, 0.64, 0.5 |
| 7 | The change of `ALLOWANCE` is small (15 of 21 details the same) and is a rule in samples under another name | Fixed: stated as a rule in samples, with the measurement: 34 of 46 the same, 12 differ by 3 to 327 pixels, a hidden stub where they do |
| 8 | Hidden lines show as ticks on the border of a detail | Fixed: a neighbour outside the picture is left out. Seen and counted (0 to 75 pixels) |
| 9 | The legend names bodies a detail does not show; an empty frame gets no hint | Fixed: the first of the two ways offered, a body the frame does not reach is not drawn or listed |
| 10 | Part 2 is not a light review; more is pinned than named; a required `shadeFloor` breaks 13 models | Fixed: full; the list by line; no member on `PictureModel` |
| 11 | `detail` with `current`: the order of the checks; `current` giving its direction; the texts | Fixed: the check is the first line of the operation; the alternative is weighed and is in question 59; the texts say what was asked, and "fitted" is corrected in the summaries |
| 12 | "To verify 5" rests on a wrong premise | Fixed: the point is gone; a detail takes 45 to 343 ms by D82's rasteriser at 800 by 600 and 0.18 to 1.3 s at 1600 by 1200, most of it faces |
| 13 | Nits: the branch, "nine samples", "two to four", `scale`, `PictureCamera`, a comment of the spike | Fixed, each |

**`codex`.**

| # | Finding | Disposition |
|---|---|---|
| 1 | Unbounded zoom: clip the lines, refuse a scale that cannot be represented | Fixed (internal 3); with a smallest span of 0.1 mm no scale underflows |
| 2 | `SAME_DEPTH` by the picture: two faces changed colour when `at.z` moved by 0.000002 mm at a span of 0.01 | Fixed (internal 5). The flip was not reproduced with two bodies whose tops share a plane (no pixel changes under any of the three rules for that move, from the top or from `iso`); the cause it names is the one internal 5 shows, and with the middle on the line of sight a move along the view changes no byte |
| 3 | Magnified section fills are not exactly the outline of the mesh; `ALLOWANCE` controls fills too | Fixed in the text: the precision of the coordinates is the limit that binds the smallest span, and a known limit; the tests of a section in a detail are owed. Measured at one place only (no sample apart down to 0.003 mm), and said so |
| 4 | Depth clipping: the app ±5000 mm about the point, the server none; `at` is a target, not a slice | Fixed: the middle of the camera stays where a fitted view has it, so both drawers have the depth of a fitted view; the summary says that what stands before the point hides it |
| 5 | A scan by 0.01 does not prove the criterion: `#00b6d9` at 0.7168 is blue | Fixed: the floor is checked over every colour the factors give. Reproduced, with two more stretches (0.7444, 0.7719); its floor is 0.78 |
| 6 | The lower shade overlaps the colour of a cut | Fixed (internal 1) |
| 7 | Part 2 needs a full review; more tests are touched | Fixed (internal 10) |
| 8 | The legend needs the meaning of a crop; blank details; `section.cut`; the vertical span; the coordinates | Fixed, the other way from the one proposed: the lists are of what the frame reaches, not of the scene; the rest is in the texts |
| 9 | An exact `about.scale` contradicts the rounding | Fixed: six digits, and the calls compare so |
| 10 | The shade still changes when bodies are left out | Fixed (internal 2) |
| 11 | Tests: a real render of the app, extreme aspect ratios, empty frames, posed details, the offset and the flip, the order of the errors; the rim "inside the fill" has no oracle; `PictureCamera`; the module of `shadeFloor` | Fixed: each is in the tests owed or in "To verify"; the second assertion of scenario 20 is by the pixels between the two cuts, with the query `interference` as its oracle; `shadeFloor` is in `model.ts` in both texts |
| 12 | Claims wider than the record: stored blocks are a fallback; K compares the background only; 8.2 s is not cut; faster is not a cap | Fixed: the words, in the design and in the record; the stack was measured cut (13.2 s) |

**`agy`.**

| # | Finding | Disposition |
|---|---|---|
| 1 (blocker) | The palette's pink stops at 0.87, not 0.5, "contradicting" the design; `light red` cannot be reached; light colours of a model flatten; a floor of 1.01 | Rejected in part: the sentence it quotes ("only orange has a floor above 0.5 … the other nine reach 0.5") is not in the design, the contract or the record at `06f098d`, which say 0.5 for eight entries, 0.63 for orange and 0.87 for pink, as the reviewer computed; and no function of the design returns 1.01 (the one it runs, `shadeFloorWritten`, is not in `calls.ts`). Fixed for the rest: the light colours (internal 2), and the example called "light red", which `colorName` calls pink, is gone |
| 2 (blocker) | A floor of 0.5 crosses the colour of a cut and contaminates the count of scenario 20 | Fixed (internal 1, 4) |
| 3 | The two tolerances by the diagonal of the picture; the allowance in samples with a floor by the precision of the coordinates | Fixed as proposed |
| 4 | Broken tests and missing places: `server-view.test.ts`, the helpers of `raster.test.ts`, `picture.test.ts`, `PictureCamera`, `packages/app/src/camera.ts`, `StubView.image`, the module of `shadeFloor` | Fixed: each is in "Where the code changes" or in the list of what is pinned; `PictureModel` gains no member, so the `toEqual` of `picture.test.ts` holds |
| 5 | The order of the checks for `current`; occlusion; the clipping of the app; `cameraOf` need not walk the bodies with a detail | Fixed (internal 11, codex 4). Rejected in part: `cameraOf` does read the bodies with a detail, for the middle along the view, which is what makes the depths of the two drawers those of a fitted view |
| 6 | The slowness of cut views may be a missing early exit, not the box fill | Measured: the early exit is right and is taken (question 61, the same bytes), and it is 3 to 23 % of a cut view, not the whole: the scan by rows stays two to five times faster |
| 7 | `calls.ts` leaves scenario 20 half written | Fixed: written from the model to the last assertion; the lid's wrong phase is a real `updateFeature` in `after` |
| 8 | The form of the row of scenario 20 in `docs/d36/README.md` | Fixed |

**Measured again for the revision** (spike, M to R; the times on an Apple M5, Node 25.9): the floor of every entry of the palette and of fifteen colours of a model, exactly; the hollow bowl at six lowest shades; the pixels of faces in the colour of a cut at ten pairs of a lowest shade and a cut, on four views; 46 details by three rules of the allowance, with their times; the steps and the time of the lines by the span, walked and clipped; two faces in one plane with the point moved along the view; the triangles cut away whole on nine cut views and on stacks of ten and a hundred plates; the assertions of scenario 20 on the real pictures. Looked at: 19 of the pictures of round 2 and 6 of the internal reviewer's.

**Still open after the round**: the app was not run (what its picture shows of a detail, of the bowl, of a cut at 0.6); the loops of a section against the faces were measured at one place; no model was made to break the hidden lines of a detail.
