import { useEffect, useMemo } from 'react';
import type { ColorRepresentation, Matrix4 } from 'three';
import { BoxGeometry, Color, MeshBasicMaterial, MeshLambertMaterial } from 'three';
import { FastInstances } from './FastInstances';
import { readColor } from './color';
import type { ColorArray } from './types';

export type BoxesProps = {
    // 3 floats per box: centre.
    centers: Float32Array | number[];
    // 3 floats per box (x, y, z extents), or one uniform size for all boxes.
    sizes?: Float32Array | number[];
    size?: number;
    // Optional rotation about Z per box, in radians (axis-aligned otherwise).
    rotations?: Float32Array | number[];
    // sRGB, 3 per box. Overrides `color`.
    colors?: ColorArray;
    color?: ColorRepresentation;
    shaded?: boolean;
    opacity?: number;
    depthWrite?: boolean; // e.g. false for faint translucent boxes that shouldn't hide each other
    // Draw the 12 box edges per instance.
    edges?: boolean;
    edgeColor?: string;
    edgeWidth?: number;
};

// Unit cube edges, 6 floats per segment.
const UNIT_BOX_EDGES = /* @__PURE__ */ (() => {
    const h = 0.5;
    const c = [
        [-h, -h, -h], [h, -h, -h], [h, h, -h], [-h, h, -h],
        [-h, -h, h], [h, -h, h], [h, h, h], [-h, h, h],
    ];
    const pairs = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
    return new Float32Array(pairs.flatMap(([a, b]) => [...c[a], ...c[b]]));
})();

const scratchColor = /* @__PURE__ */ new Color();

// Instanced boxes (e.g. voxels, GH "Center Box" outputs) via FastInstances.
export function Boxes({
    centers,
    sizes,
    size = 1,
    rotations,
    colors,
    color = '#d4d4d4',
    shaded = true,
    opacity = 1,
    depthWrite = true,
    edges = false,
    edgeColor = '#111111',
    edgeWidth = 1,
}: BoxesProps) {
    const count = Math.floor(centers.length / 3);
    const objects = useMemo(() => Array.from({ length: count }, (_, i) => i), [count]);
    const geometry = useMemo(() => new BoxGeometry(1, 1, 1), []);
    const material = useMemo(
        () => (shaded ? new MeshLambertMaterial({ color: 'white' }) : new MeshBasicMaterial({ color: 'white' })),
        [shaded]
    );
    useEffect(() => () => geometry.dispose(), [geometry]);
    useEffect(() => () => material.dispose(), [material]);
    useEffect(() => {
        material.color.set(colors ? 'white' : color);
        material.transparent = opacity < 1;
        material.opacity = opacity;
        material.depthWrite = depthWrite;
        material.needsUpdate = true; // `transparent` is compiled in (OPAQUE forces alpha to 1)
    }, [material, colors, color, opacity, depthWrite]);

    return (
        <FastInstances
            key={colors ? 'c' : 'u'}
            objects={objects}
            limit={Math.max(16, count)}
            geometry={geometry}
            material={material}
            segments={edges ? UNIT_BOX_EDGES : undefined}
            segmentColor={edgeColor}
            segmentWidth={edgeWidth}
            getTransform={(i: number, m: Matrix4, t, e, q, s) => {
                t.set(centers[i * 3], centers[i * 3 + 1], centers[i * 3 + 2]);
                q.setFromEuler(e.set(0, 0, rotations ? rotations[i] : 0));
                if (sizes) s.set(sizes[i * 3], sizes[i * 3 + 1], sizes[i * 3 + 2]);
                else s.setScalar(size);
                m.compose(t, q, s);
            }}
            getColor={colors ? (i: number) => readColor(colors, i, scratchColor) : undefined}
        />
    );
}
