// Tangential Curvature. Source: pretty.gh (2019-04).
// A space curve's osculating ("kissing") circles are each wrapped in a three-turn coil; every coil is
// split at the point farthest from a fixed eye point into two halves that grow out from it as
// camera-facing ribbons, with a travelling highlight. The circle centres also cluster into a few
// subdivided spheres, covered in small discs that light up near the moving highlights. Spec:
// ghx/scripts/2019-04_pretty/SPEC.md (section numbers below refer to it).
//
// Stages are wrapped in `lastCall` (../memo): only the time-dependent ones (§4) change per frame.
// Points are flat xyz Float64Arrays, colours sRGB bytes.

import { arcLength, curvatureAt, divideByCount, evaluate, interpolatePeriodic, type BSpline } from '../bspline';
import { hslToRgb, type Rgb } from '../color';
import { cullDuplicatesAverage } from '../cullDuplicates';
import { bezierGraph, conicGraph } from '../graphMapper';
import { roundAway, roundEven } from '../math';
import { lastCall } from '../memo';
import { catmullClark, faceCentersAndNormals, meshEdges, meshSphere } from '../mesh';
import { Octree } from '../octree';
import { bounds, remap } from '../remap';

export type TangentialCurvatureParams = {
    time: number; // the animated slider, 0.01 .. 3
    curvatureSamples: number; // samples along the source curve (steps)
    maxCircleDiagonal: number; // osculating circles with a larger bounding-box diagonal are dropped
    coilRadius: number;
    coilTurns: number; // coil angle range in multiples of pi
    coilSamples: number; // coil points per circle (steps)
    halfFrames: number; // division count used to find each coil's farthest point
    pieces: number; // ribbon pieces per half (steps)
    ribbonWidth: number;
    ribbonTwist: number; // radians the tangent is turned about the view direction
    widthNear: number; // width factor of the station nearest the eye
    widthFar: number; // ... and of the farthest
    hueStart: number;
    hueEnd: number;
    saturation: number;
    orbitTurns: number; // camera orbit, in multiples of pi over time 0..3 (divided by 3)
    mergeTolerance: number; // circle centres closer than this merge into one sphere
    sphereDivisor: number; // sphere radius = merged count / divisor
    sphereFacesMin: number;
    sphereFacesMax: number;
    discRadiusMin: number;
    discRadiusMax: number;
    discThreshold: number; // discs show where glow > threshold
    discHueStart: number;
    discHueEnd: number;
};

/** Slider values saved in pretty.gh. */
export const TANGENTIAL_CURVATURE_DEFAULTS: TangentialCurvatureParams = {
    time: 3,
    curvatureSamples: 70,
    maxCircleDiagonal: 60,
    coilRadius: 3.5,
    coilTurns: 6,
    coilSamples: 50,
    halfFrames: 100,
    pieces: 100,
    ribbonWidth: 0.09,
    ribbonTwist: 1.571,
    widthNear: 1,
    widthFar: 0.5,
    hueStart: 0.67,
    hueEnd: 0.81,
    saturation: 0.9,
    orbitTurns: 2,
    mergeTolerance: 10,
    sphereDivisor: 2.3,
    sphereFacesMin: 4,
    sphereFacesMax: 10,
    discRadiusMin: 0.1,
    discRadiusMax: 0.6,
    discThreshold: 0.25,
    discHueStart: 0,
    discHueEnd: 0.15,
};

// Internalised in the file: the source curve (cubic, uniform knots, reparameterized to [0, 1]).
const SOURCE: BSpline = {
    degree: 3,
    knots: Float64Array.from([0, 0, 0, 1 / 6, 1 / 3, 0.5, 2 / 3, 5 / 6, 1, 1, 1]),
    points: Float64Array.from([
        -30.1487447889, 3.27735288226, 0, -27.943416107, -3.26598364908, -12.6458557728, 13.4462998186, 47.1070332093, -16.2861263258, 39.7259235863,
        8.41327674309, -9.54272581112, 21.6293445497, -9.70693014371, 7.91936200324, -11.1685991081, -7.80431190246, 0, -13.0606674623, 9.82135784085,
        25.975807848, 26.2636461894, 26.3711403447, 11.1104062012, 42.7521953474, 33.4478416693, 0,
    ]),
};
/** The point the coils are split farthest from (an internalised Point param). */
export const SPLIT_FROM = [-5.80022490221, -0.800955106061, 9.88471489521];
const SWATCH: Rgb = [242, 202, 116];

const EASE = bezierGraph([[0, 0], [0.044692736119031906, 0.563798189163208], [0.9217877388000488, 0.45994067192077637], [1, 1]]);
const RAMP = bezierGraph([[0, 0], [0.021392380818724632, 0.4766368269920349], [1, 0.5494154691696167], [1, 1]]);
const BLEND = bezierGraph([[0, 0], [0.6405807733535767, 0], [0.1478271484375, 1], [1, 1]]);
const FALLOFF = bezierGraph([[0, 0], [1, 0.0065250396728515625], [0.6843575239181519, 0.8664688467979431], [1, 0.8635014891624451]]);
const HIGHLIGHT = conicGraph(0.244581, 0.855536);

// ---------------------------------------------------------------- §1 timeline

export type Timeline = {
    /** Fraction of each half drawn: eases 0 -> 1 over time 0..1, then stays 1. */
    grow: number;
    /** Highlight position along the halves: 1 until time 1, then eased back to 0 and out to 1 again. */
    highlight: number;
    /** Camera orbit angle about world Z (radians). */
    orbit: number;
};

export function timeline(time: number, orbitTurns = TANGENTIAL_CURVATURE_DEFAULTS.orbitTurns): Timeline {
    const triangle = 1 - Math.abs((time % 2) - 1);
    return {
        grow: Math.min(EASE(time), 1),
        highlight: time < 1 ? 1 : EASE(triangle),
        orbit: ((Math.PI * orbitTurns) / 3) * time,
    };
}

// ---------------------------------------------------------------- §2 static geometry

export type Circles = {
    /** Centres, unit start directions (centre -> curve point), unit tangents at the start and unit normals, flat xyz. */
    centers: Float64Array;
    xAxes: Float64Array;
    yAxes: Float64Array;
    normals: Float64Array;
    radii: Float64Array;
};

const cross = (a: ArrayLike<number>, b: ArrayLike<number>): number[] => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** §2.1: osculating circles at `samples + 1` even parameters, keeping those with bounding-box diagonal <= maxDiagonal. */
export const osculatingCircles = lastCall(function osculatingCircles(samples: number, maxDiagonal: number): Circles {
    const keep: { c: number[]; x: number[]; y: number[]; n: number[]; r: number }[] = [];
    for (let i = 0; i <= samples; i++) {
        const { point: P, tangent: T, curvature: K } = curvatureAt(SOURCE, i / samples);
        const k2 = K[0] * K[0] + K[1] * K[1] + K[2] * K[2];
        const r = 1 / Math.sqrt(k2);
        const c = P.map((v, j) => v + K[j] / k2);
        const x = P.map((v, j) => (v - c[j]) / r);
        const n = cross(x, T);
        // Exact world bounding box of the circle: half-size r * sqrt(1 - n_k^2) per axis.
        const diagonal = 2 * Math.hypot(...n.map(nk => r * Math.sqrt(Math.max(0, 1 - nk * nk))));
        if (diagonal <= maxDiagonal) keep.push({ c, x, y: T, n, r });
    }
    return {
        centers: Float64Array.from(keep.flatMap(k => k.c)),
        xAxes: Float64Array.from(keep.flatMap(k => k.x)),
        yAxes: Float64Array.from(keep.flatMap(k => k.y)),
        normals: Float64Array.from(keep.flatMap(k => k.n)),
        radii: Float64Array.from(keep, k => k.r),
    };
});

/**
 * §2.2: per circle, `samples + 1` perpendicular frames at even angles (the circle is closed, so the
 * last frame stops short of the start), and a point `radius` out in each frame at angle
 * k/samples * turns * pi; the points are interpolated into a closed periodic coil.
 */
export const coils = lastCall(function coils(circles: Circles, o: { radius: number; turns: number; samples: number }): BSpline[] {
    const n = o.samples + 1;
    return Array.from(circles.radii, (r, ci) => {
        const C = circles.centers.subarray(ci * 3, ci * 3 + 3);
        const X = circles.xAxes.subarray(ci * 3, ci * 3 + 3);
        const Y = circles.yAxes.subarray(ci * 3, ci * 3 + 3);
        const N = circles.normals.subarray(ci * 3, ci * 3 + 3);
        const pts = new Float64Array(n * 3);
        for (let k = 0; k < n; k++) {
            const phi = (2 * Math.PI * k) / n;
            const cs = Math.cos(phi), sn = Math.sin(phi);
            // Frame: origin on the circle, z = tangent, y = circle normal, x = y × z (points outward).
            const Z = [0, 1, 2].map(j => -sn * X[j] + cs * Y[j]);
            const fx = cross(N, Z);
            const a = (o.turns * Math.PI * k) / o.samples;
            for (let j = 0; j < 3; j++) pts[k * 3 + j] = C[j] + r * (cs * X[j] + sn * Y[j]) + o.radius * (Math.cos(a) * fx[j] + Math.sin(a) * N[j]);
        }
        return interpolatePeriodic(pts);
    });
});

export type Half = {
    coil: number;
    /** The segment runs from the farthest point backwards: half parameter s is segment parameter 1 - s. */
    flipped: boolean;
    /**
     * Segment parameter σ in [0, seam] maps linearly onto coil parameters a, σ in [seam, 1] onto b.
     * The segment crossing the coil's start is joined from two pieces, each stretched in proportion to
     * its arc length; the other segment is a single linear piece (seam = 1).
     */
    seam: number;
    a: [number, number];
    b: [number, number];
};

/**
 * §2.3: each coil is divided into `frames` equal-length pieces, split (Shatter) at the division point
 * farthest from SPLIT_FROM and at the parameter half a period away, and both segments are oriented
 * to start at the farthest point. Two halves per coil, in GH's order.
 */
export const splitHalves = lastCall(function splitHalves(coilList: BSpline[], frames: number): Half[] {
    const halves: Half[] = [];
    const e = new Float64Array(9);
    coilList.forEach((c, ci) => {
        const ts = divideByCount(c, frames, true);
        let far = 0, farD = -1;
        for (const t of ts) {
            evaluate(c, t, 0, e);
            const d = Math.hypot(e[0] - SPLIT_FROM[0], e[1] - SPLIT_FROM[1], e[2] - SPLIT_FROM[2]);
            if (d > farD) [far, farD] = [t, d];
        }
        // Shatter at sorted [k0, k1] = [far, (far + 0.5) % 1]: segments [k0, k1] and [k1, 1] + [0, k0].
        const other = (far + 0.5) % 1;
        const [k0, k1] = far < other ? [far, other] : [other, far];
        const la = arcLength(c, k1, 1), lb = arcLength(c, 0, k0);
        halves.push(
            { coil: ci, flipped: far !== k0, seam: 1, a: [k0, k1], b: [k1, k1] },
            { coil: ci, flipped: far !== k1, seam: la / (la + lb), a: [k1, 1], b: [0, k0] }
        );
    });
    return halves;
});

/** Point (and unit tangent along the half's direction) at half parameter s. */
function halfPoint(c: BSpline, h: Half, s: number, e: Float64Array) {
    const sigma = h.flipped ? 1 - s : s;
    const t = sigma <= h.seam ? h.a[0] + ((h.a[1] - h.a[0]) * sigma) / h.seam : h.b[0] + ((h.b[1] - h.b[0]) * (sigma - h.seam)) / (1 - h.seam);
    evaluate(c, t, 1, e);
    const l = Math.hypot(e[3], e[4], e[5]) * (h.flipped ? -1 : 1);
    e[3] /= l;
    e[4] /= l;
    e[5] /= l;
    return e;
}

export type Discs = {
    /** Disc centres (interior edge midpoints of the subdivided spheres), unit normals, radii, sphere index. */
    centers: Float64Array;
    normals: Float64Array;
    radii: Float64Array;
    sphere: Uint16Array;
    sphereCount: number;
    /** The merged circle centres (flat xyz) and how many circles each stands for. */
    spheres: { centers: Float64Array; valence: Int32Array };
};

/**
 * §2.4: circle centres merged (Cull Duplicates, average) into spheres whose radius and face count
 * grow with the merged count; each sphere mesh gets one Catmull-Clark step; a disc sits at every
 * edge midpoint, facing like the nearest face centre's normal.
 */
export const sphereDiscs = lastCall(function sphereDiscs(
    circles: Circles,
    o: { tolerance: number; divisor: number; facesMin: number; facesMax: number; radiusMin: number; radiusMax: number }
): Discs {
    const { points, valence } = cullDuplicatesAverage(circles.centers, o.tolerance);
    const vb = bounds(valence);
    const centers: number[] = [], normals: number[] = [], radii: number[] = [], sphere: number[] = [];
    for (let s = 0; s < valence.length; s++) {
        const faces = roundAway(remap(valence[s], vb, [o.facesMin, o.facesMax]));
        const mesh = catmullClark(meshSphere(points.subarray(s * 3, s * 3 + 3), valence[s] / o.divisor, faces, faces));
        const fc = faceCentersAndNormals(mesh);
        const tree = Octree.fromPoints(fc.centers);
        const radius = remap(valence[s], vb, [o.radiusMin, o.radiusMax]);
        for (const [a, b] of meshEdges(mesh).edges) {
            const m = [0, 1, 2].map(k => (mesh.vertices[a * 3 + k] + mesh.vertices[b * 3 + k]) / 2);
            const f = tree.nearest(m[0], m[1], m[2]);
            centers.push(...m);
            normals.push(fc.normals[f * 3], fc.normals[f * 3 + 1], fc.normals[f * 3 + 2]);
            radii.push(radius);
            sphere.push(s);
        }
    }
    return {
        centers: Float64Array.from(centers),
        normals: Float64Array.from(normals),
        radii: Float64Array.from(radii),
        sphere: Uint16Array.from(sphere),
        sphereCount: valence.length,
        spheres: { centers: points, valence },
    };
});

// ---------------------------------------------------------------- §3 animated geometry

export type RibbonSpine = {
    /** Per half, `pieces + 1` points and unit tangents at s = grow * k / pieces; flat xyz, half after half. */
    points: Float64Array;
    tangents: Float64Array;
    pieces: number;
};

/**
 * §3.1: the drawn part [0, grow] of each half, sampled at the ribbon piece ends. Sub Curve on a half
 * that is joined across the coil start re-stretches its two pieces by arc length (as Shatter did),
 * so once the drawn part contains the join, the piece ends are spaced by that rule, not evenly.
 */
export const ribbonSpine = lastCall(function ribbonSpine(coilList: BSpline[], halves: Half[], grow: number, pieces: number): RibbonSpine {
    const n = pieces + 1;
    const points = new Float64Array(halves.length * n * 3);
    const tangents = new Float64Array(halves.length * n * 3);
    const e = new Float64Array(9);
    halves.forEach((h, hi) => {
        const c = coilList[h.coil];
        // Half parameter of the join, and the share of the drawn part's length before it.
        const join = h.flipped ? 1 - h.seam : h.seam;
        let split = 1;
        if (h.seam < 1 && join < grow) {
            const before = h.flipped ? arcLength(c, h.b[0], h.b[1]) : arcLength(c, h.a[0], h.a[1]);
            const sigma = h.flipped ? 1 - grow : grow;
            const after = h.flipped
                ? arcLength(c, h.a[0] + ((h.a[1] - h.a[0]) * sigma) / h.seam, h.a[1])
                : arcLength(c, h.b[0], h.b[0] + ((h.b[1] - h.b[0]) * (sigma - h.seam)) / (1 - h.seam));
            split = before / (before + after);
        }
        for (let k = 0; k < n; k++) {
            const r = k / pieces;
            const s = split === 1 ? grow * r : r <= split ? (r / split) * join : join + ((r - split) / (1 - split)) * (grow - join);
            halfPoint(c, h, s, e);
            const o = (hi * n + k) * 3;
            points.set(e.subarray(0, 3), o);
            tangents.set(e.subarray(3, 6), o);
        }
    });
    return { points, tangents, pieces };
});

export type RibbonLight = {
    /** Lightness per station k = 0..pieces: the ramp plus the highlight bump (0..2). */
    lightness: Float64Array;
    /** sRGB bytes per station. */
    colors: Uint8Array;
    /** Width per station (width * lightness). */
    widths: Float64Array;
};

/** §3.2: colour and width at each station along a half, the same for every half. */
export const ribbonLight = lastCall(function ribbonLight(
    highlight: number,
    o: { pieces: number; width: number; hueStart: number; hueEnd: number; saturation: number }
): RibbonLight {
    const n = o.pieces + 1;
    const lightness = new Float64Array(n);
    const hue = new Float64Array(n);
    for (let k = 0; k < n; k++) {
        const r = k / o.pieces;
        lightness[k] = RAMP(r) + (1 - Math.min(HIGHLIGHT(Math.abs(highlight - r)), 1));
        hue[k] = remap(lightness[k], [0, 1], [o.hueStart, o.hueEnd]);
    }
    const hb = bounds(hue);
    const colors = new Uint8Array(n * 3);
    const rgb: Rgb = [0, 0, 0];
    for (let k = 0; k < n; k++) {
        hslToRgb(hue[k], o.saturation, lightness[k], rgb);
        const g = BLEND(remap(hue[k], hb, [0, 1]));
        for (let c = 0; c < 3; c++) colors[k * 3 + c] = roundEven(rgb[c] * (1 - g) + SWATCH[c] * g);
    }
    const widths = lightness.map(l => o.width * l);
    return { lightness, colors, widths };
});

/**
 * §3.3: a camera-facing strip per half, one vertex pair per station (so neighbouring pieces share
 * their edge exactly). At each station the unit tangent, scaled to the station's width times a
 * factor from widthNear (station nearest the eye) to widthFar (farthest), is turned by ±twist
 * about the direction to the eye. Layout: half after half, station after station, [+, −] corners,
 * flat xyz (6 floats per station). Halves are separate strips.
 */
export const ribbonStrip = lastCall(function ribbonStrip(
    spine: RibbonSpine,
    light: RibbonLight,
    eye: ArrayLike<number>,
    o: { twist: number; widthNear: number; widthFar: number }
): Float32Array {
    const P = spine.points, T = spine.tangents;
    const count = P.length / 3;
    const n = spine.pieces + 1;
    const view = new Float64Array(count * 3);
    const len = new Float64Array(count);
    for (let i = 0; i < count; i++) {
        for (let k = 0; k < 3; k++) view[i * 3 + k] = eye[k] - P[i * 3 + k];
        len[i] = Math.hypot(view[i * 3], view[i * 3 + 1], view[i * 3 + 2]);
    }
    const range = bounds(len);
    const cs = Math.cos(o.twist), sn = Math.sin(o.twist);
    const out = new Float32Array(count * 6);
    for (let i = 0; i < count; i++) {
        const w = remap(len[i], range, [o.widthNear, o.widthFar]) * light.widths[i % n];
        const vx = view[i * 3] / len[i], vy = view[i * 3 + 1] / len[i], vz = view[i * 3 + 2] / len[i];
        const tx = T[i * 3] * w, ty = T[i * 3 + 1] * w, tz = T[i * 3 + 2] * w;
        // Rodrigues rotation of t about v by ±twist: base ± (v × t) sin.
        const d = (vx * tx + vy * ty + vz * tz) * (1 - cs);
        const bx = P[i * 3] + tx * cs + vx * d, by = P[i * 3 + 1] + ty * cs + vy * d, bz = P[i * 3 + 2] + tz * cs + vz * d;
        const cx = (vy * tz - vz * ty) * sn, cy = (vz * tx - vx * tz) * sn, cz = (vx * ty - vy * tx) * sn;
        out.set([bx + cx, by + cy, bz + cz, bx - cx, by - cy, bz - cz], i * 6);
    }
    return out;
});

/** §3.4: the highlight point on every half (half parameter = highlight), flat xyz. */
export const highlightPoints = lastCall(function highlightPoints(coilList: BSpline[], halves: Half[], highlight: number): Float64Array {
    const out = new Float64Array(halves.length * 3);
    const e = new Float64Array(9);
    halves.forEach((h, i) => out.set(halfPoint(coilList[h.coil], h, highlight, e).subarray(0, 3), i * 3));
    return out;
});

export type DiscGlow = {
    /** Glow per disc: falloff of the distance to the nearest highlight point (per sphere 1 nearest .. 0 farthest), times grow. */
    glow: Float64Array;
    /** Indices of the discs shown (glow > threshold). */
    visible: Uint32Array;
    /** sRGB bytes per disc (hue from glow, full saturation, lightness = glow). */
    colors: Uint8Array;
};

/** §3.5: which discs light up, and their colours. */
export const discGlow = lastCall(function discGlow(discs: Discs, lights: Float64Array, grow: number, o: { threshold: number; hueStart: number; hueEnd: number }): DiscGlow {
    const n = discs.radii.length;
    const tree = Octree.fromPoints(lights);
    const dist = new Float64Array(n);
    const lo = new Float64Array(discs.sphereCount).fill(Infinity);
    const hi = new Float64Array(discs.sphereCount).fill(-Infinity);
    const C = discs.centers;
    for (let i = 0; i < n; i++) {
        const j = tree.nearest(C[i * 3], C[i * 3 + 1], C[i * 3 + 2]);
        dist[i] = Math.hypot(C[i * 3] - lights[j * 3], C[i * 3 + 1] - lights[j * 3 + 1], C[i * 3 + 2] - lights[j * 3 + 2]);
        const s = discs.sphere[i];
        lo[s] = Math.min(lo[s], dist[i]);
        hi[s] = Math.max(hi[s], dist[i]);
    }
    const glow = new Float64Array(n);
    const colors = new Uint8Array(n * 3);
    const visible: number[] = [];
    const rgb: Rgb = [0, 0, 0];
    for (let i = 0; i < n; i++) {
        const s = discs.sphere[i];
        glow[i] = FALLOFF(remap(dist[i], [lo[s], hi[s]], [1, 0])) * grow;
        colors.set(hslToRgb(remap(glow[i], [0, 1], [o.hueStart, o.hueEnd]), 1, glow[i], rgb), i * 3);
        if (glow[i] > o.threshold) visible.push(i);
    }
    return { glow, visible: Uint32Array.from(visible), colors };
});

// ---------------------------------------------------------------- whole definition

export type TangentialCurvatureGeometry = {
    timeline: Timeline;
    coils: BSpline[];
    halves: Half[];
    spine: RibbonSpine;
    light: RibbonLight;
    strip: Float32Array;
    highlights: Float64Array;
    discs: Discs;
    glow: DiscGlow;
};

/** The whole definition for one time value, with the ribbons facing `eye`. */
export function tangentialCurvature(params: Partial<TangentialCurvatureParams>, eye: ArrayLike<number>): TangentialCurvatureGeometry {
    const p = { ...TANGENTIAL_CURVATURE_DEFAULTS, ...params };
    const tl = timeline(p.time, p.orbitTurns);
    const circles = osculatingCircles(Math.round(p.curvatureSamples), p.maxCircleDiagonal);
    const coilList = coils(circles, { radius: p.coilRadius, turns: p.coilTurns, samples: Math.round(p.coilSamples) });
    const halves = splitHalves(coilList, Math.round(p.halfFrames));
    const spine = ribbonSpine(coilList, halves, tl.grow, Math.round(p.pieces));
    const light = ribbonLight(tl.highlight, { pieces: Math.round(p.pieces), width: p.ribbonWidth, hueStart: p.hueStart, hueEnd: p.hueEnd, saturation: p.saturation });
    const strip = ribbonStrip(spine, light, eye, { twist: p.ribbonTwist, widthNear: p.widthNear, widthFar: p.widthFar });
    const highlights = highlightPoints(coilList, halves, tl.highlight);
    const discs = sphereDiscs(circles, {
        tolerance: p.mergeTolerance,
        divisor: p.sphereDivisor,
        facesMin: p.sphereFacesMin,
        facesMax: p.sphereFacesMax,
        radiusMin: p.discRadiusMin,
        radiusMax: p.discRadiusMax,
    });
    const glow = discGlow(discs, highlights, tl.grow, { threshold: p.discThreshold, hueStart: p.discHueStart, hueEnd: p.discHueEnd });
    return { timeline: tl, coils: coilList, halves, spine, light, strip, highlights, discs, glow };
}

/** The camera orbit: `eye` turned about world Z by `angle`. */
export function orbitEye(eye: ArrayLike<number>, angle: number): [number, number, number] {
    const c = Math.cos(angle), s = Math.sin(angle);
    return [eye[0] * c - eye[1] * s, eye[0] * s + eye[1] * c, eye[2]];
}

/** Disc outlines as line segments (6 floats each, `segments` per disc, disc after disc), for drawing. */
export const discOutlines = lastCall(function discOutlines(discs: Discs, segments: number): Float32Array {
    const n = discs.radii.length;
    const out = new Float32Array(n * segments * 6);
    for (let i = 0; i < n; i++) {
        const N = vec3(discs.normals, i);
        // Any unit vector perpendicular to the normal, and the third axis.
        const u = Math.abs(N[2]) < 0.9 ? cross(N, [0, 0, 1]) : cross(N, [1, 0, 0]);
        const ul = Math.hypot(u[0], u[1], u[2]);
        const U = u.map(x => x / ul);
        const W = cross(N, U);
        const r = discs.radii[i];
        for (let s = 0; s < segments; s++) {
            for (let end = 0; end < 2; end++) {
                const a = (2 * Math.PI * (s + end)) / segments;
                for (let k = 0; k < 3; k++) out[((i * segments + s) * 2 + end) * 3 + k] = discs.centers[i * 3 + k] + r * (Math.cos(a) * U[k] + Math.sin(a) * W[k]);
            }
        }
    }
    return out;
});

const vec3 = (a: ArrayLike<number>, i: number) => [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]];
