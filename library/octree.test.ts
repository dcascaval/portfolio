import { describe, expect, test } from 'bun:test';
import { Octree, type Bounds3, type PlaneLike } from './octree';
import { NetRandom } from './random';

const rng = new NetRandom(11);
const rand = (n: number, scale = 1) => Float64Array.from({ length: n }, () => rng.nextDouble() * scale);

// Point sets: uniform, a grid full of exact ties, and clusters of coincident points.
const random = rand(3 * 2000);
const grid = new Float64Array(3 * 20 * 20 * 3);
for (let k = 0; k < 3; k++) for (let j = 0; j < 20; j++) for (let i = 0; i < 20; i++) grid.set([i / 19, j / 19, k * 0.05], ((k * 20 + j) * 20 + i) * 3);
const coincident = Float64Array.from({ length: 3 * 300 }, (_, i) => (Math.floor(i / 3) % 5) * 0.25 + (i % 3) * 0.1);

// Boxes: random centres and half-sizes up to 0.08.
const boxes = (() => {
    const c = rand(3 * 800), h = rand(3 * 800, 0.08);
    const out = new Float64Array(6 * 800);
    for (let b = 0; b < 800; b++) for (let a = 0; a < 3; a++) {
        out[b * 6 + a] = c[b * 3 + a] - h[b * 3 + a];
        out[b * 6 + 3 + a] = c[b * 3 + a] + h[b * 3 + a];
    }
    return out;
})();

const asBoxes = (pts: Float64Array) => {
    const out = new Float64Array((pts.length / 3) * 6);
    for (let i = 0; i < pts.length / 3; i++) for (let a = 0; a < 3; a++) out[i * 6 + a] = out[i * 6 + 3 + a] = pts[i * 3 + a];
    return out;
};

// Brute force over flat boxes (6 floats each).
function boxDist2(b: Float64Array, i: number, x: number, y: number, z: number) {
    let s = 0;
    [x, y, z].forEach((v, a) => {
        const d = Math.max(b[i * 6 + a] - v, 0, v - b[i * 6 + 3 + a]);
        s += d * d;
    });
    return s;
}
function bruteKnn(b: Float64Array, x: number, y: number, z: number, k: number, { exclude = -1, min = 0, max = Infinity } = {}) {
    const all: [number, number][] = [];
    for (let i = 0; i < b.length / 6; i++) {
        const d2 = boxDist2(b, i, x, y, z);
        if (i !== exclude && d2 >= min * min && d2 <= max * max) all.push([d2, i]);
    }
    all.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    return all.slice(0, k);
}
const touches = (b: Float64Array, i: number, q: Bounds3) => [0, 1, 2].every(a => b[i * 6 + a] <= q.max[a] && b[i * 6 + 3 + a] >= q.min[a]);
const inside = (b: Float64Array, i: number, q: Bounds3) => [0, 1, 2].every(a => b[i * 6 + a] >= q.min[a] && b[i * 6 + 3 + a] <= q.max[a]);
const sorted = (a: number[]) => [...a].sort((p, q) => p - q);
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

const sets = [
    ['random points', Octree.fromPoints(random), asBoxes(random)],
    ['grid points', Octree.fromPoints(grid), asBoxes(grid)],
    ['coincident points', Octree.fromPoints(coincident, { leafSize: 4 }), asBoxes(coincident)],
    ['boxes', Octree.fromBoxes(boxes), boxes],
] as const;

describe.each(sets)('%s', (_name, tree, flat) => {
    const n = flat.length / 6;
    const queries = Array.from({ length: 60 }, () => [rng.nextDouble() * 1.2 - 0.1, rng.nextDouble() * 1.2 - 0.1, rng.nextDouble() * 0.3] as const);

    test('every item is stored once', () => {
        expect(tree.count).toBe(n);
        expect(sorted(Array.from(tree.items))).toEqual(range(n));
        expect(tree.subtreeEnd[0]).toBe(n);
    });

    test('kNearest and nearest match brute force, ties by index', () => {
        for (const [x, y, z] of queries) {
            for (const k of [1, 7, 20]) {
                const d2: number[] = [];
                const got = tree.kNearest(x, y, z, k, {}, d2);
                const want = bruteKnn(flat, x, y, z, k);
                expect(got).toEqual(want.map(w => w[1]));
                expect(d2).toEqual(want.map(w => w[0]));
            }
            expect(tree.nearest(x, y, z)).toBe(bruteKnn(flat, x, y, z, 1)[0][1]);
        }
    });

    test('kNearest honours exclude, minDist and maxDist', () => {
        for (const [x, y, z] of queries) {
            const opts = { exclude: 3, minDist: 0.05, maxDist: 0.2 };
            expect(tree.kNearest(x, y, z, 10, opts)).toEqual(bruteKnn(flat, x, y, z, 10, { exclude: 3, min: 0.05, max: 0.2 }).map(w => w[1]));
        }
        expect(tree.nearest(100, 100, 100, { maxDist: 1 })).toBe(-1);
    });

    test('withinRadius matches brute force', () => {
        for (const [x, y, z] of queries) {
            const r = 0.12;
            const want = range(n).filter(i => boxDist2(flat, i, x, y, z) <= r * r);
            expect(sorted(tree.withinRadius(x, y, z, r))).toEqual(want);
        }
    });

    test('intersecting and contained match brute force', () => {
        for (const [x, y, z] of queries) {
            const q: Bounds3 = { min: [x - 0.15, y - 0.1, z - 0.2], max: [x + 0.1, y + 0.2, z + 0.1] };
            expect(sorted(tree.intersecting(q))).toEqual(range(n).filter(i => touches(flat, i, q)));
            expect(sorted(tree.contained(q))).toEqual(range(n).filter(i => inside(flat, i, q)));
        }
    });

    test('visible: items not entirely behind any plane', () => {
        // A slab between two planes, x + y in [0.6, 1.1] (normals point inward).
        const s = Math.SQRT1_2;
        const planes: PlaneLike[] = [
            { normal: { x: s, y: s, z: 0 }, constant: -0.6 * s },
            { normal: { x: -s, y: -s, z: 0 }, constant: 1.1 * s },
        ];
        const behind = (i: number, p: PlaneLike) => {
            const c = [p.normal.x, p.normal.y, p.normal.z].map((v, a) => flat[i * 6 + (v >= 0 ? 3 : 0) + a]);
            return p.normal.x * c[0] + p.normal.y * c[1] + p.normal.z * c[2] + p.constant < 0;
        };
        expect(sorted(tree.visible(planes))).toEqual(range(n).filter(i => !planes.some(p => behind(i, p))));
    });

    test('kNearestAll matches per-item brute force', () => {
        for (const [k, opts] of [
            [12, {}],
            [5, { minDist: 0.03, maxDist: 0.15 }],
        ] as const) {
            const { offsets, indices, distances } = tree.kNearestAll(k, opts);
            for (let i = 0; i < n; i++) {
                const cx = (flat[i * 6] + flat[i * 6 + 3]) / 2, cy = (flat[i * 6 + 1] + flat[i * 6 + 4]) / 2, cz = (flat[i * 6 + 2] + flat[i * 6 + 5]) / 2;
                const want = bruteKnn(flat, cx, cy, cz, k, { exclude: i, min: 'minDist' in opts ? opts.minDist : 0, max: 'maxDist' in opts ? opts.maxDist : Infinity });
                expect(Array.from(indices.subarray(offsets[i], offsets[i + 1]))).toEqual(want.map(w => w[1]));
                expect(Array.from(distances.subarray(offsets[i], offsets[i + 1]))).toEqual(want.map(w => Math.sqrt(w[0])));
            }
        }
    });
});

describe('Octree', () => {
    test('empty', () => {
        const t = Octree.fromPoints([]);
        expect(t.nearest(0, 0, 0)).toBe(-1);
        expect(t.kNearest(0, 0, 0, 3)).toEqual([]);
        expect(t.withinRadius(0, 0, 0, 1)).toEqual([]);
        expect(t.intersecting({ min: [-1, -1, -1], max: [1, 1, 1] })).toEqual([]);
        expect(Array.from(t.kNearestAll(3).offsets)).toEqual([0]);
    });

    test('fromItems indexes into the item list', () => {
        const items = [
            { name: 'a', min: [0, 0, 0], max: [1, 1, 1] },
            { name: 'b', min: [2, 2, 2], max: [3, 3, 3] },
            { name: 'c', min: [0.5, 0.5, 0.5], max: [2.5, 2.5, 2.5] },
        ] as const;
        const t = Octree.fromItems(items, it => it);
        expect(sorted(t.intersecting({ min: [2.6, 2.6, 2.6], max: [4, 4, 4] })).map(i => items[i].name)).toEqual(['b']);
        expect(t.kNearest(1.9, 1.9, 1.9, 2).map(i => items[i].name)).toEqual(['c', 'b']);
    });

    test('a deep tree stays shallow for coincident points', () => {
        const pts = new Float64Array(3 * 1000).fill(0.5);
        const t = Octree.fromPoints(pts);
        expect(t.depth()).toBe(1);
        expect(t.kNearestAll(4).indices.length).toBe(4000);
    });
});
