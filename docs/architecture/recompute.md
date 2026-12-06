# Architecture: the recompute

Part of [architecture.md](../architecture.md), the design as implemented. The replay of the features, its cache and the states of errors.

## Recompute

In the code the recompute is a method of the class `Evaluator` (`evaluate.ts`), which holds the cache; it gets the adapters when it is created. The class does what every feature type shares (the cache, the values of expressions, a suppressed feature, a failed expression) and calls the step of the type through the registry: `specOf(feature).step(feature, context)`, where the context (`StepContext`) carries the state before the feature, the settings, the adapters, the callbacks `done` and `failed`, and for the sketch the drag target and the fields whose expression failed; for a module with the member `input` (the mesh feature, D55; the insertion, D62) the object of the document outside the feature that its step reads (`input`); and `insertion(doc)`, the recompute of another document by the same evaluator, which an insertion asks for its stored document ([insert.md](insert.md), "The recompute of a stored document"). The state carries `copies` (D83: per pattern of a body that ran, its copies in the order of their numbers, set by the step of the pattern and read by `bodiesOf` for an entry `{ copiesOf }` of a combine, [pattern.md](pattern.md)), `insertions` (per insertion its entry, the environment of its parameters and its recompute, so a later insertion with the same entry and environment takes the same recompute) `inserted` (per inserted body what it passes on to the body properties) and `switched` (D84: the features so far with a condition of the suppression, in every status, set and read by the shared step only). The signature describes the inputs and the output:

```ts
function evaluate(doc: Document, deps: { solver; kernel }, opts?: {
  upTo?: Id;                                                        // stop at this feature
  drag?: { sketch: Id; point: Id; target: { x: number; y: number } };   // dragging a point, see Solving the sketch
}): Evaluation;

interface Evaluation {
  features: Record<Id, FeatureResult>;
  bodies: Record<Id, BodyResult>;           // the state after the last evaluated feature
  faceNames: FaceName[];                    // the shared table, index = face number
  faceSurfaces: Surface[];                  // the surface of every face, same index (D37)
  parameters: Record<string, ParameterResult>;   // values and errors of parameters
  checks: Record<string, CheckResult>;           // 'ok' | 'failed' | 'error' by check name
  bodyProperties: Record<Id, BodyPropertiesResult>;   // by body of the state (D48), see the document
  mechanism: MechanismResult;                         // the mechanism resolved against this state (D49), see the document
}

interface BodyResult {
  solid: Solid;
  faces: { id: number; planar: boolean }[];             // the faces the body has
  edges: { name: EdgeName; kind: 'line' | 'circle' | 'coplanar' | 'other'; segments: Float64Array }[];   // segments: line segments, 6 numbers per segment
  volume: number;                                       // mm³
  bounds: { min: Vec3; max: Vec3 };                     // the box of the body along the axes of the model
}

interface Issue { code: IssueCode; message: string; refs?: unknown[] }

type IssueCode =
  // errors: the feature has no result
  | 'brokenReference' | 'noProfile' | 'invalidProfile' | 'nonPlanarFace'
  | 'emptyResult' | 'kernelFailure'
  | 'invalidExpression'            // an error everywhere except a sketch, where it is a warning
  | 'invalidExtent'                // an extent up to a plane cannot reach it (D47)
  | 'invalidHole'                  // the dimensions do not make a hole (D46)
  | 'invalidPattern'               // a grid of more than 200 places, or with two places in one (D53)
  | 'invalidClearance'             // a tool of a combine cannot be moved by its clearance (D56)
  | 'invalidAxis'                  // an axis of no length, or for a revolve not in the plane of its profile or with the profile on both sides of it (D58)
  // warnings: the feature has a result
  | 'sketchConflict' | 'brokenProjection' | 'degenerateProjection' | 'unsupportedProjection'
  | 'noEffect'
  | 'notJoined'                    // added material apart from its target, judged once at the end of the step (D79)
  | 'unconditionalDependent'       // no condition of its own, refers to a feature with a condition (D84); from the shared step
  | 'gearMesh' | 'gearInterference';   // from the gear generator, see Profile generators

interface FeatureResult {
  status: 'ok' | 'warning' | 'suppressed' | 'error';
  error?: Issue;                 // only with status 'error'
  warnings: Issue[];
  bodies: Id[];                  // bodies the feature created: an extrusion with `new` and a split their own, a pattern of a body its copies
  plane?: { origin: Vec3; x: Vec3; y: Vec3; normal: Vec3 };   // sketch, plane
  sketch?: {
    points: Record<Id, { x: number; y: number }>;   // the positions used, the projected ones included
    radii: Record<Id, number>;
    degreesOfFreedom: number;
    conflicting: Id[];
    redundant: Id[];
    measurements: Record<Id, number>;               // values of reference dimensions
    valid: boolean;                                 // false = some curves make no valid loops (D80)
    regions: { ref: RegionRef; loops: Float64Array[] }[];   // the regions that stand, for drawing and picking: all when valid (D80)
    invalidCurves?: Id[];                           // present when not valid: the curves of the faulty parts, sorted (D80)
  };
  fieldErrors?: Record<FieldPath, ExpressionError>;   // expression errors by field
  facts?: Record<string, number | boolean | Vec3>;    // what the profile generator published
  values?: Record<FieldPath, number>;                 // values of fields with an expression used in this recompute
}
```

- `evaluate` is a pure function of the document.
- The replay is linear from the first feature. The state after each feature is memoised by the identity of the feature object and the identity of the previous state, so an unchanged beginning of the log is not recomputed. With expressions the key is the resolved feature (see Parameters and expressions), so the identity changes only when a value of an expression changes. A module that reads an object of the document beside the feature names it by `input(feature, doc)` (D55: the mesh feature names its entry of `meshes`); the memo keeps the input with the step and uses a remembered step only when the input is the same object, so a change of anything else recomputes nothing there, and an entry added under an ID a feature already named recomputes it. `rehang` carries the input over to the new feature object.
- **The settings replay everything (D93).** The state before the first feature is keyed by the object `doc.settings`, so the command `setSettings`, which gives a new object, recomputes every feature, as a load of a file with another tolerance does; the same value returns the document itself and recomputes nothing, and a batch that ends on the value it started with keeps the settings object. Undo gives back the document of before, and its states while the evaluator keeps them. What may outlive a change of the settings is what a step takes from outside the replay: the solid of a placed stored mesh is kept by its entry (`PLACED` of `features/mesh.ts`), so after `setSettings` it is the same object. A memo keyed by solids alone whose answer depends on the tolerance therefore keys the tolerance too: the measure of a shared volume of the query `interference` (`shared:<tolerance>`, whose search for the depth is bounded by it) and the pair of the query `gap`. `analyzeBody` and `movedOutwards` compare the tolerance already; every other body is a new solid.
- A feature in the state `error` acts as an empty operation and the replay goes on. What depends on it ends in an error too.
- **A sketch publishes what stands of its profile (D80).** The step asks `profileOf` for the partial result: `valid` stays false when any curve is faulty, `regions` lists the regions that stand (all of them when valid) and `invalidCurves` the curves of the faulty parts ([naming.md](naming.md), "Validity per part"). The state of the sketch keeps the whole `Profile` (`SketchState.profile`, with `partial`). An invalid profile is no warning of the sketch, as before: an open or unfinished outline is a legitimate sketch; the features over the lost regions carry the error.
- A feature in the state `warning` has a result, and the features that depend on it work with it normally.
- **A warning is the state of its step** and is not judged again by a later feature. `notJoined` (D79) is judged once at the end of the step of an add, a pattern of features or a combine `union`, on the body as the step leaves it against the body as the step found it; a piece a later feature joins keeps the warning at the feature that made it, and `pieces` of the query `body` (with `at`) says how many pieces a body is in at any feature.
- A suppressed feature (`suppressed`) acts as an empty operation, the same as a feature in error. What depends on it ends in `brokenReference`, a projection in `brokenProjection`. This holds also for a feature suppressed by its condition (D84): suppression does not spread to dependents, so a switch is the same condition on every feature of its group.
- **The order in the shared step (D84).** First a condition of the suppression that cannot be evaluated (`errors.suppressed` of the resolution): the error `invalidExpression` with `suppressed` first in `refs` and in `fieldErrors`, for every type, the sketch too (`keepsLastValidValues` is about numbers a shape can be drawn with; whether the feature exists at all is not guessed from a last value), and it wins over a stored `true`. Then `feature.suppressed`, which is the resolved value of the condition when the feature has one: `status: 'suppressed'`. Then a numeric field in error and the step of the module, as before. The value of the condition is resolved like a number and written back ([document.md](document.md), "Parameters and expressions"); nothing is written back inside an inserted document.
- **The warning `unconditionalDependent` (D84)** is made by the shared step, by no module. `done` adds a feature with an entry `suppressed` in `expressions` to the slot `switched` of the state, in every status (`ok`, `suppressed`, `error`). For a feature without such an entry the shared step reads `spec.refs(feature)`, keeps the references whose feature (`refFeature` of `document.ts`: a body gives the feature that owns it, an entity of a sketch, a stored mesh or document and what belongs to them give none) is in `switched`, and groups their distinct paths by that feature in the order of the references; with any, `done` appends the issue to the warnings of a result whose status is `ok` or `warning`, after the warnings of the module (a `notJoined` first) and once, and makes an `ok` a `warning`. `refs` are the IDs of those features; the detail names the paths (`"boss" at external/e3; "lipRing" at tools`). Its inputs are the feature and the state before it, which are the key of the memo, so it costs no step and is remembered with the step; a condition set on a feature, changed or removed makes it a new feature object, so its step and every step after it are computed in that recompute, and the warning comes and goes in the command that causes it. It is not transitive: only a feature with a condition of its own is in `switched`, so in a chain X on Y on Z with only Z conditional, Y is warned, and X once Y has its condition. While the feature it follows is off, the dependent is in `brokenReference` and an error carries no warnings; a sketch that projects from it (`brokenProjection`) and a gear meshed with it (`gearMesh`) only warn and keep this warning. It is there at a feature (`at`), in a preview and inside the recompute of an inserted document, which does not carry it up.
- **The sections of the document** (body properties, D48; the mechanism, D49) are evaluated after the timeline, with the parameters and the checks (`evaluateSections`): from the document, the bodies of the state, the environment of the parameters and the state of the recompute (the sketches, for the axis of a joint). The mechanism of a state after a feature (`at`) is resolved against that state: a body not made yet is missing, a joint whose axis comes later is in error there. Nothing in the timeline is recomputed for a change of one, except a mesh feature whose entry of `meshes` the change replaced (through `input`, above). `Evaluator.evaluate` returns, next to the write-backs of features, the sections whose numbers of expressions changed (`sections`), and `settle` of the engine puts them into the document in the same undo step. The last few results of every key are kept, so an equal result is the same object, also after a preview in between.
- **A body keeps its `Solid` object while no feature changes it** (D57): `applyTool` leaves the object of a target its tool did not change, a pattern of a body leaves its source, every step carries the other bodies over, and no step changes a solid in place; a feature that changes a body gives it a new object. The parts list rests on it: a copy made by `transformSolid` is one mesh with its origin for as long as both keep their objects (`shapeOrigin`, [api.md](api.md), the parts list). A new feature type has to keep to it.
- `upTo` ends the replay at the given feature. A preview while a feature in the middle of the log is edited therefore computes nothing after it.

**The table of face numbers.** Face numbers are part of the memoised state, not a property of one run. The state after each feature carries the table of names; a feature that creates new faces adds their names to the end of the table of the previous state. A face number is thus a function of the beginning of the log and holds even when the beginning is taken from the cache. There is one table shared by all bodies; the numbers are not stored in the document.

A dependency graph (skipping independent features) is a possible later optimisation.
