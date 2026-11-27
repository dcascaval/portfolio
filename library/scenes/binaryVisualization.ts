// Binary Visualization. Source: binviz.gh (2019-08). Spec: ghx/scripts/2019-08_binviz/SPEC.md.
// A window of a file's bytes becomes a cloud of points: byte i sits at (b[i], b[i+1], b[i+2]) in a
// 256-unit cube, shaded from black through red to white by how repetitive the bytes after it are.
//
// Stages are wrapped in `lastCall` (../memo). Points are a flat xyz Float32Array, colours sRGB bytes.

import { hslToRgb, type Rgb } from '../color';
import { fastBezierGraph } from '../graphMapper';
import { lastCall } from '../memo';
import { remap } from '../remap';

export type BinaryVisualizationParams = {
    start: number; // window start, fraction of the file (IDX)
    span: number; // window length, fraction of the file (OFF)
    maxBytes: number; // cap on the window length (MAX)
    window: number; // bytes per repetition window (wsize)
    ceiling: number; // repetition score mapped to full brightness (Remap source upper bound)
    radius: number; // point size: sphere radius in the original, half the cube's edge here
};

/** Slider values saved in binviz.gh. */
export const BINARY_VISUALIZATION_DEFAULTS: BinaryVisualizationParams = {
    start: 1,
    span: 0.01,
    maxBytes: 10000,
    window: 50,
    ceiling: 12.5,
    radius: 1,
};

/**
 * Which bytes the C# reader takes from a file of `size` bytes: `count` bytes from `offset`,
 * wrapping past the end to the start (so start = 1 reads from the beginning).
 */
export function byteRange(size: number, start: number, span: number, maxBytes: number): { offset: number; count: number } {
    const offset = Math.trunc(start * size);
    const end = Math.trunc((start + span) * size);
    return { offset, count: Math.min(maxBytes, end - offset) };
}

/** The window itself, from the whole file in memory (the page reads just the range from disk). */
export function readWindow(file: Uint8Array, offset: number, count: number): Uint8Array {
    const out = new Uint8Array(count);
    for (let i = 0; i < count; i++) out[i] = file[(offset + i) % file.length];
    return out;
}

/** Each byte and the two after it (wrapping) as a point. */
export const bytePoints = lastCall(function bytePoints(bytes: Uint8Array): Float32Array {
    const n = bytes.length;
    const out = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
        out[i * 3] = bytes[i];
        out[i * 3 + 1] = bytes[(i + 1) % n];
        out[i * 3 + 2] = bytes[(i + 2) % n];
    }
    return out;
});

/**
 * The second C# component's score for the `w` bytes starting at each byte (wrapping):
 * -Σ p·ln p over the window's bytes, where p is that byte value's share of the window. Unlike
 * Shannon entropy the sum runs over bytes rather than distinct values, so it is 0 for a run of one
 * value, ln w when all differ, and peaks (w/e) when values repeat about e times each.
 *
 * Grouped by value the sum is Σ_v c_v·(c_v/w)·ln(c_v/w) over the window's counts c_v, so it slides:
 * one count goes down and one goes up per step, O(n) instead of the C#'s O(n·w). The running sum
 * differs from the C#'s order only in the last bits (well inside the verify tolerance).
 */
export const repetition = lastCall(function repetition(bytes: Uint8Array, w: number): Float64Array {
    const n = bytes.length;
    const out = new Float64Array(n);
    const term = Float64Array.from({ length: w + 1 }, (_, c) => (c ? c * (c / w) * Math.log(c / w) : 0));
    const counts = new Int32Array(256);
    let sum = 0;
    const add = (b: number, d: number) => {
        sum -= term[counts[b]];
        counts[b] += d;
        sum += term[counts[b]];
    };
    for (let i = 0; i < w; i++) add(bytes[i % n], 1);
    for (let s = 0; s < n; s++) {
        // Re-add from scratch now and then so rounding can't build up over a megabyte.
        if (s % 4096 === 0) sum = counts.reduce((a, c) => a + term[c], 0);
        out[s] = sum === 0 ? 0 : -sum;
        add(bytes[s], -1);
        add(bytes[(s + w) % n], 1);
    }
    return out;
});

// The Graph Mapper's Bezier curve, as saved (table + Newton: a million points recolour in ~0.1 s).
const ease = fastBezierGraph([
    [0, 0],
    [0.6311305165290833, 0],
    [0.1525217741727829, 0.3582025170326233],
    [1, 1],
]);

/** Remap [0, ceiling] → [0, 1], ease, and use as HSL luminance at hue 0, saturation 1. */
export const repetitionColors = lastCall(function repetitionColors(scores: Float64Array, ceiling: number): Uint8Array {
    const out = new Uint8Array(scores.length * 3);
    const rgb: Rgb = [0, 0, 0];
    for (let i = 0; i < scores.length; i++) {
        out.set(hslToRgb(0, 1, ease(remap(scores[i], [0, ceiling], [0, 1])), rgb), i * 3);
    }
    return out;
});

/** The whole piece for a window of bytes. */
export function binaryVisualization(bytes: Uint8Array, p: Pick<BinaryVisualizationParams, 'window' | 'ceiling'>) {
    const scores = repetition(bytes, p.window);
    return { points: bytePoints(bytes), scores, colors: repetitionColors(scores, p.ceiling) };
}
