Geometry functions ported from old Grasshopper definitions, imported by art scenes as `@lib/...`; they return plain data (Float32Arrays, point/segment/colour arrays) and never import React or three.js.

## Spatial lookups: use `octree.ts`

Any spatial query (nearest neighbours, k-nearest, radius search, closest point, box intersection or containment, frustum culling) goes through `Octree` in `octree.ts`, not brute-force loops or a bespoke grid. Build it once per point/box set and query it as often as needed:

```ts
import { Octree } from '@lib/octree';

const tree = Octree.fromPoints(points); // flat xyz; or Octree.fromBoxes(flatMinMax), Octree.fromItems(items, bounds)
tree.nearest(x, y, z);                  // index of the closest item, or -1
tree.kNearest(x, y, z, 8, { maxDist }); // indices, nearest first (ties by index)
tree.withinRadius(x, y, z, r);          // unordered indices
tree.intersecting({ min, max });        // also contained(box) and visible(frustumPlanes)
tree.kNearestAll(15, { minDist });      // CSR neighbour lists for every item (as in proximity.ts)
```

Results are item indices into the input order. The tree is static: rebuild it when the items change (about 2 ms for 10k points). `proximity.ts` (GH Proximity 3D) is a thin wrapper over `kNearestAll`.

## Scene stages: cache with `lastCall`

A scene port (see `scenes/fragmentShift.ts`) is a chain of stage functions, each a pure function of its inputs. Wrap every stage in `lastCall` from `memo.ts`:

```ts
export const swirledGrid = lastCall(function swirledGrid(n: number, noise: Noise, opts: { offset: number }) { ... });
```

A wrapped stage called again with equal arguments returns its previous output, the same object. Arguments are equal under `Object.is`, or, for plain objects and arrays, when their entries are `Object.is`-equal one level deep, so option bags built fresh on every call still hit the cache. Typed arrays compare by reference. Because an unchanged stage returns an unchanged reference, the next stage hits its cache too: after a slider change only the stages downstream of it recompute, and React components receiving stage outputs see stable props without their own `useMemo` chains.

Rules for stages:

- Pass each stage only the values it uses (not the whole params object), or unrelated slider changes will miss its cache.
- Never mutate a stage's inputs or outputs; copy first if you need to.
- The cache holds one call per stage, shared by all callers, so two scenes alternating different arguments recompute every time (still correct).

## Curves, meshes and point merging (added with Tangential Curvature)

- `bspline.ts`: non-rational B-spline curves in Rhino's knot layout: `evaluate` (point plus first and second derivatives), `tangentAt`, `curvatureAt` (RhinoCommon CurvatureAt), `arcLength`, `divideByCount` (equal arc length, like Curve.DivideByCount), and `interpolatePeriodic` (GH Interpolate with Periodic on and chord knots, reparameterized to [0, 1]; it matches Rhino's control points to 1e-10). `curve.ts` remains the open (non-periodic) interpolation used by Fragment Shift.
- `mesh.ts`: `meshSphere` (GH Mesh Sphere / Mesh.CreateFromSphere layout), `catmullClark` (one level of Catmull-Clark on a closed mesh, as Weaverbird does), `faceCentersAndNormals` (Rhino's face centre and normal conventions), and `meshEdges`.
- `cullDuplicates.ts`: GH Cull Duplicates in its "Average" mode (chained weighted merges, with valence). It uses brute-force search because the kept set changes on every merge; inputs are small.
- `graphMapper.ts`: `conicGraph(cx, cy)`, GH's Conic graph type, alongside `bezierGraph` and `fastBezierGraph` (table + Newton, for a million calls).

## Graphs, skeletons and tubes (added with Flow Bloom)

- `graph.ts`: weighted undirected graphs as flat edge lists (`Int32Array`, two vertex indices per edge). `shortestPathTree` (Dijkstra with a binary heap) and `pathTo` replace the "Shortest Walk in Gh" plug-in. That plug-in runs one A* per wanted path with an admissible Euclidean heuristic, so one tree from the shared start gives the same walks up to exact ties. `edgeLengths` gives Euclidean edge lengths.
- `betaSkeleton.ts`: `betaSkeleton(points, beta)` on 3D points. For beta ≤ 1 it uses the angle test from bskel.gh's C# component. For beta ≥ 1 it uses the lune: 1 is the Gabriel graph and 2 the relative neighbourhood graph (the rule of Impala's 2018 dev `parBetaSkelton`). Each pair is tested against its own nearest neighbours first, then against an octree query, so 400 points take about 30 ms.
- `populate.ts`: `populateWith(count, seed, next)` is GH's PopulationSolver with any candidate generator, and `populateBox` now uses it. `populateSphere` is Populate Geometry on a GH Sphere and matches Rhino 9 captures to 1e-11.
- `colorGrid.ts`: a small grid of colours sampled bilinearly, for an Image Sampler whose picture is smooth enough to act as a 2D gradient. Rows run bottom first, like GH's sampling, and coordinates wrap like GH's default TileFlipX.
- `tubes.ts`: `tubeSkeleton` builds tube topology along polylines that index one shared point list: one ring per point with parallel-transport frames, plus a pole at each free end. A tube whose first point already has a ring branches off it (reusing its vertices and frame), so trees of tubes are welded with no duplicate rings. Every vertex is stored as a centre plus a unit offset, so animating the radii only rewrites positions.

## Decoherence (added with the Scala.js port)

- `random.ts`: `JavaRandom`, `java.util.Random` (and so `scala.util.Random`, which Scala.js reproduces exactly). BigInt LCG; fine for the few thousand draws a piece makes.
- `scenes/decoherence.ts`: the CPU half of Decoherence (image → Lab height field → sampled triangles → neighbour links → octree boxes → field elements and the seed sheet). It keeps the original's own octree (inclusive bounds, so a point on a shared face lands in several leaves; leaves of 5) instead of `octree.ts`, because its leaves are the boxes the piece draws and their order drives the RNG streams. The streamline tracing runs on the GPU in `src/art/scenes/decoherence-sim.ts`.

## Binary Visualization (added with binviz)

- `scenes/binaryVisualization.ts`: a window of a file's bytes as points (b[i], b[i+1], b[i+2]), shaded by binviz's repetition score (−Σ p ln p over the bytes of the following window). `byteRange` is the C# reader's window arithmetic, so the page can read just that slice of a large file. The score slides a value histogram along the bytes (O(n)), and colours use `fastBezierGraph`, so a 1 MB window scores and colours in about 0.2 s; it reuses `remap` and `hslToRgb`.

## Rotations and bounding boxes (added with Marching Patterns)

- `xform.ts`: row-major 4×4 transforms as RhinoCommon builds them: `rotation(axis, center, degrees)` (GH Rotate), `multiply(a, b)` (b first; GH Compound of [T0, T1, T2] is T2·T1·T0), and `transformedBoxVolume(points, m)`, the world-axis bounding-box volume of a transformed point set with each coordinate rounded to float32 as Rhino stores transformed mesh vertices (matches rhinoscriptsyntax's TransformObject + BoundingBox to 1e-12).
- `scenes/marchingPatterns.mesh.ts`: float32 vertices (base64) of the selectable shapes as Rhino 9 meshes them through tform.gh's own Mesh Brep settings, so the port doesn't need to mesh NURBS: the ConeOid (3426), the disconnected Boxee solid (1062) and the surface of sweep-srf.3dm (205). `marchingPatterns.ts` adds an analytic capped pipe and caches the volume field per shape.
