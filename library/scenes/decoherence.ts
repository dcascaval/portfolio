// Decoherence. Source: dcascaval/elodin @ 4960a65 ("fix off-by-one", May 2023), Scala.js:
// src/main/scala/elodin/three/{color,field,colorworker,octree,aabb}.scala.
//
// An image becomes a height field (a 100×100 pixel grid lifted by the length of each colour's
// Lab vector), the triangles where that field changes fastest are sampled, joined to their nearest
// neighbours, and the joining lines' midpoints are binned into an octree. Each octree leaf becomes
// a translucent box plus a field element: a point charge pulling inward and a swirl about a
// slightly tilted axis. A vertical sheet of particles is then traced through the field.
//
// This module is the CPU side: everything up to the field elements and the seed grid, ported to
// reproduce the original exactly (same RNG streams, same octree quirks). The tracing itself runs
// on the GPU (src/art/scenes/decoherence/), as the original's web workers did.
//
// Points are flat xyz Float64Arrays; colours are sRGB floats in 0..1 (three.js 0.131 had no colour
// management, so the original's colours are raw sRGB).

import { lastCall } from '../memo';
import { JavaRandom } from '../random';

export type Pixels = { data: Uint8ClampedArray; width: number; height: number };

export const DECOHERENCE_DEFAULTS = {
    samples: 1000, // triangles sampled by Lab-height change (min(faces / 5, 1000) in the original)
    grid: 40, // seed sheet is grid × grid particles (GRID_SIZE = 39, inclusive)
    steps: 150, // NUM_ITERATIONS
    stepLength: 12, // `a`, the target segment length
    attraction: 1 / 12, // POINT_CHARGE_STRENGTH
    swirl: 1, // SpinForce strength
    jitter: 0.2, // spin axis tilt, in half-turns
};

const GRID = 100; // image samples per side

// --- Colour ---------------------------------------------------------------------------------

/** The original's "sRGB → XYZ → Lab": sRGB values straight through the matrix, no gamma or white point. */
export function lab(r: number, g: number, b: number): [number, number, number] {
    const x = 0.488718 * r + 0.3106803 * g + 0.2006017 * b;
    const y = 0.1762044 * r + 0.8129847 * g + 0.0108109 * b;
    const z = 0.0 * r + 0.0102048 * g + 0.9897952 * b;
    const f = (t: number) => (t > 0.008856 ? Math.pow(t, 1.0 / 3.0) : (903.3 * t + 16.0) / 116.0);
    const fx = f(x), fy = f(y), fz = f(z);
    return [116.0 * fy - 16.0, 500.0 * (fx - fy), 200.0 * (fy - fz)];
}

/** Mean colour of the whole image, which (times 0.25) is the background. */
export const averageColor = lastCall(function averageColor(px: Pixels): [number, number, number] {
    const n = px.width * px.height;
    let r = 0, g = 0, b = 0;
    for (let i = 0; i < n; i++) {
        r += px.data[i * 4] / n;
        g += px.data[i * 4 + 1] / n;
        b += px.data[i * 4 + 2] / n;
    }
    return [r / 255, g / 255, b / 255];
});

// --- Height field ---------------------------------------------------------------------------

/** 100×100 pixels at integer strides, lifted to z = 10·|Lab|. */
export const heightField = lastCall(function heightField(px: Pixels) {
    const dy = Math.floor((px.height - 1) / (GRID - 1));
    const dx = Math.floor((px.width - 1) / (GRID - 1));
    const points = new Float64Array(GRID * GRID * 3);
    const colors = new Float64Array(GRID * GRID * 3);
    for (let iy = 0, k = 0; iy < GRID; iy++) {
        for (let ix = 0; ix < GRID; ix++, k++) {
            const x = ix * dx, y = iy * dy;
            const p = 4 * (y * px.width + x);
            const r = px.data[p] / 255, g = px.data[p + 1] / 255, b = px.data[p + 2] / 255;
            const [l, a, bb] = lab(r, g, b);
            points.set([x, y, Math.sqrt(l * l + a * a + bb * bb) * 10], k * 3);
            colors.set([r, g, b], k * 3);
        }
    }
    return { points, colors };
});

/**
 * Triangle centres where the field changes most: `count` distinct triangles drawn (java.util.Random(42))
 * with probability proportional to their z range. As in the original, the drawn index is one past
 * the triangle whose interval was hit.
 */
export const featurePoints = lastCall(function featurePoints(field: { points: Float64Array; colors: Float64Array }, count: number) {
    const { points: P, colors: C } = field;
    const faces: number[] = [];
    for (let i = 0; i < GRID * GRID; i++) {
        if (i % GRID === GRID - 1 || Math.floor(i / GRID) === GRID - 1) continue;
        faces.push(i, i + GRID, i + GRID + 1, i, i + GRID + 1, i + 1);
    }
    const nFaces = faces.length / 3;
    const partial = new Float64Array(nFaces + 1);
    for (let f = 0; f < nFaces; f++) {
        const za = P[faces[f * 3] * 3 + 2], zb = P[faces[f * 3 + 1] * 3 + 2], zc = P[faces[f * 3 + 2] * 3 + 2];
        partial[f + 1] = partial[f] + (Math.max(za, zb, zc) - Math.min(za, zb, zc));
    }
    const total = partial[nFaces];
    const rng = new JavaRandom(42);
    const seen = new Set<number>();
    const picked: number[] = [];
    while (picked.length < count) {
        const r = rng.nextDouble() * total;
        const i = total < 1 ? rng.nextInt(nFaces) : lowerBound(partial, r);
        if (!seen.has(i) && i < nFaces) {
            seen.add(i);
            picked.push(i);
        }
    }
    const points = new Float64Array(count * 3);
    const colors = new Float64Array(count * 3);
    picked.forEach((f, k) => {
        for (let c = 0; c < 3; c++) {
            const [a, b, d] = [faces[f * 3], faces[f * 3 + 1], faces[f * 3 + 2]];
            points[k * 3 + c] = (P[a * 3 + c] + P[b * 3 + c] + P[d * 3 + c]) * (1.0 / 3.0);
            colors[k * 3 + c] = (C[a * 3 + c] + C[b * 3 + c] + C[d * 3 + c]) * (1.0 / 3.0);
        }
    });
    return { points, colors };
});

function lowerBound(sorted: Float64Array, v: number) {
    let lo = 0, hi = sorted.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (sorted[mid] < v) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}

// --- The original's octree ------------------------------------------------------------------
// Kept as written rather than using ../octree: its leaves *are* the boxes of the piece. A point on a
// shared face goes into every child that contains it (bounds are inclusive), and leaves hold 5.

type Box = { min: number[]; max: number[] };
type Node = { box: Box; items: number[] | null; children: Node[] | null };

const center = (b: Box) => [0, 1, 2].map(c => (b.max[c] - b.min[c]) / 2.0 + b.min[c]);
const corners = (b: Box) =>
    [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]].map(s =>
        s.map((m, c) => (m ? b.max[c] : b.min[c]))
    );

class BoxTree {
    root: Node;
    bound: Box;

    constructor(readonly points: Float64Array) {
        const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < points.length; i += 3) {
            for (let c = 0; c < 3; c++) {
                min[c] = Math.min(min[c], points[i + c]);
                max[c] = Math.max(max[c], points[i + c]);
            }
        }
        const dim = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]) * 0.5;
        const mid = center({ min, max });
        this.bound = { min: mid.map(m => m - dim), max: mid.map(m => m + dim) };
        this.root = { box: this.bound, items: [], children: null };
        for (let i = 0; i < points.length / 3; i++) this.root = this.insert(this.root, i);
    }

    private contains(b: Box, i: number) {
        const p = this.points;
        return [0, 1, 2].every(c => b.min[c] <= p[i * 3 + c] && p[i * 3 + c] <= b.max[c]);
    }

    private insert(node: Node, i: number): Node {
        if (!this.contains(node.box, i)) return node;
        if (node.children) {
            node.children = node.children.map(n => this.insert(n, i));
            return node;
        }
        if (node.items!.length < 5) {
            node.items!.push(i);
            return node;
        }
        const mid = center(node.box);
        let branch: Node = {
            box: node.box,
            items: null,
            children: corners(node.box).map(k => ({
                box: { min: mid.map((m, c) => Math.min(m, k[c])), max: mid.map((m, c) => Math.max(m, k[c])) },
                items: [],
                children: null,
            })),
        };
        for (const j of node.items!) branch = this.insert(branch, j);
        return this.insert(branch, i);
    }

    /** Non-empty leaves in depth-first child order, with the indices they hold. */
    leaves(node = this.root, out: { box: Box; items: number[] }[] = []) {
        if (node.children) for (const n of node.children) this.leaves(n, out);
        else if (node.items!.length > 0) out.push({ box: node.box, items: node.items! });
        return out;
    }

    /** Best-first search; a point stored in two leaves can come out twice, as in the original. */
    kClosest(i: number, k: number): number[] {
        const p = this.points;
        const [x, y, z] = [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]];
        const boxDist = (b: Box) => {
            let d = 0;
            for (const [c, v] of [x, y, z].entries()) {
                const e = Math.min(Math.max(v, b.min[c]), b.max[c]) - v;
                d += e * e;
            }
            return d;
        };
        const heap = new MinHeap<Node | number>();
        heap.push(this.root, boxDist(this.root.box));
        const found: number[] = [];
        while (heap.size > 0 && found.length < k) {
            const n = heap.pop();
            if (typeof n === 'number') found.push(n);
            else if (n.children) for (const c of n.children) heap.push(c, boxDist(c.box));
            else
                for (const j of n.items!) {
                    const dx = p[j * 3] - x, dy = p[j * 3 + 1] - y, dz = p[j * 3 + 2] - z;
                    heap.push(j, dx * dx + dy * dy + dz * dz);
                }
        }
        return found;
    }
}

class MinHeap<T> {
    private items: T[] = [];
    private keys: number[] = [];
    get size() {
        return this.items.length;
    }
    push(item: T, key: number) {
        let i = this.items.length;
        this.items.push(item);
        this.keys.push(key);
        while (i > 0) {
            const parent = (i - 1) >> 1;
            if (this.keys[parent] <= key) break;
            this.items[i] = this.items[parent];
            this.keys[i] = this.keys[parent];
            i = parent;
        }
        this.items[i] = item;
        this.keys[i] = key;
    }
    pop(): T {
        const top = this.items[0];
        const item = this.items.pop()!, key = this.keys.pop()!;
        const n = this.items.length;
        if (n > 0) {
            let i = 0;
            for (;;) {
                let c = 2 * i + 1;
                if (c >= n) break;
                if (c + 1 < n && this.keys[c + 1] < this.keys[c]) c++;
                if (this.keys[c] >= key) break;
                this.items[i] = this.items[c];
                this.keys[i] = this.keys[c];
                i = c;
            }
            this.items[i] = item;
            this.keys[i] = key;
        }
        return top;
    }
}

// --- Line cloud and boxes -------------------------------------------------------------------

/**
 * Each feature point joined to its 5 closest (itself included, so up to 4 real neighbours); the
 * joins' midpoints and averaged colours are the cloud that streamlines take their colour from.
 * `view` is the feature points' cube, which the camera frames.
 */
export const lineCloud = lastCall(function lineCloud(features: { points: Float64Array; colors: Float64Array }) {
    const { points: P, colors: C } = features;
    const tree = new BoxTree(P);
    const seen = new Set<number>();
    const n = P.length / 3;
    const mids: number[] = [];
    const cols: number[] = [];
    for (let u = 0; u < n; u++) {
        for (const v of tree.kClosest(u, 5)) {
            if (seen.has(u * n + v) || seen.has(v * n + u)) continue;
            seen.add(u * n + v);
            for (let c = 0; c < 3; c++) {
                mids.push((P[u * 3 + c] + P[v * 3 + c]) * 0.5);
                cols.push((C[u * 3 + c] + C[v * 3 + c]) * 0.5);
            }
        }
    }
    return { points: new Float64Array(mids), colors: new Float64Array(cols), view: tree.bound };
});

/**
 * The octree leaves over the line midpoints, each with its average colour, shrunk toward its centre
 * by its lightness (darkest 1, lightest 0.5). `centers`/`diagonals` are of the unscaled leaves.
 */
export const leafBoxes = lastCall(function leafBoxes(cloud: { points: Float64Array; colors: Float64Array }) {
    const leaves = new BoxTree(cloud.points).leaves();
    const n = leaves.length;
    const colors = new Float64Array(n * 3);
    const lightness = leaves.map(({ items }, i) => {
        for (const j of items) for (let c = 0; c < 3; c++) colors[i * 3 + c] += cloud.colors[j * 3 + c];
        for (let c = 0; c < 3; c++) colors[i * 3 + c] *= 1.0 / items.length;
        return lab(colors[i * 3], colors[i * 3 + 1], colors[i * 3 + 2])[0];
    });
    const lo = Math.min(...lightness), hi = Math.max(...lightness);
    const min = new Float64Array(n * 3), max = new Float64Array(n * 3);
    const centers = new Float64Array(n * 3), diagonals = new Float64Array(n);
    leaves.forEach(({ box }, i) => {
        const scale = 1.0 + ((lightness[i] - lo) / (hi - lo)) * (0.5 - 1.0);
        const c = center(box);
        for (let k = 0; k < 3; k++) {
            const d = (box.max[k] - c[k]) * scale;
            min[i * 3 + k] = c[k] - d;
            max[i * 3 + k] = c[k] + d;
            centers[i * 3 + k] = c[k];
        }
        const [ex, ey, ez] = [0, 1, 2].map(k => box.max[k] - box.min[k]);
        diagonals[i] = Math.sqrt(ex * ex + ey * ey + ez * ez);
    });
    return { min, max, colors, centers, diagonals };
});

// --- Field ----------------------------------------------------------------------------------

/**
 * About half the boxes (not the oversized ones; java.util.Random(2)) become field elements:
 * a point charge of -diagonal (times the attraction, applied on the GPU) and a swirl of radius
 * diagonal / 3 about an axis tilted by up to ±`jitter` half-turns (a second java.util.Random(2)).
 *
 * charges: x, y, z, -diagonal. spins: 4 vec4s each, (origin, radius), (X, 0), (Y, 0), (Z, 0).
 * seeds: grid × grid particles on the x-z sheet through the middle of the kept boxes, overscanned.
 */
export const fieldElements = lastCall(function fieldElements(boxes: ReturnType<typeof leafBoxes>, jitter: number, grid: number) {
    const { centers, diagonals } = boxes;
    const sorted = Float64Array.from(diagonals).sort();
    const median = sorted[Math.floor(sorted.length / 2)];
    const filterRng = new JavaRandom(2);
    const jitterRng = new JavaRandom(2);
    const kept: number[] = [];
    for (let i = 0; i < diagonals.length; i++) if (diagonals[i] <= 3.0 * median && filterRng.nextDouble() < 0.5) kept.push(i);

    const charges = new Float32Array(kept.length * 4);
    const spins = new Float32Array(kept.length * 16);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    kept.forEach((b, k) => {
        const [x, y, z] = [centers[b * 3], centers[b * 3 + 1], centers[b * 3 + 2]];
        charges.set([x, y, z, -diagonals[b]], k * 4);
        const dx = Math.PI * (jitterRng.nextDouble() * (jitter * 2) - jitter);
        const dy = Math.PI * (jitterRng.nextDouble() * (jitter * 2) - jitter);
        // X about world Y by dy; Y about world X by dx; Z about X by dx, then about Y by dy.
        const X = [Math.cos(dy), 0, -Math.sin(dy)];
        const Y = [0, Math.cos(dx), Math.sin(dx)];
        const [zy, zz] = [-Math.sin(dx), Math.cos(dx)];
        const Z = [zz * Math.sin(dy), zy, zz * Math.cos(dy)];
        spins.set([x, y, z, diagonals[b] / 3.0, ...X, 0, ...Y, 0, ...Z, 0], k * 16);
        for (let c = 0; c < 3; c++) {
            lo[c] = Math.min(lo[c], boxes.min[b * 3 + c]);
            hi[c] = Math.max(hi[c], boxes.max[b * 3 + c]);
        }
    });

    const seeds = new Float32Array(grid * grid * 3);
    const n = grid - 1;
    for (let i = 0, k = 0; i <= n; i++) {
        for (let j = 0; j <= n; j++, k++) {
            const t = [-0.15 + (i / n) * (1.15 - -0.15), 0.5, -0.4 + (j / n) * (1.4 - -0.4)];
            for (let c = 0; c < 3; c++) seeds[k * 3 + c] = lo[c] + (hi[c] - lo[c]) * t[c];
        }
    }
    return { charges, spins, seeds, count: kept.length };
});
