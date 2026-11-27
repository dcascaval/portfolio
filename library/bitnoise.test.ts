import { expect, test } from 'bun:test';
import { bitMix } from './bitnoise';

// Literal BigInt port of the GhPython script (unbounded ints, true division).
function bitMixReference(axiom: bigint, iters: number): number {
    const M = 2n ** 32n;
    let n = 0n;
    for (let k = 0; k < iters; k++) {
        n = axiom;
        axiom = ((n % M >> 1n) + 2n ** 31n * (n % 2n)) ^ (n | ((n << 1n) + ((n % M >> 31n) % 2n)));
    }
    let s = 0;
    for (let i = 0; i < 32; i++) s += Number((n >> BigInt(i)) & 1n) / 2 ** i;
    return s;
}

test('uint32 bitMix equals the unbounded-int script', () => {
    const s = 4184272567;
    for (const iters of [1, 2, 7, 20, 64, 100]) {
        for (let i = 0; i < 12; i++) {
            for (let j = 0; j < 12; j += 5) {
                const axiom = (s ^ i ^ j) >>> 0;
                expect(bitMix(axiom, iters)).toBe(bitMixReference(BigInt(axiom), iters));
            }
        }
    }
});

test('saved-state values from the spec', () => {
    const s = 4184272567;
    expect([0, 1, 2].map(j => bitMix((s ^ 0 ^ j) >>> 0, 20))).toEqual([0.9930653003975749, 1.2182860495522618, 1.8524900092743337]);
    expect(bitMix(5, 0)).toBeNaN();
});
