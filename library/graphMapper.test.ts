import { expect, test } from 'bun:test';
import { bezierGraph } from './graphMapper';

test('bezier graph clamps and inverts x(u)', () => {
    const f = bezierGraph([[0, 0], [0.3, 0], [0.5, 1], [1, 1]]);
    expect(f(-1)).toBe(0);
    expect(f(0)).toBe(0);
    expect(f(1)).toBe(1);
    expect(f(2)).toBe(1);
    // Linear control points give the identity.
    const id = bezierGraph([[0, 0], [1 / 3, 1 / 3], [2 / 3, 2 / 3], [1, 1]]);
    for (const t of [0.1, 0.37, 0.9]) expect(id(t)).toBeCloseTo(t, 12);
    // Monotonic.
    let prev = 0;
    for (let t = 0; t <= 1; t += 0.01) {
        expect(f(t)).toBeGreaterThanOrEqual(prev);
        prev = f(t);
    }
});
