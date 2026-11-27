// Number conventions of RhinoCommon / Grasshopper.

/** GH's double→int conversion for integer inputs: `Math.Round(x, MidpointRounding.AwayFromZero)`. */
export function roundAway(x: number): number {
    return Math.sign(x) * Math.floor(Math.abs(x) + 0.5);
}

/** .NET `Math.Round(x)` / `Convert.ToInt32(double)`: round half to even (banker's rounding). */
export function roundEven(x: number): number {
    const r = Math.round(x); // half up
    return r - x === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

export function clamp(x: number, lo: number, hi: number): number {
    return Math.min(Math.max(x, lo), hi);
}

/** `Interval.ParameterAt(t)`. */
export function lerp(t0: number, t1: number, t: number): number {
    return (1 - t) * t0 + t * t1;
}
