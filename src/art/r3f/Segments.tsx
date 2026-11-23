import { useMemo } from 'react';
import type { ColorRepresentation } from 'three';
import { Color } from 'three';
import { FastLine } from './FastLine';
import type { LineDepthBiasOptions } from './line-depth-bias';
import { toLinearRGB } from './color';
import type { ColorArray, Point3 } from './types';

export type SegmentsProps = {
    // 6 floats per segment (x0,y0,z0, x1,y1,z1), or a polyline as Point3[].
    segments: Float32Array | Point3[];
    // sRGB colours: 3 per segment (flat) or 6 per segment (per vertex, blended along the segment).
    colors?: ColorArray;
    // Uniform colour when `colors` is absent.
    color?: ColorRepresentation;
    // Screen-space width in CSS px.
    width?: number;
    // Uniform opacity; multiplies `alphas` when both are given.
    opacity?: number;
    // Per-segment alpha, 0..1: 1 float per segment (flat) or 2 per segment (per vertex, blended
    // along the segment). Makes the lines translucent (depthWrite off), so they never hide each
    // other; opaque scene geometry still occludes them. Works with `colors` or uniform `color`.
    alphas?: Float32Array | number[];
    depthBias?: boolean | LineDepthBiasOptions;
};

// Fat lines for many segments. Thin wrapper over FastLine that accepts sRGB per-segment or
// per-vertex colours, plus optional per-segment / per-vertex alpha.
export function Segments({ segments, colors, color = '#d4d4d4', width = 1, opacity = 1, alphas, depthBias }: SegmentsProps) {
    const segmentCount = segments instanceof Float32Array ? segments.length / 6 : Math.max(0, segments.length - 1);

    const linearColors = useMemo(() => {
        if (!colors) return undefined;
        const lin = toLinearRGB(colors);
        if (lin.length === segmentCount * 6) return lin;
        if (lin.length !== segmentCount * 3) {
            console.warn(`Segments: expected ${segmentCount * 3} or ${segmentCount * 6} colour floats, got ${lin.length}`);
        }
        const out = new Float32Array(segmentCount * 6);
        for (let i = 0; i < segmentCount; i++) {
            for (let k = 0; k < 3; k++) {
                out[i * 6 + k] = lin[i * 3 + k] ?? 1;
                out[i * 6 + 3 + k] = lin[i * 3 + k] ?? 1;
            }
        }
        return out;
    }, [colors, segmentCount]);

    // RGBA buffer (8 floats per segment) when alphas are given. Without per-segment colours the
    // uniform colour is baked in, so the material colour stays white either way.
    const rgba = useMemo(() => {
        if (!alphas) return undefined;
        const perVertex = alphas.length === segmentCount * 2;
        if (!perVertex && alphas.length !== segmentCount) {
            console.warn(`Segments: expected ${segmentCount} or ${segmentCount * 2} alphas, got ${alphas.length}`);
        }
        const uniform = linearColors ? undefined : new Color(color);
        const out = new Float32Array(segmentCount * 8);
        for (let i = 0; i < segmentCount; i++) {
            for (let e = 0; e < 2; e++) {
                const o = i * 8 + e * 4;
                if (linearColors) {
                    out[o] = linearColors[i * 6 + e * 3];
                    out[o + 1] = linearColors[i * 6 + e * 3 + 1];
                    out[o + 2] = linearColors[i * 6 + e * 3 + 2];
                } else {
                    out[o] = uniform!.r;
                    out[o + 1] = uniform!.g;
                    out[o + 2] = uniform!.b;
                }
                out[o + 3] = (perVertex ? alphas[i * 2 + e] : alphas[i]) ?? 1;
            }
        }
        return out;
    }, [alphas, linearColors, color, segmentCount]);

    if (segmentCount === 0) return null;
    return (
        <FastLine
            points={segments}
            colors={rgba ?? linearColors}
            color={rgba || linearColors ? 'white' : color}
            lineWidth={width}
            transparent={opacity < 1}
            opacity={opacity}
            depthBias={depthBias}
        />
    );
}
