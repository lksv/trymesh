# UI: combine and split

Part of [ui.md](../ui.md); how to read the tables is said there. The forms of the boolean of finished bodies and of the split by a plane (D56).

## Combine (D56)

| Function | Command / call | Reads |
|---|---|---|
| Choose the operation, the target and the tools | UI logic; a click on a body in the view | `bodies` before the feature |
| Every copy of a pattern of a body as one tool (D83) | UI logic: `{ copiesOf }` in `tools` | `copiesBody` of the engine, `bodies` of the pattern before the feature |
| Keep the tools or use them up | UI logic | |
| A clearance for a difference | UI logic; a field with an expression | `FEATURE_TYPE_INFO.combine.fields` |
| Preview while the values change | `preview(addFeature)` | |
| Confirm | `addFeature` (combine) | |
| Change any of it | `updateFeature` (`clearance: null` for an empty field) | |

The button *Combine* on the toolbar opens the form (after *Pattern*). A new combine is a difference that keeps its tools, with the body selected in the view as its target (otherwise none); without two bodies, or one body and a pattern of a body (whose copies are the tool, also while its count of 1 makes none, D83), the button says so. Top to bottom:

- **Operation**: *Union*, *Difference*, *Intersection*. Another operation than a difference drops the clearance from the draft.
- **Target**: a select with the bodies before the feature; a target that is gone stays listed as missing.
- **Tools** (with fewer than two bodies and no pattern a hint says that a second body or a pattern is needed): first a checkbox **All copies of <pattern> (N now)** for every pattern of a body before the feature (those for which the engine's `copiesBody` answers true; N the copies it makes in the state before), then a checkbox per body but the target; one that is gone stays listed as missing, a pattern too. Ticked, *All copies* puts `{ copiesOf }` at the end of the tools, takes the copies of that pattern out of them and hides their checkboxes; the source body is a checkbox of its own. A target that is a copy of a ticked pattern drops the entry, and the entry of the target's own pattern is not offered. A click on a body in the view (the form asks the view for a face, so the body under the pointer is highlighted as it is outside a form) sets the target of a new combine first and then ticks or unticks a tool; a click on a copy of a ticked pattern changes nothing and says "<copy> is among all copies of <pattern>". The view shows the preview, so a tool that is used up there (`keepTools: false`) or joined into the target by a union is not in it and cannot be clicked: its checkbox in the list unticks it.
- **Keep the tools**: ticked by default; unticked, the tool bodies leave the model with the feature.
- **Clearance** (a difference only): a number or an expression in mm; empty is none.
- **Problems of the preview** use the texts of the engine: `invalidClearance` with its detail and the faces of the tool ("a clearance of 0.0001 mm is under ten precisions of the coordinates", "the moved c/side/cL1 comes within 0.25 mm of c/side/cL5", the faces by their keys), after which the app names the tool and the faces ("C, C – side, C – side"), `kernelFailure` and `emptyResult` with the tool, `noEffect` with the tools that missed.

A selected combine highlights the faces of its pockets (those with its tag); the model panel says the operation, the target, the tools (an entry `{ copiesOf }` as "all copies of <pattern>"), whether they are kept and the clearance with its expression. A face of a pocket is named in labels as "Motor – side, in the pocket of tool 1 of Pocket"; N is the place of the entry in the tools, shared by the copies of one entry. Every panel and form names a face through `faceLabel` of `PanelHost`, which `App` implements once with the types of the features (also of inserted documents): the description of a pick, the queries and their forms, the axis picker, the forms of a plane, a thread, a chamfer and a fillet. Until the reviews of 2026-11-30 all but the first called the label without the types and named such a face "copy 1 of Pocket". A combine has no body of its own, so its eye on the timeline is disabled.

## Split (D56)

| Function | Command / call | Reads |
|---|---|---|
| Choose the body | UI logic; a click on a body in the view | `bodies` before the feature |
| Pick the plane: a plane or a planar face in the view | UI logic | the pick of the view |
| Choose which part becomes the new body | UI logic | |
| Preview, confirm, change | `preview(addFeature)`, `addFeature` (split), `updateFeature` | |

The button *Split* opens the form (after *Combine*). A new split takes the body selected in the view or the latest one, the plane XY until another is picked, and the part behind the plane as the new body; the pick of the plane is armed when the form opens. A click on a body in the view while *Pick* is not armed makes it the body (the form asks the view for a face; until the review of D83 it asked for nothing then, and the click did nothing). Top to bottom: **Body** (a select), **Plane** (its text and the button *Pick*, which arms the pick again; a face the split itself makes is refused), **New body** (*The part in front of the plane*, *The part behind the plane*). A plane that does not cut the body is shown as the problem of the preview.

A selected split highlights its cut face; the model panel says the body, the plane and the new body, and lists the later features that still name only the body (they reach the part that kept the ID), also a combine that names the body as a copy of its pattern by `{ copiesOf }` (`namesBody` of the engine, D83). The split has a body of its own, so its eye on the timeline is enabled.

**Implementation status**: implemented (D56, branch `d36/3d`; every copy of a pattern, D83, branch `gridfinity/medium`), covered by `packages/app/test/app.test.ts` (snapshot `combine-split.txt`) and `packages/app/test/issue-text.test.ts`; the form opened with one body and a pattern of it (the reviews of 2026-11-30) in `packages/app/test/review.test.ts`.
