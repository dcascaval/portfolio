import { useEffect, useMemo, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Color, SRGBColorSpace } from 'three';
import {
    averageColor,
    DECOHERENCE_DEFAULTS as D,
    featurePoints,
    fieldElements,
    heightField,
    leafBoxes,
    lineCloud,
    type Pixels,
} from '@lib/scenes/decoherence';
import { ArtScene } from '../ArtScene';
import type { ArtInfo } from '../meta';
import { defineParams, useParams, type ParamValues } from '../params';
import { Boxes } from '../r3f';
import { StreamlineSim } from './decoherence-sim';
import { tick, useTimeline, type Timeline } from '../timeline';

// Decoherence (May 2023, Scala.js; dcascaval/elodin @ 4960a65). The CPU stages in
// library/scenes/decoherence.ts reproduce the original exactly; the streamlines are traced on the
// GPU (./decoherence-sim.ts) instead of in web workers. Defaults are the original's constants.

const SCALE = 0.01; // the piece works in image pixels; the canvas camera prefers tens of units
// The timeline runs in seconds. The drawn fraction grows linearly to 85% over the first 6 s, then
// eases out over the last 6 s with a power curve whose starting slope matches the linear part
// (exponent 0.85 / 0.15 = 17/3), so it settles on the whole trace with zero velocity and loops.
const LINEAR = 6, EASE = 6, KNEE = 0.85;
const drawn = (t: number) =>
    t < LINEAR ? (KNEE * t) / LINEAR : 1 - (1 - KNEE) * (1 - Math.min((t - LINEAR) / EASE, 1)) ** (KNEE / (1 - KNEE));

const schema = defineParams([
    { key: 'image', label: 'Image', kind: 'file', accept: 'image/*', default: '/decoherence-trees.webp', tooltip: 'The picture the field is built from. Drop an image anywhere on the page, or click to choose one. It is processed locally at full resolution; the piece is measured in pixels, so larger images spread out more.' },
    { key: 'samples', label: 'Samples', kind: 'int', min: 100, max: 3000, default: D.samples, tooltip: 'Triangles of the 100×100 colour height field sampled where it changes fastest. Their neighbour links become the boxes and field elements.' },
    { key: 'grid', label: 'Streamlines per side', kind: 'int', min: 8, max: 60, default: D.grid, tooltip: 'The streamlines start on a vertical N×N sheet through the middle of the boxes.' },
    { key: 'steps', label: 'Steps', kind: 'int', min: 10, max: 400, default: D.steps, tooltip: 'Points per streamline. A streamline stops early when it turns back on itself.' },
    { key: 'stepLength', label: 'Step length', kind: 'number', min: 2, max: 40, default: D.stepLength, tooltip: 'Target length of each step, in image pixels. The step size adapts to the field strength to stay near this.' },
    { key: 'ratio', label: 'Attraction : swirl', kind: 'number', min: 0, max: 1, default: D.attraction / D.swirl, tooltip: 'How hard the point charges at the box centres pull, relative to the spin around them. Each step is rescaled to the target length, so only this ratio shapes the paths: low values wander in loose swirls, high values fall straight into the charges.' },
    { key: 'jitter', label: 'Axis tilt', kind: 'number', min: 0, max: 0.5, default: D.jitter, tooltip: 'Random tilt of each spin axis away from vertical, in half-turns.' },
]);

type Values = ParamValues<typeof schema>;

const INFO: ArtInfo = [
    "Experiments with color-sampling of images driving geometry and vector fields. The piece investigates color geometry in Lab space, a color space designed around human perception, where the space is perceptually uniform rather than being mathematically uniform in its representation.",
    "A mesh is computed over the color space by lifting points out from the image by their vector length in Lab space, and samples are taken, biased by where the rate of color change is largest. An Octree is computed over the samples, resulting in larger axis-aligned boxes where points are sparse (the image doesn't change very much), and smaller boxes where points are dense (areas of high change).",
    "We then define a vector field over the Octree box centers, discarding outliers and giving each one a point charge and a spin. With an optional tilt to induce vertical mixing, particles are traced through the vector field, sampling the color from the nearest sample point neighbors, reflecting the color from the original image. The field is defined as:",
    {
        code: `z(px) = 10 · |lab(px)|
k     = attraction / swirl

// c, D : box center, diagonal
charge(p) = −k · D · (p − c) / |p − c|³

// û, v̂, ŵ : tilted box frame
      q = ((p − c) · û, (p − c) · v̂, 0)
spin(p) = 2^(−6 |p − c| / D) · 
          unit(ŵ × q + ŵ (ŵ · q))

field(p) = Σ charge(p) + Σ spin(p)
`,
    },
];

export default function Decoherence() {
    const params = useParams(schema);
    const timeline = useTimeline(0, LINEAR + EASE);
    return (
        <ArtScene params={params} timeline={timeline} info={INFO} fov={75} sliderDebounce={150}>
            <Piece v={params.values} timeline={timeline} />
        </ArtScene>
    );
}

function usePixels(url: string) {
    const [pixels, setPixels] = useState<Pixels>();
    useEffect(() => {
        let live = true;
        const img = new Image();
        img.src = url;
        img.decode().then(() => {
            const ctx = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d')!;
            ctx.drawImage(img, 0, 0);
            if (live) setPixels(ctx.getImageData(0, 0, img.width, img.height));
        });
        return () => void (live = false);
    }, [url]);
    return pixels;
}

function Piece({ v, timeline }: { v: Values; timeline: Timeline }) {
    const pixels = usePixels(v.image);
    return pixels ? <Field pixels={pixels} v={v} timeline={timeline} /> : null;
}

function Field({ pixels, v, timeline }: { pixels: Pixels; v: Values; timeline: Timeline }) {
    const cloud = lineCloud(featurePoints(heightField(pixels), v.samples));
    const boxes = leafBoxes(cloud);
    const field = fieldElements(boxes, v.jitter, v.grid);
    const background = averageColor(pixels);

    const gl = useThree(s => s.gl);
    const scene = useThree(s => s.scene);
    const sim = useMemo(
        // The original drew the seed plus NUM_ITERATIONS - 1 steps (its last step never reached the lines).
        () => new StreamlineSim({ ...field, cloud: cloud.points, cloudColors: cloud.colors, steps: v.steps - 1 }),
        [field, cloud, v.steps]
    );
    useEffect(() => () => sim.dispose(), [sim]);
    // Swirl stays at the original's strength and attraction follows the ratio; since steps are
    // rescaled to `stepLength`, the absolute scale barely matters.
    const uniforms = useMemo(() => ({ attraction: v.ratio * D.swirl, swirl: D.swirl, stepLength: v.stepLength }), [v.ratio, v.stepLength]);
    useEffect(() => sim.reset(), [sim, uniforms]);
    // The whole trace is computed in one go whenever the field or the uniforms change (a few hundred
    // tiny GPU passes); the timeline only chooses how much of it is shown, so it keeps its place.
    useFrame((_, dt) => {
        if (!sim.done) sim.advance(gl, sim.steps, uniforms);
        tick(timeline, dt, 1);
        sim.show(drawn(timeline.live.current.time));
    });
    const camera = useThree(s => s.camera);
    useEffect(() => {
        if (import.meta.env.DEV) Object.assign(window, { __decoherence: { sim, gl, scene, camera, timeline } });
    }, [sim, gl, scene, camera, timeline]);

    const box = useMemo(() => {
        const n = boxes.min.length / 3;
        const centers = new Float32Array(n * 3), sizes = new Float32Array(n * 3);
        for (let i = 0; i < n * 3; i++) {
            centers[i] = (boxes.min[i] + boxes.max[i]) / 2;
            sizes[i] = boxes.max[i] - boxes.min[i];
        }
        return { centers, sizes, colors: Float32Array.from(boxes.colors) };
    }, [boxes]);

    const bg = useMemo(() => new Color().setRGB(...(background.map(c => c * 0.25) as [number, number, number]), SRGBColorSpace), [background]);

    return (
        <>
            <color attach='background' args={[bg]} />
            <Frame view={cloud.view} pixels={pixels} />
            <group scale={SCALE}>
                <lineSegments geometry={sim.lineGeometry} material={sim.lineMaterial} frustumCulled={false} />
                <Boxes {...box} shaded={false} opacity={0.05} depthWrite={false} />
            </group>
        </>
    );
}

// The original's view: from the (max x, min y, max z) corner of the feature points' cube, at its centre.
// Framed once per image, so other parameters (which move the cube slightly) leave the camera alone.
function Frame({ view, pixels }: { view: { min: number[]; max: number[] }; pixels: Pixels }) {
    const camera = useThree(s => s.camera);
    const controls = useThree(s => s.controls) as unknown as { target: { set(x: number, y: number, z: number): void }; update(): void } | null;
    useEffect(() => {
        const c = [0, 1, 2].map(k => ((view.min[k] + view.max[k]) / 2) * SCALE);
        camera.position.set(view.max[0] * SCALE, view.min[1] * SCALE, view.max[2] * SCALE);
        controls?.target.set(c[0], c[1], c[2]);
        controls?.update();
    }, [pixels, camera, controls]); // eslint-disable-line react-hooks/exhaustive-deps
    return null;
}
