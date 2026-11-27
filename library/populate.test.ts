import { expect, test } from 'bun:test';
import { centerBox, populateBox } from './populate';

test('Populate 3D reproduces GH points (spec §2.6 reference)', () => {
    const pts = populateBox(centerBox([0.5, 0.5, 1], [0.5, 0.5, 1], 0.785), 20, 1);
    expect(Array.from(pts.subarray(0, 6))).toEqual([
        0.5973470635849181, 0.04699748223454886, 0.9340213597444917, 0.2516234552994441, 0.7115489301743299, 1.9917399007788579,
    ]);
    expect(pts.length).toBe(60);
});
