import { describe, expect, test } from 'bun:test';
import { lastCall, shallowEqual } from './memo';

describe('lastCall', () => {
    test('returns the cached result for equal arguments, recomputes otherwise', () => {
        let calls = 0;
        const f = lastCall((a: number, o: { x: number; y: string }, arr: number[]) => {
            calls++;
            return { sum: a + o.x + arr.length };
        });
        const r1 = f(1, { x: 2, y: 'a' }, [1, 2]);
        const r2 = f(1, { x: 2, y: 'a' }, [1, 2]); // fresh but equal object and array
        expect(r2).toBe(r1);
        expect(calls).toBe(1);
        const r3 = f(1, { x: 3, y: 'a' }, [1, 2]);
        expect(r3).not.toBe(r1);
        expect(calls).toBe(2);
        f(1, { x: 2, y: 'a' }, [1, 2]); // only the last call is remembered
        expect(calls).toBe(3);
    });

    test('typed arrays compare by reference, NaN equals NaN', () => {
        let calls = 0;
        const f = lastCall((a: Float64Array, v: number) => (calls++, a.length + v));
        const a = new Float64Array(3);
        f(a, NaN);
        f(a, NaN);
        expect(calls).toBe(1);
        f(new Float64Array(3), NaN);
        expect(calls).toBe(2);
    });

    test('chained stages stay reference-stable', () => {
        const stage1 = lastCall((n: number) => new Float64Array(n));
        const stage2 = lastCall((a: Float64Array, o: { k: number }) => ({ a, k: o.k }));
        const out = stage2(stage1(4), { k: 1 });
        expect(stage2(stage1(4), { k: 1 })).toBe(out);
    });
});

describe('shallowEqual', () => {
    test('one level deep', () => {
        expect(shallowEqual({ a: 1, b: [1] }, { a: 1, b: [1] })).toBe(false); // nested array by reference
        const inner = [1];
        expect(shallowEqual({ a: 1, b: inner }, { a: 1, b: inner })).toBe(true);
        expect(shallowEqual({ a: 1 }, { a: 1, b: undefined })).toBe(false);
        expect(shallowEqual([1, 2], [1, 2])).toBe(true);
        expect(shallowEqual([1, 2], { 0: 1, 1: 2 })).toBe(false);
        expect(shallowEqual(new Date(0), new Date(0))).toBe(false);
        expect(shallowEqual(-0, 0)).toBe(false);
    });
});
