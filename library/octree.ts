// Static octree over points or axis-aligned boxes, stored in flat typed arrays. Ported from
// Concept's Kernel/Geometry/Octree.ts (box intersection / containment / frustum queries) and
// extended with nearest-neighbour, k-nearest and radius queries.
//
// Items are addressed by index (the order they were passed in). Points are flat xyz; boxes are
// flat [minX, minY, minZ, maxX, maxY, maxZ]. The tree is built once in bulk: rebuild it when the
// items change (building 10k points takes a few milliseconds).
//
// Layout: a node owns `items[itemStart[i] .. itemEnd[i]]` (a leaf's items, or a branch's boxes
// that straddle its centre, as in Concept), and its whole subtree owns
// `items[itemStart[i] .. subtreeEnd[i]]`. Children are contiguous: `firstChild[i] .. +childCount[i]`.
// Node bounds are tight around everything in the subtree.

export type Bounds3 = { min: readonly [number, number, number]; max: readonly [number, number, number] };

/** Anything with a unit normal and offset, `distance = normal · p + constant` (three.js `Plane` fits). */
export type PlaneLike = { normal: { x: number; y: number; z: number }; constant: number };

export type OctreeOptions = {
    /** Items per leaf before it splits. Default 8. */
    leafSize?: number;
    /** Maximum depth, guarding against many coincident items. Default 24. */
    maxDepth?: number;
};

export type NearestOptions = {
    /** Only items at distance <= maxDist. */
    maxDist?: number;
    /** Only items at distance >= minDist. */
    minDist?: number;
    /** Item index to skip (typically the query point itself). */
    exclude?: number;
};

/** Neighbour lists in CSR form: neighbours of item i are `indices[offsets[i] .. offsets[i+1]]`, nearest first. */
export type NeighbourLists = { offsets: Int32Array; indices: Int32Array; distances: Float64Array };

// Queries per block in kNearestAll.
const BLOCK_SIZE = 16;

export class Octree {
    /** Number of items. */
    readonly count: number;
    /** True when built from points: item boxes are degenerate and stored as xyz only. */
    readonly isPoints: boolean;
    /** Item indices in tree order. */
    readonly items: Int32Array;
    /** Item geometry in tree order: xyz per item for points, 6 floats per item for boxes. */
    readonly coords: Float64Array;
    readonly nodeBounds: Float64Array; // 6 per node: minX, minY, minZ, maxX, maxY, maxZ
    readonly itemStart: Int32Array;
    readonly itemEnd: Int32Array;
    readonly subtreeEnd: Int32Array;
    readonly firstChild: Int32Array;
    readonly childCount: Uint8Array;
    readonly parent: Int32Array;

    // Query scratch, reused between calls.
    private stack: Int32Array = new Int32Array(256);
    private heapD: Float64Array = new Float64Array(16);
    private heapI: Int32Array = new Int32Array(16);
    private stackD: Float64Array = new Float64Array(256);

    /** Octree over points, flat xyz. */
    static fromPoints(points: ArrayLike<number>, options?: OctreeOptions): Octree {
        return new Octree(points, true, options);
    }

    /** Octree over boxes, flat [minX, minY, minZ, maxX, maxY, maxZ] per box. */
    static fromBoxes(boxes: ArrayLike<number>, options?: OctreeOptions): Octree {
        return new Octree(boxes, false, options);
    }

    /** Octree over arbitrary items via their bounds; query results index into `items`. */
    static fromItems<T>(items: readonly T[], bounds: (item: T) => Bounds3, options?: OctreeOptions): Octree {
        const flat = new Float64Array(items.length * 6);
        items.forEach((t, i) => {
            const b = bounds(t);
            flat.set(b.min, i * 6);
            flat.set(b.max, i * 6 + 3);
        });
        return Octree.fromBoxes(flat, options);
    }

    private constructor(src: ArrayLike<number>, isPoints: boolean, { leafSize = 8, maxDepth = 24 }: OctreeOptions = {}) {
        const stride = isPoints ? 3 : 6;
        const n = Math.floor(src.length / stride);
        this.count = n;
        this.isPoints = isPoints;

        // Item boxes in input order (points: min = max).
        const lo = new Float64Array(n * 3);
        const hi = new Float64Array(n * 3);
        for (let i = 0; i < n; i++) {
            for (let a = 0; a < 3; a++) {
                lo[i * 3 + a] = src[i * stride + a];
                hi[i * 3 + a] = src[i * stride + (isPoints ? a : a + 3)];
            }
        }

        const items = new Int32Array(n);
        for (let i = 0; i < n; i++) items[i] = i;
        const tmp = new Int32Array(n);
        const code = new Uint8Array(n);

        const nb: number[] = [];
        const iS: number[] = [];
        const iE: number[] = [];
        const sE: number[] = [];
        const fc: number[] = [];
        const cc: number[] = [];

        const newNode = (start: number, end: number): number => {
            const id = iS.length;
            let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
            for (let s = start; s < end; s++) {
                const i = items[s] * 3;
                if (lo[i] < x0) x0 = lo[i];
                if (lo[i + 1] < y0) y0 = lo[i + 1];
                if (lo[i + 2] < z0) z0 = lo[i + 2];
                if (hi[i] > x1) x1 = hi[i];
                if (hi[i + 1] > y1) y1 = hi[i + 1];
                if (hi[i + 2] > z1) z1 = hi[i + 2];
            }
            nb.push(x0, y0, z0, x1, y1, z1);
            iS.push(start);
            iE.push(end);
            sE.push(end);
            fc.push(-1);
            cc.push(0);
            return id;
        };

        // Splits node `id` at its bounds' centre: straddling boxes stay, the rest go to octants.
        const split = (id: number, depth: number) => {
            const start = iS[id], end = sE[id];
            if (end - start <= leafSize || depth >= maxDepth) return;
            const b = id * 6;
            const cx = 0.5 * (nb[b] + nb[b + 3]), cy = 0.5 * (nb[b + 1] + nb[b + 4]), cz = 0.5 * (nb[b + 2] + nb[b + 5]);
            if (!(nb[b + 3] - nb[b] > 0 || nb[b + 4] - nb[b + 1] > 0 || nb[b + 5] - nb[b + 2] > 0)) return; // all coincident

            // Bucket 0: straddlers; 1..8: octant + 1 (bit 0 = x >= cx, bit 1 = y, bit 2 = z).
            const counts = [0, 0, 0, 0, 0, 0, 0, 0, 0];
            for (let s = start; s < end; s++) {
                const i = items[s] * 3;
                let c: number;
                if (isPoints) {
                    c = 1 + ((lo[i] >= cx ? 1 : 0) | (lo[i + 1] >= cy ? 2 : 0) | (lo[i + 2] >= cz ? 4 : 0));
                } else {
                    const straddles = (lo[i] < cx && hi[i] >= cx) || (lo[i + 1] < cy && hi[i + 1] >= cy) || (lo[i + 2] < cz && hi[i + 2] >= cz);
                    c = straddles ? 0 : 1 + ((lo[i] >= cx ? 1 : 0) | (lo[i + 1] >= cy ? 2 : 0) | (lo[i + 2] >= cz ? 4 : 0));
                }
                code[s] = c;
                counts[c]++;
            }
            // Everything in one octant and nothing straddling would recurse forever on equal
            // bounds only if the items are coincident, which is handled above; otherwise the
            // tight child bounds shrink, so splitting is safe.
            const at = [start];
            for (let c = 0; c < 8; c++) at.push(at[c] + counts[c]);
            for (let s = start; s < end; s++) tmp[at[code[s]]++] = items[s];
            items.set(tmp.subarray(start, end), start);

            let s = start + counts[0];
            iE[id] = s; // straddlers stay here
            const kids: number[] = [];
            for (let c = 1; c <= 8; c++) {
                if (counts[c] === 0) continue;
                kids.push(newNode(s, s + counts[c]));
                s += counts[c];
            }
            fc[id] = kids[0] ?? -1;
            cc[id] = kids.length;
            for (const k of kids) split(k, depth + 1);
        };

        newNode(0, n);
        if (n > 0) split(0, 0);

        this.items = items;
        this.coords = new Float64Array(n * stride);
        for (let s = 0; s < n; s++) {
            const i = items[s];
            for (let a = 0; a < 3; a++) {
                this.coords[s * stride + a] = lo[i * 3 + a];
                if (!isPoints) this.coords[s * stride + 3 + a] = hi[i * 3 + a];
            }
        }
        this.nodeBounds = Float64Array.from(nb);
        this.itemStart = Int32Array.from(iS);
        this.itemEnd = Int32Array.from(iE);
        this.subtreeEnd = Int32Array.from(sE);
        this.firstChild = Int32Array.from(fc);
        this.childCount = Uint8Array.from(cc);
        this.parent = new Int32Array(cc.length).fill(-1);
        for (let i = 0; i < cc.length; i++) for (let c = 0; c < cc[i]; c++) this.parent[fc[i] + c] = i;
    }

    /** Number of nodes. */
    get nodeCount(): number {
        return this.itemStart.length;
    }

    /** Levels below and including the root. */
    depth(node = 0): number {
        let d = 0;
        for (let c = 0; c < this.childCount[node]; c++) d = Math.max(d, this.depth(this.firstChild[node] + c));
        return d + 1;
    }

    // ------------------------------------------------------------------ box / frustum queries

    /** Items whose bounds touch `box` (closed intervals). */
    intersecting(box: Bounds3, out: number[] = []): number[] {
        return this.collect(box, false, out);
    }

    /** Items whose bounds lie entirely inside `box`. */
    contained(box: Bounds3, out: number[] = []): number[] {
        return this.collect(box, true, out);
    }

    private collect(box: Bounds3, contain: boolean, out: number[]): number[] {
        if (this.count === 0) return out;
        const [qx0, qy0, qz0] = box.min;
        const [qx1, qy1, qz1] = box.max;
        const { nodeBounds: nb, coords, items, isPoints } = this;
        const stride = isPoints ? 3 : 6;
        const h = isPoints ? 0 : 3;
        let top = 0;
        this.stack[top++] = 0;
        while (top > 0) {
            const nd = this.stack[--top];
            const b = nd * 6;
            if (nb[b] > qx1 || nb[b + 3] < qx0 || nb[b + 1] > qy1 || nb[b + 4] < qy0 || nb[b + 2] > qz1 || nb[b + 5] < qz0) continue;
            if (nb[b] >= qx0 && nb[b + 3] <= qx1 && nb[b + 1] >= qy0 && nb[b + 4] <= qy1 && nb[b + 2] >= qz0 && nb[b + 5] <= qz1) {
                for (let s = this.itemStart[nd], e = this.subtreeEnd[nd]; s < e; s++) out.push(items[s]);
                continue;
            }
            for (let s = this.itemStart[nd], e = this.itemEnd[nd]; s < e; s++) {
                const o = s * stride;
                const x0 = coords[o], y0 = coords[o + 1], z0 = coords[o + 2];
                const x1 = coords[o + h], y1 = coords[o + h + 1], z1 = coords[o + h + 2];
                const hit = contain
                    ? x0 >= qx0 && x1 <= qx1 && y0 >= qy0 && y1 <= qy1 && z0 >= qz0 && z1 <= qz1
                    : x0 <= qx1 && x1 >= qx0 && y0 <= qy1 && y1 >= qy0 && z0 <= qz1 && z1 >= qz0;
                if (hit) out.push(items[s]);
            }
            top = this.pushChildren(nd, top);
        }
        return out;
    }

    /**
     * Items not entirely behind any of `planes` (normals pointing inward, as in a three.js
     * `Frustum`). Conservative like Concept's: a box straddling two planes outside a corner passes.
     */
    visible(planes: readonly PlaneLike[], out: number[] = []): number[] {
        if (this.count === 0) return out;
        const { nodeBounds: nb, coords, items, isPoints } = this;
        const stride = isPoints ? 3 : 6;
        const h = isPoints ? 0 : 3;
        // A box is behind a plane when its corner farthest along the normal is behind it.
        const outside = (src: ArrayLike<number>, o: number, hOff: number) => {
            for (const { normal: nrm, constant } of planes) {
                const x = nrm.x >= 0 ? src[o + hOff] : src[o];
                const y = nrm.y >= 0 ? src[o + hOff + 1] : src[o + 1];
                const z = nrm.z >= 0 ? src[o + hOff + 2] : src[o + 2];
                if (nrm.x * x + nrm.y * y + nrm.z * z + constant < 0) return true;
            }
            return false;
        };
        let top = 0;
        this.stack[top++] = 0;
        while (top > 0) {
            const nd = this.stack[--top];
            if (outside(nb, nd * 6, 3)) continue;
            for (let s = this.itemStart[nd], e = this.itemEnd[nd]; s < e; s++) if (!outside(coords, s * stride, h)) out.push(items[s]);
            top = this.pushChildren(nd, top);
        }
        return out;
    }

    // ------------------------------------------------------------------ distance queries

    /** Items within distance `r` of (x, y, z) (distance to the item's box), unordered. */
    withinRadius(x: number, y: number, z: number, r: number, out: number[] = []): number[] {
        if (this.count === 0 || !(r >= 0)) return out;
        const r2 = r * r;
        const { nodeBounds: nb, items } = this;
        let top = 0;
        this.stack[top++] = 0;
        while (top > 0) {
            const nd = this.stack[--top];
            if (boxDist2(nb, nd * 6, 3, x, y, z) > r2) continue;
            for (let s = this.itemStart[nd], e = this.itemEnd[nd]; s < e; s++) if (this.itemDist2(s, x, y, z) <= r2) out.push(items[s]);
            top = this.pushChildren(nd, top);
        }
        return out;
    }

    /** The item closest to (x, y, z), or -1 if none qualifies. */
    nearest(x: number, y: number, z: number, options?: NearestOptions): number {
        return this.knnWith(x, y, z, 1, options) > 0 ? this.heapI[0] : -1;
    }

    /**
     * Up to `k` items nearest to (x, y, z), nearest first; equal distances are ordered by index.
     * Writes squared distances to `distances2` when given.
     */
    kNearest(x: number, y: number, z: number, k: number, options?: NearestOptions, distances2?: number[]): number[] {
        const found = this.knnWith(x, y, z, k, options);
        const out: number[] = [];
        for (let i = 0; i < found; i++) {
            out.push(this.heapI[i]);
            distances2?.push(this.heapD[i]);
        }
        return out;
    }

    /**
     * The `k` nearest neighbours of every item, excluding itself; equal distances are ordered by
     * index. Distances are Euclidean (not squared).
     */
    kNearestAll(k: number, { maxDist = Infinity, minDist = 0 }: Omit<NearestOptions, 'exclude'> = {}): NeighbourLists {
        const n = this.count;
        const K = Math.max(0, Math.floor(k));
        const counts = new Int32Array(n);
        const idx = new Int32Array(n * K);
        const dst = new Float64Array(n * K);
        const [max2, min2] = squaredLimits(maxDist, minDist);
        if (n > 0 && K > 0) this.allNearest(K, max2, min2, counts, idx, dst);
        const offsets = new Int32Array(n + 1);
        for (let i = 0; i < n; i++) offsets[i + 1] = offsets[i] + counts[i];
        if (offsets[n] === n * K) return { offsets, indices: idx, distances: dst };
        const indices = new Int32Array(offsets[n]);
        const distances = new Float64Array(offsets[n]);
        for (let i = 0; i < n; i++) {
            indices.set(idx.subarray(i * K, i * K + counts[i]), offsets[i]);
            distances.set(dst.subarray(i * K, i * K + counts[i]), offsets[i]);
        }
        return { offsets, indices, distances };
    }

    // All-items k-nearest, one block of queries (a small subtree, see queryBlocks) at a time:
    //  1. each query takes its k nearest within a seed subtree around the block, an upper bound
    //     on its true k-th distance;
    //  2. one traversal collects the item ranges within the largest bound of the block's box
    //     (an item within bound of a query is within bound of the box holding the query);
    //  3. each query scans those ranges outside the seed, starting from its seed result.
    // Node visits are shared by the block, and the scans are tight loops over contiguous items.
    // A query whose seed has fewer than k qualifying items falls back to its own search.
    private allNearest(K: number, max2: number, min2: number, counts: Int32Array, idx: Int32Array, dst: Float64Array) {
        if (this.heapD.length < K) {
            this.heapD = new Float64Array(K);
            this.heapI = new Int32Array(K);
        }
        const D = this.heapD, I = this.heapI;
        const { nodeBounds: nb, items, coords, isPoints, itemStart, itemEnd, subtreeEnd, firstChild, childCount, parent } = this;
        const seedMin = K + 1;
        const blocks = this.queryBlocks(Math.max(BLOCK_SIZE, seedMin));
        let maxBlock = 0, maxSeed = 0;
        for (let t = 0; t < blocks.length; t += 3) {
            maxBlock = Math.max(maxBlock, blocks[t + 2] - blocks[t + 1]);
            let a = blocks[t];
            while (a > 0 && subtreeEnd[a] - itemStart[a] < seedMin) a = parent[a];
            maxSeed = Math.max(maxSeed, subtreeEnd[a] - itemStart[a]);
        }
        const bound = new Float64Array(maxBlock);
        const seedD = new Float64Array(maxBlock * K);
        const seedI = new Int32Array(maxBlock * K);
        const tD = new Float64Array(maxSeed);
        const tI = new Int32Array(maxSeed);
        let ranges = new Int32Array(64);

        for (let t = 0; t < blocks.length; t += 3) {
            const blk = blocks[t], qs = blocks[t + 1], qe = blocks[t + 2];
            let seed = blk;
            while (seed > 0 && subtreeEnd[seed] - itemStart[seed] < seedMin) seed = parent[seed];
            const ss = itemStart[seed], se = subtreeEnd[seed];

            // 1. Seed bounds.
            let r2 = -1;
            for (let q = qs; q < qe; q++) {
                const self = items[q];
                const o = q * (isPoints ? 3 : 6);
                const x = isPoints ? coords[o] : 0.5 * (coords[o] + coords[o + 3]);
                const y = isPoints ? coords[o + 1] : 0.5 * (coords[o + 1] + coords[o + 4]);
                const z = isPoints ? coords[o + 2] : 0.5 * (coords[o + 2] + coords[o + 5]);
                let m = 0;
                for (let s = ss; s < se; s++) {
                    const d2 = isPoints ? pointDist2(coords, s, x, y, z) : boxDist2(coords, s * 6, 3, x, y, z);
                    if (d2 > max2 || d2 < min2 || s === q) continue;
                    tD[m] = d2;
                    tI[m++] = items[s];
                }
                if (m < K) {
                    // Not enough nearby: search for this query alone.
                    bound[q - qs] = -1;
                    const found = this.knn(x, y, z, K, max2, min2, self);
                    counts[self] = found;
                    for (let j = 0; j < found; j++) {
                        idx[self * K + j] = I[j];
                        dst[self * K + j] = Math.sqrt(D[j]);
                    }
                    continue;
                }
                selectSmallest(tD, tI, m, K);
                const worst = tD[K - 1];
                bound[q - qs] = worst;
                for (let j = 0, o2 = (q - qs) * K; j < K; j++) {
                    seedD[o2 + j] = tD[j];
                    seedI[o2 + j] = tI[j];
                }
                if (worst > r2) r2 = worst;
            }
            if (r2 < 0) continue;

            // 2. Item ranges within r2 of the block's box, merged when contiguous.
            const bb = blk * 6;
            let nr = 0;
            let top = 0;
            let stack = this.stack;
            stack[top++] = 0;
            while (top > 0) {
                const nd = stack[--top];
                if (boxBoxDist2(nb, bb, nd * 6) > r2) continue;
                const s0 = itemStart[nd], e0 = itemEnd[nd];
                if (e0 > s0) {
                    if (nr > 0 && ranges[nr - 1] === s0) ranges[nr - 1] = e0;
                    else {
                        if (nr + 2 > ranges.length) {
                            const g = new Int32Array(ranges.length * 2);
                            g.set(ranges);
                            ranges = g;
                        }
                        ranges[nr++] = s0;
                        ranges[nr++] = e0;
                    }
                }
                const cn = childCount[nd];
                if (top + cn > stack.length) stack = this.growStack(top + cn);
                // Push in reverse so children pop in tree order and ranges stay ascending.
                for (let c = cn - 1, f = firstChild[nd]; c >= 0; c--) stack[top++] = f + c;
            }

            // 3. Scan, starting from the seed results and skipping the seed range.
            for (let q = qs; q < qe; q++) {
                if (bound[q - qs] < 0) continue;
                for (let j = 0, o2 = (q - qs) * K; j < K; j++) {
                    D[j] = seedD[o2 + j];
                    I[j] = seedI[o2 + j];
                }
                const self = items[q];
                const o = q * (isPoints ? 3 : 6);
                const x = isPoints ? coords[o] : 0.5 * (coords[o] + coords[o + 3]);
                const y = isPoints ? coords[o + 1] : 0.5 * (coords[o + 1] + coords[o + 4]);
                const z = isPoints ? coords[o + 2] : 0.5 * (coords[o + 2] + coords[o + 5]);
                let found = K, worst = bound[q - qs];
                for (let h = 0; h < 2 * nr; h += 2) {
                    // Range h/4, minus the seed range [ss, se): even h its part below, odd its part above.
                    const r = (h >> 2) << 1;
                    const lo = h & 2 ? Math.max(ranges[r], se) : ranges[r];
                    const hi = h & 2 ? ranges[r + 1] : Math.min(ranges[r + 1], ss);
                    for (let s = lo; s < hi; s++) {
                        const d2 = isPoints ? pointDist2(coords, s, x, y, z) : boxDist2(coords, s * 6, 3, x, y, z);
                        if (d2 > worst || d2 < min2) continue;
                        found = insert(D, I, found, K, d2, items[s]);
                        if (found === K) worst = D[K - 1];
                    }
                }
                counts[self] = found;
                for (let j = 0; j < found; j++) {
                    idx[self * K + j] = I[j];
                    dst[self * K + j] = Math.sqrt(D[j]);
                }
            }
        }
    }

    // Groups of queries for allNearest as (node, start, end) triples: whole subtrees of at most
    // `size` items, plus the own items (straddling boxes) of larger nodes.
    private queryBlocks(size: number): Int32Array {
        const out: number[] = [];
        const visit = (nd: number) => {
            const s = this.itemStart[nd], e = this.subtreeEnd[nd];
            if (e - s <= size || this.childCount[nd] === 0) {
                if (e > s) out.push(nd, s, e);
                return;
            }
            if (this.itemEnd[nd] > s) out.push(nd, s, this.itemEnd[nd]);
            for (let c = 0; c < this.childCount[nd]; c++) visit(this.firstChild[nd] + c);
        };
        if (this.count > 0) visit(0);
        return Int32Array.from(out);
    }

    private knnWith(x: number, y: number, z: number, k: number, { maxDist = Infinity, minDist = 0, exclude = -1 }: NearestOptions = {}): number {
        const [max2, min2] = squaredLimits(maxDist, minDist);
        return this.knn(x, y, z, Math.floor(k), max2, min2, exclude);
    }

    // Fills heapD/heapI[0 .. result) with the k best (d², index) pairs, ascending. Depth-first,
    // nearest child first, so the prune bound tightens quickly.
    private knn(x: number, y: number, z: number, k: number, max2: number, min2: number, exclude: number): number {
        if (this.count === 0 || k <= 0) return 0;
        if (this.heapD.length < k) {
            this.heapD = new Float64Array(k);
            this.heapI = new Int32Array(k);
        }
        const D = this.heapD, I = this.heapI;
        const { nodeBounds: nb, items, itemStart, itemEnd, firstChild, childCount } = this;
        let found = 0;
        let worst = max2; // prune bound: d² of the k-th best, or max2 until k are found

        const isPoints = this.isPoints, coords = this.coords;
        let stack = this.stack;
        let stackD = this.stackD;
        let top = 0;
        stack[0] = 0;
        stackD[top++] = boxDist2(nb, 0, 3, x, y, z);
        while (top > 0) {
            const nd = stack[--top];
            if (stackD[top] > worst) continue;
            if (min2 > 0 && boxFarDist2(nb, nd * 6, x, y, z) < min2) continue;
            for (let s = itemStart[nd], e = itemEnd[nd]; s < e; s++) {
                const d2 = isPoints ? pointDist2(coords, s, x, y, z) : boxDist2(coords, s * 6, 3, x, y, z);
                if (d2 > worst || d2 < min2) continue;
                const j = items[s];
                if (j === exclude) continue;
                found = insert(D, I, found, k, d2, j);
                if (found === k) worst = D[k - 1];
            }
            const cn = childCount[nd];
            if (top + cn > stack.length) {
                stack = this.growStack(top + cn);
                stackD = this.stackD;
            }
            // Push farthest first so the nearest child is popped next (insertion sort in place).
            const base = top;
            for (let c = 0, f = firstChild[nd]; c < cn; c++) {
                const dc = boxDist2(nb, (f + c) * 6, 3, x, y, z);
                if (dc > worst) continue;
                let p = top++;
                while (p > base && stackD[p - 1] < dc) {
                    stack[p] = stack[p - 1];
                    stackD[p] = stackD[p - 1];
                    p--;
                }
                stack[p] = f + c;
                stackD[p] = dc;
            }
        }
        return found;
    }

    private itemDist2(s: number, x: number, y: number, z: number): number {
        if (this.isPoints) return pointDist2(this.coords, s, x, y, z);
        return boxDist2(this.coords, s * 6, 3, x, y, z);
    }

    private pushChildren(nd: number, top: number): number {
        const cn = this.childCount[nd];
        const stack = top + cn > this.stack.length ? this.growStack(top + cn) : this.stack;
        for (let c = 0, f = this.firstChild[nd]; c < cn; c++) stack[top++] = f + c;
        return top;
    }

    private growStack(size: number): Int32Array {
        if (size > this.stack.length) {
            const len = Math.max(size, this.stack.length * 2);
            const s = new Int32Array(len);
            s.set(this.stack);
            this.stack = s;
            const d = new Float64Array(len);
            d.set(this.stackD);
            this.stackD = d;
        }
        return this.stack;
    }
}

// Inserts (d2, j) into the ascending (d², index) list D/I of length `found` (at most k), skipping
// a duplicate entry. Returns the new length.
function insert(D: Float64Array, I: Int32Array, found: number, k: number, d2: number, j: number): number {
    let p = found;
    while (p > 0 && (D[p - 1] > d2 || (D[p - 1] === d2 && I[p - 1] > j))) p--;
    if (p >= k || (p > 0 && D[p - 1] === d2 && I[p - 1] === j)) return found;
    for (let q = found < k ? found : k - 1; q > p; q--) {
        D[q] = D[q - 1];
        I[q] = I[q - 1];
    }
    D[p] = d2;
    I[p] = j;
    return found < k ? found + 1 : found;
}

function pointDist2(c: Float64Array, s: number, x: number, y: number, z: number): number {
    const ex = c[s * 3] - x, ey = c[s * 3 + 1] - y, ez = c[s * 3 + 2] - z;
    return ex * ex + ey * ey + ez * ez;
}

// Reorders D/I[0 .. m) so that the first k (k <= m) are the k smallest by (d², index), ascending.
function selectSmallest(D: Float64Array, I: Int32Array, m: number, k: number) {
    // Quickselect (median-of-three, Lomuto) until [0, k) holds the k smallest.
    let lo = 0, hi = m - 1;
    while (hi - lo > 16) {
        const mid = (lo + hi) >> 1;
        if (lessAt(D, I, mid, lo)) swapAt(D, I, mid, lo);
        if (lessAt(D, I, hi, lo)) swapAt(D, I, hi, lo);
        if (lessAt(D, I, mid, hi)) swapAt(D, I, mid, hi); // pivot now at hi
        let st = lo;
        for (let t = lo; t < hi; t++) if (lessAt(D, I, t, hi)) swapAt(D, I, t, st++);
        swapAt(D, I, st, hi);
        if (st === k - 1 || st === k) break;
        if (st < k) lo = st + 1;
        else hi = st - 1;
    }
    // Insertion sort of [0, max(k, hi + 1)) covers [0, k) in either case.
    const end = Math.min(m, Math.max(k, hi + 1));
    for (let t = 1; t < end; t++) {
        const d = D[t], i = I[t];
        let p = t;
        while (p > 0 && (D[p - 1] > d || (D[p - 1] === d && I[p - 1] > i))) {
            D[p] = D[p - 1];
            I[p] = I[p - 1];
            p--;
        }
        D[p] = d;
        I[p] = i;
    }
}

function lessAt(D: Float64Array, I: Int32Array, a: number, b: number): boolean {
    return D[a] < D[b] || (D[a] === D[b] && I[a] < I[b]);
}

function swapAt(D: Float64Array, I: Int32Array, a: number, b: number) {
    const d = D[a];
    D[a] = D[b];
    D[b] = d;
    const i = I[a];
    I[a] = I[b];
    I[b] = i;
}

// Squared distance between the node boxes at a[i .. i+6] and a[j .. j+6].
function boxBoxDist2(a: Float64Array, i: number, j: number): number {
    const dx = a[j] > a[i + 3] ? a[j] - a[i + 3] : a[i] > a[j + 3] ? a[i] - a[j + 3] : 0;
    const dy = a[j + 1] > a[i + 4] ? a[j + 1] - a[i + 4] : a[i + 1] > a[j + 4] ? a[i + 1] - a[j + 4] : 0;
    const dz = a[j + 2] > a[i + 5] ? a[j + 2] - a[i + 5] : a[i + 2] > a[j + 5] ? a[i + 2] - a[j + 5] : 0;
    return dx * dx + dy * dy + dz * dz;
}

function squaredLimits(maxDist: number, minDist: number): [number, number] {
    return [maxDist === Infinity ? Infinity : maxDist * maxDist, minDist > 0 ? minDist * minDist : -1];
}

// Squared distance from (x, y, z) to the box at a[o .. o+3] (min) and a[o+h .. o+h+3] (max).
function boxDist2(a: ArrayLike<number>, o: number, h: number, x: number, y: number, z: number): number {
    const dx = x < a[o] ? a[o] - x : x > a[o + h] ? x - a[o + h] : 0;
    const dy = y < a[o + 1] ? a[o + 1] - y : y > a[o + h + 1] ? y - a[o + h + 1] : 0;
    const dz = z < a[o + 2] ? a[o + 2] - z : z > a[o + h + 2] ? z - a[o + h + 2] : 0;
    return dx * dx + dy * dy + dz * dz;
}

// Squared distance from (x, y, z) to the farthest corner of the node box at a[o .. o+6].
function boxFarDist2(a: ArrayLike<number>, o: number, x: number, y: number, z: number): number {
    const dx = Math.max(x - a[o], a[o + 3] - x);
    const dy = Math.max(y - a[o + 1], a[o + 4] - y);
    const dz = Math.max(z - a[o + 2], a[o + 5] - z);
    return dx * dx + dy * dy + dz * dz;
}
