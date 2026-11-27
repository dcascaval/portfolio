import { expect, test } from 'bun:test';
import { remapByLength, segmentLengths } from './segmentAttributes';

// Three segments of length 1, 2 and 3 (the last along a 3-4-5 diagonal scaled to 3).
const segs = new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 2, 0, 1, 1, 1, 1 + 1.8, 1 + 2.4, 1]);

test('segmentLengths', () => {
    const l = segmentLengths(segs);
    expect(l.length).toBe(3);
    expect(l[0]).toBeCloseTo(1, 6);
    expect(l[1]).toBeCloseTo(2, 6);
    expect(l[2]).toBeCloseTo(3, 6);
    expect(segmentLengths(new Float32Array(0)).length).toBe(0);
});

test('remapByLength maps shortest to center+spread, longest to center-spread', () => {
    const a = remapByLength(segs, { center: 0.5, spread: 0.1 });
    expect(a[0]).toBeCloseTo(0.6, 6);
    expect(a[1]).toBeCloseTo(0.5, 6);
    expect(a[2]).toBeCloseTo(0.4, 6);
});

test('remapByLength clamps and handles degenerate input', () => {
    const a = remapByLength(segs, { center: 0.9, spread: 0.3 });
    expect(a[0]).toBe(1);
    expect(a[2]).toBeCloseTo(0.6, 6);
    expect(Array.from(remapByLength(segs, { center: 0.2, spread: 0.5, clamp: [-Infinity, Infinity] })).map(v => +v.toFixed(5))).toEqual([
        0.7, 0.2, -0.3,
    ]);
    // Equal lengths → center.
    const same = new Float32Array([0, 0, 0, 1, 0, 0, 5, 5, 5, 5, 6, 5]);
    expect(Array.from(remapByLength(same, { center: 0.3, spread: 0.2 })).map(v => +v.toFixed(5))).toEqual([0.3, 0.3]);
    expect(remapByLength(new Float32Array(0), { center: 0.5, spread: 0.1 }).length).toBe(0);
});
