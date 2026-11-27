// Flow Bloom. Source: bskeltest.gh (2018-02, the test and render rig for a parallel beta-skeleton
// component in a dev build of Impala). Spec: ghx/scripts/2018-02_bskel/SPEC.md (section numbers
// below refer to it).
//
// Points on a sphere are linked into a beta skeleton (the dev component is the relative neighbourhood
// graph, beta = 2; other betas are a port extra),
// every edge is weighted by its length plus the cube of its distance to an attractor point, and a
// second scatter of points picks a root and a set of targets. The shortest walks from the root to
// every target become smooth control-point curves, piped with a radius that tapers from the root
// and is coloured by a sunset gradient sampled in world x + y and z. A Growth value trims every
// curve to its first part (by parameter) and swells the pipes; animating it grows the veins out of
// the root.
//
// Stages are wrapped in `lastCall` (../memo): equal arguments return the previous output object.
// The per-frame growth step writes positions into a caller-owned buffer instead (see
// `fillVeinPositions`), so animation allocates nothing.

import { betaSkeleton } from '../betaSkeleton';
import { arcLength, evaluate, type BSpline } from '../bspline';
import { colorGridFromHex, sampleColorGrid } from '../colorGrid';
import type { Vec3 } from '../curve';
import { edgeLengths, pathTo, shortestPathTree, type EdgeList } from '../graph';
import { bezierGraph } from '../graphMapper';
import { lastCall } from '../memo';
import { Octree } from '../octree';
import { populateSphere } from '../populate';
import { tubeSkeleton, type TubeSkeleton } from '../tubes';
import type { Rgb } from '../color';

export type FlowBloomParams = {
    radius: number; // sphere radius; the centre is (radius, radius, radius)
    count: number; // points in each population
    targetSeed: number; // seed of the population that picks the root and targets
    rootIndex: number; // which target-population point becomes the root (wraps)
    beta: number; // skeleton parameter: 1 Gabriel, 2 relative neighbourhood graph
    attractorElevation: number; // degrees above the sphere's equator
    attractorAzimuth: number; // degrees from +X around the sphere's centre
    attractorDistance: number; // distance from the centre, in sphere radii
    growth: number; // 0.001..1, eased by the Graph Mapper
    radiusGrowth: number; // extra root radius at full growth
    tipRadius: number; // radius at every tip, also the root radius at zero growth
    samplesPerSpan: number; // centreline samples per knot span of each vein curve
    sides: number; // vertices around each tube ring
};

/** Slider values saved in bskeltest.gh. beta = 2 is the dev Impala component's fixed rule; the attractor
 * position is inferred from the recording (SPEC §5.3). */
export const FLOW_BLOOM_DEFAULTS: FlowBloomParams = {
    radius: 15,
    count: 400,
    targetSeed: 5645,
    rootIndex: 1,
    beta: 2,
    attractorElevation: 70,
    attractorAzimuth: -90,
    attractorDistance: 1,
    growth: 1,
    radiusGrowth: 0.4,
    tipRadius: 0.03,
    samplesPerSpan: 8,
    sides: 8,
};

// Hard-coded in the definition.
const CLOUD_SEED = 1; // Populate Geometry#7e7b50
const ATTRACTOR_POWER = 3; // Cube
const ANGLE_TOLERANCE = Math.PI / 180; // Discontinuity: Rhino's default model angle tolerance
const COLOUR_U_RANGE = 60; // Remap of x + y into [0, 1]
const COLOUR_V_RANGE = 30; // Remap of z into [0, 1]
export const GROWTH_GRAPH = bezierGraph([
    [0, 0],
    [0.2625698447227478, 0.715133547782898],
    [0.4357541799545288, 1],
    [1, 1],
]);

// The Image Sampler's embedded picture (a blurred dusk skyline, 1920×1080) sampled at 25 × 13
// nodes exactly as GH samples it, bottom row first; looked up bilinearly (SPEC §4.3).
const SUNSET = colorGridFromHex(
    25,
    13,
    '1b1a3f2c2048612f636d336a4c285837244e2e224c27234d1d24501f204c46306b4e38784333702f295d2020491520490e1f470f1a400b173908193c071f4609224c0818390a1023070b1346285b3924563924573c265a3222513525534c29585533645531695b35715f3775492e623e295c3f2c63402e68402f6a392b6335285c2e2556202051121b460817370a173a0e1432090d1a3220432e1f432f1f4633224b2f1f4535254a4d2853582d5c6a3469502b5d482956593161673566783c6f74396c6c396e5d3468523063502f644e2d683f265e1718381f21501d1f4b0d0d1d2422482422492a22493b2d5431244a3b254c4829544e2c59522c5a5d305f7d3f6e894777823e728f487b9345799c4e81a04f859f4d83994b8093477f793c723a254b61366e6b37742b1a38111a371b1f3a211e392e2945221e3f37264d432c583a2852322144312145422d50402f522c1f4236274835264a453a603d315b3d2f5b3f3560443667442e5d2a1f43492d5f553168291c3e271f3d3d264836234462375f773f6c8b4674b15588b658909a4c7ea9558aba5c94bb5d949a4f81834873894977854975914a7a86427164355e673762512d5632214538254d1c1a3c171837995197a2549a924c88c563a4b85d9aa5548cc6649fcf6caad16dace374b2e776b4e977b8e073b3d971b0e676b4ec77b5ee78b4ed75b0e771aae870a9d366a08b497aa2528b783f718443799258b89056b2804a95a55fba9e5bb19454a3b062b8c16ac1c46cc3c66dc5ca6ec6ca6fc9ca6fcacc70cbce70cad071cbd271cbd471cad471c7d26fc5cb6bc095529ab15fb0b361b6aa5cb27e52be8356c68356c38758c68354bc7c4ead935ac1a261cba462cca261caa562cba662cba662cba662caa461c9a361c9a160c89f60c89e5fc69c5ec49a5cc370489e8b55ba955bc68b57be7051c47656cf7757d17857d27453c76c4bb5704aad885bc98d5dce8e5ccf925dd1945ed2935ed1915dd08f5ccf8c5bce8859cc8358cb7f56c97b55c77653c554419c6e4fb97c56c87652c16450ca6a55d36854d16852cf634dc25441a5523c976d51c77255d07154ce7154cd7154cd7355ce7456d07658d3785ad5785ad67759d77659d77759d77257d45042a76550c66f56d16a51c76351cc6956d66755d46553d15d4cc35546b3604dc56752cf6a53d26b54d46b55d56b55d56b55d46b54d46b55d36c55d46b55d36a54d26853d16854d16854d04d42aa5f4ec66855d36351ca5e4dc25e4ec55b4cc1604fc8614fc9624fcb624fcc624fcd624ecd624fcd624fcd5b4bc45d4cc75c4bc45948bd5d4bc45f4cc7604dc9604dca614ecb5f4ec9493fa5594ac06250cc5f4ec4'
);

/** §2.1: the skeleton's points (Populate Geometry, seed 1) on the sphere centred at (r, r, r). */
export const cloudPoints = lastCall((radius: number, count: number) => populateSphere([radius, radius, radius], radius, count, CLOUD_SEED));

/** §2.1: the second population, which only chooses the root and the targets. */
export const targetPoints = lastCall((radius: number, count: number, seed: number) => populateSphere([radius, radius, radius], radius, count, seed));

/** §2.2: beta skeleton of the cloud (Impala dev build `parBetaSkelton` = beta 2, the RNG). */
export const skeletonEdges = lastCall((cloud: Float64Array, beta: number) => betaSkeleton(cloud, beta));

/** §2.3: the attractor point (a referenced Rhino point in the file; position inferred). */
export function attractorPoint(radius: number, elevationDeg: number, azimuthDeg: number, distance: number): Vec3 {
    const e = (elevationDeg * Math.PI) / 180, a = (azimuthDeg * Math.PI) / 180, d = distance * radius;
    return [radius + d * Math.cos(e) * Math.cos(a), radius + d * Math.cos(e) * Math.sin(a), radius + d * Math.sin(e)];
}

/** §2.3: edge weight = length + (distance from the attractor to the edge)^3. */
export const edgeWeights = lastCall((cloud: Float64Array, edges: EdgeList, attractor: Vec3): Float64Array => {
    const w = edgeLengths(cloud, edges);
    for (let e = 0; e < w.length; e++) w[e] += segmentDistance(cloud, edges[2 * e], edges[2 * e + 1], attractor) ** ATTRACTOR_POWER;
    return w;
});

function segmentDistance(p: ArrayLike<number>, a: number, b: number, x: Vec3): number {
    const ab = [0, 1, 2].map(k => p[b * 3 + k] - p[a * 3 + k]);
    const ax = [0, 1, 2].map(k => x[k] - p[a * 3 + k]);
    const t = Math.min(Math.max((ab[0] * ax[0] + ab[1] * ax[1] + ab[2] * ax[2]) / (ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2), 0), 1);
    return Math.hypot(ax[0] - t * ab[0], ax[1] - t * ab[1], ax[2] - t * ab[2]);
}

export type Walks = {
    root: number;
    /** Distinct target vertices (cloud indices), first occurrence order, root excluded. */
    targets: Int32Array;
    /** Cloud vertex indices of each walk, root first. */
    paths: Int32Array[];
};

/**
 * §2.4: snap the target population onto the cloud (Impala `parPointCP`), take point `rootIndex`
 * as the root and the rest as targets (List Item / Cull Index, both wrapping), and walk from the
 * root to each target along the shortest path (Shortest Walk). Duplicate targets draw identical
 * pipes in GH and are dropped here; a target equal to the root makes no walk, as in GH.
 */
export const shortestWalks = lastCall((cloud: Float64Array, targets: Float64Array, edges: EdgeList, weights: Float64Array, rootIndex: number): Walks => {
    const tree = Octree.fromPoints(cloud);
    const n = targets.length / 3;
    const pick = ((rootIndex % n) + n) % n;
    const snap = (i: number) => tree.nearest(targets[i * 3], targets[i * 3 + 1], targets[i * 3 + 2]);
    const root = snap(pick);
    const seen = new Set<number>([root]);
    const ends: number[] = [];
    for (let i = 0; i < n; i++) {
        if (i === pick) continue;
        const t = snap(i);
        if (!seen.has(t)) {
            seen.add(t);
            ends.push(t);
        }
    }
    const spt = shortestPathTree(cloud.length / 3, edges, weights, root);
    const paths = ends.map(t => Int32Array.from(pathTo(spt, t))).filter(p => p.length > 1);
    return { root, targets: Int32Array.from(ends), paths };
});

export type VeinCurves = {
    curves: BSpline[];
    /** Full arc length of each curve, and the longest. */
    lengths: Float64Array;
    maxLength: number;
    /** Centreline samples of all curves back to back (flat xyz); curve c owns `starts[c] .. starts[c+1]`. */
    samples: Float64Array;
    starts: Int32Array;
    /** Per sample: normalized curve parameter and arc length from the curve start. */
    params: Float64Array;
    arc: Float64Array;
};

/**
 * §2.5: each walk's polyline corners (Discontinuity: start, kinks over the angle tolerance, end)
 * become the control points of a clamped cubic (Nurbs Curve, reparameterized to [0, 1]).
 */
export const veinCurves = lastCall((cloud: Float64Array, walks: Walks, samplesPerSpan: number): VeinCurves => {
    const curves = walks.paths.map(path => clampedCurve(corners(cloud, path), 3));
    const starts = new Int32Array(curves.length + 1);
    curves.forEach((c, i) => (starts[i + 1] = starts[i] + spanCount(c) * samplesPerSpan + 1));
    const total = starts[curves.length];
    const samples = new Float64Array(total * 3);
    const params = new Float64Array(total);
    const arc = new Float64Array(total);
    const lengths = new Float64Array(curves.length);
    const e = new Float64Array(9);
    curves.forEach((c, i) => {
        const end = domainEnd(c);
        const m = starts[i + 1] - starts[i];
        for (let j = 0; j < m; j++) {
            const s = starts[i] + j;
            params[s] = j / (m - 1);
            evaluate(c, params[s] * end, 0, e);
            samples.set(e.subarray(0, 3), s * 3);
            if (j > 0) arc[s] = arc[s - 1] + arcLength(c, params[s - 1] * end, params[s] * end);
        }
        lengths[i] = arc[starts[i + 1] - 1];
    });
    return { curves, lengths, maxLength: Math.max(...lengths), samples, starts, params, arc };
});

/** Discontinuity on a polyline walk: drop interior corners that turn by less than the tolerance. */
function corners(cloud: Float64Array, path: Int32Array): Float64Array {
    const out: number[] = [];
    const P = (i: number, k: number) => cloud[path[i] * 3 + k];
    for (let i = 0; i < path.length; i++) {
        if (i > 0 && i < path.length - 1) {
            const a = [0, 1, 2].map(k => P(i, k) - P(i - 1, k));
            const b = [0, 1, 2].map(k => P(i + 1, k) - P(i, k));
            const cos = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (Math.hypot(a[0], a[1], a[2]) * Math.hypot(b[0], b[1], b[2]));
            if (Math.acos(Math.min(1, cos)) <= ANGLE_TOLERANCE) continue;
        }
        out.push(P(i, 0), P(i, 1), P(i, 2));
    }
    return Float64Array.from(out);
}

/** NurbsCurve.Create(false, degree, points): clamped, uniform knots 0..spans (Rhino knot layout). */
function clampedCurve(points: Float64Array, degree: number): BSpline {
    const n = points.length / 3;
    const p = Math.min(degree, n - 1);
    const spans = n - p;
    const knots = new Float64Array(n + p - 1);
    for (let i = 0; i < knots.length; i++) knots[i] = Math.min(Math.max(i - p + 1, 0), spans);
    return { degree: p, knots, points };
}

const spanCount = (c: BSpline) => c.points.length / 3 - c.degree;
const domainEnd = (c: BSpline) => spanCount(c);

export type VeinMesh = TubeSkeleton & {
    /** Sample index -> welded station (the tube points; `point` indexes these). */
    stationOf: Int32Array;
    /** Station -> the sample that owns it, on the walk with the most spans through it. */
    owner: Int32Array;
    /** Station -> the tube whose rings it belongs to (the owner walk's tube). */
    tubeOf: Int32Array;
    /** Per tube: its walk, and that walk's sample at the tube's first station (where it branches off). */
    tubeCurve: Int32Array;
    tubeStart: Int32Array;
    /** sRGB per vertex, 3 bytes each, from the vertex position at full growth. */
    colors: Uint8Array;
};

const WELD = 1e5; // samples equal after rounding to 1e-5 are one station
const BRANCH_COS = Math.cos((10 * Math.PI) / 180); // a branch leaving the root this close to a tube shares its root ring

/**
 * Pipe topology plus the gradient colour of every vertex (Image Sampler at u = (x+y)/60, v = z/30).
 *
 * Walks share their trunks, and so do their curves: a span whose control points are all shared is
 * the same polynomial. Rather than one tube per walk (stacked tubes along every trunk, disagreeing in
 * radius), samples are welded into stations. Walks are taken longest first (by spans, so a station's
 * owner is always the walk trimmed furthest along it); each one reuses the stations of the prefix it
 * shares and grows a branch tube off the last shared ring.
 */
export const veinMesh = lastCall((v: VeinCurves, sides: number, radii: { radiusGrowth: number; tipRadius: number }): VeinMesh => {
    const curves = v.starts.length - 1;
    const S = v.samples;
    const key = (s: number) => `${Math.round(S[s * 3] * WELD)},${Math.round(S[s * 3 + 1] * WELD)},${Math.round(S[s * 3 + 2] * WELD)}`;
    const dir = (s: number) => {
        const d = [0, 1, 2].map(k => S[(s + 1) * 3 + k] - S[s * 3 + k]);
        const l = Math.hypot(d[0], d[1], d[2]);
        return d.map(x => x / l);
    };
    const stationAt = new Map<string, number>();
    const stationOf = new Int32Array(v.params.length);
    const points: number[] = [], owner: number[] = [], tubeOf: number[] = [], tubes: number[][] = [], tubeCurve: number[] = [], tubeStart: number[] = [];
    const station = (s: number) => {
        points.push(S[s * 3], S[s * 3 + 1], S[s * 3 + 2]);
        owner.push(s);
        tubeOf.push(tubes.length);
        return (stationOf[s] = owner.length - 1);
    };
    const order = Array.from({ length: curves }, (_, c) => c).sort((a, b) => v.starts[b + 1] - v.starts[b] - (v.starts[a + 1] - v.starts[a]));
    for (const c of order) {
        const s0 = v.starts[c], s1 = v.starts[c + 1];
        let s = s0;
        for (let st; s < s1 && (st = stationAt.get(key(s))) !== undefined; s++) stationOf[s] = st;
        const tube: number[] = [], first = Math.max(s - 1, s0);
        if (s - s0 >= 2) tube.push(stationOf[s - 1]);
        else if (s - s0 === 1) {
            // Only the root is shared: weld to that ring if this walk leaves in (nearly) the same direction.
            const a = dir(owner[stationOf[s0]]), b = dir(s0);
            tube.push(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] > BRANCH_COS ? stationOf[s0] : station(s0));
        }
        for (; s < s1; s++) {
            stationAt.set(key(s), station(s));
            tube.push(stationOf[s]);
        }
        if (tube.length > 1) {
            tubes.push(tube);
            tubeCurve.push(c);
            tubeStart.push(first);
        }
    }
    const mesh = {
        ...tubeSkeleton(points, tubes, sides),
        stationOf,
        owner: Int32Array.from(owner),
        tubeOf: Int32Array.from(tubeOf),
        tubeCurve: Int32Array.from(tubeCurve),
        tubeStart: Int32Array.from(tubeStart),
        colors: new Uint8Array(0),
    };
    const full = fillVeinPositions(mesh, v, 1, radii, new Float32Array(mesh.centres.length));
    const colors = new Uint8Array(full.length);
    const rgb: Rgb = [0, 0, 0];
    for (let i = 0; i < full.length; i += 3) {
        sampleColorGrid(SUNSET, (full[i] + full[i + 1]) / COLOUR_U_RANGE, full[i + 2] / COLOUR_V_RANGE, rgb);
        colors[i] = Math.round(rgb[0]);
        colors[i + 1] = Math.round(rgb[1]);
        colors[i + 2] = Math.round(rgb[2]);
    }
    return { ...mesh, colors };
});

const TIP_TAPER = 1; // world units over which every trimmed end narrows to a point

/** Radius at arc length a along a vein trimmed to length L: smoothstep from the root radius down to
 * the tip radius, times a linear taper to zero over the last TIP_TAPER. Zero at the trimmed end, so a
 * station joining the pipe as growth passes it starts from nothing. */
export function veinRadius(rootRadius: number, tipRadius: number, a: number, L: number): number {
    const s = a / L, k = s * s * (3 - 2 * s);
    return (rootRadius + (tipRadius - rootRadius) * k) * Math.min(1, (L - a) / TIP_TAPER);
}

let stationRadius = new Float32Array(0);
let trimmedEnd = new Float64Array(0);
let tubeTip = new Float64Array(0);

/**
 * §2.6: vertex positions at `growth` (the eased Graph Mapper value g). Every curve is trimmed to
 * parameters [0, g]; its root radius is (tip + radiusGrowth * g) * trimmedLength / longestCurve, with
 * `veinRadius` along it. A station's radius is the largest any walk through it asks for. Stations
 * not yet grown collapse onto their tube's tip: the walk's trimmed end, or, while that end is still
 * back on the shared trunk, wherever the ring the tube branches off currently sits. Everything is
 * continuous in g. Writes into `out` (3 floats per mesh vertex) and returns it.
 */
export function fillVeinPositions(mesh: VeinMesh, v: VeinCurves, g: number, radii: { radiusGrowth: number; tipRadius: number }, out: Float32Array): Float32Array {
    const { centres, offsets, point, owner, stationOf, tubeOf, tubeCurve, tubeStart } = mesh;
    const curves = v.starts.length - 1, tubes = tubeCurve.length;
    if (stationRadius.length < owner.length) stationRadius = new Float32Array(owner.length);
    if (trimmedEnd.length < curves * 3) trimmedEnd = new Float64Array(curves * 3);
    if (tubeTip.length < tubes * 3) tubeTip = new Float64Array(tubes * 3);
    stationRadius.fill(0);
    const tip = radii.tipRadius;
    const scale = (tip + radii.radiusGrowth * g) / v.maxLength;
    for (let c = 0; c < curves; c++) {
        // Trimmed end point and length: interpolate between the samples around g.
        const s0 = v.starts[c], m = v.starts[c + 1] - s0;
        const x = g * (m - 1);
        const j = Math.min(Math.floor(x), m - 2), f = x - j;
        const a = s0 + j, b = a + 1;
        for (let k = 0; k < 3; k++) trimmedEnd[c * 3 + k] = v.samples[a * 3 + k] * (1 - f) + v.samples[b * 3 + k] * f;
        const length = v.arc[a] * (1 - f) + v.arc[b] * f;
        const rootRadius = scale * length;
        for (let s = s0; s < s0 + m && v.params[s] <= g; s++) {
            const r = veinRadius(rootRadius, tip, v.arc[s], length);
            if (r > stationRadius[stationOf[s]]) stationRadius[stationOf[s]] = r;
        }
    }
    // Tube tips, parents first (a branch's tube comes after the tube owning its first station).
    for (let t = 0; t < tubes; t++) {
        const s = tubeStart[t], st = stationOf[s];
        if (v.params[s] < g) tubeTip.set(trimmedEnd.subarray(tubeCurve[t] * 3, tubeCurve[t] * 3 + 3), t * 3);
        else if (v.params[owner[st]] <= g) tubeTip.set(v.samples.subarray(owner[st] * 3, owner[st] * 3 + 3), t * 3);
        else tubeTip.copyWithin(t * 3, tubeOf[st] * 3, tubeOf[st] * 3 + 3);
    }
    for (let i = 0; i < point.length; i++) {
        const st = point[i];
        if (v.params[owner[st]] <= g) {
            const r = stationRadius[st];
            for (let k = 0; k < 3; k++) out[i * 3 + k] = centres[i * 3 + k] + offsets[i * 3 + k] * r;
        } else {
            const t = tubeOf[st];
            for (let k = 0; k < 3; k++) out[i * 3 + k] = tubeTip[t * 3 + k];
        }
    }
    return out;
}

export type FlowBloom = {
    cloud: Float64Array;
    edges: EdgeList;
    attractor: Vec3;
    walks: Walks;
    veins: VeinCurves;
    mesh: VeinMesh;
    /** Vertex positions at the requested growth (a fresh buffer). */
    positions: Float32Array;
};

/** The whole definition in one call (tests and one-off use; scenes call the stages). */
export function flowBloom(params: Partial<FlowBloomParams> = {}): FlowBloom {
    const p = { ...FLOW_BLOOM_DEFAULTS, ...params };
    const count = Math.round(p.count);
    const cloud = cloudPoints(p.radius, count);
    const targets = targetPoints(p.radius, count, Math.round(p.targetSeed));
    const edges = skeletonEdges(cloud, p.beta);
    const attractor = attractorPoint(p.radius, p.attractorElevation, p.attractorAzimuth, p.attractorDistance);
    const weights = edgeWeights(cloud, edges, attractor);
    const walks = shortestWalks(cloud, targets, edges, weights, Math.round(p.rootIndex));
    const veins = veinCurves(cloud, walks, Math.round(p.samplesPerSpan));
    const radii = { radiusGrowth: p.radiusGrowth, tipRadius: p.tipRadius };
    const mesh = veinMesh(veins, Math.round(p.sides), radii);
    const positions = fillVeinPositions(mesh, veins, GROWTH_GRAPH(p.growth), radii, new Float32Array(mesh.centres.length));
    return { cloud, edges, attractor, walks, veins, mesh, positions };
}
