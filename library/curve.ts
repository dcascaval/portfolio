// Interpolated curves (GH "Interpolate" / RhinoCommon Curve.CreateInterpolatedCurve).

export type Vec3 = [number, number, number];

export type InterpolatedCurve = {
    /** Total chord length; the curve's own domain is [0, length]. */
    readonly length: number;
    /** Point at a normalized parameter in [0, 1] (GH Evaluate Curve with a reparameterized curve). */
    pointAt(t: number, out?: Vec3): Vec3;
};

/**
 * Cubic curve through `points` (flat xyz) with chord-length parameters, like Rhino's degree-3
 * interpolation with chord knots: an n+2 control-point cubic B-spline with simple knots at the
 * data parameters, i.e. a C2 cubic spline. Its end tangents (checked against a Rhino 9 capture)
 * are unit vectors along the derivative of the parabola through the first/last three points.
 * Agrees with Rhino to about 1e-9 (different floating-point operation order).
 */
export function interpolatedCurve(points: ArrayLike<number>): InterpolatedCurve {
    const n = Math.floor(points.length / 3);
    if (n === 0) throw new Error('interpolatedCurve: no points');
    const knots = new Float64Array(n);
    for (let i = 1; i < n; i++) {
        const dx = points[i * 3] - points[i * 3 - 3];
        const dy = points[i * 3 + 1] - points[i * 3 - 2];
        const dz = points[i * 3 + 2] - points[i * 3 - 1];
        knots[i] = knots[i - 1] + Math.sqrt(dx * dx + dy * dy + dz * dz);
    }
    const length = knots[n - 1];
    const coords = [0, 1, 2].map(k => Float64Array.from({ length: n }, (_, i) => points[i * 3 + k]));
    const [d0, d1] = endTangents(points, knots);
    const second = coords.map((y, k) => clampedSplineSecondDerivatives(knots, y, d0[k], d1[k]));

    return {
        length,
        pointAt(t, out = [0, 0, 0]) {
            if (n === 1 || length === 0) {
                out[0] = coords[0][0];
                out[1] = coords[1][0];
                out[2] = coords[2][0];
                return out;
            }
            const s = Math.min(Math.max(t, 0), 1) * length;
            // Last knot interval with knots[i] <= s.
            let lo = 0;
            let hi = n - 1;
            while (hi - lo > 1) {
                const mid = (lo + hi) >> 1;
                if (knots[mid] <= s) lo = mid;
                else hi = mid;
            }
            const h = knots[hi] - knots[lo];
            const a = (knots[hi] - s) / h;
            const b = (s - knots[lo]) / h;
            for (let k = 0; k < 3; k++) {
                const y = coords[k];
                const m = second[k];
                out[k] = a * y[lo] + b * y[hi] + (((a * a * a - a) * m[lo] + (b * b * b - b) * m[hi]) * h * h) / 6;
            }
            return out;
        },
    };
}

// Unit tangents at both ends: derivative of the parabola through the first (last) three points
// (a straight line when there are only two).
function endTangents(p: ArrayLike<number>, t: Float64Array): [Vec3, Vec3] {
    const n = t.length;
    const at = (i: number, k: number) => p[i * 3 + k];
    const unit = (v: Vec3): Vec3 => {
        const l = Math.hypot(v[0], v[1], v[2]);
        return l > 0 ? [v[0] / l, v[1] / l, v[2] / l] : [0, 0, 0];
    };
    if (n < 3) {
        const v: Vec3 = n === 2 ? [at(1, 0) - at(0, 0), at(1, 1) - at(0, 1), at(1, 2) - at(0, 2)] : [0, 0, 0];
        return [unit(v), unit(v)];
    }
    const parabola = (i0: number, i1: number, i2: number): Vec3 => {
        // Derivative at t[i0] of the quadratic through points i0, i1, i2.
        const a = t[i1] - t[i0];
        const b = t[i2] - t[i0];
        const w0 = -(a + b) / (a * b), w1 = b / (a * (b - a)), w2 = -a / (b * (b - a));
        return [0, 1, 2].map(k => w0 * at(i0, k) + w1 * at(i1, k) + w2 * at(i2, k)) as Vec3;
    };
    return [unit(parabola(0, 1, 2)), unit(parabola(n - 1, n - 2, n - 3))];
}

// Second derivatives at the knots of the C2 cubic spline through (x[i], y[i]) with end slopes
// s0 and s1 (tridiagonal system, Thomas algorithm).
function clampedSplineSecondDerivatives(x: Float64Array, y: Float64Array, s0: number, s1: number): Float64Array {
    const n = x.length;
    const m = new Float64Array(n);
    if (n < 2) return m;
    const sub = new Float64Array(n), diag = new Float64Array(n), sup = new Float64Array(n), rhs = new Float64Array(n);
    const h0 = x[1] - x[0], hn = x[n - 1] - x[n - 2];
    diag[0] = 2 * h0; sup[0] = h0; rhs[0] = 6 * ((y[1] - y[0]) / h0 - s0);
    for (let i = 1; i < n - 1; i++) {
        const a = x[i] - x[i - 1], b = x[i + 1] - x[i];
        sub[i] = a; diag[i] = 2 * (a + b); sup[i] = b;
        rhs[i] = 6 * ((y[i + 1] - y[i]) / b - (y[i] - y[i - 1]) / a);
    }
    sub[n - 1] = hn; diag[n - 1] = 2 * hn; rhs[n - 1] = 6 * (s1 - (y[n - 1] - y[n - 2]) / hn);
    for (let i = 1; i < n; i++) {
        const w = sub[i] / diag[i - 1];
        diag[i] -= w * sup[i - 1];
        rhs[i] -= w * rhs[i - 1];
    }
    m[n - 1] = rhs[n - 1] / diag[n - 1];
    for (let i = n - 2; i >= 0; i--) m[i] = (rhs[i] - sup[i] * m[i + 1]) / diag[i];
    return m;
}
