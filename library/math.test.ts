import { expect, test } from 'bun:test';
import { roundAway, roundEven } from './math';
import { remap, remapClipped } from './remap';

test('rounding modes', () => {
    expect([0.5, 1.5, 2.5, -0.5, -1.5, -2.5, 2.4, 2.6].map(roundEven)).toEqual([0, 2, 2, -0, -2, -2, 2, 3]);
    expect([0.5, 1.5, 2.5, -0.5, -1.5, -2.5, 2.4].map(roundAway)).toEqual([1, 2, 3, -1, -2, -3, 2]);
});

test('remap follows GH Remap Numbers', () => {
    expect(remap(5, [0, 10], [0, 1])).toBe(0.5);
    expect(remap(15, [0, 10], [0, 1])).toBe(1.5);
    expect(remapClipped(15, [0, 10], [1, 0])).toBe(0);
    expect(remap(3, [2, 2], [-1, 3])).toBe(1); // singleton → target midpoint
    expect(remap(3, [0, 4], [0, 0])).toBe(0);
});
