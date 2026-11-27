import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { BufferAttribute, BufferGeometry } from 'three';
import {
    latticePoints,
    linkPieceColors,
    linkPieces,
    normalizedField,
    pointColors,
    slab,
    slabLinks,
    sweepLevel,
    MARCHING_PATTERNS_DEFAULTS as D,
    volumeField,
} from '@lib/scenes/marchingPatterns';
import { lastCall } from '@lib/memo';
import { ArtScene } from '../ArtScene';
import type { ArtInfo } from '../meta';
import { defineParams, useParams, type ParamsState, type ParamValues } from '../params';
import { tick, useTimeline, type Timeline } from '../timeline';
import { toLinearRGB } from '../r3f';

// Marching Patterns (May 2018). Defaults are the slider values saved in tform.gh, except the sweep,
// which the bsolver recordings animate from 0 to 1 (the saved value 1 leaves the band empty), and the
// colour: the original is red (hue 0, saturation 0.4); here the hue runs from turquoise at the cube's
// bottom-left to indigo at its top-right, as seen from the opening camera.

const SPEED = 0.05; // sweep per second: one pass in 20 s, as in the recording
const POINT_SIZE = 3; // px
const HUE_FROM = 174 / 360; // turquoise
const HUE_TO = 248 / 360; // royal blue / indigo
const SATURATION = 0.8;
const LIGHTNESS: [number, number] = [0.1, 0.72]; // band lum 0..1 → this lightness range, so the top stays blue rather than white

const schema = defineParams([
    {
        key: 'shape',
        label: 'Shape',
        kind: 'select',
        segmented: true,
        options: [
            { value: 'conoid', label: 'Conoid' },
            { value: 'box', label: 'Box' },
            { value: 'sweep', label: 'Sweep' },
            { value: 'pipe', label: 'Pipe' },
        ],
        default: 'conoid',
        tooltip: 'The object that is rotated. Conoid is the one the definition used; Box is the Boxee solid (boxes and a sphere) left unconnected in it; Sweep is a surface drawn for this port; Pipe stands in for its lost pipe (a capped tube, 40 long and 12 across).',
    },
    { key: 'steps', label: 'Angle steps', kind: 'int', min: 2, max: 20, default: D.steps, tooltip: 'Rotation steps per axis. The lattice has (steps + 1)³ points, one per rotation triple.' },
    { key: 'angleRange', label: 'Angle range', kind: 'number', min: 0, max: 360, default: D.angleRange, tooltip: 'Each of the three rotations sweeps from 0 to this many degrees across its lattice axis.' },
    { key: 'bandWidth', label: 'Band width', kind: 'number', min: 0.005, max: 0.1, default: D.bandWidth, tooltip: 'Half-width of the slice: points whose normalized box volume is this close to the sweep level are shown.' },
    { key: 'links', label: 'Links per point', kind: 'int', min: 1, max: 40, default: D.links, tooltip: 'Each shown point links to up to this many nearest shown points, within one lattice cell diagonal.' },
    { key: 'saturation', label: 'Saturation', kind: 'number', min: 0, max: 1, default: SATURATION, tooltip: 'Colour saturation. Hue runs turquoise to indigo across the cube; lightness says where a point sits inside the band (dark below the level, light above).' },
]);

type Values = ParamValues<typeof schema>;

const INFO: ArtInfo = [
    "This piece visualizes the a level set in the search space for an algorithm for fitting minimal oriented bounding boxes to an underlying shape. The cube of sample points represents rotating around each X,Y,Z rotation axis respectively, and each is given a value based on the box's volume.",
    "What we then visualize is a level set animating through this lattice -- a slice moving through the search landscape, starting from the tighest fitting orientations and ending at the loosest. At any given point, what we're seeing is the set of orientations that result in boxes that fit the shape with the same resulting volume.",
    {
        code: `for a, b, c in angles³:
  T = rotYZ(c) · rotXZ(b) · rotZ(a)
  v[a,b,c] = volume(bbox(T · mesh))

v = remap(v, [min, max], [0, 1])
level = -w + sweep * (1 + 2w)
points = (a,b,c) where |v - level| < w`,
    },
    "Lightness is at its highest when the point is over the level, and fades as the point drops underneath it. Nearby points (in world space) are then connected in order to more clearly define the resulting structures within the lattice.",
];

const CAMERA: [number, number, number] = [5.3, -3.1, 4.4];
const TARGET: [number, number, number] = [1, 1, 1];

// Unit vector toward the top-right of the opening view (screen right + screen up, Z up), and the
// half-extent of the lattice cube along it.
const DIAGONAL = (() => {
    const f = TARGET.map((t, i) => t - CAMERA[i]);
    const right = [f[1], -f[0], 0]; // f × Z
    const up = [right[1] * f[2] - right[2] * f[1], right[2] * f[0] - right[0] * f[2], right[0] * f[1] - right[1] * f[0]];
    const norm = (v: number[]) => v.map(x => x / Math.hypot(...v));
    const r = norm(right), u = norm(up);
    return norm(r.map((x, i) => x + u[i]));
})();
const HALF_EXTENT = (D.size / 2) * DIAGONAL.reduce((a, x) => a + Math.abs(x), 0);

const diagonalHues = lastCall((points: Float64Array) => {
    const hues = new Float64Array(points.length / 3);
    for (let i = 0; i < hues.length; i++) {
        let d = 0;
        for (let k = 0; k < 3; k++) d += (points[i * 3 + k] - D.size / 2) * DIAGONAL[k];
        hues[i] = HUE_FROM + (HUE_TO - HUE_FROM) * (0.5 + d / (2 * HALF_EXTENT));
    }
    return hues;
});
const shade = lastCall((lum: Float64Array) => lum.map(l => LIGHTNESS[0] + (LIGHTNESS[1] - LIGHTNESS[0]) * l));

export default function MarchingPatterns() {
    const params = useParams(schema);
    const timeline = useTimeline(0, 1, 0.45);
    return (
        <ArtScene params={params} timeline={timeline} info={INFO} cameraPosition={CAMERA} target={TARGET} fov={30}>
            <Slice params={params} timeline={timeline} />
        </ArtScene>
    );
}

// Growable vertex buffers: positions and colours, drawn up to `count` vertices.
function growableGeometry() {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(3), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(3), 3));
    g.setDrawRange(0, 0);
    return g;
}

function write(g: BufferGeometry, name: 'position' | 'color', data: Float32Array) {
    let attr = g.getAttribute(name) as BufferAttribute;
    if (attr.array.length < data.length) {
        attr = new BufferAttribute(new Float32Array(Math.max(data.length, attr.array.length * 2)), 3);
        g.setAttribute(name, attr);
    }
    (attr.array as Float32Array).set(data);
    attr.addUpdateRange(0, data.length);
    attr.needsUpdate = true;
}

// Piece colours (3 bytes per piece) onto both ends of each piece, linear.
function pieceVertexColors(colors: Uint8Array): Float32Array {
    const lin = toLinearRGB(colors);
    const out = new Float32Array(lin.length * 2);
    for (let i = 0; i < lin.length / 3; i++) {
        out.set(lin.subarray(i * 3, i * 3 + 3), i * 6);
        out.set(lin.subarray(i * 3, i * 3 + 3), i * 6 + 3);
    }
    return out;
}

function Slice({ params, timeline }: { params: ParamsState<typeof schema>; timeline: Timeline }) {
    const v = params.values;
    const field = normalizedField(volumeField(v.steps, v.angleRange, v.shape));
    const lattice = latticePoints(v.steps, D.size);

    const lines = useMemo(growableGeometry, []);
    const dots = useMemo(growableGeometry, []);
    useEffect(() => () => (lines.dispose(), dots.dispose()), [lines, dots]);

    const live = useRef<Values>(v);
    live.current = v;
    const drawn = useRef<{ pieces?: Float32Array; pieceColors?: Uint8Array; points?: Float64Array; pointColors?: Uint8Array }>({});

    useFrame((_, dt) => {
        tick(timeline, dt, SPEED);
        const p = live.current;
        const s = slab(field, sweepLevel(timeline.live.current.time, p.bandWidth, D.sweepOffset), p.bandWidth);
        const links = slabLinks(lattice, s.indices, { steps: p.steps, size: D.size, links: p.links });
        const pieces = linkPieces(links, D.gradientSteps);
        const hues = diagonalHues(links.points);
        const lum = shade(s.lum);
        const pieceColors = linkPieceColors(links.neighbours, lum, D.gradientSteps, p.saturation, hues);
        const colors = pointColors(lum, p.saturation, hues);
        const d = drawn.current;
        if (pieces !== d.pieces) {
            write(lines, 'position', pieces);
            lines.setDrawRange(0, pieces.length / 3);
        }
        if (pieceColors !== d.pieceColors) write(lines, 'color', pieceVertexColors(pieceColors));
        if (links.points !== d.points) {
            write(dots, 'position', Float32Array.from(links.points));
            dots.setDrawRange(0, links.points.length / 3);
        }
        if (colors !== d.pointColors) write(dots, 'color', toLinearRGB(colors));
        drawn.current = { pieces, pieceColors, points: links.points, pointColors: colors };
    });

    return (
        <>
            <lineSegments geometry={lines} frustumCulled={false}>
                <lineBasicMaterial vertexColors />
            </lineSegments>
            <points geometry={dots} frustumCulled={false}>
                <pointsMaterial vertexColors size={POINT_SIZE} sizeAttenuation={false} />
            </points>
        </>
    );
}
