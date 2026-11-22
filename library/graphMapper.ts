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
