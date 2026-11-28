# M7: a picture of the model without the running app

Design of 2026-11-27 for the medium finding M7 of the Gridfinity session (backlog row "A picture of the model without the app"); revised the same day after two independent reviews (`docs/gridfinity/reviews/fable-C.md`, `docs/gridfinity/reviews/opus-C.md`). Decision number: D82. State: implemented as D82 with the owner's alternative (2), the owner's answer open (section "Implementation" at the end). Line numbers are those of `HEAD` at `d9fa76d`.

## For the owner to confirm

**Answered on 2026-11-28: alternative (2), the object over `node:zlib`, stays.** `pako` remains approved for the 3MF alone. The question as it was put:

**The question: which compressor writes the PNG of a picture?** The PNG takes its compressor through the port `Deflater`, so the choice is one argument in `packages/mcp/src/main.ts` and nothing else in the code.

| | (1) `pako`, the adapter the server already has (recommended) | (2) An adapter of the port over Node's built-in `node:zlib` |
|---|---|---|
| What it is | The same library behind the same port, the instance `main.ts` creates for the 3MF | Three lines in `main.ts`, for the picture only: `deflateRawSync` of `node:zlib` behind `Deflater` |
| Approval | A second use of an approved library (D2, D54: approved for the compression of 3MF), so the owner's word is needed | None: no third-party library. The approval of `pako` stays scoped to 3MF |
| The code in `main.ts` | `serverView({ deflater })`, with the deflater given to `createEngine` | `serverView({ deflater: { deflate: (bytes) => deflateRawSync(bytes, { level: 6 }) } })`, and an import of `node:zlib` |
| The stream | The same bytes wherever it runs, the second guarantee of the port (`packages/engine/src/types.ts:1422`) | May differ between versions of Node (the zlib inside it), so it does not keep that guarantee: the object is for the picture only and is never given to the engine. No test pins the bytes of a picture |
| Tests | Nothing new: the adapter has its own | Nothing new: `png.test.ts` inflates the PNG of each deflater it is given, one over `deflateRawSync` among them either way |
| Docs | A note at D2, at D54 and in the list of `CLAUDE.md` (`:130`) that `pako` also compresses the PNG of a picture; the comment of `Deflater` names the second caller | None of those; D82 says that the picture is compressed by Node itself |

The design recommends (1): one compressor in the server, nothing new to trust. The size of a picture should be about the same either way (both are zlib's DEFLATE at level 6; the sizes of section 7 were measured with `pako` only). If the item is implemented before the owner answers, (2) is the form that needs no answer, and the change to (1) afterwards is that one argument and the notes of the last row. The lists of approved libraries (`CLAUDE.md`, D2) are changed only after the owner says yes to (1).

Stored blocks are not an alternative. They are what `pngOf` writes when it is given no deflater at all, or one that fails (a test, a caller without the port): a picture of 800 × 600 is then 1.9 million characters of base64 in place of 22 thousand.

**Straightforward: yes**, with one deviation from the backlog row, decided here:

- **No second tool.** The row sketches "a tool of the server beside `view_image`". The design gives the server a view of its own instead, so `view_image` answers without an app, with the same arguments, legend and cut. With an app connected nothing changes: the app draws. The reasons are in section 8; if the two are wanted apart after all, the same view under a second name is one entry of `HOST_OPERATIONS`, not another design.

The size is one point of work in two commits: a move of code without a change of behaviour, then the renderer.

## 1. Goal and product view

`view_image` works only with the app connected through the bridge, and the bridge belongs to one session at a time. A session without it does not see the model; in the Gridfinity session the AI wrote its own renderer of STL to check the bin. With a renderer in the server every session sees the shape with the tool it already knows: a named view, some bodies, a cut, a state `at` a feature or `after` a command. A test or a CI job gets the same picture from a function.

## 2. What the code says today

- **The operation** `view_image` (`packages/mcp/src/view-image.ts:237`) turns its arguments into an `ImageRequest` (`:65`, `imageRequest` `:161`: the state, the bodies, the camera of a named view from `VIEWS` `:25`, the cut from the query `section`) and hands it to one capability of the host, `ViewCapability.image` (`:86`). It answers with the PNG and `about`: the size, `scale`, the legend of the bodies, the cut, the pose. Without `host.view` it answers `notAvailable` (`:245`).
- **The server** refuses every operation when no app is connected, before the operation is looked at (`packages/mcp/src/server.ts:547-549`, `noAppText` of `packages/mcp/src/host.ts:94`), and tells the client so in the description of each (`server.ts:506`). `callHostOperation` (`host.ts:105`) is what the app runs; it needs a `Host`: an engine and capabilities.
- **The texts say "only the app" in five places**: the summary of the section `operations`, which the index of `describe_api` prints (`packages/mcp/src/api.ts:634`), the first line of that section (`:635`), the comments at the top of `host.ts` (`:1-5`) and of `view-image.ts` (`:1-2`), and `docs/architecture/ai.md` (`:78`, `:81`). The description of an operation reaches both `describe_api` and the tool list through `hostOperations()` (`api.ts:444`, a `QueryDescription`, `:419`) and `operationText` (`:579`); a field of an operation that these do not copy does not reach `server.ts:506`.
- **The picture is already split from its renderer in the app.** `pictureModel(request, pose)` (`packages/app/src/picture.ts:63`) makes a `PictureModel` (`packages/app/src/viewport.ts:48`: bodies each with a colour and a transform, sets of lines, fills, the half-space cut away) and the legend (`PALETTE` `:14`, `colorName` `:40`, `cutAway`, `sharedWith`). `fittedCamera` (`packages/app/src/camera.ts:33`) fits a named view to the bodies with plain arithmetic. Only `Viewport.image` (`viewport.ts:411`) is three.js. These modules have no DOM, but they are in the package of the app, which the server cannot import.
- **The legend names colours.** `colorName` gives a colour a name by its hue, saturation and lightness, and the ten entries of the palette have ten names; the legend is the only link from the pixels of a picture to its bodies.
- **The port** `Deflater` (`packages/engine/src/types.ts:1429`) gives one complete raw DEFLATE stream for bytes, the same on every platform, synchronously. The server creates the `pako` adapter for its engine (`packages/mcp/src/main.ts:39`). The engine exports its `crc32` (`packages/engine/src/index.ts:51`), the checksum a PNG uses too.
- **The export catalog** (`packages/engine/src/export/index.ts:19`) answers with files that the server writes to a path; its context always has the bodies as modelled, whatever the pose (`:47`).
- **The renderer of the session** (a script of 70 lines: binary STL in, a z-buffer with flat shading, PNG through `node:zlib`) dropped whole triangles at a cut, drew no edges and one colour.

**Claims of the backlog row, checked.** "About 100 lines" holds for what that script did; with the edges, the fill of a cut, the clip per pixel and smoothing, the prototype of section 7 is about 190 lines for the rasteriser and 60 for the PNG. "The PNG is written through the port `Deflater`" holds. "A tool beside `view_image`" is not followed (above).

## 3. The design

### Part A: the model of a picture moves to the shared package (no change of behaviour)

`packages/mcp/src/` is where the modules the app and the server share live (`view-image.ts`, `get-selection.ts`, `host.ts`); the app imports `@trymesh/mcp/view-image` already. A folder `packages/mcp/src/picture/`, exported as `@trymesh/mcp/picture` (one line of `exports` in `packages/mcp/package.json`), receives what is plain arithmetic:

| To | From | What |
|---|---|---|
| `picture/model.ts` | `packages/app/src/picture.ts` | `PALETTE`, `colorName`, `pictureModel` |
| | `packages/app/src/viewport.ts` | the types `PictureModel`, `LineSet`, `HalfSpace`, `PictureCamera`, `Picture`, the type of a fill, and `BACKGROUND` (`:91`) |
| | `packages/app/src/draw.ts` | `toWorld`, `pushPolyline`, `loopSegments`, `keptSegments`, and the colour of an edge (`COLOR.edge` reads it) |
| `picture/camera.ts` | `packages/app/src/camera.ts` | `fittedCamera`, `FittedCamera`, `keptSide` |
| `picture/pose.ts` | `packages/app/src/pose.ts` | the whole module |

The files of the app keep exporting the names they exported (re-exports), so no other file of the app and no test changes. The move is right when the tests and the snapshots of the app pass untouched. It gets a light review all the same, not none: the rule of a pure move asks for no change of a public type, and the new export path `@trymesh/mcp/picture` with the types of a picture is arguably one. `drawPicture`, `viewCapability` and `savePicture` stay in the app: they need its `View`. The folder is shared arithmetic, not the server's alone: the scene of the app reads `pose.ts` at every frame, which the row of `docs/architecture/repository.md` says.

### Part B: the view of the server

**`picture/raster.ts`**: `rasterPicture(model: PictureModel, camera: { from: Vec3; up: Vec3 }, width, height): { rgb: Uint8Array; scale: number }`. A parallel view, as the app's.

1. *The camera*: `fittedCamera(from, up, model.bodies, width, height)`. A point `p` lands at `x = width/2 + (p − center)·right / scale`, `y = height/2 − (p − center)·up / scale`, with the depth `(p − center)·back` (larger is nearer).
2. *Samples*: two by two per pixel. A colour buffer filled with `BACKGROUND` and a depth buffer (`Float32Array`) filled with −∞, both at twice the width and height.
3. *Bodies*: every triangle of `solid.triangles` over `solid.positions`, moved by the transform of its body when it has one. Its normal is the cross product of its sides. Without a cut a triangle that faces away from the camera is skipped (a body is closed); with a cut it is drawn, lit from its other side. A sample is covered when its centre has no negative barycentric coordinate; it is drawn when its depth is greater than the stored one.
4. *The shade*: the colour of the body times `SHADE_FLOOR + (1 − SHADE_FLOOR) · max(0, n · l)`, with `l` the direction `0.4 · right + 0.7 · up + back` normalised (the light hangs on the camera as the app's does, `viewport.ts:97`) and **`SHADE_FLOOR = 0.88`**, an exported constant. The floor is set by the legend: no colour of the palette may take the name of another entry at any shade **the faces of a body** are drawn in. (The cut of a body is not under this rule: it is filled with the colour times 0.7, `SHADE` of `packages/app/src/picture.ts:26`, in the app's picture too, and the legend gives that colour as `cutColor`, a hex value with no name.) Measured with `colorName`: orange is "brown" below a factor of 0.63 and pink is "red" below 0.87; the other eight never take the name of another entry down to 0.5. At 0.88 every entry keeps its own name (not even "dark …"). The faces then differ by at most 12 % in brightness, and the edges carry the shape (section 7).
5. *The cut* (`model.clip`): the distance of the three corners from the plane (`keptSide`) is interpolated like the depth, and a sample on the side that is cut away is skipped. So a cut goes through triangles, not round them.
6. *The fills* (`model.fills`, the regions of the section): the loops of a region, mapped to samples, filled by the even-odd rule row by row; the depth of a sample is that of the plane there (a linear function of the sample, from the frame). A plane seen edge on (the frame maps to no area) is not filled. A fill wins over the body at equal depth, and is drawn in its colour as the model gives it, not lit.
7. *The lines* (`model.lines`: the edges, cut where the model is, and the outlines of the cut): each segment stepped sample by sample, three samples wide (the 1.5 pixels of the app). A step is drawn when its depth, plus a thousandth of the size of the model, is not behind the farthest depth among the nine samples around it; so an edge lying on its two faces is visible whatever their slope. Lines write no depth. `onTop` lines skip the test; a picture has none today.
8. *The picture*: the mean of the four samples of every pixel, as RGB bytes.

**`picture/png.ts`**: `pngOf(rgb, width, height, deflater?)`. The signature; `IHDR` (8 bits per channel, colour type 2, no interlace); one `IDAT`; `IEND`; every chunk with the engine's `crc32` over its type and data. The data is the rows, each with the filter byte 0 before it, as a zlib stream (RFC 1950): the two bytes `78 9C`, the raw stream of `deflater.deflate`, and the Adler-32 of the rows, big-endian. Without a deflater, or when it throws or answers with something that is not bytes, the stream is stored blocks (RFC 1951, 3.2.4: at most 65 535 bytes each), which every reader takes: a picture is never lost to the compressor.

**`picture/server-view.ts`**: `serverView(options: { deflater?: Deflater }): ViewCapability`. Its `image(request)` runs `pictureModel(request)`, `rasterPicture`, `pngOf` and the engine's `toBase64` (`packages/engine/src/mesh.ts:85`, exported at `packages/engine/src/index.ts:49`; `tools.ts` is left alone), and answers the `RenderedImage` of the request with `drawnBy: 'server'`.

### The capability and the operation (`view-image.ts`)

- `ViewCapability` gets an optional `noUserCamera?: true`, which the view of the server sets. `view: "current"` with such a view is refused before anything is drawn: `notAvailable: view_image: view: current is the camera of the user of the app, and no app is connected (the server draws the picture itself); name a view: iso, front, back, left, right, top, bottom`.
- `RenderedImage` gets an optional `drawnBy?: 'server'`, which `run` copies into `about`. A picture of the app says nothing new, so no answer of today changes.
- Everything else of the operation is shared as it is: the check of the arguments in the state asked about, `at` and `after`, the section through the query, the refusal of a section through a body whose pose is not known, the legend, `MAX_IMAGE_BASE64`.
- The views and options are those of `VIEW_IMAGE_ARGS` (`:111`), none added: `view` (`iso` by default), `bodies`, `section { plane, offset, flip }`, `width` and `height` (64 to 1600, 800 × 600), `colors`.
- The comment at the top of the file (`:1-2`, "drawn by the app that is connected … the engine has no renderer") is rewritten: the picture is drawn by the view of the host, the app's or the server's own.

### The registry and the server

- **A new field `withoutApp?: string`** of an operation: what the server does for it when no app is connected, as a sentence. Absent: `notAvailable`, as today (`get_selection`: a selection exists only in an app). The field is a promise the compiler does not check, so the comment of `HostOperation` states it: "set only when the operation runs with the server's host, `{ engine, view }`"; an operation that needs another member of `AppHost` (such as `selection`) must not set it, and a test holds every operation that sets it to the promise (section 5). It is added in four places, or the sentence does not reach the tool list: `HostOperation` (`host.ts:26`), `AnyHostOperation` (`host.ts:57`), `QueryDescription` (`api.ts:419`, optional), and the entry `hostOperations()` builds (`api.ts:444`), which copies it.
- `view_image` sets it: "Without a connected app the server draws the picture itself from the same arguments: flat shaded, with the edges, the cut and the legend, and `drawnBy: "server"` in the answer; only `view: "current"` needs the app."
- `TrymeshServerOptions` (`server.ts:15`) gets `view?: ViewCapability`. With it the server has a host of its own, `{ engine, view }`. In `respond` (`:547`): with no app connected, an operation that has `withoutApp` runs by `callHostOperation(ownHost, name, args, operations)` and its answer goes out as any operation's (an image with its text); every other operation, and every operation of a server without the option, answers `noAppText` as today.
- The description of a tool (`server.ts:506`) ends with the operation's `withoutApp` when it has one and the server has a view, else with today's sentence ("It runs in the app: without a connected app it answers notAvailable.").
- `main.ts` (`:39`) gives the server its view: `createTrymeshServer({ …, view: serverView({ deflater }) })`. Which deflater that is, is the owner's question at the top: with (1) the one `pako` adapter, created once and given to `createEngine` too; with (2) an object over `deflateRawSync` written there. `main.ts` is the Node entry of the server and imports Node's modules already (`node:fs/promises`); the shared modules of `picture/` import none.
- The comment at the top of `host.ts` (`:1-5`: "something only a running app can do … over a document from a file it answers `notAvailable`") is rewritten: an operation runs in a host; the host is the app's, or for an operation with `withoutApp` the server's own.

### `describe_api` (`packages/mcp/src/api.ts`)

`describe_api` is generated without a server, so it cannot know whether one has a view; its sentences are unconditional. They are true of the server as shipped, which always has one (`main.ts`).

- **The index (`:634`)**: `'What only the running app can do (a picture of the model, what the user selected), each a tool of its own.'` becomes `'A picture of the model and what the user selected in the app, each a tool of its own. The selection needs the running app; the picture is drawn by the server when no app is connected.'`
- **The first line of the section (`:635`)**: `'What only the running app can do. Each is a tool of its own, named as here, with these arguments; without a connected app it answers notAvailable. …'` becomes `'What the app does for the AI. Each is a tool of its own, named as here, with these arguments. Without a connected app an operation answers notAvailable, unless its entry says what the server does then ("without the app"). …'`, the rest of the line as it is.
- **`operationText` (`:579`)** prints one more line after `returns:` for an operation that has the field: `  without the app: <withoutApp>`.
- The line about `view_image` among the modelling texts (`:97`) stays.

### What does not change

The document, its schema, the engine (its `crc32` is exported already), the queries, the export catalog, the app's view and its button, and every answer with an app connected. With answer (1) the comment of the port `Deflater` in `types.ts` names the second caller (the PNG of a picture in the server), since it says today that only the ZIP writer calls it; with (2) the comment stays as it is: the object over `node:zlib` has the shape of the port and is not an adapter the engine gets.

### For a test or a CI job

`serverView({ deflater }).image({ state: engine.getState(), camera: VIEWS.iso, width, height })` gives the PNG as base64 with its legend, with no server and no bridge; `callHostOperation({ engine, view }, 'view_image', args)` gives what the tool gives.

## 4. Edge cases

1. *No body in the state* (an empty document, every feature suppressed or in error): a picture of the background and an empty legend, as the app draws it (`fittedCamera` takes a box of 40 mm).
2. *One body, many bodies*: a colour per body by its place in the state, so a body keeps its colour when others are left out with `bodies`; the legend is that of `pictureModel`, the same as the app's for the same request.
3. *A body the cut leaves nothing of*: not drawn, listed in `section.cutAway` (`pictureModel`).
4. *The cut seen from the side that is kept* (the flip the wrong way round): the fill is behind the body and hidden by the depth test; `section.cut` and `cutAway` say what happened, as today.
5. *The plane of the cut along the view* (`top` with a cut by XZ): the model is clipped, no fill is drawn.
6. *`view: "current"`*: refused with the text above. *`at`*, *`after`* (a pose by `setPose`, a preview of any command): as with the app; a body beyond a joint without a motion is drawn with the joint at zero, and refused with a section.
7. *`colors: "model"`*: the colours of the body properties, through `pictureModel`. The floor of the shade is measured for the palette; a colour of the model that lies just above the border of another name can cross it at its darkest shade. The legend names the colour as given; a known limit.
8. *Two bodies with faces in one plane* (a bin standing on its baseplate): where both cover a sample at the same depth the body drawn first wins; rounding can speckle such a face, as it can in the app. Not treated.
9. *A hidden edge that shows.* The test of the nine samples lets a hidden line through wherever one of them is farther than the line: along a silhouette for one sample, and behind a face that is steep to the view for as far as the depth of that face falls below the line within a sample and a half, so the leak grows with the slope. A known limit; a test pins it (section 5).
10. *A triangle with no area in the picture*: skipped. *A model larger than the picture*: cannot happen with a fitted camera; the bounds of every triangle, fill and line are clamped to the picture all the same.
11. *The largest picture* (1600 × 1600): 10 million samples, a depth buffer of 41 MB and a colour buffer of 31 MB for the time of the call, about a second. No option for the number of samples.
12. *A large mesh* (an import of millions of triangles): the time grows with the triangles, about a quarter of a microsecond each. Measured on a sphere at 800 × 600: 0.16 s for 0.5 million, 0.28 s for 1 million, 1.2 s for 5 million. The server answers nothing else meanwhile, as during any long tool; no limit is set.
13. *No deflater, or one that throws* (not the server as shipped, which has one with either answer of the owner): stored blocks. 800 × 600 is then 1.44 MB, 1.92 million characters of base64, just under `MAX_IMAGE_BASE64`; a larger picture is refused with the existing text ("ask for a smaller width and height").
14. *An app connects or disconnects between two calls*: the next call is drawn by whoever is there, and the server's note about the switch of documents goes with it, as for every tool. `drawnBy` tells the two apart.
15. *A second server whose port is taken* (another tree, another session): it has its own document and now its own pictures, which is the case the item is for.
16. *An app connected whose host has no view*: `notAvailable` with today's text; the server does not draw a document that is the app's.
17. *The same request twice in one run*: the same bytes (no clock, no randomness, one compressor). Across versions of Node the last bit of a camera may differ (`Math.hypot` in `camera.ts:14`), so no test pins the bytes of a whole picture.

## 5. Tests the implementation owes

- The move (part A): none new; the tests and snapshots of the app unchanged, the type checks pass.
- `packages/mcp/test/raster.test.ts`:
  - **the floor**: for every entry of `PALETTE` and every factor from `SHADE_FLOOR` to 1 in steps of 0.01, `colorName` of the colour times the factor is not the name of another entry; and a face turned from the light has exactly the colour times `SHADE_FLOOR`. The rule is of the faces of bodies: the fill of a cut is tested for being the `cutColor` of the legend, by its hex value;
  - a box from `top` is a square of its colour with the background around it and `scale` as computed; of two boxes the nearer covers the farther; a face turned from the light is darker than one turned to it;
  - an edge on the rim is drawn and one well behind a body is not; an edge just behind a face steep to the view is drawn within the reach of case 9 and hidden beyond it;
  - a cut removes the half and shows the fill in the cut colour from the removed side and none from the kept side; a transform moves the body; an empty model is all background; 64 × 64 and 1600 × 1600 run.
  - Pixels are compared, never the bytes of a whole picture.
- `packages/mcp/test/png.test.ts`: the signature and the chunks with their checksums; the data inflates (by `node:zlib`) to the rows, with the `pako` adapter, with a deflater over `deflateRawSync`, without a deflater, and with one that throws; an input over 65 535 bytes crosses the limit of a stored block; Adler-32 of known vectors.
- `packages/mcp/test/view-image.test.ts`: the case at `:334` (no app: `notAvailable: … no app is connected`, and the description ending with "It runs in the app: …", `:329`) stays as it is and is named "a server without a view"; its twin with `view` answers an image with `drawnBy: "server"`, refuses `current`, and has the description end with the sentence of `withoutApp`. With an app connected the app's view is asked and the server's is not.
- `packages/mcp/test/host-operations.test.ts`: `get_selection` answers `noAppText` on a server with a view; `hostOperations()` carries `withoutApp`; every operation that has `withoutApp` is run against the host `{ engine, view: serverView({}) }` with the arguments of its example and does not answer `notAvailable`; the texts of `describe_api` at `:634` and `:635` and the line "without the app" of `view_image`.
- One test with the real adapters (`packages/mcp/test/server-view.test.ts`, over `kit.ts`): a plate with a hole from `top` has the background at the centre of the hole and the colour of the body beside it; with `section` the cut colour is where the plate is cut; `at` before the hole shows no hole; `after: setPose` on the joint of a small mechanism moves the body in the picture.

## 6. Docs to update

- `docs/architecture/ai.md`, rewritten where it says the opposite, not added to: the opening of "Operations of the app" ("Something only a running app can do, such as a picture of the viewport … the engine has no renderer", `:74`), the bullet "Without a connected app the tool answers `notAvailable`: the server's own engine has no host" (`:78`) and the opening of "A picture of the model" ("it needs the app connected … the server has no renderer", `:81`); then the view of the server: the steps of part B, the floor of the shade and its criterion, the limits.
- `docs/architecture/repository.md`: the row of `picture.ts` of the app (`:44`), and `packages/mcp/src/picture/` in the modules of the interface for AI (`:123`) as arithmetic the app and the server share. `docs/architecture/ports.md` (`:178`): the second use of `Deflater` (worded by the owner's answer, below).
- `docs/ui/model.md`: "A picture taken by the AI" is drawn by the server when no app is connected.
- `docs/onshape-import.md` (`:178`): "The MCP tool `view_image` needs the app connected to the bridge on port 4517 …" no longer holds; a session whose server does not hold the port gets its picture from its own server.
- `CLAUDE.md` (`:65`), whatever the owner answers: the entry "Operations of the app are a registry … what only the running app can do" gets the exception, an operation with `withoutApp` is run by the server itself when no app is connected.
- `docs/decisions.md`: D82, with the deviation from the backlog row and the limits (cases 7, 8, 9). `docs/backlog.md`: the row (`:24`) leaves the table.
- Only with the owner's answer (1) (top of this file): a note at D2 and D54 and the list of `CLAUDE.md` (`:130`) say that `pako` also compresses the PNG of a picture, and `docs/architecture/ports.md` names it as the second caller. With (2) `ports.md` says instead that the server has an adapter of its own over Node for the picture.

## 7. Risks and what to verify first

A prototype of part B (the steps above, without the move) was run on 2026-11-27 over the saved Gridfinity document with the real kernel and the `pako` adapter, and thrown away:

| Measured | Result |
|---|---|
| The bin and the baseplate, 27 854 triangles, 1 509 edges, `iso`, 800 × 600 | 0.36 s for the picture, 0.04 s for the PNG, 16.6 kB |
| The same at 1600 × 1600 | 1.2 s and 0.09 s, 47 kB |
| `bottom`, 800 × 600 | 0.22 s, 19 kB |
| A cut by XZ through the middle, both flips | 0.35 s; the walls are filled, the outlines drawn, the compartments visible |
| Filter 0 against the filters Sub and Up | filter 0 is the smallest (16.6 against 18.6 and 21.5 kB) |
| Without a deflater | 1.44 MB at 800 × 600; inflates to the same rows |
| A sphere of 0.5, 1 and 5 million triangles, 800 × 600 | 0.16, 0.28 and 1.2 s; at 1600 × 1600 about a second each |
| The names of the palette under a factor, by `colorName`, in steps of 0.005 | orange keeps its name from 0.63, pink from 0.87, the other eight at every factor down to 0.5 |
| The bin in orange on a plate in pink, floor 0.88 | both read as their colours on every face; the lip, the compartments and the round corners are told apart by the edges and the slight shade |

The first pictures of the prototype were shaded from 0.35, which made faces turned from the light dark enough to change the name of their colour; that is what the floor and its test are for.

What the implementer verifies first: the move of part A against the app's snapshots before anything else is written; then one picture of each named view of the bin through the tool, next to the app's picture of the same request, to tune nothing but the allowance of the line test.

## 8. Rejected alternatives

- **A second tool beside `view_image`** (the backlog row). Two tools with the same arguments, of which the one the AI knows fails first, and the choice depends on a connection the AI does not control. `ViewCapability` is the seam the app already draws through; a second implementation behind it costs no new description.
- **An export format `png` in the engine's catalog.** An export has the bodies as modelled, so no pose; it answers with files, so the AI needs a path and a second call to see the picture; its options would repeat `VIEW_IMAGE_ARGS` and its legend the app's; and the engine, which has no renderer by design, would get one. A file for a CI job is two lines over `serverView` (section 3).
- **A query that returns pixels.** A query answers with plain JSON; "a query that has bytes is an export" (`packages/engine/src/query/spec.ts`).
- **A lower floor with more contrast** (0.5, or 0.75 with pink recorded as a limit): the legend would name a colour the picture does not show. **Another pink in the palette**: the palette is the app's too, and its pictures would change.
- **`node:zlib` imported by `picture/png.ts`.** It would tie a shared module to Node; the port is there. An adapter of the port over `node:zlib` handed in by `main.ts` is another matter, and is alternative (2) of the owner's question.
- **Stored blocks as the answer to a "no" for `pako`** (the earlier draft): sixty times the size for nothing, since Node has a compressor of its own.
- **A PNG or rendering library** (`pngjs`, headless three.js with `gl`, a browser): third-party code with native parts, each needing the owner's approval, for 250 lines of arithmetic.
- **The cap of a cut from a count of front and back faces per sample** (no section needed): the request carries the loops of the section already, and filling them keeps the server's cut the same as the app's.
- **A free direction of view** (the azimuth and elevation of the session's script): the named views and a cut covered every picture of that session; it would be an argument of the operation for both renderers and can be added there.
- **One sample per pixel**: jagged edges for a saving of 0.3 s.

## Review

The independent review (`docs/gridfinity/reviews/fable-C.md`, M7) had 2 major and 6 minor findings. All eight are taken into the sections above. Of the options two findings offered, these were not taken:

- Finding 1, "or shade in linear light as the app does": the criterion bounds the darkest shade, and that is the same number in either space; a floor in plain sRGB is the simpler rule to test.
- Finding 1, "or swap that palette entry": at 0.88 no entry is left over, and the palette is shared with the app.
- Finding 4 (the second use of `pako`) is kept as the recommendation and put to the owner at the top, as the coordinator asked.

The second review (`docs/gridfinity/reviews/opus-C.md`, M7) had 6 minor findings. All six are taken into the sections above; none is rejected. Finding 1 changed the owner's question at the top: the alternative to `pako` is an adapter over `node:zlib`, not stored blocks.

## Implementation

Implemented on 2026-11-27 as D82, in the two commits of section 3: the move of part A (the tests and the snapshots of the app unchanged), then part B.

**The owner's question is not answered.** The implementation takes alternative (2), which needs no approval: `packages/mcp/src/main.ts` writes an object over `deflateRawSync` of `node:zlib` (level 6) and gives it to `serverView` only; the engine keeps the `pako` adapter of D54, created once as `deflater` beside it. The change to (1) is the one argument (`serverView({ deflater })`) and the notes of the last row of the table at the top (D2, D54, the list of `CLAUDE.md`, `ports.md`); none of those was touched. `docs/architecture/ports.md` says that the server compresses the picture with an object of its own over Node.

**Where the design left a detail open**, the simplest choice consistent with the code was taken:

- *The size of the model* for the allowance of a line: the diagonal of the box of the vertices drawn (in the pose); with nothing drawn, the diagonal of the picture in millimetres.
- *A fill wins over a face at equal depth* within the same allowance; a fill writes its depth. The order is the app's: the faces, the lines of the bodies, the fills (so a fill covers an edge behind it), the lines `overFills` (the outlines of the cut).
- *The brush of a line* is the three by three samples about the sample a step falls in; the same nine samples give the farthest depth of the test.
- A fill with an opacity under 1 is blended and a `dashed` line drawn solid; a picture has neither today.
- The stored stream starts with `78 9C` as the deflated one does (the level in the header is only informative). `pngOf` throws on bytes that are not `width × height × 3`; `png.ts` also exports `zlibOf`, `stored` and `adler32` for its test. `serverView(options = {})`; its `image` throws on `current`, which the operation refuses before it.
- `about.drawnBy` follows `bodies` in the answer. `get_selection` keeps the sentence "It runs in the app: …" in its description on a server with a view, and a test says so.
- The case of `view-image.test.ts` the design names "a server without a view" covers the app's way through the bridge as well, so it is named "a server without a view lists the tool and answers notAvailable without an app; the app draws; …".

**Nothing of the design was found wrong against the code.**

**Measured** with `node:zlib` (the design measured `pako` only) on a probe model of 42 792 triangles (a plate 120 × 120 × 8 with 324 blind holes, and a box), `iso`, the time of the third run:

| Picture | Raster | PNG | PNG bytes | Base64 characters | Of `MAX_IMAGE_BASE64` |
|---|---|---|---|---|---|
| 800 × 600 | 0.09 s | 0.02 s | 23 378 | 31 172 | 1.6 % |
| 1600 × 1600 | 0.38 s | 0.08 s | 72 704 | 96 940 | 4.8 % |
| `bottom`, 800 × 600 | 0.06 s | 0.01 s | 4 060 | 5 416 | 0.3 % |
| 800 × 600 without a deflater | | | 1 440 773 | 1 921 032 | 96 % |

A section by XZ through both bodies, 800 × 600, took 0.14 s through the operation (`callHostOperation`, the query `section` included), 19 840 characters. The pictures read well by eye: the faces of the two bodies at the light shades of their colours, the top lighter than the sides, the edges dark and thin, the 324 holes as rings, no hidden edge showing; with the section the cut walls are filled in the darker cut colour with their outlines. The bundle of the server, started with `--no-bridge`, answers `view_image` with an image and `drawnBy: "server"`, refuses `current`, and keeps `get_selection` at `notAvailable`.

**The review of the implementation** looked at pictures of every named view, sections of every base plane with both flips, a pose and models from 1 mm to 2 m, and found no wrong picture. Its minor findings were fixed in a commit of their own:

- A test pins the side and the way up of an asymmetric model in `front`, `left`, `top` and `bottom` against the axes of the app's camera; before, every pixel test was symmetric in the vertical axis of the picture.
- Case 8 changed: a face is drawn over a sample only when it is nearer by more than a millionth of the size of the model, so of two bodies with faces in one plane the one drawn first wins the whole overlap, where it had shown alternating bands. A test pins it, both orders, with no hole at the shared edges of a body.
- Case 9 is worded as measured: a short stub where a hidden curve meets a round silhouette (about 11 pixels at 800 × 600 on a cylinder in `iso`). Leaving the background out of the line test would remove it but hide the visible outline edges of round bodies, so the code stays.
- Case 12 is worded by what sets the cost: the samples covered times the depth complexity (about 70 ms per layer of faces over a 1600 × 1600 picture, doubled with a cut; 100 plates seen face on 7.5 s, 16.3 s with a cut). No cap; a possible follow-up. The buffers of 1600 × 1600 are about 87 MB, not 70.
- The sentence of `withoutApp` says that the picture is of the server's own document; the twin test draws once more after the app disconnects.
- The question of the compressor was listed under "Open questions" of `docs/decisions.md` until the owner answered it on 2026-11-28: `node:zlib` stays.
