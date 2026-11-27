// GH Graph Mapper graph types.

export type Point2 = readonly [number, number];

/**
 * Graph Mapper "Bezier" graph through four control points (x must be monotonic in u). GH
 * intersects the curve with the vertical line x = t (1e-6 tolerance); this bisects instead, so
 * values agree to about 1e-6. Inputs outside [x0, x3] clamp to the end values.
 */
export function bezierGraph(controls: readonly [Point2, Point2, Point2, Point2]): (t: number) => number {
    const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = controls;
    const bez = (a: number, b: number, c: number, d: number, u: number) => {
        const v = 1 - u;
        return v * v * v * a + 3 * v * v * u * b + 3 * v * u * u * c + u * u * u * d;
    };
    return t => {
        if (t <= x0) return y0;
        if (t >= x3) return y3;
        let lo = 0;
        let hi = 1;
        for (let i = 0; i < 52; i++) {
            const mid = 0.5 * (lo + hi);
            if (bez(x0, x1, x2, x3, mid) < t) lo = mid;
            else hi = mid;
        }
        return bez(y0, y1, y2, y3, 0.5 * (lo + hi));
    };
}

/**
 * `bezierGraph` for hot loops (a million calls): a 1024-step table of the curve brackets u, then
 * Newton steps finish it. Agrees with the bisection to about 1e-15.
 */
export function fastBezierGraph(controls: readonly [Point2, Point2, Point2, Point2]): (t: number) => number {
    const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = controls;
    const bez = (a: number, b: number, c: number, d: number, u: number) => {
        const v = 1 - u;
        return v * v * v * a + 3 * v * v * u * b + 3 * v * u * u * c + u * u * u * d;
    };
    const dbez = (a: number, b: number, c: number, d: number, u: number) => {
        const v = 1 - u;
        return 3 * (v * v * (b - a) + 2 * v * u * (c - b) + u * u * (d - c));
    };
    const N = 1024;
    const xs = Float64Array.from({ length: N + 1 }, (_, i) => bez(x0, x1, x2, x3, i / N));
    return t => {
        if (t <= x0) return y0;
        if (t >= x3) return y3;
        let lo = 0, hi = N;
        while (hi - lo > 1) {
            const mid = (lo + hi) >> 1;
            if (xs[mid] < t) lo = mid;
            else hi = mid;
        }
        let u = (lo + (t - xs[lo]) / (xs[hi] - xs[lo])) / N;
        for (let i = 0; i < 4; i++) u = Math.min(hi / N, Math.max(lo / N, u - (bez(x0, x1, x2, x3, u) - t) / dbez(x0, x1, x2, x3, u)));
        return bez(y0, y1, y2, y3, u);
    };
}

/**
 * Graph Mapper "Conic" graph with control point (cx, cy): GH builds a rational quadratic from
 * (0,0) through weighted (0,1) to (1,1), mirrored in the y = x diagonal when cx > cy, and
 * intersects it with the vertical line x = t. Bisected here, so values agree to about 1e-9.
 */
export function conicGraph(cx: number, cy: number): (t: number) => number {
    if (cx === cy) return t => Math.min(Math.max(t, 0), 1);
    const mirrored = cx > cy;
    let x = mirrored ? 1 - cx : cx;
    let y = mirrored ? 1 - cy : cy;
    // Weight of the middle control point (GH_ConicGraph.FitConic).
    let w: number;
    if (x <= 0 || x >= 1 || y <= 0 || y >= 1) w = 1e6;
    else {
        const a = 1 - y, b = y - x, c = x;
        const k = (2 * c) / b;
        const e = a - c;
        if (e === 0) w = b / (2 * c);
        else {
            const w1 = k * (e / (-c - Math.sqrt(a * c))) - k;
            const w2 = k * (e / (-c + Math.sqrt(a * c))) - k;
            w = w1 >= 0 ? 1 / w1 : 1 / w2;
        }
    }
    // Rational quadratic Bezier P0 = (0,0), P1 = (0,1) with weight w, P2 = (1,1); mirrored swaps x and y.
    const at = (u: number): [number, number] => {
        const b0 = (1 - u) * (1 - u), b1 = 2 * u * (1 - u) * w, b2 = u * u;
        const d = b0 + b1 + b2;
        const px = b2 / d, py = (b1 + b2) / d;
        return mirrored ? [py, px] : [px, py];
    };
    return t => {
        if (t <= 0) return 0;
        if (t >= 1) return 1;
        if (cy < 1e-6 || cx > 1 - 1e-6) return 0;
        if (cx < 1e-6 || cy > 1 - 1e-6) return 1;
        let lo = 0, hi = 1;
        for (let i = 0; i < 60; i++) {
            const mid = 0.5 * (lo + hi);
            if (at(mid)[0] < t) lo = mid;
            else hi = mid;
        }
        return at(0.5 * (lo + hi))[1];
    };
}
