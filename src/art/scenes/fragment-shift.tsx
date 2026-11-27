import { useMemo } from 'react';
import {
    bumpBoxes,
    cubeCenters,
    grow,
    linkNeighbours,
    linkSegments,
    noiseField,
    pointColors,
    swirledGrid,
    FRAGMENT_SHIFT_DEFAULTS as D,
    turnMultipliers,
} from '@lib/scenes/fragmentShift';
import { remapByLength } from '@lib/segmentAttributes';
import { ArtScene } from '../ArtScene';
import type { ArtInfo } from '../meta';
import { defineParams, useParams } from '../params';
import { Boxes, Segments } from '../r3f';

// Fragment Shift (May 2018). Defaults are the slider values saved in the file
// (except dot size and the link opacities, tuned for the web).

const schema = defineParams([
    { key: 'gridSize', label: 'Grid resolution', kind: 'int', min: 2, max: 160, default: D.gridSize, tooltip: 'Points along each side of the square grid (N×N points).' },
    { key: 'seed', label: 'Pattern seed', kind: 'int', min: 0, max: 10, default: D.seed, tooltip: "Seed for the hash that sets each point's height and colour." },
    { key: 'iterations', label: 'Pattern iterations', kind: 'int', min: 1, max: 100, default: D.iterations, tooltip: 'Rounds of bit mixing; changes the character of the height/colour pattern.' },
    { key: 'swirlOffset', label: 'Swirl offset', kind: 'number', min: 0, max: 1, default: D.swirlOffset, tooltip: 'How far each point is pushed sideways toward its spiral direction.' },
    { key: 'spiralWinding', label: 'Spiral winding', kind: 'int', min: 0, max: 100, default: D.spiralWinding, tooltip: 'Total angle (radians) of the guide spiral that sets push directions.' },
    { key: 'turnAmount', label: 'Quarter-turn amount', kind: 'number', min: 0, max: 1, default: D.turnAmount, tooltip: 'Rotation step per point as a fraction of π; 0.5 gives orthogonal quarter turns.' },
    { key: 'bumpCount', label: 'Bump count', kind: 'int', min: 1, max: 100, default: D.bumpCount, tooltip: 'Number of random boxes that raise or lower the points inside them.' },
    { key: 'bumpHeight', label: 'Bump height', kind: 'number', min: 0, max: 1, default: D.bumpHeight, tooltip: 'Largest upward/downward displacement caused by bump boxes.' },
    { key: 'bumpBoxSize', label: 'Bump box size', kind: 'number', min: 0, max: 1, default: D.bumpBoxSize, tooltip: 'Maximum half-size of the random bump boxes.' },
    { key: 'bumpRegionCentre', label: 'Bump region centre', kind: 'number', min: 0, max: 1, default: D.bumpRegionCentre, tooltip: 'X = Y centre of the region bump boxes are scattered in.' },
    { key: 'bumpRegionHeight', label: 'Bump region height', kind: 'number', min: 0, max: 1, default: D.bumpRegionHeight, tooltip: 'Centre height and half-height of the bump region.' },
    { key: 'bumpRegionHalfWidth', label: 'Bump region half-width', kind: 'number', min: 0, max: 1, default: D.bumpRegionHalfWidth, tooltip: 'Half-width of the bump region in X and Y.' },
    { key: 'bumpRegionRotation', label: 'Bump region rotation', kind: 'number', min: 0, max: 1, default: D.bumpRegionRotation, tooltip: 'Rotation of the bump region about the vertical axis (radians).' },
    { key: 'links', label: 'Links per point', kind: 'int', min: 0, max: 30, default: D.links, tooltip: 'Each point is linked to this many nearest neighbours.' },
    { key: 'linkOpacity', label: 'Link opacity', kind: 'number', min: 0, max: 1, default: 0.35, tooltip: 'Average opacity of the links (the value at the middle of the link-length range).' },
    { key: 'linkOpacitySpread', label: 'Opacity spread', kind: 'number', min: 0, max: 0.5, default: 0.2, tooltip: 'Shortest links get Link opacity + spread, longest get Link opacity − spread, linear in between.' },
    { key: 'dotSize', label: 'Dot size', kind: 'number', min: 0, max: 0.01, default: 0.0035, tooltip: 'Half-size of the cube drawn at each point.' },
]);

const INFO: ArtInfo = [
    'This pieces explores latent structure created by pseudo-random hashing.',
    'Start from a 2D NxN grid of points. Each point (i, j) gets a value from a small bit-mixing hash. Let s be a 32-bit pattern seed. We apply a mix step for a set number of iterations. The final value is interpreted as a normalized float.',
    {
        code: `x = s ^ i ^ j

for (0 .. iterations):
  n = x
  x = ((n >>> 1) | (n & 1) << 31)
    ^ (n | (n << 1) | (n >>> 31 & 1))

v = 0
for b in 0 .. 31:
  v += (n >>> b & 1) / 2**b`,
    },
    "The mixed value sets the height and color of each point. Even with this mixing creating complex internal structures, there's still a lot of symmetry in the resulting outputs. To drive a more dynamic pattern, the grid is swirled around an interior spiral curve, and then a set of random bounding boxes is scattered amongst the set, and each box nudges points inside it up or down.",
    "Finally, points look at their geometric nearest neighbours and create lines between them."
];

// Rhino named view v1 from testpattern.3dm (50 mm lens), aimed at the middle of the cloud.
const CAMERA: [number, number, number] = [4.0656, -3.08267, 3.92709];
const TARGET: [number, number, number] = [0.53, 0.49, 0.95];


export default function FragmentShift() {
    const params = useParams(schema);
    const v = params.values;

    // The library stages cache their last call (lastCall), returning the same output object for
    // equal arguments, so calling them every render is cheap and only stages downstream of a
    // changed slider recompute.
    const n = v.gridSize;
    const noise = noiseField(n, v.seed, v.iterations);
    const colors = pointColors(noise.c, D.saturation);
    const swirled = swirledGrid(n, noise, { offset: v.swirlOffset, winding: v.spiralWinding, samples: D.spiralSamples });
    const turns = turnMultipliers(noise.c, D.turnSteps);
    const boxes = bumpBoxes({
        count: v.bumpCount,
        weightCount: v.bumpCount, // a separate slider in the file, saved equal to the box count
        size: v.bumpBoxSize,
        seedY: D.bumpSeedY,
        seedZ: D.bumpSeedZ,
        regionCentre: v.bumpRegionCentre,
        regionHeight: v.bumpRegionHeight,
        regionHalfWidth: v.bumpRegionHalfWidth,
        regionRotation: v.bumpRegionRotation,
    });
    const points = grow(swirled, noise, turns, boxes, {
        growth: D.growth,
        minHeight: D.minHeight,
        blendTotal: D.blendTotal,
        turnAmount: v.turnAmount,
        turnCentre: D.turnCentre,
        lift: D.lift,
        bumpHeight: v.bumpHeight,
    });
    const centers = cubeCenters(points);
    const links = useMemo(
        () => (v.links > 0 ? linkSegments(points, linkNeighbours(points, v.links, D.minLinkLength), colors) : undefined),
        [points, colors, v.links]
    );
    const linkAlphas = useMemo(
        () => links && remapByLength(links.segments, { center: v.linkOpacity, spread: v.linkOpacitySpread }),
        [links, v.linkOpacity, v.linkOpacitySpread]
    );

    return (
        <ArtScene params={params} info={INFO} cameraPosition={CAMERA} target={TARGET} fov={30}>
            {links && <Segments segments={links.segments} colors={links.segmentColors} alphas={linkAlphas} width={1} />}
            {v.dotSize > 0 && <Boxes centers={centers} size={2 * v.dotSize} colors={colors} shaded={false} />}
        </ArtScene>
    );
}

