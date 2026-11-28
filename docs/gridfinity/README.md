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
- Two review rounds, each by an independent reviewer per group (M1, M3, M4; M2, M5, M8; M6, M7): Fable 5.2 (`reviews/fable-A.md`, `fable-B.md`, `fable-C.md`), then Opus 5.5 on the revised designs (`reviews/opus-A.md`, `opus-B.md`, `opus-C.md`). No design had a blocker in either round. The designs were revised in place after each, and each closes with a section "Review" that says what was taken differently. The owner chose this pair of reviewers on 2026-11-27, when codex and agy were out of quota.
- Every item is implemented: M8 as D77, M2 as D78, M5 as D79, M3 as D80, M6 as D81, M7 as D82 (with the compressor over `node:zlib`, the owner's choice of 2026-11-28), M1 as D83 (2026-11-28, after the owner confirmed the copies only) and M4 as D84 (2026-11-28, with the warning `unconditionalDependent` the owner added; the amendment had a review of its own, recorded in the design's section "Review").

**The numbers of the decisions.** `master` took D76 for other work while this branch was open, so before the merge the decisions of the branch moved up by one. The commits of the branch name them one lower (D76 to D83):

| In the commits | Now | Item |
|---|---|---|
| D76 | D77 | M8, the refused union at a round rim |
| D77 | D78 | M2, the chamfer at the mouth of a hole |
| D78 | D79 | M5, `notJoined` |
| D79 | D80 | M3, the regions of a sketch apart from a fault |
| D80 | D81 | M6, the sketch tool `offset` |
| D81 | D82 | M7, the picture without the app |
| D82 | D83 | M1, `copiesOf` |
| D83 | D84 | M4, suppression by a condition |

## The owner's questions

Each is at the top of its design with the strongest argument for the other answer and what changes with it.

- M1, **confirmed and implemented** (2026-11-28, D83): `copiesOf` stands for the copies only, and the source body is listed beside it. A warning for a source forgotten among the tools is a row of the backlog.
- M4, **confirmed with one addition and implemented** (2026-11-28, D84): what refers to a feature suppressed by its condition ends in `brokenReference`, so a switch is the same condition on every feature of its group (the alternative: suppression spreads to dependents). The addition is the warning `unconditionalDependent` on a feature without a condition that refers to one with a condition.
- M7, **answered** (2026-11-28, D82): the PNG of a picture is compressed by an object over Node's `node:zlib` made for the picture only, which needs no approval, not by `pako` through the port `Deflater`.
