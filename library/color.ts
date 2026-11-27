// Colour conversions as RhinoCommon performs them. Colours are sRGB bytes (0..255), like
// System.Drawing.Color.

import { roundEven } from './math';

export type Rgb = [number, number, number];

function hueToRgb(v1: number, v2: number, h: number): number {
    if (h < 0) h += 1;
    if (h > 1) h -= 1;
    if (6 * h < 1) return v1 + (v2 - v1) * 6 * h;
    if (2 * h < 1) return v2;
    if (3 * h < 2) return v1 + (v2 - v1) * 6 * (2 / 3 - h);
    return v1;
}

const toByte = (x: number) => roundEven(Math.min(Math.max(x, 0), 1) * 255);

/**
 * GH "Colour HSL" (RhinoCommon `ColorHSL` → `System.Drawing.Color`). All inputs in [0, 1];
 * hue wraps like the component does.
 */
export function hslToRgb(h: number, s: number, l: number, out: Rgb = [0, 0, 0]): Rgb {
    if (h < 0 || h > 1) h %= 1;
    if (h < 0) h += 1;
    h = Math.fround(h); // ColorHSL stores hue as float32
    if (s === 0) {
        out[0] = out[1] = out[2] = toByte(l);
        return out;
    }
    const v2 = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const v1 = 2 * l - v2;
    out[0] = toByte(hueToRgb(v1, v2, h + 1 / 3));
    out[1] = toByte(hueToRgb(v1, v2, h));
    out[2] = toByte(hueToRgb(v1, v2, h - 1 / 3));
    return out;
}

/** GH Average of two colours: per channel `Math.Round((a + b) / 2)`. */
export function averageByte(a: number, b: number): number {
    return roundEven((a + b) / 2);
}
