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
