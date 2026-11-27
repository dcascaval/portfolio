// Tube meshes along polylines with radii chosen later. `tubeSkeleton` builds the topology once:
// a ring of `sides` vertices around every centreline point (parallel-transport frames, so tubes
// don't twist) plus a pole vertex closing each end. A vertex sits at `centre + offset * radius`,
// so a caller that animates radii only rewrites positions, never topology.
//
// Tubes index into one shared point list, and each point gets at most one ring. A tube whose first
// point already has a ring (from an earlier tube) branches off it: it reuses those vertices and
// continues that ring's frame instead of opening with a pole, so a branch is welded to its trunk.

export type TubeSkeleton = {
    sides: number;
    /** Per vertex: the centreline point it belongs to (flat xyz). */
    centres: Float32Array;
    /** Per vertex: unit offset from its centre (ring vertices: perpendicular; poles: along the axis). */
    offsets: Float32Array;
    /** Per vertex: index of its centreline point (poles use the end points). */
    point: Int32Array;
    /** Triangles, 3 vertex indices each. */
    triangles: Uint32Array;
};

type V3 = [number, number, number];

/** `points` is flat xyz; each tube lists its point indices (at least 2). */
export function tubeSkeleton(points: ArrayLike<number>, tubes: ArrayLike<number>[], sides: number): TubeSkeleton {
    const centres: number[] = [], offsets: number[] = [], point: number[] = [], triangles: number[] = [];
    const ringOf = new Map<number, { v: number; n: V3 }>();
    const P = (i: number): V3 => [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]];
    const put = (i: number, o: V3) => {
        centres.push(...P(i));
        offsets.push(...o);
        point.push(i);
        return point.length - 1;
    };
    const ring = (i: number, t: V3, n: V3) => {
        const b = cross(t, n), v = point.length;
        for (let k = 0; k < sides; k++) {
            const a = (2 * Math.PI * k) / sides, ca = Math.cos(a), sa = Math.sin(a);
            put(i, [n[0] * ca + b[0] * sa, n[1] * ca + b[1] * sa, n[2] * ca + b[2] * sa]);
        }
        ringOf.set(i, { v, n });
        return v;
    };
    const fan = (pole: number, r: number, flip: boolean) => {
        for (let k = 0; k < sides; k++) {
            const k1 = (k + 1) % sides;
            triangles.push(pole, r + (flip ? k1 : k), r + (flip ? k : k1));
        }
    };

    for (const tube of tubes) {
        const m = tube.length;
        // Central-difference tangent at position j of this tube.
        const tangent = (j: number) => {
            const a = P(tube[Math.max(j - 1, 0)]), b = P(tube[Math.min(j + 1, m - 1)]);
            return normalize([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
        };
        let t = tangent(0);
        let prev: number, n: V3;
        const branch = ringOf.get(tube[0]);
        if (branch) {
            prev = branch.v;
            n = branch.n;
        } else {
            const ax: V3 = Math.abs(t[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
            n = normalize(cross(cross(t, ax), t));
            const pole = put(tube[0], [-t[0], -t[1], -t[2]]);
            prev = ring(tube[0], t, n);
            fan(pole, prev, true);
        }
        for (let j = 1; j < m; j++) {
            // Transport: remove the new tangent's component from the previous normal.
            t = tangent(j);
            const d = n[0] * t[0] + n[1] * t[1] + n[2] * t[2];
            n = normalize([n[0] - d * t[0], n[1] - d * t[1], n[2] - d * t[2]]);
            const r = ring(tube[j], t, n);
            for (let k = 0; k < sides; k++) {
                const k1 = (k + 1) % sides;
                triangles.push(prev + k, prev + k1, r + k1, prev + k, r + k1, r + k);
            }
            prev = r;
        }
        fan(put(tube[m - 1], t), prev, false);
    }
    return {
        sides,
        centres: Float32Array.from(centres),
        offsets: Float32Array.from(offsets),
        point: Int32Array.from(point),
        triangles: Uint32Array.from(triangles),
    };
}

function cross(a: number[], b: number[]): V3 {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function normalize(a: number[]): V3 {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
}
