// Generic render components for art scenes. Scenes pass plain data from `@lib/...` functions.
export { Points, type PointsProps } from './Points';
export { Segments, type SegmentsProps } from './Segments';
export { ColoredMesh, buildMesh, type ColoredMeshProps } from './ColoredMesh';
export { Boxes, type BoxesProps } from './Boxes';
export { FastLine, type FastLineProps } from './FastLine';
export { FastInstances, type TransformFunction } from './FastInstances';
export { toLinearRGB, readColor } from './color';
export type { Point3, ColorArray } from './types';
