// GH Proximity 3D: the K nearest neighbours of every point. Neighbour distances per slot match
// GH; exact distance ties (common on grids) are ordered by point index rather than by GH's
// octree visit order.

import { Octree } from './octree';

export type ProximityOptions = {
    /** Neighbours per point (GH "Group"), at least 1. */
    maxCount: number;
    /** Neighbours closer than this are skipped. */
    minDist?: number;
    /** Neighbours farther than this are skipped. */
    maxDist?: number;
};

/** Neighbour lists in CSR form: neighbours of point i are `indices[offsets[i] .. offsets[i+1]]`, nearest first. */
export type Neighbours = { offsets: Int32Array; indices: Int32Array };

/** K nearest neighbours of every point in `points` (flat xyz), excluding the point itself. */
export function proximity3d(points: ArrayLike<number>, { maxCount, minDist = 0, maxDist = Infinity }: ProximityOptions): Neighbours {
    const { offsets, indices } = Octree.fromPoints(points).kNearestAll(Math.max(1, Math.floor(maxCount)), { minDist, maxDist });
    return { offsets, indices };
}
