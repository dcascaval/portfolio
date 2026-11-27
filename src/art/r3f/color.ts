import { Color, SRGBColorSpace } from 'three';
import type { ColorArray } from './types';

function srgbToLinear(c: number) {
    return c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4);
}

// Copy an sRGB colour array (0..1 floats or 0..255 bytes) into a new linear Float32Array, which is
// what three.js expects in vertex / instance colour attributes.
export function toLinearRGB(colors: ColorArray): Float32Array {
    const out = new Float32Array(colors.length);
    if (colors instanceof Uint8Array || colors instanceof Uint8ClampedArray) {
        // Byte colours: table lookup (large link/segment arrays are converted on every change).
        const lut = byteToLinear();
        for (let i = 0; i < colors.length; i++) out[i] = lut[colors[i]];
        return out;
    }
    for (let i = 0; i < colors.length; i++) out[i] = srgbToLinear(colors[i]);
    return out;
}

let byteLut: Float32Array | undefined;
function byteToLinear(): Float32Array {
    return (byteLut ??= Float32Array.from({ length: 256 }, (_, i) => srgbToLinear(i / 255)));
}

// Read the i-th sRGB triplet of a colour array into `target` (converting to linear).
export function readColor(colors: ColorArray, i: number, target: Color): Color {
    const scale = colors instanceof Uint8Array || colors instanceof Uint8ClampedArray ? 1 / 255 : 1;
    return target.setRGB(colors[i * 3] * scale, colors[i * 3 + 1] * scale, colors[i * 3 + 2] * scale, SRGBColorSpace);
}
