import { useEffect, useMemo } from 'react';
import type { ColorRepresentation } from 'three';
import { BufferAttribute, BufferGeometry, DoubleSide, MeshBasicMaterial, MeshLambertMaterial } from 'three';
import { toLinearRGB } from './color';
import { Segments } from './Segments';
import type { ColorArray } from './types';

export type ColoredMeshProps = {
    // 3 floats per vertex.
    vertices: Float32Array | number[];
    // Faces, either nested ([a,b,c] or [a,b,c,d]) or flat with 4 indices per face in Rhino's
    // convention, where a triangle repeats its last index (c === d). Quads split into (a,b,c),(a,c,d).
    faces: ArrayLike<number>[] | Uint32Array | Int32Array | number[];
    // sRGB, 3 per vertex, interpolated across faces (Rhino mesh vertex colours). Overrides `color`.
    colors?: ColorArray;
    color?: ColorRepresentation;
    // Lit (Lambert, with vertex normals) or flat/unlit colour like GH's "shaded preview off".
    shaded?: boolean;
    opacity?: number;
    // Draw face edges (mesh wireframe, quads keep their 4 edges).
    edges?: boolean;
    edgeColor?: ColorRepresentation;
    edgeWidth?: number;
};

export function ColoredMesh({
    vertices,
    faces,
    colors,
    color = '#bdbdbd',
    shaded = false,
    opacity = 1,
    edges = false,
    edgeColor = '#111111',
    edgeWidth = 1,
}: ColoredMeshProps) {
    const { geometry, edgeSegments } = useMemo(() => buildMesh(vertices, faces, colors, edges), [vertices, faces, colors, edges]);
    useEffect(() => () => geometry.dispose(), [geometry]);

    const material = useMemo(
        () =>
            shaded
                ? new MeshLambertMaterial({ side: DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })
                : new MeshBasicMaterial({ side: DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }),
        [shaded]
    );
    useEffect(() => () => material.dispose(), [material]);
    useEffect(() => {
        material.color.set(colors ? 'white' : color);
        if (material.vertexColors !== !!colors) {
            material.vertexColors = !!colors;
            material.needsUpdate = true;
        }
        material.transparent = opacity < 1;
        material.opacity = opacity;
    }, [material, colors, color, opacity]);

    return (
        <>
            <mesh geometry={geometry} material={material} />
            {edgeSegments && <Segments segments={edgeSegments} color={edgeColor} width={edgeWidth} />}
        </>
    );
}

// Triangulates Rhino-style faces into an indexed BufferGeometry with per-vertex colours.
export function buildMesh(
    vertices: Float32Array | number[],
    faces: ColoredMeshProps['faces'],
    colors: ColorArray | undefined,
    withEdges: boolean
): { geometry: BufferGeometry; edgeSegments?: Float32Array } {
    const polys: number[][] = [];
    if (faces.length > 0 && typeof faces[0] !== 'number') {
        for (const f of faces as ArrayLike<number>[]) polys.push(Array.from(f));
    } else {
        const flat = faces as ArrayLike<number>;
        for (let i = 0; i + 3 < flat.length; i += 4) {
            const [a, b, c, d] = [flat[i], flat[i + 1], flat[i + 2], flat[i + 3]];
            polys.push(c === d ? [a, b, c] : [a, b, c, d]);
        }
    }

    const index: number[] = [];
    const edgeList: number[] = [];
    for (const p of polys) {
        index.push(p[0], p[1], p[2]);
        if (p.length === 4) index.push(p[0], p[2], p[3]);
        if (withEdges) for (let k = 0; k < p.length; k++) edgeList.push(p[k], p[(k + 1) % p.length]);
    }

    const positions = vertices instanceof Float32Array ? vertices : new Float32Array(vertices);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    if (colors) geometry.setAttribute('color', new BufferAttribute(toLinearRGB(colors), 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();

    let edgeSegments: Float32Array | undefined;
    if (withEdges) {
        edgeSegments = new Float32Array(edgeList.length * 3);
        edgeList.forEach((v, i) => edgeSegments!.set(positions.subarray(v * 3, v * 3 + 3), i * 3));
    }
    return { geometry, edgeSegments };
}
