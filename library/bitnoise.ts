// The xorshift-style bit-mixing hash from the GhPython "randomise" script (testpattern.gh):
//
//   for _ in range(iters):
//       n = axiom
//       axiom = (((n % 2**32) >> 1) + 2**31*(n % 2)) ^ (n | ((n << 1) + (((n % 2**32) >> 31) % 2)))
//   return sum((n >> i & 1) / 2**i for i in range(32))
//
// Python ints are unbounded and `n` gains about a bit per round, but the low 32 bits of each round
// depend only on the low 32 bits of the previous one (a 32-bit rotate right XOR (n OR rotate
// left)), and the result reads only those bits. So uint32 arithmetic is exact; the test checks
// this against a literal BigInt port.

/** Value in [0, 2): bits of the last-but-one state, bit i weighted 2^-i. Returns NaN for iters < 1
 *  (the script raises NameError there). */
export function bitMix(axiom: number, iters: number): number {
    if (iters < 1) return NaN;
    let x = axiom >>> 0;
    let n = x;
    for (let k = 0; k < iters; k++) {
        n = x;
        x = (((n >>> 1) | (n << 31)) ^ (n | ((n << 1) | (n >>> 31)))) >>> 0;
    }
    let s = 0;
    for (let i = 0; i < 32; i++) s += ((n >>> i) & 1) / 2 ** i;
    return s;
}
