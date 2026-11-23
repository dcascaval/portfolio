// Beta skeletons of a 3D point set: pq is an edge when no third point lies in its forbidden region.
//
//  - beta <= 1: the region is every r that sees pq at an angle > pi - asin(beta). This is the test
//    in bskel.gh's C# `betaSkeleton` (max angle p-r-q below the threshold).
//  - beta >= 1: the lune-based region, the intersection of two balls of radius beta*d/2 centred on
//    the segment line at (1 - beta/2) p + (beta/2) q and (beta/2) p + (1 - beta/2) q. beta = 1 is the
//    Gabriel graph, beta = 2 the relative neighbourhood graph (no r closer to both p and q than d).
//
// The two definitions agree at beta = 1. For beta <= 2 the skeleton contains the Euclidean minimum
// spanning tree, so it is connected. beta = 2 is exactly the Impala dev build's `parBetaSkelton`
// (bskeltest.gh): no r with |pr| < |pq| and |qr| < |pq| (ghx/scripts/2018-02_bskel/reference/impala_dev).

import { Octree } from './octree';
import type { EdgeList } from './graph';

/** Every pair whose forbidden region is empty, as index pairs (p < q), sorted by p then q. */
export function betaSkeleton(points: ArrayLike<number>, beta: number): EdgeList {
    const n = Math.floor(points.length / 3);
    const tree = Octree.fromPoints(points);
    const edges: number[] = [];
    const near: number[] = [];
    const cosLimit = beta < 1 ? Math.cos(Math.PI - Math.asin(beta)) : 0;
    const P = (i: number, k: number) => points[i * 3 + k];
    // Most pairs are blocked by one of p's own nearest neighbours: test those first. r lies in the
    // open ball on diameter pq exactly when |pr|^2 + |qr|^2 < |pq|^2 (and that ball is forbidden for
    // beta >= 1, and contains the forbidden region for beta < 1, so this only prunes for beta >= 1).
    const nb = beta >= 1 ? tree.kNearestAll(Math.min(12, n - 1)) : undefined;
    const d2 = (i: number, j: number) => (P(i, 0) - P(j, 0)) ** 2 + (P(i, 1) - P(j, 1)) ** 2 + (P(i, 2) - P(j, 2)) ** 2;

    for (let p = 0; p < n; p++) {
        pairs: for (let q = p + 1; q < n; q++) {
            const dx = P(q, 0) - P(p, 0), dy = P(q, 1) - P(p, 1), dz = P(q, 2) - P(p, 2);
            const dd = dx * dx + dy * dy + dz * dz;
            if (nb) {
                for (let s = nb.offsets[p]; s < nb.offsets[p + 1]; s++) {
                    const r = nb.indices[s];
                    if (r !== q && d2(p, r) + d2(q, r) < dd) continue pairs;
                }
            }
            const d = Math.sqrt(dd);
            const mx = (P(p, 0) + P(q, 0)) / 2, my = (P(p, 1) + P(q, 1)) / 2, mz = (P(p, 2) + P(q, 2)) / 2;
            // Every forbidden region contains the open ball on pq's diameter when beta >= 1 and lies
            // inside it when beta <= 1, so the points within d/2 of the midpoint decide (beta <= 1)
            // or reject outright (beta >= 1; the rest of the lune is checked after).
            near.length = 0;
            tree.withinRadius(mx, my, mz, d / 2, near);
            let empty = true;
            if (beta >= 1) {
                for (const r of near) {
                    if (r !== p && r !== q && dist2(points, r, mx, my, mz) < (d * d) / 4) {
                        empty = false;
                        break;
                    }
                }
                if (empty && beta > 1) empty = luneEmpty(points, tree, p, q, d, beta, near);
            } else {
                for (const r of near) {
                    if (r === p || r === q) continue;
                    // angle p-r-q > pi - asin(beta)  <=>  cos(angle) < cos(pi - asin(beta))
                    const ax = P(p, 0) - P(r, 0), ay = P(p, 1) - P(r, 1), az = P(p, 2) - P(r, 2);
                    const bx = P(q, 0) - P(r, 0), by = P(q, 1) - P(r, 1), bz = P(q, 2) - P(r, 2);
                    const c = (ax * bx + ay * by + az * bz) / Math.sqrt((ax * ax + ay * ay + az * az) * (bx * bx + by * by + bz * bz));
                    if (c < cosLimit) {
                        empty = false;
                        break;
                    }
                }
            }
            if (empty) edges.push(p, q);
        }
    }
    return Int32Array.from(edges);
}

function dist2(points: ArrayLike<number>, i: number, x: number, y: number, z: number): number {
    const dx = points[i * 3] - x, dy = points[i * 3 + 1] - y, dz = points[i * 3 + 2] - z;
    return dx * dx + dy * dy + dz * dz;
}

function luneEmpty(points: ArrayLike<number>, tree: Octree, p: number, q: number, d: number, beta: number, scratch: number[]): boolean {
    const a = 1 - beta / 2, b = beta / 2;
    const c1 = [0, 1, 2].map(k => a * points[p * 3 + k] + b * points[q * 3 + k]);
    const c2 = [0, 1, 2].map(k => b * points[p * 3 + k] + a * points[q * 3 + k]);
    const rad = (beta * d) / 2;
    const rad2 = rad * rad;
    scratch.length = 0;
    tree.withinRadius(c1[0], c1[1], c1[2], rad, scratch);
    for (const r of scratch) {
        if (r === p || r === q) continue;
        if (dist2(points, r, c1[0], c1[1], c1[2]) < rad2 && dist2(points, r, c2[0], c2[1], c2[2]) < rad2) return false;
    }
    return true;
}
