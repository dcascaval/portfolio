import { describe, expect, test } from 'bun:test';
import { NetRandom } from './random';
import { proximity3d } from './proximity';

function bruteForceDistances(p: Float64Array, i: number, k: number, min2 = -Infinity) {
    const n = p.length / 3;
    const d: number[] = [];
    for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const dx = p[i * 3] - p[j * 3], dy = p[i * 3 + 1] - p[j * 3 + 1], dz = p[i * 3 + 2] - p[j * 3 + 2];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= min2) d.push(d2);
    }
    return d.sort((a, b) => a - b).slice(0, k);
}

function dist2(p: Float64Array, i: number, j: number) {
    const dx = p[i * 3] - p[j * 3], dy = p[i * 3 + 1] - p[j * 3 + 1], dz = p[i * 3 + 2] - p[j * 3 + 2];
    return dx * dx + dy * dy + dz * dz;
}

describe('proximity3d', () => {
    const rng = new NetRandom(7);
    const random = Float64Array.from({ length: 3 * 3000 }, () => rng.nextDouble());
    // A grid with lots of exact ties, slightly lifted so the octree has depth in z.
    const grid = new Float64Array(3 * 30 * 30);
    for (let k = 0; k < 30; k++) for (let m = 0; m < 30; m++) grid.set([m / 29, k / 29, ((m * 7 + k * 3) % 5) * 0.01], (k * 30 + m) * 3);

    for (const [name, pts] of [['random', random], ['grid', grid]] as const) {
        test(`${name}: same distances as brute force, nearest first`, () => {
            const K = 15;
            const { offsets, indices } = proximity3d(pts, { maxCount: K });
            const n = pts.length / 3;
            expect(offsets[n]).toBe(n * K);
            for (let i = 0; i < n; i++) {
                const row = Array.from(indices.subarray(offsets[i], offsets[i + 1]));
                const got = row.map(j => dist2(pts, i, j));
                const want = bruteForceDistances(pts, i, K);
                expect(got).toEqual(want);
                expect(new Set(row).size).toBe(K);
                expect(row).not.toContain(i);
                // Ties are ordered by index, and only ties at the farthest distance can change
                // which points are picked: everything nearer is the brute-force set.
                for (let k = 1; k < K; k++) if (got[k] === got[k - 1]) expect(row[k]).toBeGreaterThan(row[k - 1]);
                const last = want[K - 1];
                const nearer = Array.from({ length: pts.length / 3 }, (_, j) => j).filter(j => j !== i && dist2(pts, i, j) < last);
                expect(row.filter(j => dist2(pts, i, j) < last).sort((a, b) => a - b)).toEqual(nearer);
            }
        });
    }

    test('min/max distance filters', () => {
        const { offsets, indices } = proximity3d(grid, { maxCount: 6, minDist: 1.5 / 29, maxDist: 2.5 / 29 });
        for (let i = 0; i < 900; i++) {
            for (let s = offsets[i]; s < offsets[i + 1]; s++) {
                const d = Math.sqrt(dist2(grid, i, indices[s]));
                expect(d).toBeGreaterThanOrEqual(1.5 / 29 - 1e-12);
                expect(d).toBeLessThanOrEqual(2.5 / 29 + 1e-12);
            }
        }
    });

    test('fewer points than K', () => {
        const { offsets, indices } = proximity3d([0, 0, 0, 1, 0, 0, 3, 0, 0], { maxCount: 5 });
        expect(Array.from(offsets)).toEqual([0, 2, 4, 6]);
        expect(Array.from(indices)).toEqual([1, 2, 0, 2, 1, 0]);
    });
});
