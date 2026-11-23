// GH Populate 3D / Populate Geometry: best-candidate sampling (Grasshopper's PopulationSolver).

import { NetRandom } from './random';
import type { Vec3 } from './curve';

/** RhinoCommon `Box`: a plane (origin + orthonormal axes) and an interval along each axis. */
export type OrientedBox = {
    origin: Vec3;
    xAxis: Vec3;
    yAxis: Vec3;
    zAxis: Vec3;
    x: readonly [number, number];
    y: readonly [number, number];
    z: readonly [number, number];
};

/** GH Center Box: half-sizes along the plane axes of a plane through `origin`, rotated by `angle` about its Z. */
export function centerBox(origin: Vec3, half: Vec3, angle = 0): OrientedBox {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return {
        origin,
        xAxis: [c, s, 0],
        yAxis: [-s, c, 0],
        zAxis: [0, 0, 1],
        x: [-half[0], half[0]],
        y: [-half[1], half[1]],
        z: [-half[2], half[2]],
    };
}

/** `Box.PointAt(u, v, w)` with normalized parameters. */
export function boxPointAt(box: OrientedBox, u: number, v: number, w: number, out: Vec3 = [0, 0, 0]): Vec3 {
    const a = (1 - u) * box.x[0] + u * box.x[1];
    const b = (1 - v) * box.y[0] + v * box.y[1];
    const c = (1 - w) * box.z[0] + w * box.z[1];
    for (let k = 0; k < 3; k++) out[k] = box.origin[k] + a * box.xAxis[k] + b * box.yAxis[k] + c * box.zAxis[k];
    return out;
}

/**
 * Populate 3D: `count` points in `box` (flat xyz), each the best of up to 50 random candidates by
 * distance to the points placed so far. Same draws and early-out rules as GH, so it reproduces
 * GH's points for the same seed.
 */
export function populateBox(box: OrientedBox, count: number, seed: number): Float64Array {
    return populateWith(count, seed, (rng, out) => boxPointAt(box, rng.nextDouble(), rng.nextDouble(), rng.nextDouble(), out));
}

/**
 * GH's PopulationSolver with any candidate generator: `next` draws one random candidate from `rng`
 * into `out`. Populate 3D, Populate Geometry and friends differ only in `next`.
 */
export function populateWith(count: number, seed: number, next: (rng: NetRandom, out: Vec3) => Vec3): Float64Array {
    const rng = new NetRandom(seed);
    const out = new Float64Array(Math.max(0, count) * 3);
    const q: Vec3 = [0, 0, 0];
    let placed = 0;
    let best = Number.MAX_VALUE;
    const nearest = (p: Vec3) => {
        let d2 = Infinity;
        for (let k = 0; k < placed; k++) {
            const dx = p[0] - out[k * 3];
            const dy = p[1] - out[k * 3 + 1];
            const dz = p[2] - out[k * 3 + 2];
            d2 = Math.min(d2, dx * dx + dy * dy + dz * dz);
        }
        return Math.sqrt(d2);
    };

    for (let i = 1; i <= count; i++) {
        if (placed === 0) {
            out.set(next(rng, q), 0);
            placed = 1;
            continue;
        }
        const candidates = Math.max(50, Math.round(Math.sqrt(i))); // the 50 floor always wins below i = 2500
        let bestD = -Number.MAX_VALUE;
        let pick: Vec3 = [0, 0, 0];
        for (let j = 1; j <= candidates; j++) {
            if ((j > 100 && bestD > best * 0.9) || (j > 50 && bestD > best * 0.92) || (j > 25 && bestD > best * 0.95)) break;
            const d = nearest(next(rng, q));
            if (d > bestD) {
                bestD = d;
                pick = [q[0], q[1], q[2]];
                if (bestD > best * 1.25) break;
            }
        }
        best = bestD;
        out.set(pick, placed * 3);
        placed++;
    }
    return out;
}

/**
 * Populate Geometry on a GH Sphere (a one-face Rhino sphere brep, centre plane parallel to world
 * XY). Each candidate draws a face index (one sample, there is one face), then u (longitude from
 * +X) and v (latitude from the south pole) uniformly in the face's parameter box, like GH's
 * BrepSolver. Matches Rhino 9 captures to ~1e-11.
 */
export function populateSphere(center: Vec3, radius: number, count: number, seed: number): Float64Array {
    return populateWith(count, seed, (rng, out) => {
        rng.nextDouble(); // RandomInteger(face count)
        const lon = rng.nextDouble() * 2 * Math.PI;
        const lat = -Math.PI / 2 + rng.nextDouble() * Math.PI;
        out[0] = center[0] + radius * Math.cos(lat) * Math.cos(lon);
        out[1] = center[1] + radius * Math.cos(lat) * Math.sin(lon);
        out[2] = center[2] + radius * Math.sin(lat);
        return out;
    });
}
