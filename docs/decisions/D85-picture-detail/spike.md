# D85 The picture of the server: the spike

**State: measured on 2026-11-28, on the branch `d77/picture`. Sections A to J were measured on `master` at `9b60193`, before it had a rasteriser; K and L on `master` at `1ed7b8d`, which has D82.** The prototype lives in the spike, [`spikes/picture.spike.ts`](../../../spikes/picture.spike.ts), and is not engine code.

**How the question changed.** The spike was written for the row "A picture of the model without the app" of the backlog: can a rasteriser of the bodies' meshes, written in plain TypeScript with no library, draw the bodies of the engine well enough for an AI to check a shape by, and what does it cost? While it was measured, `master` merged the branch of the Gridfinity findings, which had designed, reviewed and implemented that row as D82 (`packages/mcp/src/picture/`: `rasterPicture`, `pngOf`, `serverView`; [gridfinity/m7-render-without-app.md](../../gridfinity/m7-render-without-app.md)). So the first question is answered twice, by two rasterisers written apart, and the spike went on to a second: **what does the picture of the server, as D82 draws it, still lack?** The design is [design.md](design.md).

**The answers.**

1. **D82 holds.** Two rasterisers written apart put the same things in the same pixels (30 to 290 pixels of 480 000 differ in what is background, all on rims), and a count of pixels of D82's picture gives the areas of the part and of its cut to three parts in ten thousand (K). Its choices are the ones the spike reached on its own: the cut filled from the loops of the query `section` (the back faces of the mesh are wrong on 39 % of the cut of an assembly, C), rows of the PNG without a filter (F), stored blocks without a compressor (F), four samples a pixel (E).
2. **A small thing on a large part cannot be judged in a view fitted to the part**, at any size the operation allows; the same thing 16 to 30 mm across the picture is plain (I). Neither drawer has such a view.
3. **The one floor of the shade, 0.88, hides a hollow.** A bowl drawn by D82 reads as a solid disc: its inner wall and its outer wall differ by a few per cent of brightness and no edge lies between them. With the floor each colour can take by D82's own criterion (0.5 for eight entries of the palette, 0.63 for orange, 0.87 for pink) the same bowl is plainly hollow (L).
4. **The rasteriser of D82 is two to five times slower than a scan by rows** where faces lie over each other: 190 to 356 ms against 78 to 90 ms on cut assemblies at 800 by 600, 8.2 s against 1.8 s on its own worst case (K).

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
| The same cut, iso and front | The blind hole and the through hole in the cut; the cut darker than the faces | |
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

- **The same picture.** The two differ in what is background on 30 to 290 pixels of 480 000 (or of 1 920 000): pixels of a rim, where D82 takes a sample on the side of a triangle for both triangles and the prototype for one, and where the prototype draws its outline. The scales are equal to the last bit (one function fits both).
- **The areas of D82's picture**, measured as in A: the top view of the plain part holds 3922.6 mm² (the outline 3921.5), the colour of its cut from the front 1115.8 mm² (the query `section` 1116.1). The numbers are those of the prototype to the digit.
- **The time.** D82 fills a triangle by walking the box about it and asking every sample for its three weights, with two divisions; the prototype walks the rows of the triangle and adds. Where one layer of large faces is seen the two are alike, and where the prototype's own fill of a cut is slow (it walks every side of a loop for every row) D82 is the faster. Where faces lie over each other, or thin triangles lie askew (the cap of a round body, a cut assembly), D82 takes two to four times as long.
- **The worst case D82 records** (plates seen face on, every sample covered by every plate, 1600 by 1600): ten plates 805 ms against 436 ms; a hundred plates 8.2 s against 1.75 s (full run). D82 measured 7.5 s for the hundred.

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

**Looked at**, drawn by the prototype with the formula of D82 and no outline: the bowl alone with a floor per colour (blue, 0.5: hollow, as plain as in B) and the joint with a floor per colour (the purple housing and the orange plate round, the pink cover flat and still pink). The same two with the one floor of 0.88 are D82's pictures.

## Not measured

- A picture drawn by the view of the app beside the same request drawn by the server. A session of design may not start the app, so what the app's own shading shows of a hollow is not known here; D43 ran it in a browser on a plate and on the joint.
- A view of a detail drawn by the rasteriser of D82: it fits its camera itself. The pictures of I are the prototype's.
- A model made to break the rule that hides a line, or the threshold of the outline: a thin plate seen nearly edge-on, a hole behind a wall a sample thick.
- More than ten bodies, a body with a colour of its own, a pose: `pictureModel` handles them and the spike did not ask for them.
- The memory in fact used; the table of G counts the arrays.
- A browser. The modules are plain TypeScript over typed arrays and should run there as they are.

## The pictures

Written to a scratch directory of the session, not to the repository: `PICTURE_SPIKE_OUT=<directory> npx vitest run --config spikes/vitest.config.ts spikes/picture.spike.ts` writes them again (71 files, 4.4 MB, one of them stored without a compressor; those of D82 are named `d82-…`, those of L `floor-…`). The default run of the spike takes about a minute, most of it building the models, and writes nothing.
