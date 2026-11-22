// Ported from Concept (Frontend/src/View/Helpers/line-depth-bias.ts), unchanged apart from comments.
import type { WebGLProgramParametersWithUniforms } from 'three';
import type { LineMaterial } from 'three-stdlib';

// Pulls fat lines (LineSegments2 / LineMaterial) toward the camera so they win the depth test
// against the faces they outline, without ever moving them further than a fixed world distance.
//
// Improves on polygonOffset since polygonOffset scales up without limit. With this approach:
// Apply same pull in the vertex shader and clamp it to `depthBiasWorld` scene units.
//   - zoomed in, the slope term wins and behaviour matches `polygonOffsetFactor = -depthBiasPixels`
//   - zoomed out, the world space cap wins and the line can never punch through nearby geometry.

// Default pull in pixel space
export const DEFAULT_DEPTH_BIAS_PIXELS = 3;

// Scene units: cap the pull at this distance. Ported from Concept (metres, i.e. 30mm); GH
// definitions are often in mm or arbitrary units, so pass `depthBiasWorld` to suit the scene.
export const DEFAULT_DEPTH_BIAS_WORLD = 0.03;

export type LineDepthBiasOptions = {
    depthBiasPixels?: number;
    depthBiasWorld?: number; // Limit
};

const UNIFORM_ANCHOR = 'uniform vec2 resolution;';
const POSITION_ANCHOR = 'gl_Position = clip;';

const UNIFORM_DECLARATIONS = `${UNIFORM_ANCHOR}
				uniform float depthBiasPixels;
				uniform float depthBiasWorld;`;

// Runs in the LineMaterial vertex shader after `clip` (the quad vertex's clip-space position)
// has been computed. `start` / `end` are the segment endpoints in view space, `ndcStart` /
// `ndcEnd` their NDC projections, and `resolution` the viewport size in device pixels.
const DEPTH_BIAS_BLOCK = `{
					// Depth slope of the segment per screen pixel, in NDC depth. This is the
					// quantity the rasterizer would multiply by polygonOffsetFactor.
					vec2 screenDelta = ( ndcEnd.xy - ndcStart.xy ) * resolution * 0.5;
					float pixelLength = max( length( screenDelta ), 1.0 );
					float ndcZ = clip.z / clip.w;
					float slopeBias = depthBiasPixels * abs( ndcEnd.z - ndcStart.z ) / pixelLength;

					// Cap: re-project this endpoint nudged toward the camera by a fixed view-space
					// distance. Works for both orthographic and perspective projections.
					vec4 biasViewPosition = ( position.y < 0.5 ) ? start : end;
					vec4 cappedClip = projectionMatrix * vec4( biasViewPosition.xyz + vec3( 0.0, 0.0, depthBiasWorld ), 1.0 );
					float capBias = max( ndcZ - cappedClip.z / cappedClip.w, 0.0 );

					clip.z = ( ndcZ - min( slopeBias, capBias ) ) * clip.w;
				}
				${POSITION_ANCHOR}`;

// Pure shader transform. Returns undefined if the LineMaterial source no longer contains the
// anchors we splice against (i.e. three-stdlib changed its shader), so callers can fail loudly.
export function patchLineDepthBiasShader(vertexShader: string): string | undefined {
    if (!vertexShader.includes(UNIFORM_ANCHOR) || !vertexShader.includes(POSITION_ANCHOR)) return undefined;
    return vertexShader.replace(UNIFORM_ANCHOR, UNIFORM_DECLARATIONS).replace(POSITION_ANCHOR, DEPTH_BIAS_BLOCK);
}

function onBeforeCompile(shader: WebGLProgramParametersWithUniforms) {
    const patched = patchLineDepthBiasShader(shader.vertexShader);
    if (patched === undefined) {
        throw new Error(
            'applyLineDepthBias: LineMaterial vertex shader no longer contains the expected anchors. ' +
                'Update line-depth-bias.ts to match the installed three-stdlib version.'
        );
    }
    shader.vertexShader = patched;
}

// Installs the depth bias on a LineMaterial. Idempotent.
export function applyLineDepthBias(material: LineMaterial, options?: LineDepthBiasOptions): void {
    const depthBiasPixels = options?.depthBiasPixels ?? DEFAULT_DEPTH_BIAS_PIXELS;
    const depthBiasWorld = options?.depthBiasWorld ?? DEFAULT_DEPTH_BIAS_WORLD;

    const existingPixels = material.uniforms.depthBiasPixels;
    const existingWorld = material.uniforms.depthBiasWorld;
    if (existingPixels !== undefined && existingWorld !== undefined) {
        existingPixels.value = depthBiasPixels;
        existingWorld.value = depthBiasWorld;
        return;
    }

    material.uniforms.depthBiasPixels = { value: depthBiasPixels };
    material.uniforms.depthBiasWorld = { value: depthBiasWorld };
    material.onBeforeCompile = onBeforeCompile;
    material.customProgramCacheKey = () => 'line-depth-bias';
    material.needsUpdate = true;
}
