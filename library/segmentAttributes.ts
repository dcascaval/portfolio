// Per-segment attributes derived from segment geometry, for driving line styling (opacity, width,
// colour) from the geometry itself. Segments are packed 6 floats each: x0,y0,z0, x1,y1,z1.

/** Length of each segment. */
export function segmentLengths(segments: ArrayLike<number>): Float32Array {
    const n = Math.floor(segments.length / 6);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        const o = i * 6;
        const dx = segments[o + 3] - segments[o];
        const dy = segments[o + 4] - segments[o + 1];
        const dz = segments[o + 5] - segments[o + 2];
        out[i] = Math.sqrt(dx * dx + dy * dy + dz * dz);
    }
    return out;
}

export type RemapByLengthOptions = {
    /** Value at the middle of the length range. */
    center: number;
    /** Half-range: the shortest segment gets `center + spread`, the longest `center - spread`. */
    spread: number;
    /** Output clamp; defaults to [0, 1]. Pass [-Infinity, Infinity] to disable. */
    clamp?: readonly [number, number];
};

/**
 * One value per segment, mapped linearly over [shortest, longest] of the given segments:
 * shortest → center + spread, longest → center − spread, then clamped. If all segments have the
 * same length every value is `center` (clamped). A negative spread inverts the mapping.
 */
export function remapByLength(segments: ArrayLike<number>, { center, spread, clamp = [0, 1] }: RemapByLengthOptions): Float32Array {
    const lengths = segmentLengths(segments);
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < lengths.length; i++) {
        if (lengths[i] < lo) lo = lengths[i];
        if (lengths[i] > hi) hi = lengths[i];
    }
    const [cMin, cMax] = clamp;
    const range = hi - lo;
    for (let i = 0; i < lengths.length; i++) {
        const t = range > 0 ? (lengths[i] - lo) / range : 0.5; // 0 = shortest, 1 = longest
        const v = center + spread * (1 - 2 * t);
        lengths[i] = Math.min(cMax, Math.max(cMin, v));
    }
    return lengths;
}
