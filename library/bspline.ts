// Non-rational B-spline curves in Rhino's layout (knot count = points + degree - 1, no repeated
// end knots), with derivatives, arc length, equal-length division and periodic interpolation.

export type BSpline = {
    degree: number;
    /** Rhino-style knots: `points/3 + degree - 1` values. The domain is [knots[degree-1], knots[n-1]]. */
    knots: Float64Array;
    /** Control points, flat xyz. */
    points: Float64Array;
};

export function domain(c: BSpline): [number, number] {
    const n = c.points.length / 3;
    return [c.knots[c.degree - 1], c.knots[n - 1]];
}

/**
 * Point and derivatives up to `order` (0..2) at `t`, written to `out` as
 * [x, y, z, dx, dy, dz, ddx, ddy, ddz]. Parameters outside the domain extrapolate the end spans.
 */
export function evaluate(c: BSpline, t: number, order = 0, out: Float64Array = new Float64Array(9)): Float64Array {
    const p = c.degree;
    const n = c.points.length / 3;
    const k = c.knots;
    // Span s: k[s] <= t < k[s+1] with s in [p-1, n-2] (Rhino indices).
    let lo = p - 1;
    let hi = n - 2;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (k[mid] <= t) lo = mid;
        else hi = mid - 1;
    }
    const s = lo;
    // Knot accessor in standard (clamped-padded) indexing: U[i] = k[i-1].
    const U = (i: number) => k[Math.min(Math.max(i - 1, 0), k.length - 1)];
    const span = s + 1; // standard span index
    const ders = basisDerivatives(span, t, p, U, order);
    out.fill(0);
    for (let d = 0; d <= order; d++) {
        for (let j = 0; j <= p; j++) {
            const ci = (span - p + j) * 3;
            const w = ders[d][j];
            out[d * 3] += w * c.points[ci];
            out[d * 3 + 1] += w * c.points[ci + 1];
            out[d * 3 + 2] += w * c.points[ci + 2];
        }
    }
    return out;
}

// Piegl & Tiller A2.3: nonzero basis functions and their derivatives at u in standard span `i`.
// Work arrays, reused across calls (sized for the largest degree seen).
let work = { p: -1, ndu: [] as Float64Array[], left: new Float64Array(0), right: new Float64Array(0), ders: [] as Float64Array[], a: [] as Float64Array[] };

function basisDerivatives(i: number, u: number, p: number, U: (i: number) => number, n: number): Float64Array[] {
    if (work.p !== p) {
        const row = () => new Float64Array(p + 1);
        work = { p, ndu: Array.from({ length: p + 1 }, row), left: row(), right: row(), ders: Array.from({ length: 3 }, row), a: [row(), row()] };
    }
    const { ndu, left, right, ders, a } = work;
    ndu[0][0] = 1;
    for (let j = 1; j <= p; j++) {
        left[j] = u - U(i + 1 - j);
        right[j] = U(i + j) - u;
        let saved = 0;
        for (let r = 0; r < j; r++) {
            ndu[j][r] = right[r + 1] + left[j - r];
            const tmp = ndu[r][j - 1] / ndu[j][r];
            ndu[r][j] = saved + right[r + 1] * tmp;
            saved = left[j - r] * tmp;
        }
        ndu[j][j] = saved;
    }
    for (let j = 0; j <= p; j++) ders[0][j] = ndu[j][p];
    for (let r = 0; r <= p; r++) {
        let s1 = 0;
        let s2 = 1;
        a[0][0] = 1;
        for (let k = 1; k <= n; k++) {
            let d = 0;
            const rk = r - k;
            const pk = p - k;
            if (r >= k) {
                a[s2][0] = a[s1][0] / ndu[pk + 1][rk];
                d = a[s2][0] * ndu[rk][pk];
            }
            const j1 = rk >= -1 ? 1 : -rk;
            const j2 = r - 1 <= pk ? k - 1 : p - r;
            for (let j = j1; j <= j2; j++) {
                a[s2][j] = (a[s1][j] - a[s1][j - 1]) / ndu[pk + 1][rk + j];
                d += a[s2][j] * ndu[rk + j][pk];
            }
            if (r <= pk) {
                a[s2][k] = -a[s1][k - 1] / ndu[pk + 1][r];
                d += a[s2][k] * ndu[r][pk];
            }
            ders[k][r] = d;
            [s1, s2] = [s2, s1];
        }
    }
    let f = p;
    for (let k = 1; k <= n; k++) {
        for (let j = 0; j <= p; j++) ders[k][j] *= f;
        f *= p - k;
    }
    return ders;
}

/** Unit tangent at t. */
export function tangentAt(c: BSpline, t: number, out: number[] = [0, 0, 0]): number[] {
    const e = evaluate(c, t, 1, scratch);
    const l = Math.hypot(e[3], e[4], e[5]);
    out[0] = e[3] / l;
    out[1] = e[4] / l;
    out[2] = e[5] / l;
    return out;
}

/** Curvature vector (direction to the centre of curvature, length 1/radius) at t, as RhinoCommon's CurvatureAt. */
export function curvatureAt(c: BSpline, t: number): { point: number[]; tangent: number[]; curvature: number[] } {
    const e = evaluate(c, t, 2, scratch);
    const d1 = [e[3], e[4], e[5]];
    const d2 = [e[6], e[7], e[8]];
    const l2 = d1[0] * d1[0] + d1[1] * d1[1] + d1[2] * d1[2];
    const l = Math.sqrt(l2);
    const T = d1.map(v => v / l);
    const dot = d2[0] * T[0] + d2[1] * T[1] + d2[2] * T[2];
    return { point: [e[0], e[1], e[2]], tangent: T, curvature: d2.map((v, i) => (v - dot * T[i]) / l2) };
}

const scratch = new Float64Array(9);

// 8-point Gauss–Legendre on [-1, 1].
const GX = [-0.9602898564975363, -0.7966664774136267, -0.525532409916329, -0.1834346424956498, 0.1834346424956498, 0.525532409916329, 0.7966664774136267, 0.9602898564975363];
const GW = [0.1012285362903763, 0.2223810344533745, 0.3137066458778873, 0.362683783378362, 0.362683783378362, 0.3137066458778873, 0.2223810344533745, 0.1012285362903763];

function speedIntegral(c: BSpline, a: number, b: number): number {
    const h = (b - a) / 2;
    const m = (a + b) / 2;
    let s = 0;
    for (let i = 0; i < 8; i++) {
        const e = evaluate(c, m + h * GX[i], 1, scratch);
        s += GW[i] * Math.hypot(e[3], e[4], e[5]);
    }
    return s * h;
}

/** Arc length between parameters a < b (Gauss–Legendre per knot span). */
export function arcLength(c: BSpline, a: number, b: number): number {
    let s = 0;
    let t = a;
    for (const k of c.knots) {
        if (k <= t) continue;
        if (k >= b) break;
        s += speedIntegral(c, t, k);
        t = k;
    }
    return s + speedIntegral(c, t, b);
}

/**
 * Parameters splitting the curve into `count` pieces of equal arc length (RhinoCommon
 * DivideByCount with ends included). A closed curve gives `count` parameters (the end is the
 * start), an open one `count + 1`.
 */
export function divideByCount(c: BSpline, count: number, closed: boolean): Float64Array {
    const [t0, t1] = domain(c);
    // Distinct knot spans inside the domain, each integrated in 4 sub-intervals.
    const breaks: number[] = [];
    for (const k of c.knots) if (k >= t0 && k <= t1 && (breaks.length === 0 || k > breaks[breaks.length - 1])) breaks.push(k);
    const cuts: number[] = [];
    for (let i = 0; i + 1 < breaks.length; i++) for (let j = 0; j < 4; j++) cuts.push(breaks[i] + ((breaks[i + 1] - breaks[i]) * j) / 4);
    cuts.push(t1);
    const cum = new Float64Array(cuts.length);
    for (let i = 1; i < cuts.length; i++) cum[i] = cum[i - 1] + speedIntegral(c, cuts[i - 1], cuts[i]);
    const total = cum[cum.length - 1];
    const n = closed ? count : count + 1;
    const out = new Float64Array(n);
    let seg = 0;
    for (let i = 0; i < n; i++) {
        const target = (total * i) / count;
        if (i === 0) {
            out[i] = t0;
            continue;
        }
        if (i === count) {
            out[i] = t1;
            continue;
        }
        while (cum[seg + 1] < target) seg++;
        // Newton on the arc length within [cuts[seg], cuts[seg+1]], bracketed.
        let a = cuts[seg];
        let b = cuts[seg + 1];
        let t = a + ((target - cum[seg]) / (cum[seg + 1] - cum[seg])) * (b - a);
        for (let it = 0; it < 50; it++) {
            const f = cum[seg] + speedIntegral(c, cuts[seg], t) - target;
            if (Math.abs(f) < 1e-12 * total) break;
            if (f > 0) b = t;
            else a = t;
            const e = evaluate(c, t, 1, scratch);
            let next = t - f / Math.hypot(e[3], e[4], e[5]);
            if (!(next > a && next < b)) next = (a + b) / 2;
            t = next;
        }
        out[i] = t;
    }
    return out;
}

/**
 * Closed periodic cubic through `points` (flat xyz) with chord-length knots, reparameterized to
 * [0, 1]: Rhino's Curve.CreateInterpolatedCurve with CurveKnotStyle.ChordPeriodic (GH Interpolate
 * with Periodic = true, KnotStyle = 1). Point i sits at the knot parameter of its cumulative chord.
 */
export function interpolatePeriodic(points: ArrayLike<number>): BSpline {
    const n = points.length / 3;
    const p = 3;
    // Normalized cumulative chord lengths, including the closing chord.
    const u = new Float64Array(n + 1);
    for (let i = 1; i <= n; i++) {
        const a = (i - 1) * 3;
        const b = (i % n) * 3;
        u[i] = u[i - 1] + Math.hypot(points[b] - points[a], points[b + 1] - points[a + 1], points[b + 2] - points[a + 2]);
    }
    const total = u[n];
    for (let i = 0; i <= n; i++) u[i] /= total;
    u[n] = 1;
    // Periodic Rhino knots: k[2 + i] = u[i] for i in 0..n, extended by the period at both ends.
    const knots = new Float64Array(n + p + p - 1);
    for (let i = 0; i <= n; i++) knots[2 + i] = u[i];
    knots[0] = u[n - 2] - 1;
    knots[1] = u[n - 1] - 1;
    knots[n + 3] = 1 + u[1];
    knots[n + 4] = 1 + u[2];
    // Point i = sum_j N_j(u_i) P_j over the n + 3 wrapped control points; solve the n x n
    // cyclic system for the distinct points (P_{j+n} = P_j).
    const curve: BSpline = { degree: p, knots, points: new Float64Array((n + p) * 3) };
    const A = Array.from({ length: n }, () => new Float64Array(n));
    for (let j = 0; j < n + p; j++) {
        curve.points.fill(0);
        curve.points[j * 3] = 1;
        for (let i = 0; i < n; i++) A[i][j % n] += evaluate(curve, u[i], 0, scratch)[0];
    }
    const rhs = [0, 1, 2].map(k => Float64Array.from({ length: n }, (_, i) => points[i * 3 + k]));
    const sol = solveDense(A, rhs);
    for (let j = 0; j < n + p; j++) for (let k = 0; k < 3; k++) curve.points[j * 3 + k] = sol[k][j % n];
    return curve;
}

// Gaussian elimination with partial pivoting, several right-hand sides.
function solveDense(A: Float64Array[], rhs: Float64Array[]): Float64Array[] {
    const n = A.length;
    const M = A.map(r => Float64Array.from(r));
    const B = rhs.map(r => Float64Array.from(r));
    for (let c = 0; c < n; c++) {
        let piv = c;
        for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
        [M[c], M[piv]] = [M[piv], M[c]];
        for (const b of B) [b[c], b[piv]] = [b[piv], b[c]];
        for (let r = c + 1; r < n; r++) {
            const f = M[r][c] / M[c][c];
            if (f === 0) continue;
            for (let k = c; k < n; k++) M[r][k] -= f * M[c][k];
            for (const b of B) b[r] -= f * b[c];
        }
    }
    return B.map(b => {
        const x = new Float64Array(n);
        for (let r = n - 1; r >= 0; r--) {
            let s = b[r];
            for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
            x[r] = s / M[r][r];
        }
        return x;
    });
}
