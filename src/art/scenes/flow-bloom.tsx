import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { BufferAttribute, BufferGeometry, DoubleSide } from 'three';
import {
    attractorPoint,
    cloudPoints,
    edgeWeights,
    fillVeinPositions,
    GROWTH_GRAPH,
    shortestWalks,
    skeletonEdges,
    targetPoints,
    FLOW_BLOOM_DEFAULTS as D,
    veinCurves,
    veinMesh,
} from '@lib/scenes/flowBloom';
import { ArtScene } from '../ArtScene';
import type { ArtInfo } from '../meta';
import { defineParams, useParams, type ParamsState } from '../params';
import { tick, useTimeline, type Timeline } from '../timeline';
import { toLinearRGB } from '../r3f';

// Flow Bloom (February 2018). Defaults are the slider values saved in the file. Beta 2 is the dev
// Impala component's fixed rule (beta is a port extra); the attractor position is inferred from the
// recording (SPEC §5.3). Growth is the slider the recording swept from 0 to 1.

const GROWTH_MIN = 0.001; // the slider's minimum in the file
const SPEED = 0.15; // growth per second
const HOLD = 0.35; // growth units the finished bloom rests before the loop restarts

const schema = defineParams([
    { key: 'count', label: 'Points', kind: 'int', min: 50, max: 800, default: D.count, tooltip: 'Points scattered on the sphere; the network and the targets both use this many.' },
    { key: 'beta', label: 'Skeleton β', kind: 'number', min: 1, max: 2.5, default: D.beta, tooltip: 'Beta-skeleton parameter. 1 links every Gabriel pair (dense mesh), 2 is the relative neighbourhood graph, higher prunes the network until it falls apart.' },
    { key: 'targetSeed', label: 'Target seed', kind: 'int', min: 0, max: 10000, default: D.targetSeed, tooltip: 'Seed of the second scatter that chooses the root and the vein ends.' },
    { key: 'rootIndex', label: 'Root', kind: 'int', min: 0, max: 100, default: D.rootIndex, tooltip: 'Which point of the second scatter the veins grow from.' },
    { key: 'attractorElevation', label: 'Attractor height', kind: 'number', min: -90, max: 90, default: D.attractorElevation, tooltip: 'Latitude (degrees) of the point the veins are pulled toward. Edges pay the cube of their distance to it.' },
    { key: 'attractorAzimuth', label: 'Attractor bearing', kind: 'number', min: -180, max: 180, default: D.attractorAzimuth, tooltip: 'Longitude (degrees from +X) of the attractor.' },
    { key: 'attractorDistance', label: 'Attractor distance', kind: 'number', min: 0, max: 2, default: D.attractorDistance, tooltip: 'Attractor distance from the sphere centre, in radii. 0 sits at the centre and evens out the pull.' },
    { key: 'samplesPerSpan', label: 'Smoothness', kind: 'int', min: 2, max: 16, default: D.samplesPerSpan, tooltip: 'Samples along each curve per control-point span. Higher bends the tendrils more smoothly, at more vertices.' },
    { key: 'sides', label: 'Tube sides', kind: 'int', min: 3, max: 16, default: D.sides, tooltip: 'Vertices around each tube. Higher rounds the tubes, at more vertices.' },
    { key: 'radiusGrowth', label: 'Trunk thickness', kind: 'number', min: 0, max: 1, default: D.radiusGrowth, tooltip: 'Root radius of the longest vein at full growth, on top of the tip radius. Shorter veins are thinner in proportion.' },
]);

const INFO: ArtInfo = [
    "Constructed while procrastinating learning graph algorithms for 15-210. We experiment with algorithms for β-skeletons, i.e. undirected minimal graphs. β-skeletons are defined as adding a connecting edge between two points when there is no other point 'between' them in a particular region, defined by β, which varies the density of the resulting construction. In practice, this means they can create a veiny effect in the euclidean plane. In this piece we scatter points over the sphere and compute the skeleton in parametric space.",
    {
        code: `add edge(p, q), unless exists r:
  |r - c1| < β·d/2 && |r - c2| < β·d/2
   where c1 = (1 - β/2)·p + (β/2)·q
   where c2 = (β/2)·p + (1 - β/2)·q`,
    },
    'We construct the final result by picking an arbitrary root and finding shortest paths to target vertices in the graph. To add variation to the pattern the cost function for this is weighted by the cube of the distance to a hand-chosen point; but all of the paths still traverse the skeleton to receive their form. The final animation creates smooth interpolations over the paths themselves and expands the traversals from the root point.'
];

// Looking at the sphere from in front of and above the root, which sits on the -Y side.
const CAMERA: [number, number, number] = [13.7, -45, 69];
const TARGET: [number, number, number] = [15, 15, 13];

export default function FlowBloom() {
    const params = useParams(schema);
    // Growth runs 0 → 1, then the finished bloom rests for HOLD before the loop restarts. Opens grown.
    const timeline = useTimeline(GROWTH_MIN, 1 + HOLD, 1);
    return (
        <ArtScene params={params} timeline={timeline} info={INFO} cameraPosition={CAMERA} target={TARGET} fov={30}>
            <Veins params={params} timeline={timeline} />
        </ArtScene>
    );
}

function Veins({ params, timeline }: { params: ParamsState<typeof schema>; timeline: Timeline }) {
    const v = params.values;
    const radius = D.radius;
    const cloud = cloudPoints(radius, v.count);
    const targets = targetPoints(radius, v.count, v.targetSeed);
    const edges = skeletonEdges(cloud, v.beta);
    const attractor = attractorPoint(radius, v.attractorElevation, v.attractorAzimuth, v.attractorDistance);
    const weights = edgeWeights(cloud, edges, attractor);
    const walks = shortestWalks(cloud, targets, edges, weights, v.rootIndex);
    const veins = veinCurves(cloud, walks, v.samplesPerSpan);
    const radii = useMemo(() => ({ radiusGrowth: v.radiusGrowth, tipRadius: D.tipRadius }), [v.radiusGrowth]);
    const mesh = veinMesh(veins, v.sides, radii);

    const geometry = useMemo(() => {
        const g = new BufferGeometry();
        g.setAttribute('position', new BufferAttribute(new Float32Array(mesh.centres.length), 3));
        g.setAttribute('color', new BufferAttribute(toLinearRGB(mesh.colors), 3));
        g.setIndex(new BufferAttribute(mesh.triangles, 1));
        return g;
    }, [mesh]);
    useEffect(() => () => geometry.dispose(), [geometry]);

    const drawn = useRef<{ g: number; geometry?: BufferGeometry; radii?: object }>({ g: NaN });

    useFrame((_, dt) => {
        tick(timeline, dt, SPEED);
        const g = GROWTH_GRAPH(Math.min(timeline.live.current.time, 1));
        const d = drawn.current;
        if (g === d.g && geometry === d.geometry && radii === d.radii) return;
        drawn.current = { g, geometry, radii };
        const pos = geometry.getAttribute('position') as BufferAttribute;
        fillVeinPositions(mesh, veins, g, radii, pos.array as Float32Array);
        pos.needsUpdate = true;
    });

    return (
        <mesh geometry={geometry} frustumCulled={false}>
            <meshBasicMaterial vertexColors side={DoubleSide} />
        </mesh>
    );
}
