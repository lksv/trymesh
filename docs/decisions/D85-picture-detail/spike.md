# D85 The picture of the server: the spike

**State: measured on 2026-11-28 and, after each of the three rounds of reviews of the design, on 2026-11-29, on the branch `d85/picture-detail` (`d77/picture` until the number was taken). Sections A to J were measured on `master` at `9b60193`, before it had a rasteriser; K and L on `master` at `1ed7b8d`, which has D82; M to R ("Round 2" of the measuring, which holds what the rounds of reviews asked for) on the same `master`, with a copy of the rasteriser of D82. Where round 2 corrects a claim of the first day, the claim is corrected in place and says so. Tests 10 to 15 of round 2 were retired by part 1 of the implementation (2026-11-30), which edited the lines of `raster.ts` they replaced: they measured `packages/mcp/src/picture/raster.ts` as it stood at `1ed7b8d`, and this record is what is left of them; git has their code. Part 2 of the implementation (2026-11-30) put the floor of a colour into `raster.ts` (`shadeFloor` of `model.ts`, the rule of M at a lowest shade of 0.75 and 16 of 255 from the colours of the lines) and the cut at 0.6; test 9 still draws D82's one floor, which `SHADE_FLOOR` keeps as the highest floor (0.88).** The prototype lives in the spike, [`spikes/picture.spike.ts`](../../../spikes/picture.spike.ts), and is not engine code.

**How the question changed.** The spike was written for the row "A picture of the model without the app" of the backlog: can a rasteriser of the bodies' meshes, written in plain TypeScript with no library, draw the bodies of the engine well enough for an AI to check a shape by, and what does it cost? While it was measured, `master` merged the branch of the Gridfinity findings, which had designed, reviewed and implemented that row as D82 (`packages/mcp/src/picture/`: `rasterPicture`, `pngOf`, `serverView`; [gridfinity/m7-render-without-app.md](../../gridfinity/m7-render-without-app.md)). So the first question is answered twice, by two rasterisers written apart, and the spike went on to a second: **what does the picture of the server, as D82 draws it, still lack?** The design is [design.md](design.md).

**The answers.**

1. **D82 holds.** Two rasterisers written apart agree on the silhouettes (30 to 290 pixels of 480 000 differ in what is background, all on rims; the shades and the lines inside were looked at, not counted, and one function of the camera fits both), and a count of pixels of D82's picture, with the lines left out of the model, gives the areas of the part and of a rectangle cut to three parts in ten thousand (K). As the operation draws a cut, with its outline, the colour of the cut is short by a strip one pixel wide along the outline (R). Its choices are the ones the spike reached on its own: the cut filled from the loops of the query `section` (the back faces of the mesh are wrong on 39 % of the cut of an assembly, C), rows of the PNG without a filter (F), stored blocks where there is no compressor (F; the server of D82 compresses with Node's own), four samples a pixel (E).
2. **A small thing on a large part cannot be judged in a view fitted to the part**, at any size the operation allows; the same thing 16 to 30 mm across the picture is plain (I, and by D82's rasteriser P). Neither drawer has such a view.
3. **The one floor of the shade, 0.88, hides a hollow.** A bowl drawn by D82 reads as a solid disc: the darkest of its pocket and the lightest of its outer wall are 7 % apart and no edge lies between them. At a floor of 0.75 they are 15 % apart and the bowl reads as hollow, at 0.64 24 % (N). *Corrected in round 2*: the first day proposed a floor per colour down to 0.5 by D82's criterion (L). That puts the colour of a cut (0.7) inside the shades of the faces, draws the light colours of a model flatter than D82 does, and rests on a scan that misses names (M, O).
4. **The rasteriser of D82 is two to five times slower than a scan by rows** where faces lie over each other: 136 and 364 ms against 93 and 86 ms on the joint cut at 800 by 600, 8.3 s against 1.8 s on its own worst case and 12.3 s against 2.0 to 3.0 s on that case cut (K, Q). The triangles a cut removes whole are walked for nothing: leaving them out takes 7 to 31 % off a cut view in the last run (3 to 23 % in the one before), with the same bytes (Q).
5. **A detail by D82's rasteriser needs three small rules** (P): the allowance of a hidden line by the pixel, not by the model (34 of 46 details are the same picture either way; where they differ a hidden stub shows); the neighbours of a line outside the picture left out (ticks on the border otherwise); of the walk of a segment only the steps that can land in the picture (1.8 s of lines at a span of 0.02 mm otherwise). `SAME_DEPTH` must stay by the size of the model, and the model of a detail can stay that of the whole request: leaving out the bodies the frame does not reach changes no pixel and saves no time.
6. **What a picture can be asked in a test** (R): the area of a cut within a pixel along its outline; whether two cuts keep apart, in pixels of a row; the silhouette of a thread to a pixel; a hollow, by the shade of points of the model found through the camera of the picture.
7. **A floor by the name of a colour alone costs a dark colour of a model its edges** (M, O): the darkest face of a slate comes from 23 to 11 of 255 from the colour of an edge, and 1 852 of 15 789 pixels of the edges of a slate bowl lie over a face within 12 of their colour, where D82 has none. With a face kept 16 from the colours of the lines there are none again and the slate keeps part of the shade (19 % between its darkest and lightest face, against 24 % and D82's 12); kept 24, it is D82's picture. No entry of the palette is moved by either.

## What was built

**What a picture holds is not new.** The spike takes the arguments of `view_image`, checks them with `checkArgs` against `VIEW_IMAGE_ARGS`, turns them into a request with `imageRequest` of `packages/mcp/src/view-image.ts` (which asks the query `section` for the cut), and the request into a model with `pictureModel`: bodies in their colours, the lines of the edges, of the cosmetic threads and of the rim of a cut, the fills of the cut. The camera is `fittedCamera`. Both were modules of the app when A to J were measured and are `packages/mcp/src/picture/` since D82; they are the same functions. So the prototype, the rasteriser of D82 and the view of the app all draw one model.

**The prototype** (`draw`). A parallel view; per pixel `ss`² samples (`ss` 2 unless a row says otherwise), averaged at the end.

- *Bodies.* The vertices of a body are moved by its transform and projected once. Each triangle is filled by rows: the three corners sorted from the top, the two ends of a row from the sides of the triangle, a sample covered when its centre lies in the row and between the ends. The depth of a sample comes from the plane of the triangle over the screen, and a sample is taken when it is nearer than what the buffer holds. A side shared by two triangles is walked from the same corner by the same expression in both, so they neither overlap nor leave a gap.
- *Shading.* One shade per triangle: the colour of the body times `0.5 + 0.56 · max(0, n · l)`, with `l` the light of the app's pictures in the coordinates of the camera, (0.4, 0.7, 1) normalised.
- *Back faces* are skipped unless the model is cut. Under a cut a back face is drawn unlit, at 0.55 of the colour of its body.
- *The cut.* A sample whose height above the plane of the cut is positive is not drawn (the height comes from a plane over the screen, as the depth does). The fills of the model are drawn by rows, in and out at every crossing of a loop, at the depth of the plane.
- *The outline.* Between two neighbouring samples of different bodies, or whose depths differ by more than eight samples' width plus 0.02 mm, the nearer one and its neighbour away from the edge get the colour of an edge.
- *Lines.* A segment is walked along its longer side on the screen and drawn its width across. It is hidden where the sample under its middle and its four neighbours are all nearer than the line by more than two samples' width plus 0.01 mm. A line writes no depth.
- Only + − × ÷, the square root and rounding are used on the way to a pixel.

**The PNG of the prototype** (`png`): the signature, IHDR (8 bits, truecolour), one IDAT, IEND; the rows with one filter type; the stream of the port `Deflater` between the two bytes of the zlib header and the Adler-32 of the rows, or stored blocks when no compressor is given; the CRC of a chunk is `crc32` of the engine's ZIP.

**The models.**

| Model | Bodies | Triangles |
|---|---|---|
| A plain part: a plate with a block, a round boss with a chamfer, a hole through, a blind hole | 1 | 1 170 |
| The bowl and its lid of `packages/scenarios/test/thread-bowl.test.ts`: modelled threads 80 x 3 with two starts | 2 | 27 748 (the bowl 18 208) |
| The same at a sixteenth of the chord tolerance (0.000625) | 2 | 108 236 |
| A plate 120 x 80 with four holes of 5 mm (two with a cosmetic M6 thread, one modelled, one plain) and an M10 pin with a modelled thread | 1 | 15 184 |
| The robot joint of scenario 9 | 8 | 17 146 |
| A torus with a wavy tube, written into typed arrays (not a body of the engine) | 1 | 14 028, 100 128, 1 001 112, 3 998 792 |

The brief asked for a model of the engine near 100 000 triangles and expected the joint to be one. The joint has 17 146; the bowl at a finer chord tolerance has 108 236 and is used for it.

## Measured

Counts, areas and bytes do not depend on the machine. **The times are of this machine** (Apple M5, Node 25.9, one thread), each the smallest of three runs, taken while the load of the machine was low (other sessions ran tests on it during the day; a run under their load gave times two to three times as long, and those are not recorded here). "Draw" is everything from the model to the pixels; "model" is `imageRequest` and `pictureModel`, with the query `section` when there is a cut.

### A. The sizes of a picture against the part

- **A view.** The plain part from the top, without lines: 317 732 pixels are not background, which at 0.1111 mm per pixel is 3922.6 mm². The outline of the part, 80 x 50 less a hole of diameter 10, holds 3921.5 mm².
- **A cut.** The same part cut by the plane y = 25 and seen from the front, without lines: the pixels in the colour of the cut are 1115.8 mm²; the query `section` gives 1116.1 mm².

So a count of pixels times the square of `scale` is an area of the model within the pixels of the rim, which is what a test can assert.

### B. The pictures, looked at

The pictures were written as PNG files, and 26 of the 52 of tests 1 to 6 were read back as images by the model that wrote this record, one of them also enlarged four times; the table has a row only for a picture that was looked at. What each shows:

| Picture | Reads well | Reads badly |
|---|---|---|
| The plain part, iso | The block, the boss with its chamfer, the two holes, three shades on the three sides | |
| The same from the top | The outline and the circles | Every horizontal face has one shade: a step shows only by its edge |
| The same cut, iso and front | The blind hole and the through hole in the cut; the cut darker than the faces (by the prototype's own shade, and by D82's 0.88; not at a floor under 0.7: O) | |
| The bowl and the lid, iso | Two bodies in two colours, the thread of the bowl below the lid: four ridges, with the lead | |
| The bowl alone, iso | The thread, its start, the lead-in chamfer, the pocket | |
| The lid alone from the bottom | That it is a cap with a socket | The thread, seen along its axis, is two circles a little off centre: nothing says "thread" |
| The two cut through the axis, iso | The wall, the bottom, the socket, both threads as teeth in the cut | |
| The lid seated on the bowl, cut, from the front, 1600 x 1200 | The whole section; the two threads as teeth 15 pixels deep that mesh | The clearance between the flanks cannot be seen at this scale; with the lid's thread at the default phase the same view shows a tangle where the threads meet: that something is wrong, not what |
| The threads of the seated lid, 16 mm across | Flank on flank, a gap of the clearance at the crests | |
| The same with the default phase of the lid | The outline of the bowl's ridge inside the fill of the lid: the collision | Which of the two fills lies on top says nothing |
| The tapped plate, iso, 800 x 600 | The plate, the pin with its thread, four holes | The four holes look alike but for a tint: cosmetic, modelled and plain cannot be told apart |
| The same cut, front, 1600 x 1200 | The modelled M6 thread has teeth, the cosmetic one lines | Only just: a pitch of 1 mm is 12 pixels |
| The cosmetic M6 hole cut, 30 mm across | The helix as ten thin lines in the bore | |
| The modelled M6 hole cut, 30 mm across | The profile of the thread in the cut, the ridges in the bore, the run-out at the mouth | |
| The joint, iso | The housing, the cover, the six bolt holes, the gears through the gap | |
| The joint cut across its axis, top | The ring, the sun, the three planets, their bores and the pins, each in its shade | |
| The joint cut along its axis, iso | The motor, the plate, the sun, the carrier and its pins inside the housing | |
| The torus of 1 000 000 triangles | The waves of the tube, the far side behind the near one | The outline of a fold ends where its step falls under the threshold: pieces of line that stop in the middle of the surface |

What the outline and the lines add was looked at on the bowl drawn four ways, and on the plain part drawn two ways (the lines alone, and both): neither (the shape reads by its shades alone; the thread is there, the rims are soft); the lines alone (what the picture of the app holds: every edge between two faces; the side of a cylinder has no rim against what is behind it); the outline alone (the silhouettes, and no edge between two faces of one body that meet without a step); both (the default of the table above). **The lines carry the picture. The outline adds less than expected**: on the bowl and on the plain part the picture with both differs from the one with the lines alone only by the rim of a round side against the background and against the plate, which the shading shows as well. It should matter more on a body with smooth faces and no edge at its rim (a revolved knob, a fillet seen from the side); the spike has no such model of the engine.

One sample per pixel (the plain part) reads as well as four and is jagged at every edge; nine samples (the bowl and the lid) were not told from four.

### C. The cut: the loops of the section against the back faces of the mesh

The spike fills a cut both ways and counts the samples each way claims.

| Picture | Samples of the cut | By both | By the loops alone | By the back faces alone | Apart |
|---|---|---|---|---|---|
| The plain part, front | 362 628 | 361 548 | 0 | 1 080 | 0.30 % |
| The bowl and the lid seated, front, 1600 x 1200 | 856 842 | 856 842 | 0 | 0 | 0.00 % |
| The same with the threads colliding | 854 080 | 834 250 | 19 830 | 0 | 2.32 % |
| The joint, cut along its axis, front | 797 444 | 796 877 | 0 | 567 | 0.07 % |
| The joint, cut along its axis, iso | 420 751 | 344 857 | 75 491 | 403 | 18.04 % |
| The joint, cut across its axis at z = 40 or 38, top | 739 980 | 451 582 | 288 398 | 0 | 38.97 % |

- "By the back faces alone" are samples on the rim of a cut: a fraction of a per cent, under the line of the rim.
- "By the loops alone" are samples where a ray that starts inside one body at the plane leaves it through a face that another body lies on: the back face of the one and the front face of the other have one depth, and whichever was drawn first is kept. A gear standing on a plate, a pin in a hole, two colliding threads. In an assembly that is the usual case, so the back faces cannot be what fills a cut.

### D. The lines

The model of a picture holds 591 segments for the plain part, 13 895 for the bowl and the lid, 8 558 for the tapped plate (with its helices), 54 136 for the bowl at the fine tolerance. Drawing them takes 1 to 7 ms at 800 by 600 and 11 to 28 ms at 1600 by 1200. No line that should be hidden was seen in a picture, and no gap in one that should be drawn; the rule of the five samples was not tried on a model made to break it.

### E. Samples per pixel

The bowl and the lid, iso, 800 by 600:

| Samples per pixel | Draw | PNG |
|---|---|---|
| 1 | 20 ms | 19.5 kB |
| 4 | 35 ms | 31.4 kB |
| 9 | 117 ms | 41.7 kB |

### F. The PNG

The size and the time of the file by the filter of its rows, deflated by the port (pako, level 6), and stored without a compressor:

| Picture | none | sub | up | The least of the three per row | Stored | Stored as base64 |
|---|---|---|---|---|---|---|
| The plain part, 800 x 600 | 14.2 kB, 19 ms | 16.6 kB, 21 ms | 17.7 kB, 21 ms | 17.3 kB, 27 ms | 1407.0 kB, 11 ms | 1 921 032 characters |
| The bowl alone, 800 x 600 | 41.1 kB, 23 ms | 53.0 kB, 28 ms | 55.2 kB, 25 ms | 48.6 kB, 33 ms | 1407.0 kB, 11 ms | 1 921 032 |
| The bowl alone, 1600 x 1200 | 96.1 kB, 84 ms | 129.1 kB, 96 ms | 113.6 kB, 86 ms | 111.1 kB, 131 ms | 5626.7 kB, 49 ms | 7 682 272 |
| The torus of 100 000 triangles, 800 x 600 | 187.2 kB, 62 ms | 182.5 kB, 107 ms | 184.3 kB, 98 ms | 179.6 kB, 112 ms | 1407.0 kB, 15 ms | 1 921 032 |

- **No filter** is the smallest for flat shading and the fastest everywhere.
- **Stored**, a picture is three bytes per pixel: 800 by 600 is 1 921 032 characters of base64, under the guard of `view_image` (2 000 000); a picture of more than about 500 000 pixels (832 by 600) is over it.
- **Valid.** Every file of the table was read back in the spike (every CRC, the zlib header and the Adler-32 by Node's `inflateSync`, the pixels compared). A deflated and a stored file were also read by `file`, by `sips` of macOS and by Python's `zlib`, and the pictures of B by the image reader of the model.
- The sizes of the pictures of the models of the engine (H): 5.1 to 41.1 kB at 800 by 600 (7 000 to 56 000 characters of base64), 23.6 to 79.3 kB at 1600 by 1200 (32 000 to 108 000).

### G. The cost by the count of triangles

The wavy torus, iso, with the outline and no lines. "Scanned" are the triangles that face the camera and cover a sample. "Buffers" is what the prototype holds: 13 bytes per sample (the depth 4, the colour and the body 4, the outline 1, the lines 4) and three per pixel.

| Triangles | Size | Samples per pixel | Scanned | Bodies | Outline | Mean of the samples | Draw | PNG | PNG size | Buffers |
|---|---|---|---|---|---|---|---|---|---|---|
| 14 028 | 800 x 600 | 4 | 7 000 | 5 ms | 10 ms | 12 ms | 28 ms | 43 ms | 127.1 kB | 26 MB |
| 14 028 | 1600 x 1200 | 4 | 7 001 | 17 ms | 59 ms | 48 ms | 130 ms | 126 ms | 279.6 kB | 106 MB |
| 100 128 | 800 x 600 | 1 | 49 039 | 7 ms | 2 ms | 5 ms | 14 ms | 55 ms | 140.7 kB | 8 MB |
| 100 128 | 800 x 600 | 4 | 49 612 | 12 ms | 8 ms | 12 ms | 34 ms | 62 ms | 187.2 kB | 26 MB |
| 100 128 | 800 x 600 | 9 | 49 729 | 16 ms | 18 ms | 24 ms | 61 ms | 62 ms | 198.5 kB | 58 MB |
| 100 128 | 1600 x 1200 | 4 | 49 753 | 34 ms | 32 ms | 48 ms | 119 ms | 183 ms | 479.6 kB | 106 MB |
| 100 128 | 1600 x 1200 | 9 | 49 781 | 49 ms | 72 ms | 95 ms | 227 ms | 188 ms | 519.3 kB | 230 MB |
| 1 001 112 | 800 x 600 | 4 | 479 559 | 51 ms | 8 ms | 12 ms | 72 ms | 60 ms | 180.4 kB | 26 MB |
| 1 001 112 | 1600 x 1200 | 4 | 492 803 | 96 ms | 31 ms | 49 ms | 182 ms | 224 ms | 565.0 kB | 106 MB |
| 1 001 112 | 1600 x 1200 | 9 | 495 417 | 119 ms | 73 ms | 95 ms | 298 ms | 226 ms | 579.3 kB | 230 MB |
| 3 998 792 | 800 x 600 | 4 | 1 719 944 | 171 ms | 8 ms | 12 ms | 193 ms | 54 ms | 163.2 kB | 26 MB |
| 3 998 792 | 1600 x 1200 | 4 | 1 915 545 | 224 ms | 34 ms | 48 ms | 311 ms | 202 ms | 503.9 kB | 106 MB |

- The time of the bodies grows by about 45 ns per triangle given and the rest by the samples: a picture of 1600 by 1200 costs about 80 ms before its first triangle.
- A triangle smaller than a sample costs its setup and covers nothing: at four million triangles and 800 by 600 less than half of those that face the camera are scanned.
- **The table is of a process that drew nothing but the torus** (`-t "6 the cost"` with `PICTURE_SPIKE_FULL=1`). In the default run the torus is drawn after the models of the engine, and the same four rows take longer, twice over, in two runs:

  | Triangles | Size | Bodies | Outline | Mean of the samples | Draw | PNG |
  |---|---|---|---|---|---|---|
  | 100 128 | 800 x 600 | 12 ms | 30 ms | 14 ms | 58 ms | 69 ms |
  | 100 128 | 1600 x 1200 | 24 ms | 126 ms | 56 ms | 211 ms | 210 ms |
  | 1 001 112 | 800 x 600 | 56 ms | 30 ms | 14 ms | 102 ms | 67 ms |
  | 1 001 112 | 1600 x 1200 | 81 ms | 126 ms | 56 ms | 268 ms | 259 ms |

  The difference is the pass of the outline (30 ms against 8, 126 against 31): the same code over the same count of samples, slower once the process has drawn other models. It is a property of the prototype (a closure called per pair of samples, compiled for what it saw first), not of the method; a server that draws many models is in the slower state, so the design quotes both numbers.

### H. The models of the engine

Each at 800 by 600 and at 1600 by 1200, four samples per pixel, with lines and the outline.

| Picture | Triangles | Segments | Model | Draw | PNG | PNG size |
|---|---|---|---|---|---|---|
| The plain part, iso | 1 170 | 591 | 0.2 ms | 28 ms | 20 ms | 14.2 kB |
| The plain part, cut, iso | 1 170 | 321 | 1.3 ms | 62 ms | 19 ms | 10.6 kB |
| The bowl and the lid, iso | 27 748 | 13 895 | 3.3 ms | 35 ms | 21 ms | 31.4 kB |
| The bowl and the lid, iso, 1600 x 1200 | 27 748 | 13 895 | 0.7 ms | 218 ms | 78 ms | 74.8 kB |
| The bowl and the lid, cut, iso | 27 748 | 7 068 | 4.8 ms | 81 ms | 19 ms | 16.5 kB |
| The bowl and the lid, cut, front, 1600 x 1200 | 27 748 | 7 068 | 7.1 ms | 267 ms | 75 ms | 50.4 kB |
| The bowl at the fine tolerance, iso | 108 236 | 54 136 | 2.5 ms | 72 ms | 29 ms | 33.2 kB |
| The same, 1600 x 1200 | 108 236 | 54 136 | 3.5 ms | 261 ms | 110 ms | 79.3 kB |
| The same, cut, iso | 108 236 | 27 161 | 11.7 ms | 81 ms | 20 ms | 16.7 kB |
| The same, cut, iso, 1600 x 1200 | 108 236 | 27 161 | 11.6 ms | 314 ms | 80 ms | 42.1 kB |
| The tapped plate, iso | 15 184 | 8 558 | 1.2 ms | 53 ms | 26 ms | 12.3 kB |
| The tapped plate, cut, front, 1600 x 1200 | 15 184 | 6 483 | 4.6 ms | 244 ms | 100 ms | 29.4 kB |
| The joint, iso | 17 146 | 8 410 | 2.0 ms | 65 ms | 28 ms | 23.4 kB |
| The joint, iso, 1600 x 1200 | 17 146 | 8 410 | 0.6 ms | 259 ms | 106 ms | 53.7 kB |
| The joint, cut across its axis, top | 17 146 | 8 058 | 9.6 ms | 89 ms | 28 ms | 21.6 kB |
| The joint, cut along its axis, front, 1600 x 1200 | 15 378 | 4 368 | 3.4 ms | 327 ms | 100 ms | 23.6 kB |
| The cosmetic hole of the tapped plate, cut, 30 mm across (I) | 15 184 | 6 483 | 2.8 ms | 162 ms | 27 ms | 9.6 kB |
| The modelled hole of the tapped plate, cut, 30 mm across | 15 184 | 6 483 | 2.6 ms | 91 ms | 27 ms | 21.3 kB |
| The threads of the bowl and the lid seated, cut, 16 mm across | 27 736 | 7 073 | 3.3 ms | 148 ms | 18 ms | 8.5 kB |
| The same, colliding | 27 748 | 7 070 | 3.3 ms | 78 ms | 18 ms | 9.8 kB |

The joint cut along its axis draws six of its eight bodies: the cut removes two whole, and the model of the picture leaves them out. In a view of a detail most of the samples are one fill or one face, and the fill of the prototype walks every side of every loop for every row; that is where its 70 to 100 ms go.

So a call of `view_image` drawn by the prototype would take 50 to 130 ms at 800 by 600 for a view fitted to the bodies, up to 190 ms for a view of a detail, and 300 to 430 ms at 1600 by 1200 on these models, with the prototype as it is. The view of the app took 20 to 115 ms a picture (D43, "Run in a browser"; the sizes are not recorded there).

### I. A view of a detail

The camera of a fitted view moved to a point of the model, with a given width of the model across the picture (no argument of `view_image` asks for it today).

| Picture | Across the picture | A pitch of the thread | Verdict |
|---|---|---|---|
| The tapped plate, whole, 800 x 600 | 133 mm | 6 pixels (M6) | A thread cannot be told from a plain hole |
| The same cut, from the front, 1600 x 1200 | 133 mm | 12 pixels | The teeth of the modelled thread are there; no more can be said |
| The cosmetic hole, cut, 800 x 600 | 30 mm | 27 pixels | The helix lines, their count and their lead |
| The modelled hole, cut, 800 x 600 | 30 mm | 27 pixels | The profile, the flanks, the run-out |
| The threads of the bowl and the lid, cut, 800 x 600 | 16 mm | 150 pixels | Whether they seat or collide |

### J. The same bytes

Two pictures of one model give the same bytes of PNG. A body drawn with a transform gives the same pixels as its mesh moved by that transform and drawn without one. **Not measured: another machine, another version of Node, a browser.** The prototype uses only operations that IEEE 754 rounds exactly. The meshes of real bodies and the helices of cosmetic threads come through `sin` and `cos`, whose last bit an engine of JavaScript may round differently, so the bytes of a picture of a real body are not promised from one engine to another; D82 pins the bytes of no picture for the same reason.

### K. The rasteriser of D82 beside the prototype

The same models of pictures drawn by `rasterPicture` of `packages/mcp/src/picture/raster.ts` and by the prototype, in one process after the tests before it (so the prototype is in its slower state, G). "Background in one only": the pixels that are background in one picture and not in the other.

| Picture | Size | Triangles | D82 draws | The prototype draws | D82's PNG | The prototype's PNG | Background in one only |
|---|---|---|---|---|---|---|---|
| The plain part, iso | 800 x 600 | 1 170 | 72 ms | 56 ms | 13.2 kB | 14.2 kB | 268 |
| The plain part, top | 800 x 600 | 1 170 | 114 ms | 59 ms | 11.1 kB | 12.9 kB | 30 |
| The plain part, cut, iso | 800 x 600 | 1 170 | 56 ms | 66 ms | 10.4 kB | 10.6 kB | 183 |
| The bowl and the lid, iso | 800 x 600 | 27 748 | 113 ms | 63 ms | 25.3 kB | 31.4 kB | 155 |
| The bowl alone, iso | 800 x 600 | 18 208 | 77 ms | 66 ms | 32.5 kB | 41.1 kB | 169 |
| The bowl and the lid, cut, iso | 800 x 600 | 27 748 | 190 ms | 78 ms | 14.7 kB | 16.5 kB | 162 |
| The tapped plate, iso | 800 x 600 | 15 184 | 55 ms | 57 ms | 10.7 kB | 12.3 kB | 253 |
| The joint, iso | 800 x 600 | 17 146 | 194 ms | 68 ms | 21.6 kB | 23.4 kB | 139 |
| The joint, cut across its axis, top | 800 x 600 | 17 146 | 132 ms | 95 ms | 22.1 kB | 21.6 kB | 248 |
| The joint, cut along its axis, iso | 800 x 600 | 15 378 | 356 ms | 90 ms | 18.3 kB | 18.6 kB | 128 |
| The joint, iso | 1600 x 1200 | 17 146 | 708 ms | 287 ms | 50.6 kB | 53.7 kB | 268 |
| The bowl and the lid, iso (full run) | 1600 x 1200 | 27 748 | 361 ms | 173 ms | 64.3 kB | 74.8 kB | 286 |
| The lid seated on the bowl, cut, front (full run) | 1600 x 1200 | 27 736 | 258 ms | 313 ms | 28.3 kB | 25.5 kB | 31 |
| The tapped plate, cut, front (full run) | 1600 x 1200 | 15 184 | 96 ms | 253 ms | 24.9 kB | 29.4 kB | 46 |

- **The same silhouettes.** The two differ in what is background on 30 to 290 pixels of 480 000 (or of 1 920 000): pixels of a rim, where D82 takes a sample on the side of a triangle for both triangles and the prototype for one, and where the prototype draws its outline. The scales are equal to the last bit (one function fits both, so this says nothing of that function). What lies inside a silhouette (the shades, the hidden lines) was looked at, not counted.
- **The areas of D82's picture**, measured as in A, with the lines left out of the model (as the operation draws a cut the count is short by a pixel along its outline: R): the top view of the plain part holds 3922.6 mm² (the outline 3921.5), the colour of its cut from the front 1115.8 mm² (the query `section` 1116.1). The numbers are those of the prototype to the digit.
- **The time.** D82 fills a triangle by walking the box about it and asking every sample for its three weights, with two divisions; the prototype walks the rows of the triangle and adds. Where one layer of large faces is seen the two are alike, and where the prototype's own fill of a cut is slow (it walks every side of a loop for every row) D82 is the faster. Where faces lie over each other, or thin triangles lie askew (the cap of a round body, a cut assembly), D82 takes two to five times as long (Q has the cut views one by one).
- **The worst case D82 records** (plates seen face on, every sample covered by every plate, 1600 by 1600): ten plates 805 ms against 436 ms; a hundred plates 8.2 s against 1.75 s (full run), not cut. D82 measured 7.5 s for the hundred, and 16.3 s with a cut; cut, see Q.

Looked at, of D82's pictures: the plain part (iso), the bowl alone, the joint cut along its axis. The first and the third read as the prototype's do, with flatter shades. The second is the subject of L.

### L. The shade

D82 draws a face in its colour times `floor + (1 − floor) · max(0, n · l)` with one floor for every colour, `SHADE_FLOOR = 0.88`, so that "no colour of the palette may take the name of another entry at any shade a face is drawn in": the palette's pink is called red below 0.87, and its orange brown below 0.63.

**What that does to a round body.** The bowl alone, iso, by D82: the outer wall, the rim and the inside of the pocket are one blue within 12 % of brightness. No edge lies between the inner wall and the outer one but the two circles of the rim, so the picture reads as a solid cylinder with a ring drawn on its top. That the bowl is hollow cannot be seen. The prototype (a floor of 0.5) shows the inside dark on the side turned from the light and light on the other, and the bowl is plainly hollow. The Gridfinity bin D82 was looked at on is a prismatic part, whose every step has an edge.

**The floor each colour can take**, by D82's own test asked of one colour at a time (`floorOf` of the spike: the lowest factor, not under 0.5, from which the colour keeps a name that no other entry has, at every factor up to 1 in steps of 0.01):

| Entry | Colour | Floor | Its name at the floor | Its name a step lower |
|---|---|---|---|---|
| blue | #4e79a7 | 0.50 | dark blue | dark blue |
| orange | #f28e2b | 0.63 | orange | brown |
| red | #e15759 | 0.50 | red | red |
| teal | #76b7b2 | 0.50 | dark teal | dark teal |
| green | #59a14f | 0.50 | dark green | dark green |
| yellow | #edc948 | 0.50 | yellow | yellow |
| purple | #b07aa1 | 0.50 | dark purple | dark purple |
| pink | #ff9da7 | 0.87 | pink | red |
| brown | #9c755f | 0.50 | brown | brown |
| grey | #bab0ac | 0.50 | grey | grey |

(D82's design measured the same two borders: "orange keeps its name from 0.63, pink from 0.87, the other eight at every factor down to 0.5".) So one entry of ten sets the floor of all.

*Corrected in round 2 (M):* the table is by steps of 0.01 and by D82's criterion, under which "dark blue" is not the name of another entry. Checked over every colour the factors give, the palette comes out the same; a colour of a model can come out wrong (`#00b6d9`). By its own name blue stops at 0.63 and green at 0.64.

**Looked at**, drawn by the prototype with the formula of D82 and no outline: the bowl alone with a floor per colour (blue, 0.5: hollow, as plain as in B) and the joint with a floor per colour (the purple housing and the orange plate round, the pink cover flat and still pink). The same two with the one floor of 0.88 are D82's pictures.

## Round 2: after the reviews of the design

Measured on 2026-11-29, on the branch `d85/picture-detail` with `master` at `1ed7b8d`, for the three revisions of the design after its three rounds of reviews ([design.md](design.md), "Reviews"); what the second and the third round asked for is marked "second round" and "third round". The reviews asked for D82's own rasteriser where the first half had used the prototype, so tests 10 to 15 of the spike draw with **a copy of `packages/mcp/src/picture/raster.ts` made at run time**: its source read as text, twelve named replacements, each of which must hit exactly once, and the result imported from a temporary directory. The copy takes a `Probe`: a camera in place of the fitted one, a floor of the shade per colour, the two tolerances as functions, and three switches (the walk of a line entered and left at the picture, by the index of its steps; a neighbour of a line outside the picture left out of the nine; a triangle whose corners are all cut away not walked). Without a probe it is D82's code line for line, and test 10 holds two pictures of it to the bytes of `rasterPicture`; with the three switches on, the same two pictures of fitted views are still those bytes. The way of patching is that of the probe of the internal reviewer of round 1. When `raster.ts` changes so that a replacement no longer hits, tests 10 to 15 are skipped with a line that says so: the first commit of the implementation that edits a replaced line retires them (design, "What is pinned"). **Retired** by part 1 of the implementation (2026-11-30): it edited the lines of the camera, of the allowance, of the walk of a segment, of the nine neighbours and of a triangle cut away, and took tests 10 to 15, the copy and its helpers out of the spike. What they measured is the record below; the rules they weighed are now in `raster.ts` and guarded by `packages/mcp/test/raster.test.ts`.

**What ran by default** (until the tests were retired). Tests 11 to 15, the grid of colours of test 10 and the repeats of the times of tests 1 to 9 run only with `PICTURE_SPIKE_FULL=1`, as the sweeps of the other spikes do (second round: the file had become the longest of the checks before a commit). The default run keeps tests 1 to 9, each picture drawn once, and of test 10 the byte check of the copy against `rasterPicture` and the floors of the palette and of the colours of a model: 40 s (39.0 and 40.4 s in two runs), where it took two and a half minutes. **A skipped test 10 is not a pass** (third round: Opus): when a replacement no longer hits, the run stays green with a line that says so, and that line means "retire tests 10 to 15 now", in the commit that edited `raster.ts`.

The times are of the same machine as above (Apple M5, Node 25.9, one thread). The tables below are those of one full run made after the second round (`PICTURE_SPIKE_FULL=1`, tests 10 to 15: 8 min 34 s), and those of the rule of the lines and of the hollow (M, O, R) of a run of their tests after the third (test 10 then takes two and a half minutes for its grid, so the full run about eleven); the times of P and Q are the smallest of five runs, of two for the stacks of plates; the times of the lines by the span and of the details of the joint are of one run. Between two full runs a time moves by a tenth or more, so where the design quotes a range it is that of this run.

### M. The floor of a colour, exactly

A face is drawn in its colour times a factor, each byte rounded. A byte c changes at the factors (k + 0.5) / c, so between two such factors the colour is one: the spike walks those stretches from 1 down and asks `colorName` of each (`shadesOf`, `floorBy`), where the first half scanned by steps of 0.01 (`floorOf`, L). The floor is then rounded up to a hundredth, and that hundredth is asked as the rasteriser computes the colour (second round, below).

Two criteria: **no name of another entry of the palette** (D82's test, asked of one colour: what the first design proposed) and **its own name** (the proposal of the internal reviewer). The last four columns are the floor the revised design gives: by the own name, not under the lowest shade of the heading and not above D82's 0.88.

| Entry | Colour | By steps of 0.01 (L) | No other entry, exact | Its own name, exact | The first other name | At a lowest shade of 0.5 | 0.64 | 0.72 | 0.75 |
|---|---|---|---|---|---|---|---|---|---|
| blue | #4e79a7 | 0.50 | 0.30 or lower | 0.63 | dark blue under 0.6218 | 0.63 | 0.64 | 0.72 | 0.75 |
| orange | #f28e2b | 0.63 | 0.63 | 0.63 | brown under 0.6260 | 0.63 | 0.64 | 0.72 | 0.75 |
| red | #e15759 | 0.50 | 0.30 or lower | 0.49 | dark red under 0.4885 | 0.50 | 0.64 | 0.72 | 0.75 |
| teal | #76b7b2 | 0.50 | 0.30 or lower | 0.51 | dark teal under 0.5055 | 0.51 | 0.64 | 0.72 | 0.75 |
| green | #59a14f | 0.50 | 0.30 or lower | 0.64 | dark green under 0.6366 | 0.64 | 0.64 | 0.72 | 0.75 |
| yellow | #edc948 | 0.50 | 0.30 or lower | 0.50 | dark yellow under 0.4931 | 0.50 | 0.64 | 0.72 | 0.75 |
| purple | #b07aa1 | 0.50 | 0.30 or lower | 0.52 | dark purple under 0.5123 | 0.52 | 0.64 | 0.72 | 0.75 |
| pink | #ff9da7 | 0.87 | 0.87 | 0.87 | red under 0.8686 | 0.87 | 0.87 | 0.87 | 0.87 |
| brown | #9c755f | 0.50 | 0.30 or lower | 0.35 | black under 0.3429 | 0.50 | 0.64 | 0.72 | 0.75 |
| grey | #bab0ac | 0.50 | 0.30 or lower | 0.50 | dark grey under 0.4973 | 0.50 | 0.64 | 0.72 | 0.75 |

- By its own name blue and orange hold from 0.63, green from 0.64, pink from 0.87, the other six from 0.52 or lower. **At a lowest shade of 0.64 or more every entry but pink is drawn from the lowest shade**, and the two criteria give the same floors.
- "dark blue" is not the name of another entry, so D82's criterion lets blue go to 0.5; by its own name it stops at 0.63.

**Colours of a model** the reviews named, one that a scan by steps passes wrongly, one whose floor falls on a change of a byte, and dark ones (second round). The last four columns are of the rule of the lines, below (third round):

| Colour | Its name | The first design, by steps | The first design, exact | Its own name, exact | The first other name | Drawn from, at a lowest shade of 0.5 | 0.64 | 0.72 | 0.75 | D82 | At 0.75 with a face kept 16 from the colours of the lines | Kept 24 | The darkest face from the colour of an edge, of 255: by the name alone / at 16 / at 24 / D82 | From the colour of a helix: by the name alone / at 16 / D82 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| #c0c0c0 (silver) | light grey | 1.00 | 1.00 | 1.00 | grey under 0.9974 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 131 / 131 / 131 / 131 | 154 / 154 / 154 |
| #cccccc | light grey | 0.94 | 0.94 | 0.94 | grey under 0.9387 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 142 / 142 / 142 / 142 | 165 / 165 / 165 |
| #d3d3d3 (light grey) | light grey | 0.91 | 0.91 | 0.91 | grey under 0.9076 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 148 / 148 / 148 / 148 | 171 / 171 / 171 |
| #d0d5db | light grey | 0.90 | 0.90 | 0.90 | grey under 0.8966 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 145 / 145 / 145 / 145 | 168 / 168 / 168 |
| #e5e4e2 | light grey | 0.85 | 0.85 | 0.85 | grey under 0.8406 | 0.85 | 0.85 | 0.85 | 0.85 | 0.88 | 0.85 | 0.85 | 157 / 157 / 157 / 164 | 180 / 180 / 187 |
| #add8e6 (light blue) | light blue | 0.95 | 0.95 | 0.95 | blue under 0.9500 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 142 / 142 / 142 / 142 | 137 / 137 / 137 |
| #9ecae1 | light blue | 1.00 | 1.00 | 1.00 | blue under 0.9978 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 138 / 138 / 138 / 138 | 124 / 124 / 124 |
| #fa8072 (salmon) | pink | 0.99 | 0.99 | 0.99 | red under 0.9820 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 182 / 182 / 182 / 182 | 205 / 205 / 205 |
| #ffffa0 | light yellow | 0.93 | 0.93 | 0.93 | yellow under 0.9219 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 186 / 186 / 186 / 186 | 209 / 209 / 209 |
| #d8bfd8 (thistle) | light purple | 0.94 | 0.94 | 0.94 | purple under 0.9398 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 152 / 152 / 152 / 152 | 175 / 175 / 175 |
| #f08a8a | pink | 0.95 | 0.95 | 0.95 | red under 0.9457 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 0.88 | 173 / 173 / 173 / 173 | 196 / 196 / 196 |
| #00b6d9 (codex 5) | teal | 0.50 | 0.78 | 0.78 | blue under 0.7720 | 0.78 | 0.78 | 0.78 | 0.78 | 0.88 | 0.78 | 0.78 | 109 / 109 / 109 / 131 | 59 / 59 / 81 |
| #34495e (a dark housing) | dark blue | 0.50 | 0.50 | 0.50 | black under 0.4947 | 0.50 | 0.64 | 0.72 | 0.75 | 0.88 | 0.81 | 0.88 | 11 / 16 / 23 / 23 | 63 / 59 / 54 |
| #1abc9c | teal | 0.50 | 0.50 | 0.72 | dark teal under 0.7115 | 0.72 | 0.72 | 0.72 | 0.75 | 0.88 | 0.75 | 0.76 | 93 / 93 / 95 / 117 | 23 / 23 / 47 |
| #c0392b | red | 0.50 | 0.50 | 0.65 | dark red under 0.6484 | 0.65 | 0.65 | 0.72 | 0.75 | 0.88 | 0.75 | 0.75 | 106 / 106 / 106 / 131 | 129 / 129 / 154 |
| #4b24bd (round 2) | purple | 0.83 | 0.83 | 0.83 | blue under 0.8200 | 0.83 | 0.83 | 0.83 | 0.83 | 0.88 | 0.83 | 0.83 | 97 / 97 / 97 / 106 | 88 / 88 / 86 |
| #2c3e50 (navy) | dark blue | 0.50 | 0.50 | 0.59 | black under 0.5813 | 0.59 | 0.64 | 0.72 | 0.75 | 0.88 | 0.88 | 0.88 | 5 / 10 / 10 / 10 | 71 / 63 / 63 |
| #555555 | dark grey | 0.50 | 0.50 | 0.60 | black under 0.5941 | 0.60 | 0.64 | 0.72 | 0.75 | 0.88 | 0.75 | 0.75 | 26 / 26 / 26 / 37 | 54 / 54 / 60 |
| #404040 (anthracite) | dark grey | 0.50 | 0.50 | 0.79 | black under 0.7891 | 0.79 | 0.79 | 0.79 | 0.79 | 0.88 | 0.84 | 0.88 | 13 / 16 / 18 / 18 | 67 / 64 / 62 |
| #1f1f1f | black | 0.50 | 0.50 | 0.30 | none | 0.50 | 0.64 | 0.72 | 0.75 | 0.88 | 0.75 | 0.75 | 37 / 37 / 37 / 33 | 95 / 95 / 91 |
| #708090 (slate) | grey | 0.50 | 0.50 | 0.70 | dark grey under 0.6979 | 0.70 | 0.70 | 0.72 | 0.75 | 0.88 | 0.75 | 0.75 | 48 / 48 / 48 / 67 | 69 / 69 / 84 |
| #4b3621 | brown | 0.50 | 0.50 | 0.49 | black under 0.4867 | 0.50 | 0.64 | 0.72 | 0.75 | 0.88 | 0.75 | 0.75 | 35 / 35 / 35 / 31 | 85 / 85 / 81 |
| #8b0000 | dark red | 0.50 | 0.50 | 0.30 | none | 0.50 | 0.64 | 0.72 | 0.75 | 0.88 | 0.75 | 0.75 | 66 / 66 / 66 / 84 | 118 / 118 / 118 |

- **By the rule of the first design the light colours are drawn flatter than D82 draws them**: silver has no shade at all (1.00), the light greys 0.90 to 0.94, a light blue 0.95. With the floor held at 0.88 they are drawn as by D82, and no colour is flatter.
- **`#00b6d9`** ("teal") passes a scan by hundredths down to 0.5 and is called "blue" in three stretches a few ten-thousandths wide, at 0.7168, 0.7444 and 0.7719 (found by walking the factors by 0.00001, outside the spike). Exactly, its floor is 0.78.
- **A grid of 140 608 colours** (every fifth value of each byte; the full run): by the rule of the first design 12 040 (8.6 %) get a floor above 0.88; by the own name 19 016 (13.5 %) lose their name above 0.88 and are drawn from 0.88, as by D82; drawn from the lowest shade itself are 26.8 % at 0.5, 57.5 % at 0.64, 69.5 % at 0.72 and 73.6 % at 0.75.
- **The floor as the rasteriser computes it** (second round; found by the internal reviewer and by `agy`). The floor is the factor of every face turned from the light, and a hundredth that falls on a change of a byte is multiplied in a double: 75 · 0.82 is 61.49999999999999 and rounds down, into the stretch below. `#4b24bd` ("purple") had a floor of 0.82 by the stretches and was drawn `#3d1e9b` ("blue") there; so `#4b348d`, `#094b34` (to "dark teal") and `#0d4b56` (to "dark blue"). `floorBy` now asks the hundredth itself, with the bytes as `Math.round(c * floor)` gives them, and takes the next one when the name differs: 0.83 for the four. Of 20 962 colours of a grid with a floor of their own name not above 0.88, and of the same grid with each byte set to 75 in turn, none has another name at its floor.
- **The rule of the lines** (second round, proposed by the internal reviewer; its distance and its second colour third round). A lower floor brings the darkest face of a dark colour towards the colour of an edge (`#26303c`). `lineFloor` of the spike is the lowest hundredth from which every shade of the colour stays a given distance (the largest difference of a byte) from the colour of an edge and from that of the helix of a cosmetic thread (`#0f766e`); the floor of a colour is the larger of that and the floor of its name, still not above 0.88. It is asked as the name is: of every colour the factors give, by the bytes, and of the hundredth as it is computed. (The second round asked hundredth by hundredth; the internal reviewer counted 1 457 dark colours with a shade one step nearer between two hundredths, and Opus 1 513 whose floor differs.) Over the grid of 140 608 colours, at a lowest shade of 0.75:

| The rule | Held above the floor of the name | Of them drawn from 0.88 | Slate `#34495e` from | Navy `#2c3e50` | Anthracite `#404040` | The darkest face within 12 / 16 of an edge | Within 12 / 16 / 24 of a helix | Greys drawn from 0.88, of 256 |
|---|---|---|---|---|---|---|---|---|
| D82 (0.88 for every colour) | 119723 (85.15 %) | 119723 (85.15 %) | 0.88 | 0.88 | 0.88 | 125 / 343 | 150 / 343 / 1089 | 256 |
| the name alone | 0 (0.00 %) | 0 (0.00 %) | 0.75 | 0.75 | 0.79 | 240 / 592 | 99 / 343 / 1495 | 76 |
| from an edge, 13 | 452 (0.32 %) | 197 (0.14 %) | 0.78 | 0.88 | 0.79 | 125 / 638 | 99 / 343 / 1495 | 79 |
| from an edge, 16 | 778 (0.55 %) | 452 (0.32 %) | 0.81 | 0.88 | 0.84 | 125 / 343 | 99 / 343 / 1495 | 85 |
| from an edge, 20 | 1329 (0.95 %) | 829 (0.59 %) | 0.85 | 0.88 | 0.88 | 125 / 343 | 99 / 343 / 1495 | 94 |
| from an edge, 24 | 2287 (1.63 %) | 1464 (1.04 %) | 0.88 | 0.88 | 0.88 | 125 / 343 | 99 / 343 / 1495 | 102 |
| from an edge, 32 | 4429 (3.15 %) | 3008 (2.14 %) | 0.88 | 0.88 | 0.88 | 125 / 343 | 99 / 343 / 1495 | 119 |
| from an edge and a helix, 16 | 1370 (0.97 %) | 876 (0.62 %) | 0.81 | 0.88 | 0.84 | 125 / 343 | 150 / 343 / 1749 | 85 |
| from an edge and a helix, 24 | 3975 (2.83 %) | 2360 (1.68 %) | 0.88 | 0.88 | 0.88 | 125 / 343 | 150 / 343 / 1089 | 102 |
| 10f held above the floor of th | e name by the rule (an edge and a | helix / an edge alone), a | t 16: 0.8: 0.79 % / | 0.42 %, 0.75: | 0.97 % / 0.55 %, 0.6 | 4: 1.34 % / 0.75 %; at 24: 0.8: 2.23 % / 1.2 | 8 %, 0.75: 2.83 % / 1.63 %, 0.64 | : 4.15 % / 1.99 % |
| 10f the palette, the darkest f | ace of an entry from the colour of | an edge / of a helix at | 0.75: blue 65 / 44, | orange 144 / 1 | 67, red 131 / 154, t | eal 89 / 74, green 73 / 52, yellow 140 / 163 | , purple 94 / 117, pink 184 / 20 | 7, brown 79 / 102, grey 102 / 125 |

  - **The table of the internal reviewer of the third round is reproduced** for an edge alone: 778 colours (0.55 %) held at 16 and 2 287 (1.63 %) at 24, of them 452 and 1 464 at 0.88; a slate from 0.81 and from 0.88. (At 13 and at 32 the counts differ from the reviewer's by a few colours: it asked by hundredths.)
  - **The counts "within 12 / 16 of an edge" do not set the distance.** "Within 12" is D82's 125 at any distance from 13 up, and "within 16" D82's 343 at any from 16 up, by construction: a colour whose darkest face would come nearer is held, and one that is that near at 0.88 itself is drawn as D82 draws it. 16 is the least distance at which no colour is nearer an edge than 16 unless D82 has it there.
  - **The helix costs the palette nothing**: the darkest face of an entry is 65 (blue) to 184 from the colour of an edge and 44 (blue) to 207 from that of a helix. Over the grid it holds 0.4 % more (0.97 % against 0.55 % at 16; 2.83 % against 1.63 % at 24). The colour of a helix is of middle brightness, so a face can pass it on the way down: with the rule the darkest face is within 12 of it for D82's 150 colours, where the name alone has 99: a face can also pass the colour of a helix above its darkest shade, which a count of the darkest face does not see, and which the rule asks of every shade.
  - **By the lowest shade** (an edge and a helix): at 16, 0.79 % of the grid is held at a lowest shade of 0.80, 0.97 % at 0.75 and 1.34 % at 0.64; at 24, 2.23, 2.83 and 4.15 %.
- **The greys** (second round): of the 256 levels of grey, 76 lose their name within 12 % of their brightness and are drawn from 0.88 as by D82 at a lowest shade of 0.75 (white, silver, the light greys, and bands of mid and dark grey); 85 with a face kept 16 from a line, 102 with 24.

### N. The hollow bowl at candidates of the lowest shade

The bowl alone, `iso`, 800 by 600, by the copy of D82's rasteriser with one floor for its colour. The brightness (the mean of the three bytes) at five pixels across the pocket (row 200) and five across the outer wall (row 480), the places the internal reviewer of round 1 sampled. (Fixed pixels are not what a test should take: R has the same by points of the model.)

| Floor | Across the pocket, x = 150, 250, 400, 550, 650 | Across the outer wall | The darkest of the pocket | The lightest of the wall | Apart | From side to side of the pocket |
|---|---|---|---|---|---|---|
| 0.88 | 114 115 114 111 107 | 107 111 114 115 115 | 107 | 115 | 7 % | 8 |
| 0.80 | 109 111 109 103 98 | 98 104 109 111 110 | 98 | 111 | 12 % | 13 |
| 0.75 | 106 108 105 98 92 | 92 99 105 108 107 | 92 | 108 | 15 % | 16 |
| 0.72 | 104 107 103 96 88 | 88 96 103 107 105 | 88 | 107 | 18 % | 19 |
| 0.64 | 99 102 98 88 78 | 78 89 98 102 101 | 78 | 102 | 24 % | 24 |
| 0.50 | 90 94 89 75 61 | 61 76 88 94 92 | 61 | 94 | 35 % | 33 |

**Looked at**: 0.88, 0.75, 0.63 and 0.5 in the pictures of the internal reviewer, 0.80 and 0.72 in those of this run. At 0.88 the bowl is a disc with a ring on it. At 0.80 the right of the pocket is a little darker: the hollow can be found by one who looks for it. At 0.75 it reads; at 0.72 and below it is plain. Also looked at, at a lowest shade of 0.75: the joint from `iso` (the round side of the housing has its gradient, the pink cover is flat), the plain part (three shades on its three sides, the round boss round) and the tapped plate.

### O. The cut beside the faces

D82 fills a cut with 0.7 of the colour of its body. With a floor under 0.7 a face can have that colour. Four cut views, each drawn with ten pairs of a lowest shade and a colour of the cut (the fills of the model recoloured). Counted in the picture of **the faces alone** (no fill and no line drawn): the pixels in the colour of a cut of that picture, exactly and within 8 of 255 in every byte. The last two columns are computed: how far the colour of a cut is from the nearest colour a face of its own body can take, and from the colour of a line, as the largest difference of a byte.

| Picture | The lowest shade and the cut | Exactly | Within 8 of 255 | The cut from the nearest shade of its body | The cut from the colour of a line |
|---|---|---|---|---|---|
| bowl-cut-iso | 0.88, the cut 0.7 (D82) | 0 | 0 | 30 | 57 |
| bowl-cut-iso | 0.80, the cut 0.7 | 0 | 0 | 17 | 57 |
| bowl-cut-iso | 0.75, the cut 0.7 | 0 | 580 | 8 | 57 |
| bowl-cut-iso | 0.72, the cut 0.7 | 0 | 4320 | 3 | 57 |
| bowl-cut-iso | 0.64, the cut 0.7 | 1179 | 15 041 | 0 | 57 |
| bowl-cut-iso | 0.50, the cut 0.7 (round 1) | 1326 | 14 224 | 0 | 57 |
| bowl-cut-iso | 0.75, the cut 0.6 | 0 | 0 | 25 | 40 |
| bowl-cut-iso | 0.64, the cut 0.5 | 0 | 0 | 23 | 24 |
| bowl-cut-iso | 0.64, the cut half way to white | 0 | 26 | 89 | 151 |
| bowl-cut-iso | 0.50, the cut half way to white | 0 | 26 | 89 | 151 |
| bowl-cut-front | 0.88, the cut 0.7 (D82) | 0 | 0 | 30 | 57 |
| bowl-cut-front | 0.80, the cut 0.7 | 0 | 0 | 17 | 57 |
| bowl-cut-front | 0.75, the cut 0.7 | 0 | 13 305 | 8 | 57 |
| bowl-cut-front | 0.72, the cut 0.7 | 0 | 23 220 | 3 | 57 |
| bowl-cut-front | 0.64, the cut 0.7 | 2329 | 19 559 | 0 | 57 |
| bowl-cut-front | 0.50, the cut 0.7 (round 1) | 358 | 20 879 | 0 | 57 |
| bowl-cut-front | 0.75, the cut 0.6 | 0 | 0 | 25 | 40 |
| bowl-cut-front | 0.64, the cut 0.5 | 0 | 0 | 23 | 24 |
| bowl-cut-front | 0.64, the cut half way to white | 0 | 0 | 89 | 151 |
| bowl-cut-front | 0.50, the cut half way to white | 0 | 0 | 89 | 151 |
| joint-cut-iso | 0.88, the cut 0.7 (D82) | 0 | 19 | 30 | 57 |
| joint-cut-iso | 0.80, the cut 0.7 | 0 | 48 | 17 | 57 |
| joint-cut-iso | 0.75, the cut 0.7 | 0 | 47 | 8 | 57 |
| joint-cut-iso | 0.72, the cut 0.7 | 0 | 2301 | 3 | 57 |
| joint-cut-iso | 0.64, the cut 0.7 | 251 | 9382 | 0 | 57 |
| joint-cut-iso | 0.50, the cut 0.7 (round 1) | 562 | 17 725 | 0 | 57 |
| joint-cut-iso | 0.75, the cut 0.6 | 0 | 1 | 25 | 40 |
| joint-cut-iso | 0.64, the cut 0.5 | 0 | 7 | 23 | 24 |
| joint-cut-iso | 0.64, the cut half way to white | 0 | 0 | 49 | 151 |
| joint-cut-iso | 0.50, the cut half way to white | 0 | 0 | 49 | 151 |
| plain-cut-iso | 0.88, the cut 0.7 (D82) | 0 | 0 | 30 | 57 |
| plain-cut-iso | 0.80, the cut 0.7 | 0 | 0 | 17 | 57 |
| plain-cut-iso | 0.75, the cut 0.7 | 0 | 120 | 8 | 57 |
| plain-cut-iso | 0.72, the cut 0.7 | 0 | 1247 | 3 | 57 |
| plain-cut-iso | 0.64, the cut 0.7 | 0 | 4629 | 0 | 57 |
| plain-cut-iso | 0.50, the cut 0.7 (round 1) | 139 | 4780 | 0 | 57 |
| plain-cut-iso | 0.75, the cut 0.6 | 0 | 0 | 25 | 40 |
| plain-cut-iso | 0.64, the cut 0.5 | 0 | 0 | 23 | 24 |
| plain-cut-iso | 0.64, the cut half way to white | 0 | 0 | 89 | 151 |
| plain-cut-iso | 0.50, the cut half way to white | 0 | 0 | 89 | 151 |

(The joint has 19 to 48 near pixels at 0.88 and 0.80 too: faces of one body near the cut of another.)

**The colour of a cut by the entry of the palette**, and the word `colorName` gives it (the answer of `view_image` gives a cut as `#rrggbb`, not as a word):

| Entry | 0.7 (D82) | Its name | 0.6 | Its name | 0.5 | Its name | Half way to white | Its name | From the background, of 255 |
|---|---|---|---|---|---|---|---|---|---|
| blue | #375575 | blue | #2f4964 | dark blue | #273d54 | dark blue | #a7bcd3 | blue | 75 |
| orange | #a9631e | orange | #91551a | brown | #794716 | brown | #f9c795 | light orange | 98 |
| red | #9e3d3e | red | #873435 | red | #712c2d | red | #f0abac | pink | 75 |
| teal | #53807d | teal | #476e6b | teal | #3b5c59 | dark teal | #bbdbd9 | light teal | 55 |
| green | #3e7137 | green | #35612f | dark green | #2d5128 | dark green | #acd0a7 | green | 80 |
| yellow | #a68d32 | yellow | #8e792b | yellow | #776524 | yellow | #f6e4a4 | light yellow | 83 |
| purple | #7b5571 | purple | #6a4961 | purple | #583d51 | dark purple | #d8bdd0 | light purple | 55 |
| pink | #b36e75 | red | #995e64 | red | #804f54 | red | #ffced3 | pink | 38 |
| brown | #6d5243 | brown | #5e4639 | brown | #4e3b30 | brown | #cebaaf | brown | 72 |
| grey | #827b78 | grey | #706a67 | grey | #5d5856 | grey | #ddd8d6 | light grey | 33 |

**Looked at** (the bowl and the lid, cut, `iso` and from the front; the joint, cut, `iso`):

- *0.88, the cut 0.7* (D82, the internal reviewer's picture): the cut plainly darker than every face.
- *0.5 per colour, the cut 0.7* (the first design, the internal reviewer's picture): the inside is darker than the cut on one side and lighter on the other; the wall of the cut and the inner wall beside it merge.
- *0.75, the cut 0.7*: from `iso` the cut is darker on the left and one colour with the inner wall on the right, told by the line alone; from the front the right end of the pocket is the colour of the cut wall beside it.
- *0.75, the cut 0.6*: the cut plainly darker everywhere, in both views of the bowl and in the joint of eight bodies; the teeth of the threads show on it.
- *0.64, the cut 0.5*: the hollow plain; the cut very dark, the outlines of the teeth on it hard to see.
- *0.64, the cut half way to white*: the cut a pale band no face can be taken for; the lines on it the clearest of all. A cut then looks the other way round from every picture so far.

**The distances over the palette** (second round; computed). The two columns of distances above are of the bodies of each picture, the bowl in blue. Over the ten entries the cut at 0.6 lies 23 (brown) to 37 (orange) of 255 from the darkest face of its body at 0.75, and 69 for pink, where D82 has 28 to 45; and 40 to 115 from the colour of a line, where D82 has 57 to 141.

**Dark colours of a model** (second round; the measure and the rules third round). Four rules of the shade: D82's; a lowest shade of 0.75 by the name alone; the same with a face kept 16 from the colours of the lines; and kept 24. Counted: the pixels that are the colour of an edge (a line over all four of their samples), by what they are drawn over in the same picture without its lines: **a pure face** (an exact shade of a body, not under its floor), **a blend** (anything else: the rim of a cut, the border of two faces) or **a cut**; and of each, those within 12 of 255 of the colour of an edge in every byte: an edge that is hard to see.

*The bowl and the lid, cut, `iso`, in pairs of colours:*

| Colours | The lowest shade and the cut | The floors | The darkest face from an edge, of 255 | The cut from an edge | Weak pixels of edges over a pure face | Over a blend at a rim | Over a cut |
|---|---|---|---|---|---|---|---|
| the palette | D82: 0.88, the cut 0.7 | #4e79a7 0.88, #f28e2b 0.88 | 87, 175 | 57, 131 | 0 of 3239 | 0 of 2479 | 0 of 485 |
| the palette | 0.75 by the name alone, the cut 0.6 | #4e79a7 0.75, #f28e2b 0.75 | 65, 144 | 40, 107 | 0 of 3569 | 0 of 2149 | 0 of 485 |
| the palette | 0.75, a face 16 from a line, the cut 0.6 | #4e79a7 0.75, #f28e2b 0.75 | 65, 144 | 40, 107 | 0 of 3569 | 0 of 2149 | 0 of 485 |
| the palette | 0.75, a face 24 from a line, the cut 0.6 | #4e79a7 0.75, #f28e2b 0.75 | 65, 144 | 40, 107 | 0 of 3569 | 0 of 2149 | 0 of 485 |
| a dark housing | D82: 0.88, the cut 0.7 | #34495e 0.88, #555555 0.88 | 23, 37 | 6, 21 | 0 of 3497 | 5 of 2221 | 254 of 485 |
| a dark housing | 0.75 by the name alone, the cut 0.6 | #34495e 0.75, #555555 0.75 | 11, 26 | 7, 13 | 106 of 3816 | 423 of 1902 | 254 of 485 |
| a dark housing | 0.75, a face 16 from a line, the cut 0.6 | #34495e 0.81, #555555 0.75 | 16, 26 | 7, 13 | 0 of 3630 | 392 of 2088 | 254 of 485 |
| a dark housing | 0.75, a face 24 from a line, the cut 0.6 | #34495e 0.88, #555555 0.75 | 23, 26 | 7, 13 | 0 of 3653 | 137 of 2065 | 254 of 485 |
| navy and brown | D82: 0.88, the cut 0.7 | #2c3e50 0.88, #4b3621 0.88 | 10, 31 | 7, 37 | 114 of 3525 | 489 of 2193 | 254 of 485 |
| navy and brown | 0.75 by the name alone, the cut 0.6 | #2c3e50 0.75, #4b3621 0.75 | 5, 35 | 12, 40 | 1211 of 3651 | 379 of 2067 | 0 of 485 |
| navy and brown | 0.75, a face 16 from a line, the cut 0.6 | #2c3e50 0.88, #4b3621 0.75 | 10, 35 | 12, 40 | 183 of 3648 | 452 of 2070 | 0 of 485 |
| navy and brown | 0.75, a face 24 from a line, the cut 0.6 | #2c3e50 0.88, #4b3621 0.75 | 10, 35 | 12, 40 | 183 of 3648 | 452 of 2070 | 0 of 485 |
| slate and anthracite | D82: 0.88, the cut 0.7 | #708090 0.88, #404040 0.88 | 67, 18 | 42, 15 | 0 of 3505 | 5 of 2213 | 0 of 485 |
| slate and anthracite | 0.75 by the name alone, the cut 0.6 | #708090 0.75, #404040 0.79 | 48, 13 | 29, 22 | 0 of 3537 | 2 of 2181 | 0 of 485 |
| slate and anthracite | 0.75, a face 16 from a line, the cut 0.6 | #708090 0.75, #404040 0.84 | 48, 16 | 29, 22 | 0 of 3517 | 88 of 2201 | 0 of 485 |
| slate and anthracite | 0.75, a face 24 from a line, the cut 0.6 | #708090 0.75, #404040 0.88 | 48, 18 | 29, 22 | 0 of 3512 | 84 of 2206 | 0 of 485 |

*Not cut, `iso`* (so that what lies under an edge is a face), with how much shade the faces have: the brightness, as the mean of the three bytes, of the darkest and of the lightest pure face of the picture:

| Picture | The rule | The floors | Weak pixels of edges over a pure face | Over a blend at a rim | The brightness of the faces | From the darkest to the lightest |
|---|---|---|---|---|---|---|
| the bowl alone, slate | D82: 0.88 | #34495e 0.88 | 0 of 15389 | 0 of 2005 | 64 to 73 | 12 % |
| the bowl alone, slate | 0.75 by the name alone | #34495e 0.75 | 1852 of 15789 | 0 of 1605 | 55 to 73 | 24 % |
| the bowl alone, slate | 0.75, a face 16 from a line | #34495e 0.81 | 0 of 15707 | 0 of 1687 | 59 to 73 | 19 % |
| the bowl alone, slate | 0.75, a face 24 from a line | #34495e 0.88 | 0 of 15389 | 0 of 2005 | 64 to 73 | 12 % |
| the bowl and the lid lifted, slate and anthracite | D82: 0.88 | #34495e 0.88, #404040 0.88 | 0 of 12075 | 0 of 2014 | 56 to 73 | 23 % |
| the bowl and the lid lifted, slate and anthracite | 0.75 by the name alone | #34495e 0.75, #404040 0.79 | 1486 of 12406 | 12 of 1683 | 51 to 73 | 30 % |
| the bowl and the lid lifted, slate and anthracite | 0.75, a face 16 from a line | #34495e 0.81, #404040 0.84 | 0 of 12428 | 5 of 1661 | 54 to 73 | 26 % |
| the bowl and the lid lifted, slate and anthracite | 0.75, a face 24 from a line | #34495e 0.88, #404040 0.88 | 0 of 12075 | 0 of 2014 | 56 to 73 | 23 % |
| the bowl alone, navy | D82: 0.88 | #2c3e50 0.88 | 2251 of 15002 | 402 of 2392 | 55 to 62 | 12 % |
| the bowl alone, navy | 0.75 by the name alone | #2c3e50 0.75 | 9223 of 15608 | 473 of 1786 | 47 to 62 | 25 % |
| the bowl alone, navy | 0.75, a face 16 from a line | #2c3e50 0.88 | 2251 of 15002 | 402 of 2392 | 55 to 62 | 12 % |
| the bowl alone, navy | 0.75, a face 24 from a line | #2c3e50 0.88 | 2251 of 15002 | 402 of 2392 | 55 to 62 | 12 % |
| the plain part, slate | D82: 0.88 | #34495e 0.88 | 0 of 3528 | 0 of 1176 | 64 to 73 | 12 % |
| the plain part, slate | 0.75 by the name alone | #34495e 0.75 | 37 of 3623 | 0 of 1081 | 55 to 73 | 24 % |
| the plain part, slate | 0.75, a face 16 from a line | #34495e 0.81 | 0 of 3360 | 0 of 1344 | 59 to 73 | 19 % |
| the plain part, slate | 0.75, a face 24 from a line | #34495e 0.88 | 0 of 3528 | 0 of 1176 | 64 to 73 | 12 % |
| the tapped plate, slate | D82: 0.88 | #34495e 0.88 | 0 of 3326 | 0 of 1219 | 64 to 73 | 12 % |
| the tapped plate, slate | 0.75 by the name alone | #34495e 0.75 | 18 of 3406 | 0 of 1139 | 55 to 73 | 25 % |
| the tapped plate, slate | 0.75, a face 16 from a line | #34495e 0.81 | 0 of 3358 | 0 of 1187 | 59 to 73 | 19 % |
| the tapped plate, slate | 0.75, a face 24 from a line | #34495e 0.88 | 0 of 3326 | 0 of 1219 | 64 to 73 | 12 % |

- **By the name alone a dark body loses edges on its faces**: on the slate bowl alone 1 852 of 15 789 pixels of edges lie over a face within 12 of their colour, on the bowl with the lid lifted 1 486, where D82 has none. (The internal reviewer of the third round counted 2 156 and 1 736 by its own test of a pure face.)
- **Kept 16 or 24 from a line, there are none again**, in the four pictures in slate: by construction, since a face is then 16 or more from an edge. What differs is the shade the body keeps: **the slate bowl is 19 % from its darkest face to its lightest at 16, 12 % at 24 and by D82, 24 % by the name alone.** At 24 a slate body is drawn as D82 draws it.
- **A navy is D82's limit under every rule**: `#2c3e50` is 10 from an edge at 0.88 itself, so it is drawn from 0.88 with D82's 2 251 weak pixels at 16 and at 24, and 9 223 by the name alone.
- **What the second round counted in the cut pictures was not faces** (third round, the internal reviewer). Its "137 with the rule against 5" on the slate pair are blends at the rim of the cut, where the fill at 0.6 meets a face: over a pure face the counts are 0, 106, 0 and 0. The blends are 5 by D82, 423 by the name alone, 392 at 16 and 137 at 24: the cut of a slate at 0.6 is 7 from the colour of an edge, and a blend of it with a face stays near that colour unless the face is light. That is the outline of the cut of a dark body, weaker than D82 draws it under every rule, least so at 24: it goes with the next point.
- **The lines over the cut of a dark body are weak already in D82** (254 of 485 on the slate and grey pair, by every rule): the cut of a dark colour is near the colour of a line at 0.7 and at 0.6. The rule is of faces.
- **The measure does not see a grey**: of a neutral grey only the value 49 is within 12 of the colour of an edge in every byte. The row of slate and anthracite counts blends that happen to land on it.
- **Looked at**: in the second round, five of the cut pictures (the slate pair by three rules, navy and brown by two): they differ little to the eye; the teeth of the thread on the cut are hard to read in all of them. In the third, the slate bowl alone by the name alone, at 16 and at 24 (the internal reviewer's pictures) and the plain part in slate at 16 and at 24 (this run's): at 24 the bowl is the disc with a ring that D82 draws; at 16 the pocket is darker on its right, the left side of the plain part and the side of its boss are a shade darker than its top, and every edge is drawn. The pictures differ less than the counts.
- **No distance but these was drawn.** The grid was counted at 13, 20 and 32 as well (M).

### P. A view of a detail by the rasteriser of D82

The camera of a detail as the revised design has it (`detailCamera` of the spike): the three vectors of the fitted view, the span over the width as the scale, and its middle built in the basis of the camera: across the view where the point is, along it where the fitted camera has its middle. (Second round: the first revision moved the point along the view to that depth, `at + along · back`, which reads the depth of the point and loses its last bits. The tables below were drawn again with the middle in the basis; no count in them changed.)

**The allowance of a line.** D82 lets a line (and a fill) lie a thousandth of the size of the model behind the faces about it. In the fitted views of the ten requests below that is 1.5 to 2.2 samples of depth at 800 by 600 (3.0 to 4.3 at 1600 by 1200; second round: request by request in the table after the next); in a detail it is many. Three rules, each drawn: D82's; that of the first design (a thousandth of the smaller of the diagonals of the model and of the picture in millimetres); and **two samples of depth** (one pixel as millimetres; not more than D82's, not less than a millionth of the model). 23 details of four models at two sizes; the lines are walked only where they can land in the picture in all three, which changes no pixel.

| Detail | Span mm | D82's allowance in samples, 800 × 600 | 1600 × 1200 | Pixels: D82 against two samples, 800 × 600 | 1600 × 1200 | The first design against two samples, 1600 × 1200 | Pixels changed by the rule of the border, 800 × 600 | 1600 × 1200 | Draw ms, 800 × 600 | 1600 × 1200 |
|---|---|---|---|---|---|---|---|---|---|---|
| threads-seated | 16 | 13.2 | 26.3 | 0 | 3 | 0 | 41 | 47 | 146 | 478 |
| threads-seated | 4 | 52.7 | 105.3 | 5 | 9 | 0 | 0 | 0 | 180 | 634 |
| threads-seated | 1 | 210.7 | 421.3 | 0 | 0 | 0 | 0 | 0 | 167 | 604 |
| threads-collide | 16 | 13.2 | 26.3 | 0 | 0 | 0 | 55 | 59 | 150 | 487 |
| threads-collide | 4 | 52.7 | 105.3 | 0 | 0 | 0 | 0 | 0 | 186 | 662 |
| threads-collide | 1 | 210.7 | 421.3 | 0 | 0 | 0 | 0 | 0 | 166 | 607 |
| bowl-wall-iso | 16 | 12.0 | 24.0 | 0 | 0 | 0 | 12 | 13 | 182 | 698 |
| bowl-wall-iso | 4 | 48.0 | 96.0 | 0 | 0 | 0 | 13 | 12 | 210 | 829 |
| bowl-wall-front | 16 | 12.0 | 24.0 | 0 | 0 | 0 | 41 | 41 | 54 | 190 |
| bowl-wall-front | 4 | 48.0 | 96.0 | 0 | 4 | 0 | 10 | 8 | 51 | 181 |
| tapped-cosmetic-cut | 30 | 7.9 | 15.7 | 0 | 0 | 0 | 0 | 0 | 238 | 908 |
| tapped-cosmetic-cut | 10 | 23.6 | 47.1 | 0 | 0 | 0 | 2 | 2 | 309 | 1217 |
| tapped-cosmetic-cut | 4 | 58.9 | 117.8 | 0 | 0 | 0 | 0 | 0 | 304 | 1221 |
| tapped-modelled-cut | 30 | 7.9 | 15.7 | 9 | 51 | 5 | 0 | 0 | 193 | 712 |
| tapped-modelled-cut | 10 | 23.6 | 47.1 | 44 | 85 | 0 | 14 | 17 | 256 | 958 |
| tapped-cosmetic-top | 20 | 11.8 | 23.6 | 0 | 0 | 0 | 0 | 0 | 115 | 445 |
| tapped-cosmetic-top | 8 | 29.5 | 58.9 | 0 | 0 | 0 | 0 | 0 | 96 | 362 |
| tapped-cosmetic-iso | 20 | 11.8 | 23.6 | 62 | 123 | 0 | 52 | 75 | 180 | 705 |
| tapped-cosmetic-iso | 8 | 29.5 | 58.9 | 153 | 327 | 0 | 24 | 26 | 179 | 712 |
| chamfer-iso | 8 | 19.8 | 39.6 | 0 | 0 | 0 | 5 | 5 | 84 | 336 |
| chamfer-iso | 2 | 79.2 | 158.4 | 0 | 0 | 0 | 4 | 5 | 67 | 265 |
| chamfer-front | 8 | 19.8 | 39.6 | 0 | 0 | 0 | 0 | 0 | 31 | 122 |
| chamfer-front | 2 | 79.2 | 158.4 | 0 | 0 | 0 | 0 | 0 | 72 | 288 |

The allowance of D82 in the **fitted** view of each of these requests, in samples of depth (second round): what D82 was looked at with.

| Request | 800 × 600 | 1600 × 1200 |
|---|---|---|
| threads-seated | 2.2 | 4.3 |
| threads-collide | 2.2 | 4.3 |
| bowl-wall-iso | 1.8 | 3.6 |
| bowl-wall-front | 2.2 | 4.3 |
| tapped-cosmetic-cut | 1.5 | 3.0 |
| tapped-modelled-cut | 1.5 | 3.0 |
| tapped-cosmetic-top | 1.8 | 3.5 |
| tapped-cosmetic-iso | 1.5 | 3.0 |
| chamfer-iso | 1.5 | 3.0 |
| chamfer-front | 1.8 | 3.6 |

- **34 of the 46 details are the same picture by D82's allowance and by two samples; 12 differ by 3 to 327 pixels.** At 800 by 600 the first design's rule is two samples (no pixel differs in any of the 23); at 1600 by 1200 it is four, and one detail differs by 5 pixels.
- **Looked at where they differ** (the cosmetic hole of the tapped plate from `iso`, 8 mm across): by D82's allowance a stub of the helix shows through the top face of the plate beside the hole; by two samples it is gone. The change is small and in the right direction.
- **The border.** D82 counts a neighbour of a line that lies outside the picture as the background, the farthest there is, so a hidden line that reaches the border shows there as a tick of one or two pixels: 0 to 75 pixels of a picture. Seen along the lower border of the same detail of the tapped plate, and gone with the neighbours outside the picture left out of the nine. No fitted view has a body at its border.
- **The time of a detail**: 31 to 309 ms at 800 by 600 and 122 to 1 221 ms at 1600 by 1200, nearly all of it the faces (19 to 287 ms and 71 to 1 151 ms; the lines 0 to 33 ms, the fills 0 to 76 ms). The slowest are the details of the plate with holes, whose flat faces are long thin triangles, each walked over the whole picture. The whole views of the same models take 45 to 364 ms at 800 by 600 (K, Q). The details of an assembly are below.
- **Looked at**, drawn with the rules of the revised design: the threads of the bowl and the lid seated, 16 mm across (flank beside flank with the clearance between, the lid's faces behind the gap in orange); the same with the default phase (the outline of each body inside the colour of the other); the same seated 4 mm across (the gap is a band 60 pixels wide, and the edges of the flanks are visibly broken lines: the flats of the mesh); the cosmetic hole 8 mm across (the two turns of its helix in the bore; the rim of the hole is a polygon); the threaded wall of the bowl against the background, 24 mm across (the profile of the thread).

**The lines by the span.** D82 walks every segment sample by sample over its whole length on the screen and throws away the samples outside the picture. The threads of the bowl and the lid, cut, 800 by 600, a detail on a flank of the bowl's thread in the plane of the cut ([-39.2980, 0, 30.8912]); "clipped" walks, of D82's own walk of the whole segment, only the steps that can land in the picture or within the reach of a line of it: the range of the index of a step, not a segment cut to new ends (second round: `agy` computed that a slanted line cut to the picture by hand differs from the whole walk on 770 samples).

| Span mm | Steps as D82 walks | Lines ms | Steps clipped | Lines ms | Faces ms | Fills ms |
|---|---|---|---|---|---|---|
| 133 | 57 839 | 24 | 46 762 | 20.6 | 37 | 1.5 |
| 16 | 401 948 | 6 | 27 763 | 4.6 | 99 | 8.3 |
| 2 | 3 141 816 | 20 | 4109 | 1.5 | 205 | 18.7 |
| 0.5 | 12 535 409 | 75 | 2426 | 1.3 | 352 | 13.3 |
| 0.1 | 62 634 539 | 369 | 1206 | 0.7 | 368 | 12.3 |
| 0.02 | 313 130 090 | 1843 | 1206 | 0.8 | 358 | 13.0 |
| 0.005 |  |  | 1207 | 0.8 | 360 | 13.7 |

- The steps as D82 walks them grow as one over the span: 1.8 s of lines at 0.02 mm, and no end below. Clipped, the lines take a millisecond at any span of 0.1 mm or less. **The pictures are the same bytes** at every span down to 0.02 mm (the walk was not run below).
- The faces take about 350 ms at every span of 0.5 mm or less: the box of a triangle is clipped to the picture already.
- **Looked at**: the detail 0.1 mm across. Two colours and one line between them: true, and of no use.

**The fill of a cut against the faces it bounds, by the span.** The query `section` drops a point of a loop that lies within the precision of the coordinates of the line of its neighbours (a millionth of the largest coordinate: 0.044 µm for this model, 0.1 µm at 100 mm), so at a pixel of that size the outline of a fill may stand off the faces. The prototype counts the samples of a cut both ways (C); the same place:

| Span mm | A pixel in µm | By both | By the loops alone | By the back faces alone | Apart, in pixels across the outline |
|---|---|---|---|---|---|
| 16 | 20.000 | 598 489 | 0 | 0 | 0.00 |
| 1 | 1.250 | 1 376 607 | 0 | 0 | 0.00 |
| 0.3 | 0.375 | 960 000 | 0 | 0 | 0.00 |
| 0.1 | 0.125 | 960 000 | 0 | 0 | 0.00 |
| 0.03 | 0.037 | 960 000 | 0 | 0 | 0.00 |
| 0.01 | 0.013 | 960 000 | 0 | 0 | 0.00 |
| 0.003 | 0.004 | 960 000 | 0 | 0 | 0.00 |

At this place the two agree to the sample down to a pixel a tenth of the precision. It is one place, the middle of a straight flank, where no point was dropped: the limit is computed, not found. (Second round, the internal reviewer: it is also a place that cannot show the limit. On a body of revolution cut through its axis the loops are off the faces by about a millionth of a millimetre; the outline stands off by the precision over the tangent of the angle between the face and the plane of the cut, six times the precision for a face at 10°.)

**The point moved along the view.** Two boxes with their tops in one plane, the first drawn blue, the second red; a detail on that plane, with the point on it, 0.000002 mm behind it and 90 mm behind it along the view. No pixel of the second body should show over the shared plane. The count of pixels where it does, of 480 000 (the rows with the point on the plane, and with it 0.000002 mm behind at spans of 16 to 0.3 mm, are all 0 and left out):

| View | Span mm | The point moved along the view, mm | The first design: the middle at the point, the tie by the picture | The middle at the point, the tie by the model | The revised design: the middle on the line of sight, the tie by the model |
|---|---|---|---|---|---|
| iso | 16 | -90 | 0 | 0 | 0 |
| iso | 2 | -90 | 140 800 | 0 | 0 |
| iso | 1 | -90 | 189 600 | 0 | 0 |
| iso | 0.3 | -90 | 399 200 | 0 | 0 |
| iso | 0.01 | 0 | 0 | 0 | 0 |
| iso | 0.01 | -0.000002 | 0 | 0 | 0 |
| iso | 0.01 | -90 | 420 000 | 0 | 0 |
| top | 16 | -90 | 0 | 0 | 0 |
| top | 2 | -90 | 0 | 0 | 0 |
| top | 1 | -90 | 0 | 0 | 0 |
| top | 0.3 | -90 | 0 | 0 | 0 |
| top | 0.01 | 0 | 0 | 0 | 0 |
| top | 0.01 | -0.000002 | 0 | 0 | 0 |
| top | 0.01 | -90 | 0 | 0 | 0 |

- **The case of the internal reviewer is reproduced to the pixel** (140 800, 189 600, 399 200): with `SAME_DEPTH` by the size of the picture and the middle of the camera 90 mm from the faces, the rounding of a depth in 32 bits is larger than the tie, and the two bodies band.
- With the tie by the size of the model there is none, wherever the middle stands; with the middle on the line of sight the depths do not depend on the point at all.
- The case of `codex` (a flip of colour when the point moves by 0.000002 mm at a span of 0.01 mm) did not show on this model under any of the three rules.

**The same bytes?** (Second round: `agy` and Opus.) The table above counts the pixels of the second body with no line drawn. With the edges of the two boxes drawn and the whole picture compared with that of the point not moved, of 480 000 pixels:

| View | The point | Span mm | Moved by −0.000002 mm | −90 mm | 300 mm | 1 000 000 mm |
|---|---|---|---|---|---|---|
| iso | inside the face | 16 | 0 | 0 | 0 | 0 |
| iso | inside the face | 1 | 0 | 0 | 0 | 0 |
| iso | on a corner | 16 | 1 | 0 | 0 | 2 |
| iso | on a corner | 1 | 1 | 0 | 0 | 2 |
| top | inside the face | 16 | 0 | 0 | 0 | 0 |
| top | inside the face | 1 | 0 | 0 | 0 | 0 |
| top | on a corner | 16 | 0 | 0 | 0 | 0 |
| top | on a corner | 1 | 0 | 0 | 0 | 0 |
| front | inside the face | 16 | 0 | 0 | 0 | 0 |
| front | inside the face | 1 | 0 | 0 | 0 | 0 |
| front | on a corner | 16 | 0 | 0 | 0 | 0 |
| front | on a corner | 1 | 0 | 0 | 0 | 0 |

- **With the point inside a face no pixel changes**, in any view, for any move along the view, to a kilometre.
- **From the top and from the front nothing changes on a corner either**: along an axis the middle of the camera is the same numbers, since the depth of the point is not read.
- **In `iso`, with the point on a corner, one or two pixels change.** The corner lands on the boundary of four samples, the direction of `iso` is not exact in a double, and the last bit of the middle decides the sample of the line. (`agy` counted 1 to 600 pixels with the formula of the first revision.) "The same camera" is exact in the six views along an axis and to rounding in `iso`; a test of bytes aims inside a face.

**The bodies the frame does not reach** (second round: internal 3, Opus 2, `agy` 2 and 7). The first revision took them out of the model of a detail, which moves the size of the model (and so the two tolerances) and the bodies the camera reads with the frame. Twelve details of the joint of eight bodies at 800 by 600, each drawn with every body of the request and with only the bodies whose box the frame reaches (the frame grown by a pixel, the box by a hundredth of the radius of a cosmetic thread); the camera and the size of the model those of the whole request in both:

| View | The point | Span mm | Bodies drawn | Reached by the frame | Of them with any of their shape in the frame | Pixels that differ without the bodies not reached | Every body, ms | The reached, ms |
|---|---|---|---|---|---|---|---|---|
| iso | the rim of the housing | 20 | 8 of 8 | 5 | 3 | 0 | 174 | 169 |
| iso | the rim of the housing | 4 | 8 of 8 | 4 | 2 | 0 | 200 | 185 |
| iso | the middle of the top | 20 | 8 of 8 | 8 | 7 | 0 | 346 | 342 |
| iso | the middle of the top | 4 | 8 of 8 | 7 | 5 | 0 | 407 | 406 |
| cut, iso | the rim of the housing | 20 | 7 of 8 | 5 | 3 | 0 | 315 | 310 |
| cut, iso | the rim of the housing | 4 | 7 of 8 | 4 | 2 | 0 | 368 | 340 |
| cut, iso | the middle of the top | 20 | 7 of 8 | 7 | 6 | 0 | 706 | 691 |
| cut, iso | the middle of the top | 4 | 7 of 8 | 6 | 5 | 0 | 883 | 900 |
| top | the rim of the housing | 20 | 8 of 8 | 3 | 3 | 0 | 53 | 50 |
| top | the rim of the housing | 4 | 8 of 8 | 2 | 2 | 0 | 45 | 41 |
| top | the middle of the top | 20 | 8 of 8 | 8 | 7 | 0 | 97 | 99 |
| top | the middle of the top | 4 | 8 of 8 | 5 | 3 | 0 | 73 | 74 |

- **No pixel differs, and no time is saved** (one run each: 28 ms less to 17 ms more, which is the spread of a run). The box of a triangle is clipped to the picture already, and a line is walked only where it can land. So the model of a detail stays that of the whole request, and `reachedBy` only says what the answer lists.
- **A body reached need not show**: of the 2 to 8 bodies whose box is in the frame, 2 to 7 show a pixel when drawn alone in it (the internal reviewer counted the pixels of the whole picture: in 120 details 158 of 391 listed bodies had one).
- **A detail of an assembly costs more than the whole view**: 45 to 407 ms not cut, 315 to 883 ms cut, where the whole joint takes 194 and 364 ms (Q). Fewer triangles, each walked over more of the picture, where faces lie over each other.

### Q. A cut: the triangles that are cut away whole

`agy` asked whether the slowness of cut views in D82 is a missing early exit and not the walk of the box. D82's `triangle` walks the box of every triangle and skips a sample that is cut away; a triangle whose three corners are cut away has no other samples. One line leaves it out. The pictures are the same bytes with and without it (asserted on every row below).

| Picture | Size | Samples tested by D82 | With those triangles left out | D82 ms | Left out ms | The same view not cut, D82 ms | The prototype (a scan by rows), cut, ms |
|---|---|---|---|---|---|---|---|
| plain-cut-iso | 800x600 | 13 416 935 | 10 139 571 | 59 | 47 | 45 | 57 |
| bowl-cut-iso | 800x600 | 71 219 612 | 67 298 341 | 182 | 169 | 112 | 62 |
| bowl-cut-front | 800x600 | 12 320 385 | 6 166 815 | 84 | 63 | 61 | 61 |
| tapped-cut-iso | 800x600 | 28 574 415 | 24 180 593 | 87 | 78 | 58 | 55 |
| joint-cut-top | 800x600 | 20 609 446 | 14 647 872 | 136 | 117 | 65 | 93 |
| joint-cut-iso | 800x600 | 167 919 470 | 142 121 842 | 364 | 305 | 194 | 86 |
| bowl-seated-cut-1600 | 1600x1200 | 44 990 161 | 22 525 025 | 297 | 205 | 191 | 292 |
| tapped-cut-front-1600 | 1600x1200 | 5 017 763 | 3 231 400 | 107 | 97 | 86 | 257 |
| joint-cut-iso-1600 | 1600x1200 | 660 844 979 | 561 272 785 | 1401 | 1147 | 759 | 334 |

Plates of 100 by 100 stacked and seen from the top at 1600 by 1600, the case D82 records as its worst (7.5 s not cut and 16.3 s with a cut for a hundred, on its machine):

| Plates | Cut | D82 ms | Left out ms | The prototype ms |
|---|---|---|---|---|
| 10 | not cut | 954 | 959 | 359 |
| 10 | cut across the stack, the upper half away | 1481 | 1086 | 455 |
| 10 | cut along the stack, half of every plate away | 1379 | 1357 | 484 |
| 100 | not cut | 8326 | 8323 | 1820 |
| 100 | cut across the stack, the upper half away | 12 274 | 7843 | 1974 |
| 100 | cut along the stack, half of every plate away | 12 315 | 12 288 | 3006 |

- **The early exit is right and small**: 7 to 31 % of a cut view of a real model in this run (3 to 23 % in the run of the first revision, 8 to 36 % in a single run of the internal reviewer: the saving is of the size of the spread between runs on the smaller views), a third of a stack with half its plates cut away, nothing where every triangle is crossed. "Cut away" is the test D82 makes of a sample, `side < 0`, at each of the three corners.
- **It is not what makes a cut slow.** A cut view costs D82 1.2 to 2.1 times the same view not cut, because the faces turned from the camera are drawn too; and where faces lie over each other the walk of the box costs two to five times a scan by rows, cut or not (364 against 86 ms, 1.4 s against 0.33 s, 12.3 s against 3.0 s; the stack cut across, 12.3 s against 2.0 s, is six times, and four with the triangles cut away left out).

### R. What scenario 20 would assert, on the pictures as the operation draws them

**The area of a cut by its pixels.** A and K counted the colour of a cut in a picture with the lines left out of the model, on a rectangle: 1115.8 against 1116.1 mm². No call of `view_image` draws that. From the front, as the operation draws it, against the area and the length of the outline of the query `section` (the larger size of the last three models from the full run):

| Model | Body | Size | Section mm² | Its outline mm | Without the lines | As the operation draws it | The strip lost, in pixels of the outline |
|---|---|---|---|---|---|---|---|
| bowl and lid | bowl | 800x600 | 447.9 | 319.0 | -2.42 % | -8.74 % | 1.00 |
| bowl and lid | lid | 800x600 | 348.2 | 225.8 | -1.84 % | -6.90 % | 0.87 |
| bowl and lid | bowl | 1600x1200 | 447.9 | 319.0 | -1.13 % | -3.97 % | 0.91 |
| bowl and lid | lid | 1600x1200 | 348.2 | 225.8 | -0.24 % | -4.06 % | 1.02 |
| plain part | plate | 800x600 | 1116.1 | 285.7 | -0.03 % | -2.85 % | 1.00 |
| plain part | plate | 1600x1200 | 1116.1 | 285.7 | -0.02 % | -1.43 % | 1.01 |
| tapped plate | plate | 800x600 | 1045.9 | 300.4 | -0.14 % | -4.86 % | 1.01 |
| tapped plate | plate | 1600x1200 | 1045.9 | 300.4 | -0.06 % | -2.46 % | 1.03 |
| joint | motor | 800x600 | 2385.0 | 233.0 | -0.46 % | -1.62 % | 1.08 |
| joint | plate | 800x600 | 371.1 | 208.4 | 0.03 % | -7.79 % | 0.91 |
| joint | sun | 800x600 | 349.5 | 154.1 | -2.24 % | -5.86 % | 0.87 |
| joint | planet | 800x600 | 225.4 | 85.6 | -1.46 % | -5.12 % | 0.88 |
| joint | housing | 800x600 | 947.2 | 440.3 | -1.38 % | -7.07 % | 1.00 |
| joint | carrier | 800x600 | 362.5 | 155.0 | 0.49 % | -5.80 % | 0.89 |
| joint | motor | 1600x1200 | 2385.0 | 233.0 | -0.30 % | -0.75 % | 1.01 |
| joint | plate | 1600x1200 | 371.1 | 208.4 | -0.98 % | -3.41 % | 0.79 |
| joint | sun | 1600x1200 | 349.5 | 154.1 | -0.49 % | -3.41 % | 1.01 |
| joint | planet | 1600x1200 | 225.4 | 85.6 | -0.43 % | -3.30 % | 1.14 |
| joint | housing | 1600x1200 | 947.2 | 440.3 | -0.40 % | -3.15 % | 0.89 |
| joint | carrier | 1600x1200 | 362.5 | 155.0 | -0.72 % | -2.46 % | 0.75 |

- **As drawn, the colour of a cut is 0.8 to 8.7 % short of the area**: the outline of a cut is a line three samples wide over its rim, half of it inside the fill, and a pixel is the colour of the cut only where all four of its samples are. What is lost is **a strip along the outline 0.87 to 1.03 pixels wide** on the bowl, the lid, the plain part and the tapped plate at both sizes, and 0.75 to 1.14 on the six bodies of the joint.
- Without the lines a slanted outline still loses up to 0.4 of a pixel (its pixels are blends); a rectangle on the grid of the pixels loses none, which is why A and K came out within three parts in ten thousand.
- With a lowest shade of 0.75 and the cut at 0.7 the strip is the same to its second decimal in every row: no face has the colour of a cut exactly (O).
- The same view of the bowl and the lid not cut, as the operation draws it (with its lines, whose pixels are blends), at a lowest shade of 0.75: no pixel has the colour a cut of either body would have, at 0.6 of its colour or at 0.7.

**The threads 16 mm across: do the two cuts keep apart?** Along every row of the detail, the fewest pixels between a pixel in the colour of the cut of the bowl and one in the colour of the cut of the lid:

| The lid | Rows with both cuts | The fewest pixels between them | Rows with 4 pixels or fewer between | The query `interference` |
|---|---|---|---|---|
| seated | 498 | 17 | 0 | no pair |
| the default phase | 498 | 2 | 179 | one pair: 322 mm³, 0.49 mm deep |

The clearance of the lid's thread, 0.3 mm, is 15 pixels at 0.02 mm a pixel; with the halves of two outlines, 17. Colliding, one outline lies between the two colours.

**The silhouette of a thread.** The bowl alone from the front, 24 mm across 800 pixels (0.03 mm a pixel), the point on its threaded wall: the first pixel of a row that is not background. On the thread it runs from column 399 to 431, 0.96 mm (the depth of the thread is 0.94 mm); on the plain wall (z from 22 to 26) it is column 400 in every row. **The count of turns** (second round): a window of 3.17 pitches, as the first revision took (z from 29 to 38.5), counts 3 or 4 crossings outwards by its phase, Opus computed; over three whole pitches (29 to 38) it is 3 wherever the window starts. Counted: 3 over 29 to 38, and 3 over 29 to 38.5, 29.7 to 38.7 and 28.6 to 38.1 as well.

**The hollow, by points of the model** (second round: Opus 1, internal 8). N takes fixed pixels, which are checked nowhere to be faces: a pixel on a line or on the background would pass or fail whatever the shade. Here the test finds its pixels through the camera of the picture (`fittedCamera`, as the server builds it): five points on the inner wall of the pocket (radius 37, z = 30) on the side away from the camera, and five on the outer wall under the thread (radius 40, z = 14) on the side of the camera, spread about the axis by the angle of the first column. At 800 by 600 and 25° the points of the pocket land at (614, 149), (518, 116), (399, 104), (281, 116), (185, 149) and those of the wall at (168, 426), (272, 462), (399, 475), (527, 462), (631, 426). **Every one of the ten pixels is an exact shade of the colour of the bowl** (a factor exists that gives its three bytes), at every floor, spread and size tried. The columns of brightness are the mean of the three bytes; the pair and the last column are by the factors (the shade of a pixel, as the assertion compares them). The spreads other than 25°, the floors 0.78 and 0.77 and the last column are of the third round:

| The points apart | Floor | The pocket, sorted | The outer wall, sorted | The median of the pocket under the lightest of the wall | The darkest of the pocket under it | The pocket on its dark side under the wall below it, by the factors | A point of the pocket against the point of the wall at its angle: the largest difference of the two factors |
|---|---|---|---|---|---|---|---|
| 25° | 0.88 | 108 111 114 115 115 | 108 111 114 115 115 | 1.2 % | 6.4 % | 6.03 %; the other side 6.03 % the other way | 0.000 |
| 25° | 0.80 | 99 104 109 111 111 | 99 104 109 111 111 | 2.1 % | 11.1 % | 10.76 %; the other side 10.30 % the other way | 0.004 |
| 25° | 0.78 | 97 102 107 109 110 | 97 102 107 109 110 | 2.1 % | 11.9 % | 11.68 %; the other side 11.68 % the other way | 0.001 |
| 25° | 0.77 | 95 102 107 109 109 | 96 102 107 109 109 | 2.1 % | 12.5 % | 12.24 %; the other side 11.87 % the other way | 0.003 |
| 25° | 0.75 | 93 100 105 108 108 | 94 100 105 108 108 | 2.8 % | 14.2 % | 13.79 %; the other side 13.01 % the other way | 0.007 |
| 25° | 0.64 | 80 90 98 101 102 | 81 90 98 101 102 | 3.6 % | 21.0 % | 20.47 %; the other side 20.19 % the other way | 0.003 |
| 20° | 0.88 | 110 112 114 115 115 | 110 112 114 115 115 | 1.2 % | 4.9 % | 4.84 %; the other side 4.84 % the other way | 0.002 |
| 20° | 0.80 | 101 105 109 111 111 | 102 105 109 111 111 | 2.1 % | 8.7 % | 8.81 %; the other side 8.48 % the other way | 0.003 |
| 20° | 0.75 | 96 101 105 108 108 | 96 101 105 108 108 | 2.8 % | 11.4 % | 11.45 %; the other side 10.95 % the other way | 0.004 |
| 20° | 0.64 | 85 92 98 101 102 | 85 92 98 101 102 | 3.9 % | 17.0 % | 17.02 %; the other side 17.02 % the other way | 0.003 |
| 22.5° | 0.88 | 109 112 114 115 115 | 109 112 114 115 115 | 1.2 % | 5.5 % | 5.46 %; the other side 5.46 % the other way | 0.000 |
| 22.5° | 0.80 | 100 105 109 111 111 | 100 105 109 111 111 | 2.1 % | 9.9 % | 9.93 %; the other side 9.93 % the other way | 0.000 |
| 22.5° | 0.75 | 94 100 105 108 108 | 95 100 105 108 108 | 2.8 % | 12.7 % | 12.61 %; the other side 12.14 % the other way | 0.004 |
| 22.5° | 0.64 | 83 91 98 102 102 | 83 91 98 102 102 | 3.6 % | 18.7 % | 18.77 %; the other side 18.77 % the other way | 0.003 |
| 27.5° | 0.88 | 107 111 114 115 115 | 108 111 114 115 115 | 1.2 % | 6.9 % | 6.49 %; the other side 6.22 % the other way | 0.003 |
| 27.5° | 0.80 | 98 104 109 110 111 | 98 104 109 110 111 | 2.1 % | 12.0 % | 11.32 %; the other side 10.99 % the other way | 0.003 |
| 27.5° | 0.75 | 92 100 105 107 108 | 92 99 105 107 108 | 2.8 % | 15.1 % | 14.47 %; the other side 14.11 % the other way | 0.007 |
| 27.5° | 0.64 | 78 89 98 101 102 | 79 89 98 101 102 | 3.6 % | 23.3 % | 22.55 %; the other side 21.76 % the other way | 0.006 |
| 30° | 0.88 | 107 111 114 115 115 | 107 111 114 115 115 | 1.2 % | 6.9 % | 6.49 %; the other side 6.49 % the other way | 0.004 |
| 30° | 0.80 | 98 104 109 110 111 | 98 103 109 110 111 | 2.1 % | 12.0 % | 10.97 %; the other side 10.97 % the other way | 0.006 |
| 30° | 0.75 | 92 99 105 107 108 | 92 99 105 107 108 | 2.8 % | 15.1 % | 14.16 %; the other side 14.16 % the other way | 0.000 |
| 30° | 0.64 | 78 89 98 100 102 | 78 88 98 100 102 | 3.9 % | 23.5 % | 21.65 %; the other side 21.65 % the other way | 0.007 |
| 32.5° | 0.88 | 107 111 114 114 115 | 107 111 114 114 115 | 1.2 % | 6.9 % | 5.88 %; the other side 6.23 % the other way | 0.003 |
| 32.5° | 0.80 | 98 103 109 109 111 | 98 103 109 109 111 | 2.1 % | 12.0 % | 10.39 %; the other side 10.67 % the other way | 0.003 |
| 32.5° | 0.75 | 92 98 105 106 108 | 92 99 105 106 108 | 2.8 % | 15.1 % | 13.54 %; the other side 13.54 % the other way | 0.005 |
| 32.5° | 0.64 | 78 88 98 99 102 | 78 88 98 99 102 | 3.9 % | 23.5 % | 20.96 %; the other side 21.36 % the other way | 0.004 |
| 35° | 0.88 | 107 110 114 114 115 | 107 110 114 114 115 | 1.2 % | 6.9 % | 5.88 %; the other side 5.88 % the other way | 0.002 |
| 35° | 0.80 | 98 102 109 109 111 | 98 103 108 109 111 | 2.1 % | 12.0 % | 9.65 %; the other side 10.09 % the other way | 0.004 |
| 35° | 0.75 | 92 97 105 105 108 | 92 98 105 105 108 | 2.8 % | 15.1 % | 12.85 %; the other side 12.85 % the other way | 0.002 |
| 35° | 0.64 | 78 87 98 98 102 | 78 87 97 98 102 | 3.9 % | 23.5 % | 19.96 %; the other side 20.44 % the other way | 0.005 |
| 40° | 0.88 | 110 114 115 120 120 | 107 110 113 114 115 | 0.0 % | 4.9 % | 4.84 %; the other side 4.84 % the other way | 0.101 |
| 40° | 0.80 | 101 109 111 118 118 | 98 102 107 109 111 | 0.0 % | 8.7 % | 8.81 %; the other side 8.48 % the other way | 0.167 |
| 40° | 0.75 | 96 105 108 117 117 | 92 96 103 105 108 | 0.0 % | 11.4 % | 11.45 %; the other side 10.95 % the other way | 0.207 |
| 40° | 0.64 | 85 98 102 115 115 | 78 85 95 98 102 | 0.0 % | 17.0 % | 17.02 %; the other side 17.02 % the other way | 0.301 |

- **The median says nothing** (the internal reviewer asked for it in place of the darkest): a point of the pocket and the point of the wall at the same angle have the same normal, so the two sets are the same shades, and their medians are 1 to 4 % apart at any floor.
- **What reads as a hollow is the pair**: the points land on opposite sides of the picture, so where the pocket is darkest the wall below it is lightest. That difference is 6.0 % by D82, 10.8 % at a lowest shade of 0.80, 13.8 % at 0.75 and 20.5 % at 0.64, and the other side of the picture has it the other way round (6.0, 10.3, 13.0, 20.2 %).
- **The same at 400 by 300 and at 1600 by 1200**, to the tenth of a per cent: it is a measure of the shade, not of the mesh or of the size.
- **A threshold of 12 %** is the most two faces of a body can differ by under D82 (1 − 0.88; 12.1 % with the rounding of a byte, Opus computed). 0.80 does not pass it (10.8 %); 0.75 passes by 1.8 points here.
- **The margin and the window** (third round, the internal reviewer; reproduced). The assertion passes from a lowest shade of 0.77 down (12.24 %) and fails at 0.78 (11.68 %). It passes for points 22.5° to 35° from each other (12.61 % and 12.85 %; 14.47 % at 27.5°) and fails at 20° and at 40° (11.45 %). The reviewer drew it at eight sizes and five chord tolerances: 40 of 40 pass at 0.75, between 13.01 % (chord 0.05 and 0.1) and 13.79 % (0.01): the mesh moves the pair by one step of a byte, and the true cylinder gives 13.53 %. So the margin is 1.0 to 1.8 points.
- **Which face** (third round). "A shade of the bowl" does not say that a pixel is on a round wall: with the points 40° apart the outermost of the pocket land on another face and are still shades of the bowl. A point of the pocket and the point of the wall at the same angle share a normal, so their two factors agree: within 0.007 at every spread from 20° to 35° and every floor here (0.008 at most in the reviewer's 160 pictures), and 0.10 to 0.30 apart at 40°. The scenario asserts that they agree within 0.01.

## Not measured

- A picture drawn by the view of the app beside the same request drawn by the server. A session of design may not start the app, so what the app's own shading shows of a hollow, of a detail and of a cut at 0.6 of its colour is not known here; D43 ran it in a browser on a plate and on the joint.
- A view of a detail drawn by `rasterPicture` itself: it fits its camera. The details of P are drawn by a copy of it given a camera; those of I by the prototype.
- A place where the query `section` dropped a point of a loop, seen so close that the outline of the fill stands off the faces (P measured one place, where it does not).
- A detail of the joint at 1600 by 1200 (P has it at 800 by 600: up to 0.9 s cut; four times the samples would be about 3.5 s).
- Two small bodies drawn alone far from the origin, whose faces share a plane only to the rounding of a coordinate: a limit of D82 that Opus computed in the second round (design, "Known limits").
- A distance of the rule of the lines other than 16 and 24 in a picture; a teal part with a cosmetic thread drawn by the rule (the helix is in the rule by a computation over the grid, M); the measure of a weak edge does not see a grey (O).
- A model made to break the rule that hides a line, in a fitted view or in a detail, or the threshold of the outline: a thin plate seen nearly edge-on, a hole behind a wall a sample thick.
- More than ten bodies, a body with a colour of its own, a pose: `pictureModel` handles them and the spike did not ask for them.
- The memory in fact used; the table of G counts the arrays.
- A browser. The modules are plain TypeScript over typed arrays and should run there as they are.

## The pictures

Written to a scratch directory of the session, not to the repository: `PICTURE_SPIKE_OUT=<directory> npx vitest run --config spikes/vitest.config.ts spikes/picture.spike.ts` writes them again. Tests 1 to 9 write 71 files (4.4 MB, one of them stored without a compressor; those of D82 are named `d82-…`, those of L `floor-…`); tests 10 to 15 wrote 157 more, in the full run only, until they were retired (the bowl at six floors, three views of it and three other models at four; four cut views at ten pairs of a shade and a cut; every detail of P at 800 by 600 by the rules of the revised design and by D82's allowance; the bowl and the lid in four pairs of colours of a model by four rules, and five pictures not cut in dark colours by the same four). 26 of those of round 2 were looked at, and 6 of the internal reviewer's own.

The default run of the spike takes about 35 s (tests 1 to 9, most of it building the models) and writes nothing. Until they were retired, tests 10 to 15 took about eleven minutes with `PICTURE_SPIKE_FULL=1`, most of it the details of test 13 and the cuts of test 14, five times each, and the grid of colours of test 10.
