// 4×4 transforms as RhinoCommon builds them (row-major, acting on column vectors), and the
// world-axis bounding box of a transformed float32 point set (a Rhino mesh).

/** Row-major 4×4 matrix, 16 numbers. */
export type Xform = Float64Array;

/** GH Rotate / Transform.Rotation: `degrees` about the unit `axis` through `center`. */
export function rotation(axis: ArrayLike<number>, center: ArrayLike<number>, degrees: number): Xform {
    const t = (degrees * Math.PI) / 180;
    const c = Math.cos(t), s = Math.sin(t), k = 1 - c;
    const [x, y, z] = [axis[0], axis[1], axis[2]];
    const r = [
        [c + x * x * k, x * y * k - z * s, x * z * k + y * s],
        [y * x * k + z * s, c + y * y * k, y * z * k - x * s],
        [z * x * k - y * s, z * y * k + x * s, c + z * z * k],
    ];
    const m = new Float64Array(16);
    for (let i = 0; i < 3; i++) {
        m.set(r[i], i * 4);
        m[i * 4 + 3] = center[i] - (r[i][0] * center[0] + r[i][1] * center[1] + r[i][2] * center[2]);
    }
    m[15] = 1;
    return m;
}

/** `a · b`: apply `b` first, then `a`. GH Compound of [T0, T1, T2] is T2 · T1 · T0. */
export function multiply(a: Xform, b: Xform): Xform {
    const m = new Float64Array(16);
    for (let i = 0; i < 4; i++)
        for (let j = 0; j < 4; j++) {
            let v = 0;
            for (let k = 0; k < 4; k++) v += a[i * 4 + k] * b[k * 4 + j];
            m[i * 4 + j] = v;
        }
    return m;
}

/**
 * Volume of the world-axis bounding box of `points` (flat xyz) after the affine transform `m`.
 * Each transformed coordinate is rounded to float32, as Rhino stores transformed mesh vertices,
 * which is what rhinoscriptsyntax's TransformObject + BoundingBox measure.
 */
export function transformedBoxVolume(points: ArrayLike<number>, m: Xform): number {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < points.length; i += 3) {
        const px = points[i], py = points[i + 1], pz = points[i + 2];
        const x = Math.fround(m[0] * px + m[1] * py + m[2] * pz + m[3]);
        const y = Math.fround(m[4] * px + m[5] * py + m[6] * pz + m[7]);
        const z = Math.fround(m[8] * px + m[9] * py + m[10] * pz + m[11]);
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        if (z < z0) z0 = z;
        if (z > z1) z1 = z;
    }
    return (x1 - x0) * (y1 - y0) * (z1 - z0);
}
