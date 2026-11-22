import { useEffect, useMemo, useRef } from 'react';
import {
    bumpBoxes,
    grow,
    linkNeighbours,
    linkSegments,
    noiseField,
    pointColors,
    swirledGrid,
    TESTPATTERN_DEFAULTS as D,
    turnMultipliers,
} from '@lib/scenes/testpattern';
import { ArtScene } from '../ArtScene';
import { defineParams, useParams } from '../params';
import { Boxes, ColoredMesh, Segments } from '../r3f';

// testpattern.gh (May 2018). Defaults are the slider values saved in the file; the "trect"
// recording animates Growth from 0 to 1.

const schema = defineParams([
    { key: 'growth', label: 'Growth', kind: 'number', min: 0, max: 1, step: 0.0001, default: D.growth, tooltip: 'Grows the cloud from a flat sheet (0) to full height (1), also scaling bumps and turns.' },
    { key: 'animate', label: 'Animate growth', kind: 'bool', default: false, tooltip: 'Play Growth from 0 to 1 over 4 s, hold, and repeat, like the original recording.' },
    { key: 'gridSize', label: 'Grid resolution', kind: 'int', min: 2, max: 160, default: D.gridSize, tooltip: 'Points along each side of the square grid (N×N points).' },
    { key: 'seed', label: 'Pattern seed', kind: 'int', min: 0, max: 10, default: D.seed, tooltip: "Seed for the hash that sets each point's height and colour." },
    { key: 'iterations', label: 'Pattern iterations', kind: 'int', min: 1, max: 100, default: D.iterations, tooltip: 'Rounds of bit mixing; changes the character of the height/colour pattern.' },
    { key: 'minHeight', label: 'Minimum height', kind: 'number', min: 0, max: 0.1, step: 0.01, default: D.minHeight, tooltip: 'Fraction of the full height already present at Growth 0.' },
    { key: 'swirlOffset', label: 'Swirl offset', kind: 'number', min: 0, max: 1, step: 0.01, default: D.swirlOffset, tooltip: 'How far each point is pushed sideways toward its spiral direction.' },
    { key: 'spiralWinding', label: 'Spiral winding', kind: 'int', min: 0, max: 100, default: D.spiralWinding, tooltip: 'Total angle (radians) of the guide spiral that sets push directions.' },
    { key: 'spiralSamples', label: 'Spiral samples', kind: 'int', min: 2, max: 100, default: D.spiralSamples, tooltip: 'Points sampled along the guide spiral (smoothness of push directions).' },
    { key: 'saturation', label: 'Saturation', kind: 'number', min: 0, max: 1, step: 0.01, default: D.saturation, tooltip: 'Colour saturation of the dark-pink-to-white gradient.' },
    { key: 'turnAmount', label: 'Quarter-turn amount', kind: 'number', min: 0, max: 1, step: 0.1, default: D.turnAmount, tooltip: 'Rotation step per point as a fraction of π; 0.5 gives orthogonal quarter turns.' },
    { key: 'turnSteps', label: 'Turn steps', kind: 'number', min: 0, max: 1, step: 0.1, default: D.turnSteps, tooltip: 'Range of random turn multipliers (−v…v, rounded). Needs a quarter-turn amount above 0.' },
    { key: 'turnCentre', label: 'Turn centre', kind: 'number', min: 0, max: 1, step: 0.1, default: D.turnCentre, tooltip: 'X = Y position of the vertical axis points turn around. Needs a quarter-turn amount above 0.' },
    { key: 'bumpCount', label: 'Bump count', kind: 'int', min: 1, max: 100, default: D.bumpCount, tooltip: 'Number of random boxes that raise or lower the points inside them.' },
    { key: 'bumpHeight', label: 'Bump height', kind: 'number', min: 0, max: 1, step: 0.01, default: D.bumpHeight, tooltip: 'Largest upward/downward displacement caused by bump boxes.' },
    { key: 'bumpBoxSize', label: 'Bump box size', kind: 'number', min: 0, max: 1, step: 0.001, default: D.bumpBoxSize, tooltip: 'Maximum half-size of the random bump boxes.' },
    { key: 'bumpSeedY', label: 'Bump seed (depth)', kind: 'int', min: 0, max: 1000, default: D.bumpSeedY, tooltip: 'Seed for the bump boxes’ Y half-sizes.' },
    { key: 'bumpSeedZ', label: 'Bump seed (height)', kind: 'int', min: 0, max: 10000, default: D.bumpSeedZ, tooltip: 'Seed for the bump boxes’ Z half-sizes.' },
    { key: 'bumpRegionCentre', label: 'Bump region centre', kind: 'number', min: 0, max: 1, step: 0.1, default: D.bumpRegionCentre, tooltip: 'X = Y centre of the region bump boxes are scattered in.' },
    { key: 'bumpRegionHeight', label: 'Bump region height', kind: 'number', min: 0, max: 1, step: 0.1, default: D.bumpRegionHeight, tooltip: 'Centre height and half-height of the bump region.' },
    { key: 'bumpRegionHalfWidth', label: 'Bump region half-width', kind: 'number', min: 0, max: 1, step: 0.1, default: D.bumpRegionHalfWidth, tooltip: 'Half-width of the bump region in X and Y.' },
    { key: 'bumpRegionRotation', label: 'Bump region rotation', kind: 'number', min: 0, max: 1, step: 0.001, default: D.bumpRegionRotation, tooltip: 'Rotation of the bump region about the vertical axis (radians).' },
    { key: 'links', label: 'Links per point', kind: 'int', min: 0, max: 30, default: D.links, tooltip: 'Each point is linked to this many nearest neighbours.' },
    { key: 'minLinkLength', label: 'Minimum link length', kind: 'number', min: 0, max: 0.2, step: 0.005, default: D.minLinkLength, tooltip: 'Neighbours closer than this are not linked.' },
    { key: 'dotSize', label: 'Dot size', kind: 'number', min: 0, max: 0.01, step: 0.001, default: D.dotSize, tooltip: 'Half-size of the cube drawn at each point.' },
]);

const GROW_SECONDS = 4;
const HOLD_SECONDS = 1.5;

// Rhino named view v1 from testpattern.3dm (50 mm lens), aimed at the middle of the cloud.
const CAMERA: [number, number, number] = [4.0656, -3.08267, 3.92709];
const TARGET: [number, number, number] = [0.53, 0.49, 0.95];

// Origin marker: a 0.02 square at the origin in GH's default preview colour.
const MARKER = { vertices: new Float32Array([-0.01, -0.01, 0, 0.01, -0.01, 0, 0.01, 0.01, 0, -0.01, 0.01, 0]), faces: [[0, 1, 2, 3]] };

export default function TestPattern() {
    const params = useParams(schema);
    const v = params.values;

    // Each stage recomputes only when its own inputs change; dragging Growth re-runs grow → links.
    const n = v.gridSize;
    const noise = useMemo(() => noiseField(n, v.seed, v.iterations), [n, v.seed, v.iterations]);
    const colors = useMemo(() => pointColors(noise.c, v.saturation), [noise, v.saturation]);
    const swirled = useMemo(
        () => swirledGrid(n, noise, { offset: v.swirlOffset, winding: v.spiralWinding, samples: v.spiralSamples }),
        [n, noise, v.swirlOffset, v.spiralWinding, v.spiralSamples]
    );
    const turns = useMemo(() => turnMultipliers(noise.c, v.turnSteps), [noise, v.turnSteps]);
    const boxes = useMemo(
        () =>
            bumpBoxes({
                count: v.bumpCount,
                weightCount: v.bumpCount, // a separate slider in the file, saved equal to the box count
                size: v.bumpBoxSize,
                seedY: v.bumpSeedY,
                seedZ: v.bumpSeedZ,
                regionCentre: v.bumpRegionCentre,
                regionHeight: v.bumpRegionHeight,
                regionHalfWidth: v.bumpRegionHalfWidth,
                regionRotation: v.bumpRegionRotation,
            }),
        [v.bumpCount, v.bumpBoxSize, v.bumpSeedY, v.bumpSeedZ, v.bumpRegionCentre, v.bumpRegionHeight, v.bumpRegionHalfWidth, v.bumpRegionRotation]
    );
    const points = useMemo(
        () =>
            grow(swirled, noise, turns, boxes, {
                growth: v.growth,
                minHeight: v.minHeight,
                blendTotal: D.blendTotal,
                turnAmount: v.turnAmount,
                turnCentre: v.turnCentre,
                lift: D.lift,
                bumpHeight: v.bumpHeight,
            }),
        [swirled, noise, turns, boxes, v.growth, v.minHeight, v.turnAmount, v.turnCentre, v.bumpHeight]
    );
    const centers = useMemo(() => Float32Array.from(points), [points]);
    const links = useMemo(
        () => (v.links > 0 ? linkSegments(points, linkNeighbours(points, v.links, v.minLinkLength), colors) : undefined),
        [points, colors, v.links, v.minLinkLength]
    );

    useGrowthAnimation(v.animate, v.growth, g => params.set('growth', g));

    return (
        <ArtScene params={params} cameraPosition={CAMERA} target={TARGET} fov={30}>
            {links && <Segments segments={links.segments} colors={links.segmentColors} width={1} />}
            {v.dotSize > 0 && <Boxes centers={centers} size={2 * v.dotSize} colors={colors} shaded={false} />}
            <ColoredMesh vertices={MARKER.vertices} faces={MARKER.faces} color='#960000' opacity={150 / 255} />
        </ArtScene>
    );
}

// While `on`, drives Growth 0 → 1 over GROW_SECONDS, holds, and loops, resuming from the
// current value.
function useGrowthAnimation(on: boolean, growth: number, setGrowth: (g: number) => void) {
    const latest = useRef({ growth, setGrowth });
    latest.current = { growth, setGrowth };
    useEffect(() => {
        if (!on) return;
        const cycle = GROW_SECONDS + HOLD_SECONDS;
        const g0 = latest.current.growth >= 1 ? 0 : latest.current.growth; // restart a finished run
        const start = performance.now() - g0 * GROW_SECONDS * 1000;
        let frame = requestAnimationFrame(function tick(now) {
            const t = (((now - start) / 1000) % cycle) / GROW_SECONDS;
            latest.current.setGrowth(Math.round(Math.min(1, t) * 1e4) / 1e4); // the slider's 4 decimals
            frame = requestAnimationFrame(tick);
        });
        return () => cancelAnimationFrame(frame);
    }, [on]);
}
