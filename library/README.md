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
- `graphMapper.ts`: `conicGraph(cx, cy)`, GH's Conic graph type, alongside `bezierGraph`.

## Graphs, skeletons and tubes (added with Flow Bloom)

- `graph.ts`: weighted undirected graphs as flat edge lists (`Int32Array`, two vertex indices per edge). `shortestPathTree` (Dijkstra with a binary heap) and `pathTo` replace the "Shortest Walk in Gh" plug-in. That plug-in runs one A* per wanted path with an admissible Euclidean heuristic, so one tree from the shared start gives the same walks up to exact ties. `edgeLengths` gives Euclidean edge lengths.
- `betaSkeleton.ts`: `betaSkeleton(points, beta)` on 3D points. For beta ≤ 1 it uses the angle test from bskel.gh's C# component. For beta ≥ 1 it uses the lune: 1 is the Gabriel graph and 2 the relative neighbourhood graph (the rule of Impala's 2018 dev `parBetaSkelton`). Each pair is tested against its own nearest neighbours first, then against an octree query, so 400 points take about 30 ms.
- `populate.ts`: `populateWith(count, seed, next)` is GH's PopulationSolver with any candidate generator, and `populateBox` now uses it. `populateSphere` is Populate Geometry on a GH Sphere and matches Rhino 9 captures to 1e-11.
- `colorGrid.ts`: a small grid of colours sampled bilinearly, for an Image Sampler whose picture is smooth enough to act as a 2D gradient. Rows run bottom first, like GH's sampling, and coordinates wrap like GH's default TileFlipX.
- `tubes.ts`: `tubeSkeleton` builds tube topology along polylines that index one shared point list: one ring per point with parallel-transport frames, plus a pole at each free end. A tube whose first point already has a ring branches off it (reusing its vertices and frame), so trees of tubes are welded with no duplicate rings. Every vertex is stored as a centre plus a unit offset, so animating the radii only rewrites positions.
