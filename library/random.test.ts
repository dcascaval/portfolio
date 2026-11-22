import { describe, expect, test } from 'bun:test';
import { doubleHashCode, IronPythonRandom, NetRandom } from './random';

describe('NetRandom', () => {
    test('matches .NET System.Random reference vectors', () => {
        const r2 = new NetRandom(2);
        expect([r2.nextDouble(), r2.nextDouble(), r2.nextDouble()]).toEqual([0.7710938983462257, 0.4041625947710884, 0.1659986703498283]);
        const r1 = new NetRandom(1);
        expect([r1.nextDouble(), r1.nextDouble()]).toEqual([0.24866858415709278, 0.11074397718102856]);
        expect(new NetRandom(541).nextDouble()).toBe(0.35833824628886685);
        expect(new NetRandom(1235).nextDouble()).toBe(0.9215062935471099);
    });

    test('list() is GH Random over a domain', () => {
        expect(Array.from(NetRandom.list(2, 3, 0, 0.754))).toEqual([0.5814047993530541, 0.30473859645740065, 0.12516299744377055]);
    });

    test('handles extreme seeds without throwing', () => {
        for (const s of [0, -1, 2147483647, -2147483648]) expect(new NetRandom(s).nextDouble()).toBeGreaterThanOrEqual(0);
    });
});

describe('IronPythonRandom', () => {
    test('float seeds hash like .NET Double.GetHashCode', () => {
        expect(doubleHashCode(2.0)).toBe(1073741824);
        expect(doubleHashCode(0)).toBe(0);
    });

    test('random() after seed(2.0)', () => {
        const r = new IronPythonRandom(2, { float: true });
        const x = r.random();
        expect(x).toBe(0.9742268751984419);
        expect(Math.floor(2 ** 32 * x)).toBe(4184272567);
    });
});
