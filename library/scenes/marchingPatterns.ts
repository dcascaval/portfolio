// Marching Patterns. Source: tform.gh (2018-05). Spec: ghx/scripts/2018-05_tform/SPEC.md.
//
// A mesh is rotated through every combination of three angle sweeps (about Z, about the XZ-plane
// normal and about X, all through its vertex centroid), and the volume of its world-axis bounding box
// is measured for each. The volumes fill an (n+1)³ lattice of points in a cube, one axis per angle.
// A level sweeps from the smallest volume to the largest; the lattice points whose normalized
// volume lies within a band around the level are kept, linked to their nearest kept neighbours, and
// coloured by where they sit inside the band. Animating the level slices the field like an MRI.
//
// Stages are wrapped in `lastCall` (../memo); outputs are read-only. Points are flat xyz, colours
// sRGB bytes.

import { hslToRgb, type Rgb } from '../color';
import { lerp } from '../math';
import { lastCall } from '../memo';
import { proximity3d, type Neighbours } from '../proximity';
import { bounds, remapClipped } from '../remap';
import { multiply, rotation, transformedBoxVolume } from '../xform';
import { boxVertices, coneoidVertices, sweepVertices } from './marchingPatterns.mesh';

export type MarchingPatternsParams = {
    steps: number; // angle steps per axis; the lattice has (steps + 1)³ points
    angleRange: number; // each sweep runs 0..angleRange degrees
    size: number; // lattice edge length
    sweep: number; // 0..1, the animated level
    bandWidth: number; // half-width of the kept band, in normalized volume
    sweepOffset: number; // the level runs from -bandWidth to sweepOffset + bandWidth
    links: number; // neighbours per point (Proximity 3D group)
    gradientSteps: number; // each link is cut into gradientSteps + 1 pieces
    saturation: number;
};

/** Slider values saved in tform.gh (sweep 1 shows an empty band: the recordings sweep it 0 → 1). */
export const MARCHING_PATTERNS_DEFAULTS: MarchingPatternsParams = {
    steps: 12,
    angleRange: 180,
    size: 2,
    sweep: 1,
    bandWidth: 0.05,
    sweepOffset: 1,
    links: 26,
    gradientSteps: 9,
    saturation: 0.4,
};

// Added to the lattice cell diagonal to give Proximity 3D's max radius.
const LINK_RADIUS_PAD = 0.05;

// Rotation axes: the normals of GH's XY, XZ and YZ planes.
const AXES = [
    [0, 0, 1],
    [0, -1, 0],
    [1, 0, 0],
];

// Pipe: the definition's referenced PIpe Brep is lost with its 3dm. A straight capped tube along X,
// 40 long, outer radius 6, wall 1, cut into 5-unit rings of 64 sides (about Mesh Brep's max edge).
const PIPE = { length: 40, radius: 6, wall: 1, sides: 64, ring: 5 };

function pipeVertices(): Float32Array {
    const { length, radius, wall, sides, ring } = PIPE;
    const rings = Math.ceil(length / ring) + 1;
    const out = new Float32Array(2 * rings * sides * 3);
    let o = 0;
    for (const r of [radius, radius - wall])
        for (let i = 0; i < rings; i++)
            for (let k = 0; k < sides; k++) {
                const a = (2 * Math.PI * k) / sides;
                out[o++] = (length * i) / (rings - 1) - length / 2;
                out[o++] = r * Math.cos(a);
                out[o++] = r * Math.sin(a);
            }
    return out;
}

export const SHAPES = { conoid: coneoidVertices, box: boxVertices, sweep: sweepVertices, pipe: pipeVertices };
export type ShapeName = keyof typeof SHAPES;

/** A shape's mesh vertices (float32) and their centroid (GH Average, in double). */
export const shape = memoByKey((name: ShapeName = 'conoid') => {
    const vertices = SHAPES[name]();
    const n = vertices.length / 3;
    const c = [0, 0, 0];
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) c[k] += vertices[i * 3 + k];
    return { vertices, center: c.map(v => v / n) };
});

// One lastCall per shape, so switching shapes and back reuses each shape's last result.
function memoByKey<A extends unknown[], R>(fn: (key: ShapeName, ...args: A) => R): (key?: ShapeName, ...args: A) => R {
    const byKey = new Map<ShapeName, (...args: A) => R>();
    return (key = 'conoid', ...args) => {
        let f = byKey.get(key);
        if (!f) byKey.set(key, (f = lastCall((...a: A) => fn(key, ...a))));
        return f(...args);
    };
}

/** GH Range: `steps + 1` values over [0, max]. */
const range = (max: number, steps: number) => Array.from({ length: steps + 1 }, (_, i) => lerp(0, max, i / steps));

/**
 * Bounding-box volume for every rotation triple (boundVolume script). Index `a + n·b + n²·c` with
 * n = steps + 1, where a, b, c index the Z, XZ and YZ angles (GH Cross Reference, first list fastest).
 */
export const volumeField = (steps: number, angleRange: number, shapeName: ShapeName = 'conoid') => shapeField(shapeName, steps, angleRange);

const shapeField = memoByKey(function volumeField(shapeName: ShapeName, steps: number, angleRange: number): Float64Array {
    const { vertices, center } = shape(shapeName);
    const angles = range(angleRange, steps);
    const rot = AXES.map(axis => angles.map(a => rotation(axis, center, a)));
    const n = steps + 1;
    const out = new Float64Array(n * n * n);
    for (let c = 0; c < n; c++)
        for (let b = 0; b < n; b++) {
            const cb = multiply(rot[2][c], rot[1][b]);
            for (let a = 0; a < n; a++) out[a + n * b + n * n * c] = transformedBoxVolume(vertices, multiply(cb, rot[0][a]));
        }
    return out;
});

/** Volumes remapped from their bounds to [0, 1]. */
export const normalizedField = lastCall((volumes: Float64Array): Float64Array => {
    const src = bounds(volumes);
    return volumes.map(v => remapClipped(v, src, [0, 1]));
});

/** The lattice: (steps + 1)³ points over [0, size]³, x fastest (matches volumeField's index). */
export const latticePoints = lastCall(function latticePoints(steps: number, size: number): Float64Array {
    const r = range(size, steps);
    const n = steps + 1;
    const out = new Float64Array(n * n * n * 3);
    for (let c = 0; c < n; c++) for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) out.set([r[a], r[b], r[c]], (a + n * b + n * n * c) * 3);
    return out;
});

/** The band centre for a sweep in [0, 1]: from -bandWidth to sweepOffset + bandWidth. */
export function sweepLevel(sweep: number, bandWidth: number, sweepOffset: number): number {
    return -bandWidth + sweep * (bandWidth * 2 + sweepOffset);
}

export type Slab = {
    /** Lattice indices inside the band, ascending. The same array while the set is unchanged. */
    indices: Int32Array;
    /** Per kept point: its offset from the level remapped from [-bandWidth, bandWidth] to [0, 1]. */
    lum: Float64Array;
};

let lastIndices = new Int32Array(0);

/** Lattice points with |field - level| < bandWidth. */
export const slab = lastCall(function slab(field: Float64Array, level: number, bandWidth: number): Slab {
    const idx: number[] = [];
    const lum: number[] = [];
    for (let i = 0; i < field.length; i++) {
        const d = field[i] - level;
        if (Math.abs(d) < bandWidth) {
            idx.push(i);
            lum.push(remapClipped(d, [-bandWidth, bandWidth], [0, 1]));
        }
    }
    const same = idx.length === lastIndices.length && idx.every((v, k) => v === lastIndices[k]);
    if (!same) lastIndices = Int32Array.from(idx);
    return { indices: lastIndices, lum: Float64Array.from(lum) };
});

export type SlabLinks = {
    /** Kept points, flat xyz. */
    points: Float64Array;
    /** Proximity 3D over the kept points (indices into `points`), nearest first. */
    neighbours: Neighbours;
};

/** Kept points linked to up to `links` nearest kept points within one cell diagonal (+ pad). */
export const slabLinks = lastCall(function slabLinks(lattice: Float64Array, indices: Int32Array, o: { steps: number; size: number; links: number }): SlabLinks {
    const points = new Float64Array(indices.length * 3);
    indices.forEach((p, k) => points.set(lattice.subarray(p * 3, p * 3 + 3), k * 3));
    const h = o.size / o.steps;
    const h2 = h * h;
    const maxDist = Math.sqrt(h2 + h2 + h2) + LINK_RADIUS_PAD;
    return { points, neighbours: proximity3d(points, { maxCount: Math.max(1, o.links), maxDist }) };
});

/** Point colours: lightness = lum, hue per point (0..1, red in the original). */
export const pointColors = lastCall(function pointColors(lum: Float64Array, saturation: number, hues?: Float64Array): Uint8Array {
    const out = new Uint8Array(lum.length * 3);
    const rgb: Rgb = [0, 0, 0];
    lum.forEach((l, i) => out.set(hslToRgb(hues ? hues[i] : 0, saturation, l, rgb), i * 3));
    return out;
});

/** Every link cut into `gradientSteps + 1` equal pieces (Shatter), 6 floats per piece, links in neighbour order. */
export const linkPieces = lastCall(function linkPieces(links: SlabLinks, gradientSteps: number): Float32Array {
    const { points, neighbours: nb } = links;
    const m = gradientSteps + 1;
    const out = new Float32Array(nb.indices.length * m * 6);
    let o = 0;
    for (let i = 0; i < nb.offsets.length - 1; i++)
        for (let s = nb.offsets[i]; s < nb.offsets[i + 1]; s++) {
            const j = nb.indices[s];
            for (let k = 0; k < m; k++)
                for (const t of [k / m, (k + 1) / m]) for (let a = 0; a < 3; a++) out[o++] = lerp(points[i * 3 + a], points[j * 3 + a], t);
        }
    return out;
});

/** One colour per piece: lightness (and hue, if given) stepped from the link's start point to its end point. */
export const linkPieceColors = lastCall(function linkPieceColors(nb: Neighbours, lum: Float64Array, gradientSteps: number, saturation: number, hues?: Float64Array): Uint8Array {
    const m = gradientSteps + 1;
    const out = new Uint8Array(nb.indices.length * m * 3);
    const rgb: Rgb = [0, 0, 0];
    let o = 0;
    for (let i = 0; i < nb.offsets.length - 1; i++)
        for (let s = nb.offsets[i]; s < nb.offsets[i + 1]; s++) {
            const j = nb.indices[s];
            for (let k = 0; k < m; k++, o += 3) {
                const t = k / gradientSteps;
                out.set(hslToRgb(hues ? lerp(hues[i], hues[j], t) : 0, saturation, lerp(lum[i], lum[j], t), rgb), o);
            }
        }
    return out;
});

export type MarchingPatternsGeometry = {
    field: Float64Array;
    slab: Slab;
    links: SlabLinks;
    pointColors: Uint8Array;
    pieces: Float32Array;
    pieceColors: Uint8Array;
};

/** The whole definition in one call. */
export function marchingPatterns(params: Partial<MarchingPatternsParams> = {}, shapeName: ShapeName = 'conoid'): MarchingPatternsGeometry {
    const p = { ...MARCHING_PATTERNS_DEFAULTS, ...params };
    const field = normalizedField(volumeField(p.steps, p.angleRange, shapeName));
    const s = slab(field, sweepLevel(p.sweep, p.bandWidth, p.sweepOffset), p.bandWidth);
    const links = slabLinks(latticePoints(p.steps, p.size), s.indices, { steps: p.steps, size: p.size, links: p.links });
    return {
        field,
        slab: s,
        links,
        pointColors: pointColors(s.lum, p.saturation),
        pieces: linkPieces(links, p.gradientSteps),
        pieceColors: linkPieceColors(links.neighbours, s.lum, p.gradientSteps, p.saturation),
    };
}
