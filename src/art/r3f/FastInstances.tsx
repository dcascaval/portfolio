/*
 * FastInstances: one InstancedMesh (plus optional instanced edge lines) for many objects,
 * with per-frame transform/colour callbacks and dirty-range GPU uploads.
 * Ported from Concept (Frontend/src/View/Helpers/FastInstances.tsx). Removed: Concept's custom
 * instanced raycast (`minimumPickSizePx`, `pickGeometry`) and per-object segment widths
 * (`getSegmentWidth`); the default three.js instanced raycast is used. API otherwise unchanged.
 *
 * Usage (prefer `<Points>` / `<Boxes>` in this folder for art scenes):
 *
 *   const geometry = useMemo(() => new SphereGeometry(1, 12, 8), []);
 *   const material = useMemo(() => new MeshLambertMaterial({ color: 'white' }), []);
 *   const colors = useMemo(() => dots.map(d => new Color(d.color)), [dots]); // no allocation per frame
 *   <FastInstances
 *       objects={dots}            // any T[]; only passed back to the callbacks
 *       limit={256}               // initial capacity, doubles as needed
 *       geometry={geometry}
 *       material={material}       // must support instanceColor (Basic/Lambert/Standard do)
 *       getTransform={(d, m, t, e, q, s) => m.compose(t.set(...d.p), q.identity(), s.setScalar(d.r))}
 *       getColor={(d, i) => colors[i]}
 *       segments={unitEdges}      // optional: 6 floats/segment in local space, drawn per instance
 *       segmentColor='black'
 *   />
 *
 * Callbacks run inside useFrame after every React render (or when `getUpdateKey()` changes),
 * so they must not allocate.
 */
import { Line } from '@react-three/drei';
import type { ThreeEvent } from '@react-three/fiber';
import { useFrame } from '@react-three/fiber';
import React, { useMemo, useRef } from 'react';
import type { BufferAttribute, InstancedMesh, Material, Object3D, Plane, InterleavedBuffer } from 'three';
import {
    BufferGeometry,
    InstancedBufferAttribute,
    InterleavedBufferAttribute,
    Matrix4,
    Vector3,
    Euler,
    Quaternion,
    Color,
    DynamicDrawUsage,
} from 'three';
import type { LineSegments2 } from 'three-stdlib';
import { setColors, setSegments } from './FastLine';
import { applyLineDepthBias } from './line-depth-bias';
import type { Point3 } from './types';

export type TransformFunction<T> = (
    object: T,
    instanceMatrix: Matrix4,
    translation: Vector3,
    euler: Euler,
    rotation: Quaternion,
    scale: Vector3
) => void;

type FastInstancesProps<T> = {
    // Array of objects to be rendered as instances. The type of T does not matter,
    // it will only be used to call the getTransform and getColor functions.
    objects: T[];

    // Maximum number of instances to render. If the number of objects exceeds this limit,
    // the limit will be increased to the next power of 2.
    limit: number;

    // Geometry to be displayed, shared among all instances
    geometry: BufferGeometry;

    // Optional property for line segments in 6-point format (startX, startY, startZ, endX, endY, endZ)
    // to be drawn as lines transformed by the instance matrix.
    segments?: Float32Array;

    // Optional color to draw the segments with. If not provided, segments will be drawn in black.
    // Overridden if a per-instance getSegmentColor function is provided.
    segmentColor?: Color | string;

    // Optional width to draw the segments with. If not provided, segments will have width 0.8.
    segmentWidth?: number;

    // Material to be used. The material must support "instanceColor" in its shader --
    // Many Three.js materials, e.g. MeshStandardMaterial or MeshBasicMaterial, will do so by default.
    // The base "color" property of the material will be ignored when getColor is provided.
    material: Material;

    // Function to get the transformation matrix for each object by modifying the instanceMatrix.
    getTransform: TransformFunction<T>;

    // Optional function to get the color for each object. It should return a Color instance, but avoid
    // allocating new Color instances in this function for performance reasons -- the
    // function will be called every frame -- so prefer to store your colors in an array.
    getColor?: (object: T, i: number) => Color;

    // Optional function to get the color of segments for each object. Same allocation advice
    // as getColor applies here. If not provided, segments will be drawn in segmentColor, or black.
    getSegmentColor?: (object: T, i: number) => Color;

    // Optional function to get the edge color for each instance (used by edges draw in shader materials).
    // Same allocation advice as getColor applies here.
    getShaderEdgeColor?: (object: T, i: number) => Color;

    // Optional depth test override for line segments. When false, segments render
    // on top of all geometry (X-ray effect). Defaults to undefined (normal depth testing).
    segmentDepthTest?: boolean;

    // Optional render order for line segments. Use with segmentDepthTest={false}
    // to control overlay ordering.
    segmentRenderOrder?: number;

    // Optional clipping planes to be applied to the material & raycasting.
    clippingPlanes?: Plane[];

    instanceRef?: React.MutableRefObject<InstancedMesh | null>;
    renderOrder?: number;
    visible?: boolean;

    // Recompute instance data when this value changes, without requiring a React render.
    // This is useful for e.g. zoom-responsive behavior where instances need to change in
    // response to camera movement, but we don't want that camera movement blocked by the
    // React render loop.
    getUpdateKey?: () => number;

    userData?: Object3D['userData'];

    onPointerDown?: (event: ThreeEvent<PointerEvent>, object: T) => void;
    onPointerEnter?: (event: ThreeEvent<PointerEvent>, object: T) => void;
    onPointerLeave?: (event: ThreeEvent<PointerEvent>, object: T) => void;
    onRightClick?: (event: ThreeEvent<PointerEvent | MouseEvent>, object: T) => void;
};

const instanceMatrix = /* @__PURE__ */ new Matrix4();
const identity = /* @__PURE__ */ new Matrix4().identity();
const translation = /* @__PURE__ */ new Vector3();
const euler = /* @__PURE__ */ new Euler();
const rotation = /* @__PURE__ */ new Quaternion();
const scale = /* @__PURE__ */ new Vector3();
const black = /* @__PURE__ */ new Color(0, 0, 0);
const segmentVector = /* @__PURE__ */ new Vector3();

export function FastInstances<T>(props: FastInstancesProps<T>) {
    const {
        objects,
        limit,
        geometry,
        material,
        getColor,
        segments,
        segmentColor,
        segmentWidth,
        segmentDepthTest,
        segmentRenderOrder,
        getSegmentColor,
        getShaderEdgeColor,
        onPointerDown,
        userData,
        onPointerEnter,
        onPointerLeave,
        onRightClick,
        clippingPlanes,
        instanceRef,
        renderOrder,
        visible,
        getUpdateKey,
    } = props;
    const _tmp = useMemo(() => [0, 0, 0, 1, 0, 0], []);
    const _tmpColors = useTempColors();

    // We need a ref, but so does the caller (sometimes), we'll use theirs if provided.
    const _localParentRef = useRef<InstancedMesh>(null);
    const parentRef = instanceRef ?? _localParentRef;
    const linesRef = useRef<LineSegments2>(null);

    // This is set to true every time the component re-renders, so that the frame loop
    // runs again on the next frame after rendering. This is done to avoid unnecessary
    // iterations of the frame loop when nothing has changed.
    const needInstanceUpdate = useRef(true);
    needInstanceUpdate.current = true;
    const lastUpdateKey = useRef<number | undefined>(undefined);

    const limitRef = useRef(limit);
    if (objects.length > limitRef.current) {
        let newLimit = limitRef.current;
        while (objects.length > newLimit) newLimit *= 2;
        limitRef.current = newLimit;
    }

    const count = limitRef.current;
    const makeInstanceColorArray = getColor !== undefined;
    const makeColorArray = segments && getSegmentColor !== undefined;
    const makeShaderEdgeColorArray = getShaderEdgeColor !== undefined;

    // Pre-define a bunch of memory up front to avoid any allocation down the line in the render loop.
    const buffers = useMemo(() => {
        const matrixArray = new Float32Array(count * 16);
        const colorArray = makeInstanceColorArray ? new Float32Array(count * 3) : undefined;
        const segmentArray = new Float32Array(count * (segments?.length || 0));
        const segmentColorArray = makeColorArray ? new Float32Array(count * (segments?.length || 0)) : undefined;
        const shaderEdgeColorArray = makeShaderEdgeColorArray ? new Float32Array(count * 3) : undefined;

        for (let i = 0; i < count; i++) {
            identity.toArray(matrixArray, i * 16);
            if (colorArray) black.toArray(colorArray, i * 3);
        }

        return { matrixArray, colorArray, segmentArray, segmentColorArray, shaderEdgeColorArray } as const;
    }, [count, segments?.length, makeColorArray, makeInstanceColorArray, makeShaderEdgeColorArray]);

    const cursor = useCursor(buffers.matrixArray, segments);

    if (clippingPlanes) {
        material.clippingPlanes = clippingPlanes;
    } else {
        material.clippingPlanes = null;
    }

    const localGeometry = useLocalGeometry(geometry, buffers.shaderEdgeColorArray);

    // Note: this loop is the most performance-sensitive part of the entire application. It runs
    // (at worst) on every frame while the user is interacting with the scene, and loops over every
    // instance. It should avoid allocating while looping over the objects array, and should avoid
    // running as much as it generally can.
    useFrame(() => {
        const updateKey = getUpdateKey?.();
        const updateKeyChanged = updateKey !== undefined && updateKey !== lastUpdateKey.current;
        if (!needInstanceUpdate.current && !updateKeyChanged) return;
        lastUpdateKey.current = updateKey;

        const parent = parentRef.current;
        if (!parent) return;

        // Install before first draw
        if (linesRef.current) applyLineDepthBias(linesRef.current.material);
        updateInstances(props, parent, linesRef.current, localGeometry, buffers, cursor);
        needInstanceUpdate.current = false;
    });

    const lastPointerDownRef = useRef<ThreeEvent<PointerEvent> | undefined>(undefined);

    const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
        lastPointerDownRef.current = e;
        if (!onPointerDown) return;
        if (e.instanceId === undefined) return;

        const object = objects[e.instanceId];
        if (e.button === 0) {
            if (!object) return;
            onPointerDown(e, object);
        }

        // Prevent moving the camera when clicking on an instance when right-clicking
        if (onRightClick) {
            e.stopPropagation();
            e.nativeEvent.stopImmediatePropagation();
        }
    };

    const handleContextMenu = (e: ThreeEvent<MouseEvent>) => {
        if (!onRightClick) return;

        // Make sure to not bring this up if the user was just orbiting around
        if (distanceToEvent(lastPointerDownRef, e) > 4) return;

        if (e.instanceId !== undefined) {
            const object = objects[e.instanceId];
            if (!object) return;
            onRightClick(e, object);
            e.stopPropagation();
            return;
        }
    };

    const handlePointerEnter = (e: ThreeEvent<PointerEvent>) => {
        if (!onPointerEnter || e.instanceId === undefined || e.buttons !== 0) return;
        const object = objects[e.instanceId];
        if (!object) return;
        onPointerEnter(e, object);
    };

    const handlePointerLeave = (e: ThreeEvent<PointerEvent>) => {
        if (!onPointerLeave || e.instanceId === undefined) return;
        const object = objects[e.instanceId];
        if (!object) return;
        onPointerLeave(e, object);
    };

    return (
        <>
            <instancedMesh
                args={[localGeometry, material, count]}
                key={'mesh' + count.toString()}
                ref={parentRef}
                receiveShadow
                frustumCulled={false}
                userData={userData}
                renderOrder={renderOrder}
                visible={visible}
                // We can use the `.instanceId` property of the pointer event to identify which instance
                // was clicked on or hovered over. Adding event handlers to this class _does_ mean that
                // we incur overhead of the `rayCast` function being called linearly to every instance
                // on mouse move. With only a few hundred instances, this is not a problem, but with thousands
                // we may need to bring in the OctTree or some other BVH-like structure to speed up the
                // raycasting, and be sure to rebuild the tree when instances change. Tree generation will likely
                // be expensive, so we can consider doing it asynchronously and ignoring pointer events while
                // the tree is being made, allowing us to display fast _visual_ feedback while the user is dragging
                // but not have the instances be interactive until the tree is ready.
                onPointerDown={onPointerDown ? handlePointerDown : undefined}
                onPointerMove={onPointerEnter ? handlePointerEnter : undefined}
                onPointerEnter={onPointerEnter ? handlePointerEnter : undefined}
                onPointerLeave={onPointerLeave ? handlePointerLeave : undefined}
                onContextMenu={onRightClick ? handleContextMenu : undefined}>
                <instancedBufferAttribute
                    // instanceMatrix and instanceColor are "special" variables within the Three.js
                    // shader system and it will automatically declare them and bind them in the
                    // webGL shader. If we:
                    // - want to use a custom shader
                    // - want to add a different attribute per-instance (e.g. instance UV, etc.)
                    // Then we'll need to create our own shader program (maybe by deriving one from
                    // a THREE material using onBeforeCompile) which declares those attributes.
                    args={[buffers.matrixArray, 16]}
                    attach='instanceMatrix'
                    count={buffers.matrixArray.length / 16}
                    usage={DynamicDrawUsage}
                />
                {buffers.colorArray && (
                    <instancedBufferAttribute
                        args={[buffers.colorArray, 3]}
                        attach='instanceColor'
                        count={buffers.colorArray.length / 3}
                        usage={DynamicDrawUsage}
                    />
                )}
            </instancedMesh>
            {segments && (
                <Line
                    segments
                    key={'line' + count.toString()}
                    ref={linesRef}
                    points={_tmp}
                    vertexColors={getSegmentColor ? _tmpColors : undefined}
                    color={getSegmentColor ? undefined : (segmentColor ?? 'black')}
                    lineWidth={segmentWidth ?? 0.8}
                    frustumCulled={false}
                    // Depth bias (the replacement for polygonOffset) is installed on the material
                    // in the frame loop above; see line-depth-bias.ts for why.
                    depthTest={segmentDepthTest}
                    renderOrder={segmentRenderOrder}
                    clippingPlanes={clippingPlanes}
                />
            )}
        </>
    );
}

type InstanceBuffers = {
    matrixArray: Float32Array;
    colorArray: Float32Array | undefined;
    segmentArray: Float32Array;
    segmentColorArray: Float32Array | undefined;
    shaderEdgeColorArray: Float32Array | undefined;
};

// Updates the backing buffers and GPU upload ranges without requiring a WebGL context.
export function updateInstances<T>(
    props: FastInstancesProps<T>,
    parent: InstancedMesh,
    lines: LineSegments2 | null,
    localGeometry: BufferGeometry,
    buffers: InstanceBuffers,
    cursor: Cursor
) {
    const { objects, getTransform, getColor, getShaderEdgeColor, getSegmentColor, segments } = props;
    const { matrixArray, colorArray, segmentArray, segmentColorArray, shaderEdgeColorArray } = buffers;
    initializeCursor(cursor, Math.min(matrixArray.length / 16, objects.length), segments);

    updateTransforms(getTransform, objects, matrixArray, segments, segmentArray, cursor);
    updateColors(getColor, objects, colorArray, cursor);
    updateShaderEdgeColors(getShaderEdgeColor, objects, shaderEdgeColorArray, cursor);
    if (segments) {
        updateSegmentColors(getSegmentColor, objects, segments, segmentColorArray, cursor);
    }

    updateMeshBuffers(parent, localGeometry, cursor);
    if (segments && lines) {
        updateSegments(lines, segments, segmentArray, segmentColorArray, cursor);
    }
    cursor.initialized = true;
}

function useCursor(matrices: Float32Array, segments: Float32Array | undefined) {
    return useMemo(
        () => createInstanceCursor(segments?.length ?? 0),
        // Replacement backing buffers must initialize every active line instance.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [matrices, segments?.length]
    );
}

type Cursor = {
    count: number;
    previousCount: number;
    initialized: boolean;
    segmentSource: Float32Array;
    sourceChanged: boolean;
    matrixStart: number;
    matrixEnd: number;
    segmentStart: number;
    segmentEnd: number;
    colorStart: number;
    colorEnd: number;
    edgeStart: number;
    edgeEnd: number;
    segmentColorStart: number;
    segmentColorEnd: number;
};

// Each batch owns its cursor so counts and source snapshots survive between frames.
export function createInstanceCursor(segmentLength: number): Cursor {
    return {
        count: 0,
        previousCount: 0,
        initialized: false,
        segmentSource: new Float32Array(segmentLength),
        sourceChanged: false,
        matrixStart: Infinity,
        matrixEnd: 0,
        segmentStart: Infinity,
        segmentEnd: 0,
        colorStart: Infinity,
        colorEnd: 0,
        edgeStart: Infinity,
        edgeEnd: 0,
        segmentColorStart: Infinity,
        segmentColorEnd: 0,
    };
}

function initializeCursor(cursor: Cursor, count: number, segments: Float32Array | undefined) {
    cursor.previousCount = cursor.count;
    cursor.count = count;
    // The source array may be mutated in place, just like model colors.
    cursor.sourceChanged = segments ? updateFloat32Values(cursor.segmentSource, 0, segments) : false;
    cursor.matrixStart = Infinity;
    cursor.matrixEnd = 0;
    cursor.colorStart = Infinity;
    cursor.colorEnd = 0;
    cursor.edgeStart = Infinity;
    cursor.edgeEnd = 0;
    cursor.segmentStart = Infinity;
    cursor.segmentEnd = 0;
    cursor.segmentColorStart = Infinity;
    cursor.segmentColorEnd = 0;
}

function updateTransforms<T>(
    getTransform: TransformFunction<T>,
    objects: T[],
    matrices: Float32Array,
    segments: Float32Array | undefined,
    transformedSegments: Float32Array,
    cursor: Cursor
) {
    let matrixStart = cursor.matrixStart;
    let matrixEnd = cursor.matrixEnd;
    let segmentStart = cursor.segmentStart;
    let segmentEnd = cursor.segmentEnd;

    for (let i = 0; i < cursor.count; i++) {
        getTransform(objects[i], instanceMatrix, translation, euler, rotation, scale);
        const matrixChanged = updateFloat32Values(matrices, i * 16, instanceMatrix.elements);
        if (matrixChanged) {
            matrixStart = Math.min(matrixStart, i * 16);
            matrixEnd = (i + 1) * 16;
        }

        if (segments && (matrixChanged || cursor.sourceChanged || !cursor.initialized || i >= cursor.previousCount)) {
            const offset = i * segments.length;
            for (let j = 0; j < segments.length; j += 3) {
                segmentVector.fromArray(segments, j).applyMatrix4(instanceMatrix);
                segmentVector.toArray(transformedSegments, offset + j);
            }
            segmentStart = Math.min(segmentStart, offset);
            segmentEnd = offset + segments.length;
        }
    }

    cursor.matrixStart = matrixStart;
    cursor.matrixEnd = matrixEnd;
    cursor.segmentStart = segmentStart;
    cursor.segmentEnd = segmentEnd;
}

function updateColors<T>(
    getColor: FastInstancesProps<T>['getColor'],
    objects: T[],
    colors: Float32Array | undefined,
    cursor: Cursor
) {
    if (!getColor || !colors) return;
    let colorStart = cursor.colorStart;
    let colorEnd = cursor.colorEnd;

    for (let i = 0; i < cursor.count; i++) {
        if (!updateInstanceColor(colors, i * 3, getColor(objects[i], i))) continue;
        colorStart = Math.min(colorStart, i * 3);
        colorEnd = (i + 1) * 3;
    }

    cursor.colorStart = colorStart;
    cursor.colorEnd = colorEnd;
}

function updateShaderEdgeColors<T>(
    getShaderEdgeColor: FastInstancesProps<T>['getShaderEdgeColor'],
    objects: T[],
    shaderEdgeColors: Float32Array | undefined,
    cursor: Cursor
) {
    if (!getShaderEdgeColor || !shaderEdgeColors) return;
    let edgeStart = cursor.edgeStart;
    let edgeEnd = cursor.edgeEnd;

    for (let i = 0; i < cursor.count; i++) {
        if (!updateInstanceColor(shaderEdgeColors, i * 3, getShaderEdgeColor(objects[i], i))) continue;
        edgeStart = Math.min(edgeStart, i * 3);
        edgeEnd = (i + 1) * 3;
    }

    cursor.edgeStart = edgeStart;
    cursor.edgeEnd = edgeEnd;
}

function updateMeshBuffers(parent: InstancedMesh, geometry: BufferGeometry, cursor: Cursor) {
    parent.count = cursor.count;

    markInstanceBufferRange(parent.instanceMatrix, cursor.matrixStart, cursor.matrixEnd);
    if (parent.instanceColor) {
        markInstanceBufferRange(parent.instanceColor, cursor.colorStart, cursor.colorEnd);
    }

    const attribute = geometry.getAttribute('instanceEdgeColor');
    if (attribute instanceof InstancedBufferAttribute) {
        markInstanceBufferRange(attribute, cursor.edgeStart, cursor.edgeEnd);
    }

    // Raycasting refreshes these bounds lazily, including hover-only and context-menu-only batches.
    if (cursor.matrixEnd > cursor.matrixStart || cursor.count !== cursor.previousCount) parent.boundingSphere = null;
}

function updateSegmentColors<T>(
    getSegmentColor: FastInstancesProps<T>['getSegmentColor'],
    objects: T[],
    segments: Float32Array,
    segmentColors: Float32Array | undefined,
    cursor: Cursor
) {
    if (!getSegmentColor || !segmentColors || segments.length === 0) return;
    let segmentColorStart = cursor.segmentColorStart;
    let segmentColorEnd = cursor.segmentColorEnd;

    for (let i = 0; i < cursor.count; i++) {
        const color = getSegmentColor(objects[i], i);
        const offset = i * segments.length;
        // Every vertex in an instance has the same line color.
        if (!updateInstanceColor(segmentColors, offset, color)) continue;
        for (let j = 3; j < segments.length; j += 3) {
            segmentColors[offset + j] = segmentColors[offset];
            segmentColors[offset + j + 1] = segmentColors[offset + 1];
            segmentColors[offset + j + 2] = segmentColors[offset + 2];
        }
        segmentColorStart = Math.min(segmentColorStart, offset);
        segmentColorEnd = offset + segments.length;
    }

    cursor.segmentColorStart = segmentColorStart;
    cursor.segmentColorEnd = segmentColorEnd;
}

function updateSegments(
    lines: LineSegments2,
    segments: Float32Array,
    transformedSegments: Float32Array,
    segmentColors: Float32Array | undefined,
    cursor: Cursor
) {
    const geometry = lines.geometry;
    const positionAttribute = geometry.getAttribute('instanceStart');
    if (positionAttribute.array !== transformedSegments) {
        setSegments(geometry, transformedSegments);
        const attribute = geometry.getAttribute('instanceStart');
        if (attribute instanceof InterleavedBufferAttribute) attribute.data.setUsage(DynamicDrawUsage);
    } else if (positionAttribute instanceof InterleavedBufferAttribute) {
        markInstanceBufferRange(positionAttribute.data, cursor.segmentStart, cursor.segmentEnd);
    }
    // Hide unused capacity without clearing and uploading its vertices.
    geometry.instanceCount = cursor.count * (segments.length / 6);
    if (segmentColors) {
        const colorAttribute = geometry.getAttribute('instanceColorStart');
        if (colorAttribute?.array !== segmentColors) {
            setColors(geometry, segmentColors);
            const attribute = geometry.getAttribute('instanceColorStart');
            if (attribute instanceof InterleavedBufferAttribute) attribute.data.setUsage(DynamicDrawUsage);
        } else if (colorAttribute instanceof InterleavedBufferAttribute) {
            markInstanceBufferRange(colorAttribute.data, cursor.segmentColorStart, cursor.segmentColorEnd);
        }
    }
    if (lines.material.dashed && (cursor.segmentEnd > cursor.segmentStart || cursor.count !== cursor.previousCount)) {
        lines.computeLineDistances();
    }
}

// Creates a local copy of the buffer geometry to apply shader edge colors to, if necessary --
// this allows us to avoid modifying the original geometry where we can, but still avoid the
// overhead of copying buffer attributes.
function useLocalGeometry(geometry: BufferGeometry, shaderEdgeColors: Float32Array | undefined) {
    return useMemo(() => {
        if (!shaderEdgeColors) return geometry;
        const wrapper = new BufferGeometry();
        for (const key of Object.keys(geometry.attributes)) {
            wrapper.setAttribute(key, geometry.getAttribute(key));
        }
        if (geometry.index) wrapper.setIndex(geometry.index);
        for (const group of geometry.groups) {
            wrapper.addGroup(group.start, group.count, group.materialIndex);
        }
        const attr = new InstancedBufferAttribute(shaderEdgeColors, 3);
        attr.setUsage(DynamicDrawUsage);
        wrapper.setAttribute('instanceEdgeColor', attr);
        return wrapper;
    }, [geometry, shaderEdgeColors]);
}

function useTempColors() {
    return useMemo<Point3[]>(
        () => [
            [0, 0, 0],
            [0, 0, 0],
        ],
        []
    );
}

type IMouseEvent = {
    clientX: number;
    clientY: number;
};

function distanceToEvent(ref: React.RefObject<ThreeEvent<PointerEvent> | undefined>, e: IMouseEvent) {
    if (!ref.current) return Infinity;
    return Math.hypot(ref.current.clientX - e.clientX, ref.current.clientY - e.clientY);
}

// Compare at the precision actually rendered. Comparing a Float32 buffer with a
// double-precision transform directly makes unchanged matrices look dirty.
function updateFloat32Values(target: Float32Array, offset: number, values: ArrayLike<number>) {
    let changed = false;
    for (let index = 0; index < values.length; index++) {
        const value = Math.fround(values[index]);
        if (target[offset + index] === value) continue;
        target[offset + index] = value;
        changed = true;
    }
    return changed;
}

function updateInstanceColor(target: Float32Array, offset: number, color: Color) {
    const red = Math.fround(color.r);
    const green = Math.fround(color.g);
    const blue = Math.fround(color.b);
    if (target[offset] === red && target[offset + 1] === green && target[offset + 2] === blue) return false;
    target[offset] = red;
    target[offset + 1] = green;
    target[offset + 2] = blue;
    return true;
}

function markInstanceBufferRange(attribute: BufferAttribute | InterleavedBuffer, start: number, end: number) {
    if (end <= start) return;
    // Preserve pending writes if a hidden object hasn't been uploaded yet.
    for (const range of attribute.updateRanges) {
        start = Math.min(start, range.start);
        end = Math.max(end, range.start + range.count);
    }
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(start, end - start);
    attribute.needsUpdate = true;
}
