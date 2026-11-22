// GH "Bounds" and "Remap Numbers".

export type Interval = readonly [number, number];

/** GH Bounds: `[min, max]` of a list. */
export function bounds(values: ArrayLike<number>): Interval {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < values.length; i++) {
        const v = values[i];
        if (v < lo) lo = v;
        if (v > hi) hi = v;
    }
    return [lo, hi];
}

/**
 * GH Remap Numbers, "Mapped" output. A singleton (zero-length) source or target maps every value
 * to the target midpoint, as GH does.
 */
export function remap(v: number, source: Interval, target: Interval): number {
    const [s0, s1] = source;
    const [t0, t1] = target;
    if (s0 === s1 || t0 === t1) return 0.5 * (t0 + t1);
    return t0 + ((v - s0) / (s1 - s0)) * (t1 - t0);
}

/** GH Remap Numbers, "Clipped" output: the mapped value clamped to the target interval. */
export function remapClipped(v: number, source: Interval, target: Interval): number {
    const [t0, t1] = target;
    if (source[0] === source[1] || t0 === t1) return 0.5 * (t0 + t1);
    return Math.min(Math.max(remap(v, source, target), Math.min(t0, t1)), Math.max(t0, t1));
}

/** Remap a whole list from its own bounds into `target` (Bounds → Remap). */
export function remapList(values: ArrayLike<number>, target: Interval, clipped = false): Float64Array {
    const src = bounds(values);
    const f = clipped ? remapClipped : remap;
    const out = new Float64Array(values.length);
    for (let i = 0; i < out.length; i++) out[i] = f(values[i], src, target);
    return out;
}
