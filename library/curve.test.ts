import { expect, test } from 'bun:test';
import { interpolatedCurve } from './curve';

test('interpolated curve passes through its points at chord parameters', () => {
    const pts = [0, 0, 0, 1, 0, 0, 1, 2, 0, 3, 2, 1];
    const c = interpolatedCurve(pts);
    expect(c.length).toBeCloseTo(1 + 2 + Math.sqrt(5), 12);
    const knots = [0, 1, 3, 3 + Math.sqrt(5)];
    for (let i = 0; i < 4; i++) {
        const p = c.pointAt(knots[i] / c.length);
        for (let k = 0; k < 3; k++) expect(p[k]).toBeCloseTo(pts[i * 3 + k], 12);
    }
});

test('two points give a straight line', () => {
    const c = interpolatedCurve([0, 0, 0, 2, 4, 6]);
    expect(c.pointAt(0.25)).toEqual([0.5, 1, 1.5]);
});

test('matches Rhino 9 Interpolate (chord knots) on the fragment-shift spiral, incl. end tangents', () => {
    const m = 100;
    const pts = Array.from({ length: m + 1 }, (_, i) => [(i / m) * Math.cos((i / m) * 40), (i / m) * Math.sin((i / m) * 40), 0]).flat();
    const c = interpolatedCurve(pts);
    // GH Evaluate Curve output from verify/fixtures/fragment-shift/grid16 (12 significant digits).
    const p = c.pointAt(0.9999306784398098);
    expect(p[0]).toBeCloseTo(-0.665873418139, 11);
    expect(p[1]).toBeCloseTo(0.7459933336, 10);
    expect(c.length).toBeCloseTo(19.925940476, 8);
});
