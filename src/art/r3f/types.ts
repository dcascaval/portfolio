// Plain geometry data shared between `library/` functions and the render components.
// Rhino/Grasshopper conventions: Z is up, colours are sRGB.

export type Point3 = [number, number, number];

// RGB triplets, either 0..1 floats (Float32Array / number[]) or 0..255 bytes (Uint8Array,
// e.g. straight from Rhino's System.Drawing.Color). Values are sRGB; the components convert
// to linear before upload so the screen colour matches the GH preview.
export type ColorArray = Float32Array | Uint8Array | Uint8ClampedArray | number[];
