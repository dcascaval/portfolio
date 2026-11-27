import { useEffect, useMemo } from 'react';
import type { ColorRepresentation, Matrix4 } from 'three';
import { BufferAttribute, BufferGeometry, Color, MeshBasicMaterial, MeshLambertMaterial, PointsMaterial, SphereGeometry } from 'three';
import { FastInstances } from './FastInstances';
import { readColor, toLinearRGB } from './color';
import type { ColorArray, Point3 } from './types';

export type PointsProps = {
    // 3 floats per point, or Point3[].
    positions: Float32Array | Point3[];
    // sRGB, 3 per point. Overrides `color`.
    colors?: ColorArray;
    color?: ColorRepresentation;
    // World-space radius (spheres) or size (sprites); `radii` gives one per point (spheres only).
    radius?: number;
    radii?: Float32Array | number[];
    // 'spheres': instanced spheres via FastInstances (default). 'sprites': GL points, cheap for 10k+.
    mode?: 'spheres' | 'sprites';
    // Spheres only: lit (Lambert) or flat colour.
    shaded?: boolean;
    // Spheres only: sphere tessellation (width segments; height is ~2/3 of it).
    detail?: number;
};

export function Points(props: PointsProps) {
    return props.mode === 'sprites' ? <PointSprites {...props} /> : <PointSpheres {...props} />;
}

const scratchColor = /* @__PURE__ */ new Color();

function PointSpheres({ positions, colors, color = '#e5e5e5', radius = 0.1, radii, shaded = true, detail = 12 }: PointsProps) {
    const flat = useMemo(() => toFlat(positions), [positions]);
    const count = flat.length / 3;
    const objects = useMemo(() => Array.from({ length: count }, (_, i) => i), [count]);

    const geometry = useMemo(() => new SphereGeometry(1, detail, Math.max(4, Math.round((detail * 2) / 3))), [detail]);
    const material = useMemo(
        () => (shaded ? new MeshLambertMaterial({ color: 'white' }) : new MeshBasicMaterial({ color: 'white' })),
        [shaded]
    );
    useEffect(() => () => geometry.dispose(), [geometry]);
    useEffect(() => () => material.dispose(), [material]);
    // Without per-point colours the material colour does the work.
    useEffect(() => void material.color.set(colors ? 'white' : color), [material, colors, color]);

    return (
        <FastInstances
            key={colors ? 'c' : 'u'}
            objects={objects}
            limit={Math.max(16, count)}
            geometry={geometry}
            material={material}
            getTransform={(i: number, m: Matrix4, t, _e, q, s) => {
                const r = radii ? radii[i] : radius;
                m.compose(t.set(flat[i * 3], flat[i * 3 + 1], flat[i * 3 + 2]), q.identity(), s.setScalar(r));
            }}
            getColor={colors ? (i: number) => readColor(colors, i, scratchColor) : undefined}
        />
    );
}

function PointSprites({ positions, colors, color = '#e5e5e5', radius = 0.1 }: PointsProps) {
    const geometry = useMemo(() => {
        const g = new BufferGeometry();
        g.setAttribute('position', new BufferAttribute(toFlat(positions), 3));
        if (colors) g.setAttribute('color', new BufferAttribute(toLinearRGB(colors), 3));
        g.computeBoundingSphere();
        return g;
    }, [positions, colors]);
    const material = useMemo(() => new PointsMaterial({ sizeAttenuation: true }), []);
    useEffect(() => () => geometry.dispose(), [geometry]);
    useEffect(() => () => material.dispose(), [material]);
    useEffect(() => {
        material.size = radius * 2;
        material.color.set(colors ? 'white' : color);
        if (material.vertexColors !== !!colors) {
            material.vertexColors = !!colors;
            material.needsUpdate = true;
        }
    }, [material, radius, colors, color]);

    return <points geometry={geometry} material={material} />;
}

export function toFlat(points: Float32Array | Point3[]): Float32Array {
    if (points instanceof Float32Array) return points;
    const out = new Float32Array(points.length * 3);
    points.forEach((p, i) => out.set(p, i * 3));
    return out;
}
