import { expect, test } from 'bun:test';
import { fillVeinPositions, flowBloom } from './flowBloom';

const radii = { radiusGrowth: 0.4, tipRadius: 0.03 };

test('growth is continuous: no vertex jumps between closely spaced growth values', () => {
    const { mesh, veins } = flowBloom({ count: 80, sides: 6, ...radii });
    const a = new Float32Array(mesh.centres.length), b = new Float32Array(mesh.centres.length);
    const steps = 20000;
    let worst = 0;
    fillVeinPositions(mesh, veins, 0.001, radii, a);
    for (let i = 1; i <= steps; i++) {
        const [prev, next] = i % 2 ? [a, b] : [b, a];
        fillVeinPositions(mesh, veins, 0.001 + (0.999 * i) / steps, radii, next);
        for (let k = 0; k < next.length; k += 3) worst = Math.max(worst, Math.hypot(next[k] - prev[k], next[k + 1] - prev[k + 1], next[k + 2] - prev[k + 2]));
    }
    // Trimmed ends travel up to ~0.009 per step here; a ring popping in at the tip radius jumps ~0.04.
    expect(worst).toBeLessThan(radii.tipRadius / 2);
});

test('shared trunks are welded at every resolution: no duplicate vertices', () => {
    for (const samplesPerSpan of [2, 5, 16]) {
        const { mesh, cloud, walks } = flowBloom({ count: 80, sides: 6, samplesPerSpan });
        const at = (a: ArrayLike<number>, i: number) => Array.from({ length: 3 }, (_, k) => a[i * 3 + k].toFixed(4)).join();
        // Branches leaving the root in clearly different directions start their own capped rings there.
        const root = at(cloud, walks.root);
        const keys = Array.from(mesh.point, (_, i) => at(mesh.centres, i) + '/' + at(mesh.offsets, i)).filter(k => !k.startsWith(root + '/'));
        expect(new Set(keys).size).toBe(keys.length);
    }
});

test('early growth: no triangle stretches back from a tip (edges stay within the rest spacing)', () => {
    const { mesh, veins } = flowBloom(radii);
    const T = mesh.triangles;
    const edge = (p: Float32Array, t: number, e: number) => {
        const i = T[t + e] * 3, j = T[t + ((e + 1) % 3)] * 3;
        return Math.hypot(p[i] - p[j], p[i + 1] - p[j + 1], p[i + 2] - p[j + 2]);
    };
    let spacing = 0;
    for (let t = 0; t < T.length; t += 3) for (let e = 0; e < 3; e++) spacing = Math.max(spacing, edge(mesh.centres, t, e));
    const out = new Float32Array(mesh.centres.length);
    for (const g of [0.05, 0.1, 0.2, 0.3]) {
        fillVeinPositions(mesh, veins, g, radii, out);
        let longest = 0;
        for (let t = 0; t < T.length; t += 3) for (let e = 0; e < 3; e++) longest = Math.max(longest, edge(out, t, e));
        expect(longest).toBeLessThan(spacing); // was up to 8x the spacing when branches collapsed back onto the trunk
    }
});
