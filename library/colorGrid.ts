// A small grid of colour samples looked up bilinearly: a stand-in for GH's Image Sampler when the
// image is smooth (a blurred photo used as a 2D gradient). Rows run from v = 0 (the image's bottom
// edge, as GH samples it) to v = 1.

import type { Rgb } from './color';

export type ColorGrid = {
    /** Samples across (u) and up (v), nodes at i / (nu - 1), j / (nv - 1). */
    nu: number;
    nv: number;
    /** sRGB bytes, row-major from the bottom row: node (i, j) at (j * nu + i) * 3. */
    rgb: Uint8Array;
};

/** Parses `nu * nv` concatenated `rrggbb` hex colours, bottom row first. */
export function colorGridFromHex(nu: number, nv: number, hex: string): ColorGrid {
    const rgb = new Uint8Array(nu * nv * 3);
    for (let i = 0; i < rgb.length; i++) rgb[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    return { nu, nv, rgb };
}

/**
 * Colour at (u, v), bilinear between nodes, as floats 0..255. Outside [0, 1] it wraps like GH's
 * default sampler wrap (System.Drawing TileFlipX): u mirrors on every other tile, v repeats.
 */
export function sampleColorGrid(g: ColorGrid, u: number, v: number, out: Rgb = [0, 0, 0]): Rgb {
    const tile = Math.floor(u);
    u -= tile;
    if (tile % 2 !== 0) u = 1 - u;
    v -= Math.floor(v);
    const x = u * (g.nu - 1), y = v * (g.nv - 1);
    const i = Math.min(Math.floor(x), g.nu - 2), j = Math.min(Math.floor(y), g.nv - 2);
    const fx = x - i, fy = y - j;
    const a = (j * g.nu + i) * 3, b = a + 3, c = a + g.nu * 3, d = c + 3;
    for (let k = 0; k < 3; k++) {
        out[k] = (g.rgb[a + k] * (1 - fx) + g.rgb[b + k] * fx) * (1 - fy) + (g.rgb[c + k] * (1 - fx) + g.rgb[d + k] * fx) * fy;
    }
    return out;
}
