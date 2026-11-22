/*
 * FastLine: drei `<Line>` with a stable geometry whose segment buffer is rewritten in place.
 * Ported from Concept (Frontend/src/View/Helpers/FastLine.tsx); dash patterns and Concept's
 * kernel types were removed, the API is otherwise unchanged.
 *
 * Usage (prefer the higher-level `<Segments>` in this folder for art scenes):
 *
 *   // 6 floats per segment: x0,y0,z0, x1,y1,z1. Write into a stable array and re-render.
 *   const segs = useMemo(() => new Float32Array(n * 6), [n]);
 *   const cols = useMemo(() => new Float32Array(n * 6), [n]); // optional, LINEAR rgb per endpoint
 *   <FastLine points={segs} colors={cols} color='white' lineWidth={1} depthBias />
 *
 *   // Or a polyline as Vector3[] / Point3[] (converted to segments for you):
 *   <FastLine points={[[0, 0, 0], [1, 0, 0], [1, 1, 0]]} color='#aaa' />
 *
 * When `colors` is given the material colour multiplies them, so pass color='white'.
 */
import type { BufferGeometry } from 'three';
import { InstancedInterleavedBuffer, InterleavedBufferAttribute, Vector3 } from 'three';
import { forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import type { LineSegments2 } from 'three-stdlib';
import { useFrame } from '@react-three/fiber';
import type { LineProps } from '@react-three/drei';
import { Line } from '@react-three/drei';
import type { LineDepthBiasOptions } from './line-depth-bias';
import { applyLineDepthBias } from './line-depth-bias';
import type { Point3 } from './types';

export const noRaycast = () => null;

export type FastLineProps = Omit<LineProps, 'points'> & {
    allowEvents?: boolean; // If true, the line will allow registering pointer events
    points: Float32Array<ArrayBufferLike> | Vector3[] | Point3[];
    colors?: Float32Array<ArrayBufferLike>; // Per-segment colors: 6 floats per segment (R,G,B, R,G,B), linear
    // Pull the line toward the camera so it wins against the faces it outlines. Prefer this to
    // `polygonOffset`, which scales with zoom and bleeds through thin geometry when zoomed out.
    depthBias?: boolean | LineDepthBiasOptions;
};

// Component to render a line with a large number of segments, or which re-renders
// frequently, efficiently without using a custom shader or geometry, by stashing an
// underlying line as state and then updating the geometry when it changes it new points,
// as opposed to destroying and re-creating. This is the same trick that drei `Edges`
// does, but exposes the raw float buffer instead of relying on recreating the edges from
// the geometry, which is both much more efficient and allows more customization.
//
// If you pass a `Float32Array` to the `points` prop, it will be interpreted as a list of
// segments, where each segment is defined by a chunk of 6 floats (startX, startY, startZ,
// endX, endY, endZ). If you pass an array of `Vector3` or `Point3`, it will be interpreted
// as a polyline and translated into segment format for you.
export const FastLine = forwardRef<LineSegments2, FastLineProps>(function FastLine(
    { points, colors, allowEvents, depthBias, ...props },
    forwardedRef
) {
    const dashed = props.dashed;
    let count = 0;
    if (points instanceof Float32Array) {
        count = points.length;
    } else if (Array.isArray(points)) {
        count = Math.max(0, points.length - 1) * 6; // Segments
    }

    const needsUpdate = useRef(true);
    needsUpdate.current = true;

    const ref = useRef<LineSegments2 | null>(null);
    useImperativeHandle(forwardedRef, () => ref.current!, []);
    const floatArray = useMemo(() => new Float32Array(count), [count]);

    // A stable array is used for the drei points, otherwise the Line component re-binds its
    // geometry every render, which recompiles the shader. It changes with the topology so the
    // attribute is re-bound (avoids GPU errors).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const _tmp = useMemo(() => [0, 0, 0, 1, 0, 0], [count]);

    // useFrame (not useEffect) so the update lands before the next draw; the ref flag keeps
    // it from running every frame.
    useFrame(() => {
        if (!needsUpdate.current || !ref.current) return;

        if (points instanceof Float32Array) {
            setSegments(ref.current.geometry, points);
        } else {
            if (isVector3Array(points)) copyVector3ToFloatArray(points, floatArray);
            else if (isPoint3Array(points)) copyPoint3ToFloatArray(points, floatArray);
            setSegments(ref.current.geometry, floatArray);
        }

        if (dashed) {
            ref.current.computeLineDistances();
        }

        // Bind per-segment colors when provided, toggle vertexColors on the material
        const mat = ref.current.material;
        if (depthBias) applyLineDepthBias(mat, depthBias === true ? undefined : depthBias);
        if (colors) {
            setColors(ref.current.geometry, colors);
            if (!mat.vertexColors) {
                mat.vertexColors = true;
                mat.needsUpdate = true;
            }
        } else if (mat.vertexColors) {
            mat.vertexColors = false;
            mat.needsUpdate = true;
        }

        needsUpdate.current = false;
    });

    return (
        <Line
            ref={ref as React.Ref<LineSegments2>}
            segments
            points={_tmp}
            frustumCulled={false}
            raycast={allowEvents ? undefined : noRaycast}
            {...props}
            dashed={dashed}
        />
    );
});

function copyVector3ToFloatArray(v: Vector3[], arr: Float32Array) {
    for (let i = 0; i < v.length; i++) {
        const point = v[i];
        const indexStart = i * 6 - 3;
        const indexEnd = i * 6;
        if (indexStart > 0) point.toArray(arr, indexStart);
        if (indexEnd + 3 < arr.length) point.toArray(arr, indexEnd);
    }
}

function copyPoint3ToFloatArray(p: Point3[], arr: Float32Array) {
    for (let i = 0; i < p.length; i++) {
        const point = p[i];
        const indexStart = i * 6 - 3;
        const indexEnd = i * 6;
        if (indexStart > 0) {
            arr[indexStart] = point[0];
            arr[indexStart + 1] = point[1];
            arr[indexStart + 2] = point[2];
        }
        if (indexEnd + 3 < arr.length) {
            arr[indexEnd] = point[0];
            arr[indexEnd + 1] = point[1];
            arr[indexEnd + 2] = point[2];
        }
    }
}

function isVector3Array(arr: Vector3[] | Point3[]): arr is Vector3[] {
    return arr.length > 0 && arr[0] instanceof Vector3;
}

function isPoint3Array(arr: Vector3[] | Point3[]): arr is Point3[] {
    return arr.length > 0 && Array.isArray(arr[0]) && arr[0].length === 3;
}

// Set the segments of a LineSegments2 BufferGeometry.
export function setSegments(geometry: BufferGeometry, array: Float32Array, computeBounds: boolean = false) {
    const existingStart = geometry.getAttribute('instanceStart');
    const existingEnd = geometry.getAttribute('instanceEnd');

    if (existingStart && existingEnd && existingStart.array === array && existingEnd.array === array) {
        // Fast path: the interleaved buffer already wraps this exact Float32Array, so flag it
        // for re-upload instead of rebuilding the attribute wrappers (which would make three.js
        // dispose and reallocate the GPU buffer).
        existingStart.needsUpdate = true;
        existingEnd.needsUpdate = true;
        if (computeBounds) {
            geometry.computeBoundingBox();
            geometry.computeBoundingSphere();
        }
        return geometry;
    }

    const instanceBuffer = new InstancedInterleavedBuffer(array, 6, 1); // xyz, xyz

    geometry.setAttribute('instanceStart', new InterleavedBufferAttribute(instanceBuffer, 3, 0)); // xyz
    geometry.setAttribute('instanceEnd', new InterleavedBufferAttribute(instanceBuffer, 3, 3)); // xyz

    // Bounds are only needed for frustum culling, which these lines skip; computing them
    // exactly is expensive with many segments.
    if (computeBounds) {
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();
    }

    geometry.attributes.instanceStart.needsUpdate = true;
    geometry.attributes.instanceEnd.needsUpdate = true;

    return geometry;
}

export function setColors(geometry: BufferGeometry, colors: Float32Array) {
    const colorStart = geometry.getAttribute('instanceColorStart');
    const colorEnd = geometry.getAttribute('instanceColorEnd');

    if (colorStart?.array === colors && colorEnd?.array === colors) {
        geometry.attributes.instanceColorStart.needsUpdate = true;
        geometry.attributes.instanceColorEnd.needsUpdate = true;
        return geometry;
    }

    const instanceColorBuffer = new InstancedInterleavedBuffer(colors, 6, 1); // rgb, rgb

    geometry.setAttribute('instanceColorStart', new InterleavedBufferAttribute(instanceColorBuffer, 3, 0)); // rgb
    geometry.setAttribute('instanceColorEnd', new InterleavedBufferAttribute(instanceColorBuffer, 3, 3)); // rgb

    geometry.attributes.instanceColorStart.needsUpdate = true;
    geometry.attributes.instanceColorEnd.needsUpdate = true;

    return geometry;
}
