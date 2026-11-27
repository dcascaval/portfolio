// Seeded random number generators that reproduce what Grasshopper definitions saw.

const MBIG = 2147483647; // int.MaxValue
const MSEED = 161803398;

/**
 * .NET `System.Random(seed)`: the legacy Knuth subtractive generator that seeded instances use on
 * both .NET Framework and .NET Core. Used by GH's Random, Populate 2D/3D, Jitter, etc.
 */
export class NetRandom {
    private readonly seeds = new Int32Array(56);
    private inext = 0;
    private inextp = 21;

    constructor(seed: number) {
        seed |= 0;
        const sa = this.seeds;
        const sub = seed === -2147483648 ? MBIG : Math.abs(seed);
        let mj = (MSEED - sub) | 0;
        sa[55] = mj;
        let mk = 1;
        for (let i = 1; i < 55; i++) {
            const ii = (21 * i) % 55;
            sa[ii] = mk;
            mk = (mj - mk) | 0;
            if (mk < 0) mk += MBIG;
            mj = sa[ii];
        }
        for (let k = 1; k < 5; k++) {
            for (let i = 1; i < 56; i++) {
                sa[i] = (sa[i] - sa[1 + ((i + 30) % 55)]) | 0;
                if (sa[i] < 0) sa[i] += MBIG;
            }
        }
    }

    /** Integer in [0, int.MaxValue), `InternalSample()` in the .NET source. */
    sample(): number {
        if (++this.inext >= 56) this.inext = 1;
        if (++this.inextp >= 56) this.inextp = 1;
        let r = this.seeds[this.inext] - this.seeds[this.inextp];
        if (r === MBIG) r--;
        if (r < 0) r += MBIG;
        this.seeds[this.inext] = r;
        return r;
    }

    /** `NextDouble()`, in [0, 1). */
    nextDouble(): number {
        return this.sample() * (1.0 / MBIG);
    }

    /** `NextBytes(n)`. */
    nextBytes(n: number): Uint8Array {
        const out = new Uint8Array(n);
        for (let i = 0; i < n; i++) out[i] = this.sample() & 0xff;
        return out;
    }

    /** `n` values of `t0 + NextDouble() * (t1 - t0)`, as GH's Random component produces them. */
    static list(seed: number, n: number, t0 = 0, t1 = 1): Float64Array {
        const rng = new NetRandom(seed);
        const lo = Math.min(t0, t1);
        const len = Math.abs(t1 - t0);
        const out = new Float64Array(Math.max(0, n));
        for (let i = 0; i < out.length; i++) out[i] = lo + rng.nextDouble() * len;
        return out;
    }
}

const hashView = new DataView(new ArrayBuffer(8));

/** .NET `Double.GetHashCode()`: low 32 bits XOR high 32 bits of the IEEE-754 pattern. */
export function doubleHashCode(x: number): number {
    if (x === 0) return 0; // also -0
    hashView.setFloat64(0, x, true);
    return hashView.getInt32(0, true) ^ hashView.getInt32(4, true);
}

/**
 * IronPython 2.7's `random` module as GhPython scripts see it. `random.seed(x)` uses an int
 * directly and anything else through .NET `GetHashCode()`; a GH number slider arrives as a float,
 * so pass `{ float: true }` for slider values (seed 2.0 hashes to 1073741824).
 */
export class IronPythonRandom {
    private readonly rng: NetRandom;

    constructor(seed: number, opts: { float?: boolean } = {}) {
        this.rng = new NetRandom(opts.float ? doubleHashCode(seed) : seed);
    }

    /** `random.random()`: 53 random bits from two 4-byte draws. */
    random(): number {
        const a = this.u32() >>> 5;
        const b = this.u32() >>> 6;
        return (a * 67108864.0 + b) * (1.0 / 9007199254740992.0);
    }

    private u32(): number {
        const [b0, b1, b2, b3] = this.rng.nextBytes(4);
        return (b0 | (b1 << 8) | (b2 << 16) | (b3 << 24)) >>> 0;
    }
}

const JAVA_MULT = 0x5deece66dn;
const JAVA_MASK = (1n << 48n) - 1n;

/**
 * `java.util.Random(seed)` (and Scala's `scala.util.Random`, which wraps it; Scala.js reproduces it
 * exactly): the 48-bit LCG. Used by the Scala.js piece Decoherence.
 */
export class JavaRandom {
    private seed: bigint;

    constructor(seed: number) {
        this.seed = (BigInt(seed) ^ JAVA_MULT) & JAVA_MASK;
    }

    /** `next(bits)`: the top `bits` bits of the advanced state (bits <= 31, so never negative). */
    next(bits: number): number {
        this.seed = (this.seed * JAVA_MULT + 0xbn) & JAVA_MASK;
        return Number(this.seed >> BigInt(48 - bits));
    }

    /** `nextDouble()`, in [0, 1). */
    nextDouble(): number {
        return (this.next(26) * 2 ** 27 + this.next(27)) * 2 ** -53;
    }

    /** `nextInt(n)`, in [0, n). */
    nextInt(n: number): number {
        if ((n & -n) === n) return Math.floor((n * this.next(31)) / 2 ** 31);
        for (;;) {
            const bits = this.next(31);
            const val = bits % n;
            if (bits - val + (n - 1) < 2 ** 31) return val;
        }
    }
}
