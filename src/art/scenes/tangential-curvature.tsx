import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { BufferAttribute, BufferGeometry, DoubleSide, Vector3 } from 'three';
import {
    coils,
    discGlow,
    discOutlines,
    highlightPoints,
    TANGENTIAL_CURVATURE_DEFAULTS as D,
    osculatingCircles,
    ribbonLight,
    ribbonSpine,
    ribbonStrip,
    sphereDiscs,
    splitHalves,
    timeline as timelineAt,
} from '@lib/scenes/tangentialCurvature';
import { ArtScene } from '../ArtScene';
import type { ArtInfo } from '../meta';
import { defineParams, useParams, type ParamsState, type ParamValues } from '../params';
import { tick, useTimeline, type Timeline } from '../timeline';
import { toLinearRGB } from '../r3f';

// Tangential Curvature (April 2019). Defaults are the slider values saved in the file; time is the
// slider the original animation swept from 0.01 to 3.

const TIME_MIN = 0.01;
const TIME_MAX = 3;
const DISC_SEGMENTS = 24;
const SPEED = 0.15; // time units per second: one 3-unit loop in 20 s

const schema = defineParams([
    { key: 'coilRadius', label: 'Coil radius', kind: 'number', min: 0, max: 10, default: D.coilRadius, tooltip: 'How far each coil winds out from its osculating circle.' },
    { key: 'coilTurns', label: 'Coil turns', kind: 'int', min: 0, max: 10, default: D.coilTurns, tooltip: 'Coil winding angle in multiples of π (6 = three turns around each circle).' },
    { key: 'curvatureSamples', label: 'Circles sampled', kind: 'int', min: 2, max: 100, default: 80, tooltip: 'Osculating circles taken along the source curve (before very large ones are dropped).' },
    { key: 'maxCircleDiagonal', label: 'Largest circle', kind: 'number', min: 10, max: 200, default: D.maxCircleDiagonal, tooltip: 'Circles whose bounding-box diagonal exceeds this are dropped.' },
    { key: 'ribbonWidth', label: 'Ribbon width', kind: 'number', min: 0, max: 0.5, default: D.ribbonWidth, tooltip: 'Ribbon half-width scale; widths also swell with brightness and shrink with distance from the camera.' },
    { key: 'mergeTolerance', label: 'Sphere merge distance', kind: 'number', min: 1, max: 30, default: D.mergeTolerance, tooltip: 'Circle centres closer than this merge into one disc-covered sphere.' },
    { key: 'discThreshold', label: 'Disc threshold', kind: 'number', min: 0, max: 1, default: 0.15, tooltip: 'Discs show only where their glow (nearness to a highlight) exceeds this.' },
]);

type Values = ParamValues<typeof schema>;

const INFO: ArtInfo = [
    "Entirely based on a smooth, hand-drawn bezier spline in space. We then sample the osculating circles at many samples along the curve, with radius 1/curvature. The ones with reasonable radii tend to cluster around the curvature centers of the curve. Coils are then created as winding helices mapped around those circles, forming ribbons whose paths then animate.",
    "The curvature centers of the curve are then approximated by merging the centers of the osculating circles. Spheres are created here, nestling naturally into the overall curve. The spheres are sampled along their surface, and 'lit' by proximity to the nearest ribbon point.",
    "While you never see the curve itself, its tangency and curvature create structure around it."
];

// Rhino's default perspective camera direction (the eye in the captures), pulled back a little to
// frame the whole piece; the orbit turns it about the origin.
const CAMERA: [number, number, number] = [53.89, -93.34, 62.23];
const TARGET: [number, number, number] = [0, 0, 0];

export default function TangentialCurvature() {
    const params = useParams(schema);
    const timeline = useTimeline(TIME_MIN, TIME_MAX);
    return (
        <ArtScene params={params} timeline={timeline} info={INFO} cameraPosition={CAMERA} target={TARGET} fov={30}>
            <Animated params={params} timeline={timeline} />
        </ArtScene>
    );
}

function Animated({ params, timeline }: { params: ParamsState<typeof schema>; timeline: Timeline }) {
    const v = params.values;
    const camera = useThree(s => s.camera);
    const controls = useThree(s => s.controls) as { target: Vector3; update(): void } | null;

    // Static stages (recompute only when their sliders change).
    const circles = osculatingCircles(v.curvatureSamples, v.maxCircleDiagonal);
    const coilList = coils(circles, { radius: v.coilRadius, turns: v.coilTurns, samples: D.coilSamples });
    const halves = splitHalves(coilList, D.halfFrames);
    const discs = sphereDiscs(circles, {
        tolerance: v.mergeTolerance,
        divisor: D.sphereDivisor,
        facesMin: D.sphereFacesMin,
        facesMax: D.sphereFacesMax,
        radiusMin: D.discRadiusMin,
        radiusMax: D.discRadiusMax,
    });
    const outlines = discOutlines(discs, DISC_SEGMENTS);

    const ribbon = useMemo(() => ribbonGeometry(halves.length, D.pieces), [halves.length]);
    const discGeometry = useMemo(() => {
        const g = new BufferGeometry();
        g.setAttribute('position', new BufferAttribute(outlines, 3));
        g.setAttribute('color', new BufferAttribute(new Float32Array(outlines.length), 3));
        return g;
    }, [outlines]);
    useEffect(() => () => ribbon.dispose(), [ribbon]);
    useEffect(() => () => discGeometry.dispose(), [discGeometry]);

    const live = useRef<Values>(v);
    live.current = v;

    useFrame((_, dt) => {
        const p = live.current;
        const step = tick(timeline, dt, SPEED);
        if (step > 0) {
            // One turn of the camera per loop, about the vertical axis through the orbit target.
            const a = ((Math.PI * D.orbitTurns) / 3) * step;
            const c = controls?.target ?? new Vector3();
            const x = camera.position.x - c.x, y = camera.position.y - c.y;
            camera.position.set(c.x + x * Math.cos(a) - y * Math.sin(a), c.y + x * Math.sin(a) + y * Math.cos(a), camera.position.z);
            controls?.update();
        }
        const tl = timelineAt(timeline.live.current.time);
        const spine = ribbonSpine(coilList, halves, tl.grow, D.pieces);
        const light = ribbonLight(tl.highlight, { pieces: D.pieces, width: p.ribbonWidth, hueStart: D.hueStart, hueEnd: D.hueEnd, saturation: D.saturation });
        const eye = [camera.position.x, camera.position.y, camera.position.z];
        writeRibbonPositions(ribbon, ribbonStrip(spine, light, eye, { twist: D.ribbonTwist, widthNear: D.widthNear, widthFar: D.widthFar }));
        writeRibbonColours(ribbon, light.colors, halves.length, D.pieces);

        const glow = discGlow(discs, highlightPoints(coilList, halves, tl.highlight), tl.grow, {
            threshold: p.discThreshold,
            hueStart: D.discHueStart,
            hueEnd: D.discHueEnd,
        });
        writeDiscs(discGeometry, glow.visible, glow.colors);
    });

    return (
        <>
            <mesh geometry={ribbon} frustumCulled={false}>
                <meshBasicMaterial vertexColors side={DoubleSide} />
            </mesh>
            <lineSegments geometry={discGeometry} frustumCulled={false}>
                <lineBasicMaterial vertexColors />
            </lineSegments>
        </>
    );
}

// One strip per half: a [+, −] vertex pair per station (from ribbonStrip), two triangles per piece.
function ribbonGeometry(halves: number, pieces: number) {
    const n = pieces + 1;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(halves * n * 6), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(halves * n * 6), 3));
    const index = new Uint32Array(halves * pieces * 6);
    for (let h = 0; h < halves; h++)
        for (let k = 0; k < pieces; k++) {
            const a = (h * n + k) * 2;
            index.set([a, a + 1, a + 3, a, a + 3, a + 2], (h * pieces + k) * 6);
        }
    g.setIndex(new BufferAttribute(index, 1));
    return g;
}

const stripWritten = new WeakMap<BufferGeometry, Float32Array>();
function writeRibbonPositions(g: BufferGeometry, strip: Float32Array) {
    if (stripWritten.get(g) === strip) return; // ribbonStrip is cached: unchanged
    stripWritten.set(g, strip);
    const attr = g.getAttribute('position') as BufferAttribute;
    attr.copyArray(strip);
    attr.needsUpdate = true;
}

// Station colours (shared by every half) onto both vertices of each station.
const ribbonWritten = new WeakMap<BufferGeometry, Uint8Array>();
function writeRibbonColours(g: BufferGeometry, colors: Uint8Array, halves: number, pieces: number) {
    if (ribbonWritten.get(g) === colors) return; // ribbonLight is cached: unchanged
    ribbonWritten.set(g, colors);
    const attr = g.getAttribute('color') as BufferAttribute;
    const lin = toLinearRGB(colors);
    const out = attr.array as Float32Array;
    const n = pieces + 1;
    for (let h = 0; h < halves; h++)
        for (let k = 0; k < n; k++) for (let c = 0; c < 2; c++) out.set(lin.subarray(k * 3, k * 3 + 3), ((h * n + k) * 2 + c) * 3);
    attr.needsUpdate = true;
}

const discWritten = new WeakMap<BufferGeometry, Uint32Array>();
function writeDiscs(g: BufferGeometry, visible: Uint32Array, colors: Uint8Array) {
    if (discWritten.get(g) === visible) return; // discGlow is cached: unchanged
    discWritten.set(g, visible);
    const lin = toLinearRGB(colors);
    const col = g.getAttribute('color') as BufferAttribute;
    const out = col.array as Float32Array;
    const verts = DISC_SEGMENTS * 2;
    const index = new Uint32Array(visible.length * verts);
    visible.forEach((d, k) => {
        for (let i = 0; i < verts; i++) {
            index[k * verts + i] = d * verts + i;
            out.set(lin.subarray(d * 3, d * 3 + 3), (d * verts + i) * 3);
        }
    });
    col.needsUpdate = true;
    g.setIndex(new BufferAttribute(index, 1));
}
