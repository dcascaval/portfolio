// Fragment Shift. Source: testpattern.gh (2018-05).
// An N×N grid lifted by a bit-mixing hash, pushed sideways along a spiral, grown from a flat sheet by an eased Growth parameter, bumped by random boxes, and drawn
// as coloured cubes plus links to each point's nearest neighbours. Spec:
// ghx/scripts/2018-05_testpattern/SPEC.md (section numbers below refer to it).
//
// The pipeline is split into stages; `fragmentShift()` runs them all. Every stage is wrapped in
// `lastCall` (../memo), so calling it again with equal arguments returns the previous output
// object: re-running the pipeline after one slider change recomputes only the stages downstream
// of it, and unchanged outputs keep their identity for React. Outputs are read-only.
// Points are flat xyz Float64Arrays, colours sRGB bytes.

import { bitMix } from '../bitnoise';
import { averageByte, hslToRgb, type Rgb } from '../color';
import { interpolatedCurve, type Vec3 } from '../curve';
import { bezierGraph } from '../graphMapper';
import { roundAway } from '../math';
import { lastCall } from '../memo';
import { centerBox, populateBox } from '../populate';
import { proximity3d, type Neighbours } from '../proximity';
import { IronPythonRandom, NetRandom } from '../random';
import { bounds, remap, remapClipped } from '../remap';

export type FragmentShiftParams = {
    gridSize: number; // N, points per side
    seed: number; // noise seed (a GH slider, so hashed as a float)
    iterations: number; // bit-mixing rounds, >= 1
    growth: number; // 0 flat sheet .. 1 full height
    minHeight: number; // fraction of height present at growth 0
    blendTotal: number; // total weight of the height blend (1 in the file)
    swirlOffset: number;
    spiralWinding: number; // radians
    spiralSamples: number;
    saturation: number;
    turnAmount: number; // rotation step as a fraction of pi
    turnSteps: number;
    turnCentre: number;
    lift: number;
    bumpCount: number;
    bumpWeightCount: number;
    bumpBoxSize: number;
    bumpSeedY: number;
    bumpSeedZ: number;
    bumpHeight: number;
    bumpRegionCentre: number;
    bumpRegionHeight: number;
    bumpRegionHalfWidth: number;
    bumpRegionRotation: number;
    links: number; // neighbours per point
    minLinkLength: number;
    dotSize: number; // cube half-size
};

/** Slider values saved in testpattern.gh. */
export const FRAGMENT_SHIFT_DEFAULTS: FragmentShiftParams = {
    gridSize: 96,
    seed: 2,
    iterations: 20,
    growth: 1,
    minHeight: 0.02,
    blendTotal: 1,
    swirlOffset: 0.25,
    spiralWinding: 40,
    spiralSamples: 100,
    saturation: 0.25,
    turnAmount: 0,
    turnSteps: 1,
    turnCentre: 0.5,
    lift: 0.01,
    bumpCount: 20,
    bumpWeightCount: 20,
    bumpBoxSize: 0.754,
    bumpSeedY: 541,
    bumpSeedZ: 1235,
    bumpHeight: 0.1,
    bumpRegionCentre: 0.5,
    bumpRegionHeight: 1,
    bumpRegionHalfWidth: 0.5,
    bumpRegionRotation: 0.785,
    links: 15,
    minLinkLength: 0,
    dotSize: 0.006,
};

// Hard-coded inputs in the definition.
const POPULATE_SEED = 1;
const BUMP_SEED_X = 2; // also the weight seed, so x half-size = size * weight
const INCLUSION_TOLERANCE = 0.001; // Rhino document tolerance (Mesh Inclusion)
const GROWTH_GRAPH = bezierGraph([
    [0, 0],
    [0.3050820231437683, 0],
    [0.5159369111061096, 1],
    [1, 1],
]);

export type Noise = {
    /** Raw hash value per point, in [0, 2). */
    a: Float64Array;
    /** `a` remapped to [0, 1] (Remap "Clipped"). */
    c: Float64Array;
    /** Midpoint of min(a) and max(a): the height of the flat sheet at growth 0. */
    mid: number;
};

/** §2.1: per-point height noise from the GhPython "randomise" script, in grid order p = k*N + m. */
export const noiseField = lastCall(function noiseField(n: number, seed: number, iterations: number): Noise {
    const s = Math.floor(4294967296 * new IronPythonRandom(seed, { float: true }).random());
    const a = new Float64Array(n * n);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) a[i * n + j] = bitMix((s ^ i ^ j) >>> 0, iterations);
    const range = bounds(a);
    const c = a.map(v => remapClipped(v, range, [0, 1]));
    return { a, c, mid: (range[1] + range[0]) / 2 };
});

/** §2.2: colour per point, hue 0, lightness c. 3 bytes per point. */
export const pointColors = lastCall(function pointColors(c: ArrayLike<number>, saturation: number): Uint8Array {
    const out = new Uint8Array(c.length * 3);
    const rgb: Rgb = [0, 0, 0];
    for (let p = 0; p < c.length; p++) out.set(hslToRgb(0, saturation, c[p], rgb), p * 3);
    return out;
});

/** §2.3: grid points lifted by `a` and pushed `offset` along the spiral direction at parameter c. */
export const swirledGrid = lastCall(function swirledGrid(n: number, noise: Noise, opts: { offset: number; winding: number; samples: number }): Float64Array {
    const m = Math.max(1, Math.round(opts.samples));
    const spiral = new Float64Array((m + 1) * 3);
    for (let i = 0; i <= m; i++) {
        const t = i / m;
        const theta = t * opts.winding;
        spiral[i * 3] = t * Math.cos(theta);
        spiral[i * 3 + 1] = t * Math.sin(theta);
    }
    const curve = interpolatedCurve(spiral);
    const out = new Float64Array(n * n * 3);
    const e: Vec3 = [0, 0, 0];
    for (let k = 0; k < n; k++) {
        for (let j = 0; j < n; j++) {
            const p = k * n + j;
            curve.pointAt(noise.c[p], e);
            const len = Math.sqrt(e[0] * e[0] + e[1] * e[1] + e[2] * e[2]);
            const f = len > 0 ? opts.offset / len : 0;
            out[p * 3] = j / (n - 1) + e[0] * f;
            out[p * 3 + 1] = k / (n - 1) + e[1] * f;
            out[p * 3 + 2] = noise.a[p] + e[2] * f;
        }
    }
    return out;
});

/** §2.5: random turn multiplier per point in {-steps..steps}, seeded by round(1000 c). */
export const turnMultipliers = lastCall(function turnMultipliers(c: ArrayLike<number>, steps: number): Float64Array {
    const cache = new Map<number, number>();
    const r = Float64Array.from(c, v => {
        const seed = roundAway(1000 * v);
        let x = cache.get(seed);
        if (x === undefined) cache.set(seed, (x = new NetRandom(seed).nextDouble()));
        return x;
    });
    const range = bounds(r);
    return r.map(v => roundAway(remap(v, range, [-steps, steps])));
});

export type BumpBoxes = {
    /** Box centres, flat xyz. */
    centers: Float64Array;
    /** Box half-sizes, flat xyz. */
    halfSizes: Float64Array;
    /** Weight added to a point for each box containing it. */
    weights: Float64Array;
};

/** §2.6: the random bump boxes (Populate 3D in a rotated region, random half-sizes and weights). */
export const bumpBoxes = lastCall(function bumpBoxes(o: {
    count: number;
    weightCount: number;
    size: number;
    seedY: number;
    seedZ: number;
    regionCentre: number;
    regionHeight: number;
    regionHalfWidth: number;
    regionRotation: number;
}): BumpBoxes {
    const { count, regionCentre: cx, regionHeight: hz, regionHalfWidth: hx } = o;
    const region = centerBox([cx, cx, hz], [hx, hx, hz], o.regionRotation);
    const centers = populateBox(region, count, POPULATE_SEED);
    const sx = NetRandom.list(BUMP_SEED_X, count, 0, o.size);
    const sy = NetRandom.list(o.seedY, count, 0, o.size);
    const sz = NetRandom.list(o.seedZ, count, 0, o.size);
    const halfSizes = new Float64Array(count * 3);
    for (let b = 0; b < count; b++) halfSizes.set([sx[b], sy[b], sz[b]], b * 3);
    // Mass Addition over the flipped (box × point) matrix pairs box j with weight j, repeating the
    // last of the shorter list (longest-list matching).
    const pairs = count > 0 && o.weightCount > 0 ? Math.max(count, o.weightCount) : 0;
    const w = NetRandom.list(BUMP_SEED_X, o.weightCount, 0, 1);
    const pairedCenters = new Float64Array(pairs * 3);
    const pairedHalf = new Float64Array(pairs * 3);
    const weights = new Float64Array(pairs);
    for (let j = 0; j < pairs; j++) {
        const b = Math.min(j, count - 1);
        pairedCenters.set(centers.subarray(b * 3, b * 3 + 3), j * 3);
        pairedHalf.set(halfSizes.subarray(b * 3, b * 3 + 3), j * 3);
        weights[j] = w[Math.min(j, o.weightCount - 1)];
    }
    return { centers: pairedCenters, halfSizes: pairedHalf, weights };
});

/** §2.4–2.6: blend heights by growth, turn, lift and bump. Returns final points, flat xyz. */
export const grow = lastCall(function grow(
    swirled: Float64Array,
    noise: Noise,
    turns: Float64Array,
    boxes: BumpBoxes,
    o: { growth: number; minHeight: number; blendTotal: number; turnAmount: number; turnCentre: number; lift: number; bumpHeight: number }
): Float64Array {
    const count = swirled.length / 3;
    const t = o.growth;
    const g = GROWTH_GRAPH(t);
    const R = remap(g, [0, 1], [o.minHeight, 1]);
    const W = o.blendTotal;
    const C = o.turnCentre;
    const step = Math.PI * o.turnAmount;
    const out = new Float64Array(swirled.length);

    // Growth blend, quarter turns, lift.
    for (let p = 0; p < count; p++) {
        let x = swirled[p * 3];
        let y = swirled[p * 3 + 1];
        const z = (swirled[p * 3 + 2] * R + noise.mid * (W - R)) / (R + (W - R));
        const ang = g * (step * turns[p]);
        if (ang !== 0) {
            const cs = Math.cos(ang), sn = Math.sin(ang);
            const dx = x - C, dy = y - C;
            x = C + dx * cs - dy * sn;
            y = C + dx * sn + dy * cs;
        }
        out[p * 3] = x;
        out[p * 3 + 1] = y;
        out[p * 3 + 2] = z + o.lift;
    }

    // Bumps: weighted count of containing boxes, remapped to ±bumpHeight and scaled by growth.
    const sum = new Float64Array(count);
    const { centers, halfSizes, weights } = boxes;
    for (let p = 0; p < count; p++) {
        let s = 0;
        for (let j = 0; j < weights.length; j++) {
            const inside =
                Math.abs(out[p * 3] - centers[j * 3]) <= halfSizes[j * 3] + INCLUSION_TOLERANCE &&
                Math.abs(out[p * 3 + 1] - centers[j * 3 + 1]) <= halfSizes[j * 3 + 1] + INCLUSION_TOLERANCE &&
                Math.abs(out[p * 3 + 2] - centers[j * 3 + 2]) <= halfSizes[j * 3 + 2] + INCLUSION_TOLERANCE;
            s += inside ? weights[j] : 0;
        }
        sum[p] = s;
    }
    const range = bounds(sum);
    for (let p = 0; p < count; p++) out[p * 3 + 2] += t * remap(sum[p], range, [-o.bumpHeight, o.bumpHeight]);
    return out;
});

/** §2.7: links to the nearest neighbours (Proximity 3D, no max radius). */
export const linkNeighbours = lastCall(function linkNeighbours(points: Float64Array, links: number, minLinkLength: number): Neighbours {
    return proximity3d(points, { maxCount: links, minDist: minLinkLength });
});

/** §2.7: link segments (6 floats each) coloured by the average of their end colours (3 bytes each). */
export const linkSegments = lastCall(function linkSegments(points: Float64Array, nb: Neighbours, colors: Uint8Array) {
    const count = nb.indices.length;
    const segments = new Float32Array(count * 6);
    const segmentColors = new Uint8Array(count * 3);
    const n = nb.offsets.length - 1;
    for (let i = 0; i < n; i++) {
        for (let s = nb.offsets[i]; s < nb.offsets[i + 1]; s++) {
            const j = nb.indices[s];
            for (let k = 0; k < 3; k++) {
                segments[s * 6 + k] = points[i * 3 + k];
                segments[s * 6 + 3 + k] = points[j * 3 + k];
                segmentColors[s * 3 + k] = averageByte(colors[i * 3 + k], colors[j * 3 + k]);
            }
        }
    }
    return { segments, segmentColors };
});

/** Cube centres for rendering: the final points as Float32. */
export const cubeCenters = lastCall((points: Float64Array): Float32Array => Float32Array.from(points));

export type FragmentShiftGeometry = {
    /** Final point positions, flat xyz. */
    points: Float64Array;
    /** sRGB bytes per point. */
    colors: Uint8Array;
    /** Point index pairs per link, as Proximity 3D lists them. */
    neighbours: Neighbours;
    /** Link segments, 6 floats each, and their sRGB colours, 3 bytes each. */
    segments: Float32Array;
    segmentColors: Uint8Array;
    /** Unlit cubes at the points: full edge length `size`. */
    cubes: { centers: Float32Array; size: number; colors: Uint8Array };
};

/** The whole definition in one call. Reference-stable: equal params return the same object. */
export function fragmentShift(params: Partial<FragmentShiftParams> = {}): FragmentShiftGeometry {
    const p = { ...FRAGMENT_SHIFT_DEFAULTS, ...params };
    const n = Math.round(p.gridSize);
    const noise = noiseField(n, p.seed, Math.max(1, Math.round(p.iterations)));
    const colors = pointColors(noise.c, p.saturation);
    const swirled = swirledGrid(n, noise, { offset: p.swirlOffset, winding: p.spiralWinding, samples: p.spiralSamples });
    const turns = turnMultipliers(noise.c, p.turnSteps);
    const boxes = bumpBoxes({
        count: Math.round(p.bumpCount),
        weightCount: Math.round(p.bumpWeightCount),
        size: p.bumpBoxSize,
        seedY: Math.round(p.bumpSeedY),
        seedZ: Math.round(p.bumpSeedZ),
        regionCentre: p.bumpRegionCentre,
        regionHeight: p.bumpRegionHeight,
        regionHalfWidth: p.bumpRegionHalfWidth,
        regionRotation: p.bumpRegionRotation,
    });
    // Only grow's own params, so unrelated slider changes keep its cache.
    const points = grow(swirled, noise, turns, boxes, {
        growth: p.growth,
        minHeight: p.minHeight,
        blendTotal: p.blendTotal,
        turnAmount: p.turnAmount,
        turnCentre: p.turnCentre,
        lift: p.lift,
        bumpHeight: p.bumpHeight,
    });
    const neighbours = linkNeighbours(points, Math.round(p.links), p.minLinkLength);
    const links = linkSegments(points, neighbours, colors);
    return geometry(points, colors, neighbours, links, cubeCenters(points), 2 * p.dotSize);
}

const geometry = lastCall(
    (points: Float64Array, colors: Uint8Array, neighbours: Neighbours, links: ReturnType<typeof linkSegments>, centers: Float32Array, size: number): FragmentShiftGeometry => ({
        points,
        colors,
        neighbours,
        segments: links.segments,
        segmentColors: links.segmentColors,
        cubes: { centers, size, colors },
    })
);
