# Designs of the medium findings of the Gridfinity session

On 2026-11-26 an AI rebuilt the OpenSCAD project gridfinity-rebuilt-openscad in trymesh through the MCP server, to find gaps. The simple findings are implemented (commits `36af9c8` to `e18f119` and `d2ad7ec` on `master`). The hard ones are rows of `docs/backlog.md`. The medium ones each have a design here, one implementation point each.

| Item | Design | What it adds |
|---|---|---|
| M1 | [m1-pattern-bodies.md](m1-pattern-bodies.md) | `{ copiesOf: "<pattern>" }` as a tool of a combine: every copy of a pattern of a body, for any count |
| M2 | [m2-hole-mouth-chamfer.md](m2-hole-mouth-chamfer.md) | `shape/chamfer` of a plain hole and a counterbore: a 45° chamfer at the mouth, in every point and copy |
| M3 | [m3-region-per-loop.md](m3-region-per-loop.md) | The regions of a sketch stand apart from a fault elsewhere in the sketch |
| M4 | [m4-suppression-expression.md](m4-suppression-expression.md) | `suppressed` takes a condition, so a parameter switches a variant |
| M5 | [m5-disconnected-add.md](m5-disconnected-add.md) | The warning `notJoined` for added material that touches nothing, and `pieces` in the query `body` |
| M6 | [m6-sketch-offset-tool.md](m6-sketch-offset-tool.md) | The sketch tool `offset`: a copy of an outline held at a distance by constraints |
| M7 | [m7-render-without-app.md](m7-render-without-app.md) | `view_image` drawn by the server when no app is connected |
| M8 | [m8-flush-union-repro.md](m8-flush-union-repro.md) | The refused union at a shared round rim: pinned, diagnosed, and said to the AI; no repair |

## State

- Designs written by Fable 5.2 on 2026-11-27, each with probes against the real adapters.
- First review round: an internal reviewer per group (`reviews/fable-A.md` for M1, M3, M4; `reviews/fable-B.md` for M2, M5, M8; `reviews/fable-C.md` for M6, M7). Every design was "ready after the fixes", none had a blocker; the designs were revised in place and each closes with a section "Review" that says what was taken differently.
- The reviews by codex and agy are owed: both were out of quota on 2026-11-27.

## For the owner to confirm

Each is at the top of its design with what changes if the answer is no.

- M1: `copiesOf` stands for the copies only, and the source body is listed beside it.
- M4: what refers to a feature suppressed by its condition ends in `brokenReference`, so a switch is the same condition on every feature of its group.
- M7: `pako` (approved for 3MF, D2) also compresses the PNG of a picture, through the same port.
