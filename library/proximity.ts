// GH Proximity 3D: the K nearest neighbours of every point, with Grasshopper's octree visit order
// and sorted-slot insertion so exact distance ties (common on grids) resolve the same way.

export type ProximityOptions = {
    /** Neighbours per point (GH "Group"), at least 1. */
    maxCount: number;
    /** Neighbours closer than this are skipped. */
    minDist?: number;
    /** Neighbours farther than this are skipped. */
    maxDist?: number;
};

/** Neighbour lists in CSR form: neighbours of point i are `indices[offsets[i] .. offsets[i+1]]`, nearest first. */
export type Neighbours = { offsets: Int32Array; indices: Int32Array };

const GROUP_LIMIT = 10;

// Child visit order per octant of the query point, from Node3Leaf.SolveProximity.
// Index bits: 4 = x >= xm, 2 = y >= ym, 1 = z >= zm. Children: A=0 .. H=7.
const [A, B, C, D, E, F, G, H] = [0, 1, 2, 3, 4, 5, 6, 7];
const VISIT_ORDER = Int8Array.from([
    [A, B, D, E, C, H, F, G], // x<, y<, z<
    [E, H, F, A, D, B, G, C], // x<, y<, z>=
    [D, A, C, H, E, G, B, F], // x<, y>=, z<
    [H, D, E, G, A, C, F, B], // x<, y>=, z>=
    [B, A, C, F, D, E, G, H], // x>=, y<, z<
    [F, B, E, G, A, C, H, D], // x>=, y<, z>=
    [C, B, D, G, A, H, F, E], // x>=, y>=, z<
    [G, C, H, F, B, D, E, A], // x>=, y>=, z>=
].flat());

/**
 * GH's octree (Node3Leaf) in flat arrays. Node i has bounds `box[6i .. 6i+6]` (x0,x1,y0,y1,z0,z1).
 * An inner node lists its children A..H in `child[8i .. 8i+8]` (-1 when empty); a leaf has
 * `child[8i] = -1 - start` and owns `order[start .. end[i]]`, in ascending point order.
 */
type Octree = { box: Float64Array; child: Int32Array; end: Int32Array; order: Int32Array; leaf: Uint8Array };

export function buildOctree(p: ArrayLike<number>, n: number): Octree {
    const box: number[] = [];
    const child: number[] = [];
    const end: number[] = [];
    const leaf: number[] = [];
    const order = new Int32Array(n);
    let filled = 0;

    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < n; i++) {
        const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
        x0 = Math.min(x0, x); x1 = Math.max(x1, x);
        y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }

    // `mine` are the points this node owns, ascending. A point on a shared face goes to the first
    // child (A..H) whose closed box contains it.
    const add = (b: number[], mine: number[]): number => {
        const id = end.length;
        box.push(...b);
        child.push(-1, -1, -1, -1, -1, -1, -1, -1);
        end.push(0);
        leaf.push(0);
        const [bx0, bx1, by0, by1, bz0, bz1] = b;
        const diag2 = (bx1 - bx0) * (bx1 - bx0) + (by1 - by0) * (by1 - by0) + (bz1 - bz0) * (bz1 - bz0);
        if (mine.length <= GROUP_LIMIT || !(diag2 > 1e-8)) {
            leaf[id] = 1;
            child[id * 8] = filled;
            for (const i of mine) order[filled++] = i;
            end[id] = filled;
            return id;
        }
        const xm = 0.5 * (bx0 + bx1), ym = 0.5 * (by0 + by1), zm = 0.5 * (bz0 + bz1);
        const boxes = [
            [bx0, xm, by0, ym, bz0, zm], [xm, bx1, by0, ym, bz0, zm], [xm, bx1, ym, by1, bz0, zm], [bx0, xm, ym, by1, bz0, zm],
            [bx0, xm, by0, ym, zm, bz1], [xm, bx1, by0, ym, zm, bz1], [xm, bx1, ym, by1, zm, bz1], [bx0, xm, ym, by1, zm, bz1],
        ];
        let rest = mine;
        boxes.forEach((cb, c) => {
            const take: number[] = [];
            const keep: number[] = [];
            for (const i of rest) {
                const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
                (x >= cb[0] && x <= cb[1] && y >= cb[2] && y <= cb[3] && z >= cb[4] && z <= cb[5] ? take : keep).push(i);
            }
            rest = keep;
            if (take.length > 0) child[id * 8 + c] = add(cb, take);
        });
        return id;
    };
    add([x0, x1, y0, y1, z0, z1], Array.from({ length: n }, (_, i) => i));
    return { box: Float64Array.from(box), child: Int32Array.from(child), end: Int32Array.from(end), order, leaf: Uint8Array.from(leaf) };
}

/**
 * K nearest neighbours of every point in `points` (flat xyz), excluding the point itself.
 * Matches GH Proximity 3D's output order, including how exact distance ties are broken.
 */
export function proximity3d(points: ArrayLike<number>, { maxCount, minDist = -Infinity, maxDist = Infinity }: ProximityOptions): Neighbours {
    const n = Math.floor(points.length / 3);
    const K = Math.max(1, Math.floor(maxCount));
    const offsets = new Int32Array(n + 1);
    if (n === 0) return { offsets, indices: new Int32Array(0) };

    const p = points instanceof Float64Array ? points : Float64Array.from(points);
    const min2 = minDist < 0 ? -Number.MAX_VALUE : minDist * minDist;
    const max2 = maxDist >= 1e150 ? Number.MAX_VALUE : maxDist * maxDist;
    const { box, child, end, order, leaf } = buildOctree(p, n);

    // Sorted result slots for the current query, padded with (MAX_VALUE, -1) like GH.
    const slotD = new Float64Array(K);
    const slotI = new Int32Array(K);
    const stack = new Int32Array(8 * 64 + 8);
    const indices = new Int32Array(n * K);
    let written = 0;

    for (let qi = 0; qi < n; qi++) {
        slotD.fill(Number.MAX_VALUE);
        slotI.fill(-1);
        const qx = p[qi * 3], qy = p[qi * 3 + 1], qz = p[qi * 3 + 2];

        // Depth-first in GH's visit order; a node is tested when popped, which is when the
        // recursive version would test it.
        let top = 0;
        stack[top++] = 0;
        while (top > 0) {
            const nd = stack[--top];
            const b = nd * 6;
            const bx0 = box[b], bx1 = box[b + 1], by0 = box[b + 2], by1 = box[b + 3], bz0 = box[b + 4], bz1 = box[b + 5];
            const dx = qx < bx0 ? bx0 - qx : qx > bx1 ? qx - bx1 : 0;
            const dy = qy < by0 ? by0 - qy : qy > by1 ? qy - by1 : 0;
            const dz = qz < bz0 ? bz0 - qz : qz > bz1 ? qz - bz1 : 0;
            const near2 = dx * dx + dy * dy + dz * dz;
            if (near2 >= slotD[K - 1] || near2 > max2) continue;
            // GH also skips nodes whose farthest point is within the minimum radius. With a zero
        // radius that only happens for a zero-size node at the query point; test it cheaply.
        if (min2 > 0 ? maxDistanceSquared(box, b, qx, qy, qz) <= min2 : min2 === 0 && near2 === 0 && bx0 === bx1 && by0 === by1 && bz0 === bz1) continue;

            if (leaf[nd]) {
                for (let s = child[nd * 8], e = end[nd]; s < e; s++) {
                    const j = order[s];
                    if (j === qi) continue;
                    const ex = qx - p[j * 3], ey = qy - p[j * 3 + 1], ez = qz - p[j * 3 + 2];
                    const d2 = ex * ex + ey * ey + ez * ez;
                    if (d2 < min2 || d2 > max2) continue;
                    // .NET List<double>.BinarySearch: any matching index, else the insertion point.
                    let lo = 0, hi = K - 1, pos = -1;
                    while (lo <= hi) {
                        const m = lo + ((hi - lo) >> 1);
                        const v = slotD[m];
                        if (v === d2) { pos = m; break; }
                        if (v < d2) lo = m + 1;
                        else hi = m - 1;
                    }
                    if (pos < 0) pos = lo;
                    if (pos === K) continue;
                    if (pos !== K - 1 && slotI[pos] >= 0) {
                        for (let k = K - 1; k > pos; k--) {
                            slotD[k] = slotD[k - 1];
                            slotI[k] = slotI[k - 1];
                        }
                    }
                    slotD[pos] = d2;
                    slotI[pos] = j;
                }
                continue;
            }
            const xm = 0.5 * (bx0 + bx1), ym = 0.5 * (by0 + by1), zm = 0.5 * (bz0 + bz1);
            const o = ((qx < xm ? 0 : 4) | (qy < ym ? 0 : 2) | (qz < zm ? 0 : 1)) * 8;
            for (let k = 7; k >= 0; k--) {
                const c = child[nd * 8 + VISIT_ORDER[o + k]];
                if (c >= 0) stack[top++] = c;
            }
        }
        for (let k = 0; k < K && slotI[k] >= 0; k++) indices[written++] = slotI[k];
        offsets[qi + 1] = written;
    }
    return { offsets, indices: written === indices.length ? indices : indices.slice(0, written) };
}

// Node3Leaf.MaximumDistanceSquared.
function maxDistanceSquared(box: Float64Array, i: number, x: number, y: number, z: number): number {
    const x0 = box[i], x1 = box[i + 1], y0 = box[i + 2], y1 = box[i + 3], z0 = box[i + 4], z1 = box[i + 5];
    const xm = 0.5 * (x0 + x1), ym = 0.5 * (y0 + y1), zm = 0.5 * (z0 + z1);
    let a = xm - x0, b = ym - y0, c = zm - z0;
    if (x < xm) a = x1 - x; else if (x > xm) a = x - x0;
    if (y < ym) b = y1 - y; else if (y > ym) b = y - y0;
    if (z < zm) c = z1 - z; else if (z > zm) c = z - z0;
    return a * a + b * b + c * c;
}
