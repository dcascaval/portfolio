// GH "Cull Duplicates" (point version) in its "Average" mode.

/**
 * Points are inserted one at a time. A point within `tolerance` of the nearest point kept so far
 * is merged with it into their weighted average (weights = how many inputs each stands for), and
 * the merged point is inserted again the same way, so clusters chain together. Returns the kept
 * points (flat xyz) and their weights (GH's "Valence" output). Output order is insertion order;
 * GH's comes from its internal octree, so compare unordered.
 *
 * The kept set changes on every merge, so this is a brute-force search rather than the static
 * Octree; the inputs here are a few dozen points.
 */
export function cullDuplicatesAverage(points: ArrayLike<number>, tolerance: number): { points: Float64Array; valence: Int32Array } {
    const kept: { p: [number, number, number]; w: number }[] = [];
    for (let i = 0; i < points.length / 3; i++) {
        let p: [number, number, number] = [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]];
        let w = 1;
        for (;;) {
            let best = -1;
            let bestD = Infinity;
            kept.forEach((q, j) => {
                const dd = Math.hypot(q.p[0] - p[0], q.p[1] - p[1], q.p[2] - p[2]);
                if (dd < bestD) [best, bestD] = [j, dd];
            });
            if (best < 0 || bestD > tolerance) {
                kept.push({ p, w });
                break;
            }
            const q = kept.splice(best, 1)[0];
            const s = q.w + w;
            p = [0, 1, 2].map(k => (q.p[k] * q.w + p[k] * w) * (1 / s)) as [number, number, number];
            w = s;
        }
    }
    return { points: Float64Array.from(kept.flatMap(k => k.p)), valence: Int32Array.from(kept, k => k.w) };
}
