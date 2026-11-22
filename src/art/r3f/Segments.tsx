import { useMemo } from 'react';
import type { ColorRepresentation } from 'three';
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
    opacity?: number;
    depthBias?: boolean | LineDepthBiasOptions;
};

// Fat lines for many segments. Thin wrapper over FastLine that accepts sRGB per-segment or
// per-vertex colours.
export function Segments({ segments, colors, color = '#d4d4d4', width = 1, opacity = 1, depthBias }: SegmentsProps) {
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

    if (segmentCount === 0) return null;
    return (
        <FastLine
            points={segments}
            colors={linearColors}
            color={linearColors ? 'white' : color}
            lineWidth={width}
            transparent={opacity < 1}
            opacity={opacity}
            depthBias={depthBias}
        />
    );
}
