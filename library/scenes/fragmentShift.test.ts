import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bumpBoxes, noiseField, fragmentShift, FRAGMENT_SHIFT_DEFAULTS, type FragmentShiftParams } from './fragmentShift';

// Fixtures: dumps of a scratch copy of ghx/scripts/2018-05_testpattern/reference/tp_sim.py, with
// its linear spiral replaced by the same clamped cubic spline the library uses (checked against
// Rhino in verify/). They cover growth < 1 and quarter turns, which the GH captures do not.
type Fixture = {
    params: Partial<FragmentShiftParams>;
    s: number;
    a: number[];
    turns: number[];
    points: number[];
    colors: number[];
    pop: number[];
    hx: number[];
    hy: number[];
    hz: number[];
    w: number[];
    ssum: number[];
};

const dir = join(import.meta.dir, '../__fixtures__/fragment-shift');
const fixtures = readdirSync(dir).map(f => [f, JSON.parse(readFileSync(join(dir, f), 'utf8')) as Fixture] as const);

function maxAbsDiff(a: ArrayLike<number>, b: ArrayLike<number>) {
    expect(a.length).toBe(b.length);
    let m = 0;
    for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i]));
    return m;
}

describe.each(fixtures)('tp_sim oracle %s', (_name, fx) => {
    const geo = fragmentShift(fx.params);
    const p = { ...FRAGMENT_SHIFT_DEFAULTS, ...fx.params };

    test('noise is bit-exact', () => {
        expect(Array.from(noiseField(p.gridSize, p.seed, p.iterations).a)).toEqual(fx.a);
    });

    test('colours are exact', () => {
        expect(Array.from(geo.colors)).toEqual(fx.colors);
    });

    test('bump boxes are exact', () => {
        const boxes = bumpBoxes({
            count: p.bumpCount, weightCount: p.bumpWeightCount, size: p.bumpBoxSize, seedY: p.bumpSeedY, seedZ: p.bumpSeedZ,
            regionCentre: p.bumpRegionCentre, regionHeight: p.bumpRegionHeight, regionHalfWidth: p.bumpRegionHalfWidth, regionRotation: p.bumpRegionRotation,
        });
        const n = fx.pop.length / 3;
        expect(Array.from(boxes.centers.subarray(0, n * 3))).toEqual(fx.pop);
        expect(Array.from({ length: n }, (_, b) => boxes.halfSizes[b * 3])).toEqual(fx.hx);
        expect(Array.from({ length: n }, (_, b) => boxes.halfSizes[b * 3 + 1])).toEqual(fx.hy);
        expect(Array.from({ length: n }, (_, b) => boxes.halfSizes[b * 3 + 2])).toEqual(fx.hz);
    });

    test('final points match (graph mapper bisection ~1e-15)', () => {
        expect(maxAbsDiff(geo.points, fx.points)).toBeLessThan(1e-12);
    });

    test('links: K per point, coloured by end average', () => {
        const n = p.gridSize ** 2;
        expect(geo.neighbours.offsets[n]).toBe(n * Math.min(p.links, n - 1));
        expect(geo.segments.length).toBe(geo.neighbours.indices.length * 6);
    });
});

describe('saved state (96×96), spec reference values', () => {
    const geo = fragmentShift();
    const noise = noiseField(96, 2, 20);

    test('noise', () => {
        expect(Array.from(noise.a.subarray(0, 3))).toEqual([0.9930653003975749, 1.2182860495522618, 1.8524900092743337]);
        expect(Math.min(...noise.a)).toBe(0.015350790694355965);
        expect(Math.max(...noise.a)).toBe(1.9352475414052606);
    });

    test('9216 points × 15 links', () => {
        expect(geo.points.length).toBe(9216 * 3);
        expect(geo.neighbours.indices.length).toBe(9216 * 15);
        expect(geo.cubes.size).toBe(0.012);
    });
});

describe('stage caching', () => {
    test('equal params return the same outputs; a change recomputes only downstream stages', () => {
        const a = fragmentShift({ gridSize: 20 });
        expect(fragmentShift({ gridSize: 20 })).toBe(a);

        const b = fragmentShift({ gridSize: 20, growth: 0.5 });
        expect(b.colors).toBe(a.colors);
        expect(b.points).not.toBe(a.points);

        const c = fragmentShift({ gridSize: 20, growth: 0.5, links: 6 });
        expect(c.points).toBe(b.points);
        expect(c.neighbours).not.toBe(b.neighbours);

        const d = fragmentShift({ gridSize: 20, growth: 0.5, links: 6, dotSize: 0.01 });
        expect(d.segments).toBe(c.segments);
        expect(d.cubes.centers).toBe(c.cubes.centers);
        expect(d.cubes.size).toBe(0.02);
    });
});
