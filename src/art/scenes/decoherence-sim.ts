import {
    BufferAttribute,
    BufferGeometry,
    DataTexture,
    FloatType,
    GLSL3,
    Mesh,
    NearestFilter,
    OrthographicCamera,
    RGBAFormat,
    Scene,
    ShaderMaterial,
    WebGLRenderTarget,
    type Texture,
    type WebGLRenderer,
} from 'three';

// GPU streamline tracer for Decoherence. The original stepped every particle in web workers; here
// each step is a few fragment passes over float textures (WebGL2 + EXT_color_buffer_float):
//
//   state (ping-pong, MRT)   one texel per particle: [position, step factor], [previous step, done]
//   field pass               state → partial field sums, SLICES texels per particle, each summing a
//                            slice of the charges and spins (one texel per particle would leave most
//                            of the GPU idle: there are only ~1600 particles)
//   step pass                state + partials → state: adapt the step, stop on reversals
//   record pass              state → one column of the position history
//
// Once every step is traced, one colour pass fills the whole colour history at once: the
// inverse-distance mix of the 5 nearest cloud points. History is (steps + 1) × particles; the line
// shader reads it directly, so nothing comes back to the CPU. Field elements and the colour cloud
// are flat RGBA float textures indexed by item.

export type SimInputs = {
    seeds: Float32Array; // xyz per particle
    charges: Float32Array; // x, y, z, -diagonal
    spins: Float32Array; // 4 vec4s per spin: (origin, radius), (X, 0), (Y, 0), (Z, 0)
    cloud: Float64Array; // xyz
    cloudColors: Float64Array; // sRGB
    steps: number;
};

export type SimUniforms = { attraction: number; swirl: number; stepLength: number };

const ROW = 1024; // texels per row of the item textures

function itemTexture(values: ArrayLike<number>, stride: number) {
    const texels = Math.max(1, Math.ceil(values.length / stride));
    const w = Math.min(texels, ROW), h = Math.ceil(texels / ROW);
    const data = new Float32Array(w * h * 4);
    for (let i = 0, t = 0; i < values.length / stride; i++) for (let c = 0; c < 4; c++, t++) data[t] = c < stride ? values[i * stride + c] : 0;
    const tex = new DataTexture(data, w, h, RGBAFormat, FloatType);
    tex.needsUpdate = true;
    return tex;
}

const SLICES = 16;

const target = (w: number, h: number, count = 1) =>
    new WebGLRenderTarget(w, h, { count, type: FloatType, format: RGBAFormat, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false });

const FETCH = /* glsl */ `
vec4 item(sampler2D t, int i) {
    int w = textureSize(t, 0).x;
    return texelFetch(t, ivec2(i % w, i / w), 0);
}
bool isZero(vec3 v) { return all(lessThanEqual(abs(v), vec3(1e-8))); }
`;

const PASS_VERTEX = /* glsl */ `
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const FIELD_FRAGMENT = /* glsl */ `
precision highp float;
precision highp int;
uniform sampler2D uPos, uCharges, uSpins;
uniform int uCharge, uSpin, uGrid;
uniform float uAttraction, uSwirl;
out vec4 oField;
${FETCH}
// PointCharge (decay 2) and SpinForce (strength uSwirl, decay 2) from field.scala, over this
// texel's slice of each list. Texel (slice · grid + i, j) belongs to particle (i, j).
void main() {
    ivec2 ij = ivec2(gl_FragCoord.xy);
    int slice = ij.x / uGrid;
    vec3 p = texelFetch(uPos, ivec2(ij.x % uGrid, ij.y), 0).xyz;
    vec3 total = vec3(0.0);
    for (int i = slice; i < uCharge; i += ${SLICES}) {
        vec4 c = item(uCharges, i);
        vec3 d = p - c.xyz;
        if (isZero(d)) continue;
        float l = length(d);
        total += d * (c.w * uAttraction / (l * l * l));
    }
    for (int i = slice; i < uSpin; i += ${SLICES}) {
        vec4 o = item(uSpins, 4 * i);
        float dist = distance(o.xyz, p);
        if (dist <= 1e-8) continue;
        vec3 v = p - o.xyz;
        // Plane coordinates, used as a world vector and turned a quarter about the plane's Z.
        vec3 uv = vec3(dot(v, item(uSpins, 4 * i + 1).xyz), dot(v, item(uSpins, 4 * i + 2).xyz), 0.0);
        if (isZero(uv)) continue;
        vec3 z = item(uSpins, 4 * i + 3).xyz;
        total += normalize(cross(z, uv) + z * dot(z, uv)) * (uSwirl * exp2(-2.0 * dist / o.w));
    }
    oField = vec4(total, 0.0);
}
`;

const STEP_FRAGMENT = /* glsl */ `
precision highp float;
precision highp int;
uniform sampler2D uPos, uDir, uField, uCharges;
uniform int uCharge, uGrid;
uniform float uA;
layout(location = 0) out vec4 oPos;
layout(location = 1) out vec4 oDir;
${FETCH}
bool nearCharge(vec3 p, float r) {
    for (int i = 0; i < uCharge; i++) if (distance(item(uCharges, i).xyz, p) <= r) return true;
    return false;
}

// FieldEvaluator.addStepToPoints: rescale the step toward length uA, then stop if it turns back.
void main() {
    ivec2 ij = ivec2(gl_FragCoord.xy);
    vec4 s = texelFetch(uPos, ij, 0), d = texelFetch(uDir, ij, 0);
    vec3 p = s.xyz, prev = d.xyz;
    float factor = s.w, done = d.w;
    if (done == 0.0) {
        vec3 f = vec3(0.0);
        for (int k = 0; k < ${SLICES}; k++) f += texelFetch(uField, ivec2(k * uGrid + ij.x, ij.y), 0).xyz;
        vec3 t = f * factor;
        if (isZero(t)) done = 1.0;
        else {
            for (int k = 0; k < 256; k++) {
                float l = length(t);
                if (l >= 6.0 * uA) { t *= 0.25; factor *= 0.25; continue; }
                if (l >= 3.0 * uA) factor *= 0.5;
                else if (l >= 1.5 * uA) factor *= 0.9;
                else if (l <= 0.25 * uA) { t *= 1.5; factor *= 1.5; continue; }
                else if (l <= 0.5 * uA) factor *= 1.25;
                break;
            }
            float c = isZero(prev) ? 1.0 : dot(prev, t) / (length(prev) * length(t));
            if (c <= -cos(3.14159265 / 4.0) && (c <= -cos(3.14159265 / 16.0) || nearCharge(p, 2.0 * uA))) done = 1.0;
            else { p += t; prev = t; }
        }
    }
    oPos = vec4(p, factor);
    oDir = vec4(prev, done);
}
`;

const RECORD_FRAGMENT = /* glsl */ `
precision highp float;
precision highp int;
uniform sampler2D uPos;
uniform int uGrid;
out vec4 oPos;
void main() {
    int particle = int(gl_FragCoord.y);
    oPos = vec4(texelFetch(uPos, ivec2(particle % uGrid, particle / uGrid), 0).xyz, 1.0);
}
`;

const COLOR_FRAGMENT = /* glsl */ `
precision highp float;
precision highp int;
uniform sampler2D uHistory, uCloud, uCloudColors;
uniform int uCloudCount;
out vec4 oColor;
${FETCH}
// ColorEvaluator.findColorInPointCloud: 5 nearest by brute force, weighted by 1 / distance.
void main() {
    vec3 p = texelFetch(uHistory, ivec2(gl_FragCoord.xy), 0).xyz;
    float kd[5] = float[5](3.4e38, 3.4e38, 3.4e38, 3.4e38, 3.4e38);
    int ki[5] = int[5](0, 0, 0, 0, 0);
    for (int i = 0; i < uCloudCount; i++) {
        vec3 e = p - item(uCloud, i).xyz;
        float d = dot(e, e);
        if (d >= kd[4]) continue;
        for (int a = 0; a < 5; a++) {
            if (d < kd[a]) {
                for (int b = 4; b > a; b--) { kd[b] = kd[b - 1]; ki[b] = ki[b - 1]; }
                kd[a] = d;
                ki[a] = i;
                break;
            }
        }
    }
    vec3 color = vec3(0.0);
    float total = 0.0;
    float w[5];
    for (int a = 0; a < 5; a++) { w[a] = 1.0 / distance(item(uCloud, ki[a]).xyz, p); total += w[a]; }
    for (int a = 0; a < 5; a++) color += item(uCloudColors, ki[a]).rgb * (w[a] / total);
    oColor = vec4(color, 1.0);
}
`;

// Polylines read straight from the history, shown up to a fractional step `uDrawn`: vertices past
// it slide back onto the point that far along, so the lines grow smoothly. Colours are raw sRGB,
// written without conversion, as three.js 0.131 did.
const LINE_VERTEX = /* glsl */ `
uniform sampler2D uHistory, uHistoryColors;
uniform float uDrawn;
out vec3 vColor;
void main() {
    float s = min(position.x, uDrawn);
    int p = int(position.y);
    ivec2 a = ivec2(int(floor(s)), p), b = ivec2(int(ceil(s)), p);
    float f = fract(s);
    vColor = mix(texelFetch(uHistoryColors, a, 0).rgb, texelFetch(uHistoryColors, b, 0).rgb, f);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(mix(texelFetch(uHistory, a, 0).xyz, texelFetch(uHistory, b, 0).xyz, f), 1.0);
}
`;

const LINE_FRAGMENT = /* glsl */ `
in vec3 vColor;
void main() { gl_FragColor = vec4(vColor, 1.0); }
`;

export class StreamlineSim {
    readonly particles: number;
    readonly steps: number;
    readonly grid: number;
    /** Steps taken so far; history columns 0..drawn hold positions. */
    drawn = 0;
    private seeded = false;
    private colored = false;

    private state: [WebGLRenderTarget, WebGLRenderTarget];
    private field: WebGLRenderTarget;
    readonly history: WebGLRenderTarget;
    readonly historyColors: WebGLRenderTarget;
    private inputs: DataTexture[];
    private seedPos: DataTexture;
    private seedDir: DataTexture;
    private fieldMat: ShaderMaterial;
    private stepMat: ShaderMaterial;
    private recordMat: ShaderMaterial;
    private colorMat: ShaderMaterial;
    private quad: Mesh;
    private scene = new Scene();
    private camera = new OrthographicCamera();
    readonly lineGeometry: BufferGeometry;
    readonly lineMaterial: ShaderMaterial;

    constructor(input: SimInputs) {
        this.particles = input.seeds.length / 3;
        this.grid = Math.round(Math.sqrt(this.particles));
        this.steps = input.steps;
        const g = this.grid;

        const pos = new Float32Array(g * g * 4);
        for (let i = 0; i < this.particles; i++) pos.set([input.seeds[i * 3], input.seeds[i * 3 + 1], input.seeds[i * 3 + 2], 1], i * 4);
        this.seedPos = new DataTexture(pos, g, g, RGBAFormat, FloatType);
        this.seedDir = new DataTexture(new Float32Array(g * g * 4), g, g, RGBAFormat, FloatType);
        this.seedPos.needsUpdate = this.seedDir.needsUpdate = true;
        this.state = [target(g, g, 2), target(g, g, 2)];
        this.field = target(g * SLICES, g);
        this.history = target(this.steps + 1, this.particles);
        this.historyColors = target(this.steps + 1, this.particles);

        const charges = itemTexture(input.charges, 4);
        const spins = itemTexture(input.spins, 4);
        const cloud = itemTexture(input.cloud, 3);
        const cloudColors = itemTexture(input.cloudColors, 3);
        this.inputs = [charges, spins, cloud, cloudColors];

        const pass = (fragmentShader: string, uniforms: Record<string, unknown>) =>
            new ShaderMaterial({
                glslVersion: GLSL3,
                vertexShader: PASS_VERTEX,
                fragmentShader,
                uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])),
            });
        const charge = input.charges.length / 4, spin = input.spins.length / 16;
        this.fieldMat = pass(FIELD_FRAGMENT, { uPos: null, uCharges: charges, uSpins: spins, uCharge: charge, uSpin: spin, uGrid: g, uAttraction: 0, uSwirl: 0 });
        this.stepMat = pass(STEP_FRAGMENT, { uPos: null, uDir: null, uField: this.field.texture, uCharges: charges, uCharge: charge, uGrid: g, uA: 0 });
        this.recordMat = pass(RECORD_FRAGMENT, { uPos: null, uGrid: g });
        this.colorMat = pass(COLOR_FRAGMENT, { uHistory: this.history.texture, uCloud: cloud, uCloudColors: cloudColors, uCloudCount: input.cloud.length / 3 });

        const tri = new BufferGeometry();
        tri.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
        this.quad = new Mesh(tri, this.stepMat);
        this.quad.frustumCulled = false;
        this.scene.add(this.quad);

        // Line vertices carry (step, particle) in `position`.
        const refs = new Float32Array(this.particles * this.steps * 6);
        for (let p = 0, k = 0; p < this.particles; p++) {
            for (let s = 0; s < this.steps; s++, k += 6) refs.set([s, p, 0, s + 1, p, 0], k);
        }
        this.lineGeometry = new BufferGeometry();
        this.lineGeometry.setAttribute('position', new BufferAttribute(refs, 3));
        this.lineMaterial = new ShaderMaterial({
            vertexShader: LINE_VERTEX,
            fragmentShader: LINE_FRAGMENT,
            uniforms: {
                uHistory: { value: this.history.texture },
                uHistoryColors: { value: this.historyColors.texture },
                uDrawn: { value: 0 },
            },
        });
    }

    /** Start over from the seeds (after a uniform change). */
    reset() {
        this.drawn = 0;
        this.seeded = false;
        this.colored = false;
    }

    /** Show the lines up to `fraction` (0..1) of the full trace, once it has been computed. */
    show(fraction: number) {
        this.lineMaterial.uniforms.uDrawn.value = this.colored ? Math.max(0, fraction) * this.steps : 0;
    }

    get done() {
        return this.colored;
    }

    private pass(gl: WebGLRenderer, material: ShaderMaterial, rt: WebGLRenderTarget) {
        this.quad.material = material;
        gl.setRenderTarget(rt);
        gl.render(this.scene, this.camera);
    }

    private record(gl: WebGLRenderer, state: Texture) {
        this.recordMat.uniforms.uPos.value = state;
        this.history.viewport.set(this.drawn, 0, 1, this.particles);
        this.pass(gl, this.recordMat, this.history);
    }

    /** Records the seeds, advances up to `n` steps, and colours the history once the last step is in. */
    advance(gl: WebGLRenderer, n: number, u: SimUniforms) {
        const prevTarget = gl.getRenderTarget(), prevClear = gl.autoClear;
        gl.autoClear = false;
        if (!this.seeded) this.record(gl, this.seedPos);
        this.seeded = true;
        this.fieldMat.uniforms.uAttraction.value = u.attraction;
        this.fieldMat.uniforms.uSwirl.value = u.swirl;
        this.stepMat.uniforms.uA.value = u.stepLength;
        for (let k = 0; k < n && this.drawn < this.steps; k++) {
            const [read, write] = this.state;
            const first = this.drawn === 0;
            const pos = first ? this.seedPos : read.textures[0];
            this.fieldMat.uniforms.uPos.value = pos;
            this.pass(gl, this.fieldMat, this.field);
            this.stepMat.uniforms.uPos.value = pos;
            this.stepMat.uniforms.uDir.value = first ? this.seedDir : read.textures[1];
            this.pass(gl, this.stepMat, write);
            this.drawn++;
            this.record(gl, write.textures[0]);
            this.state = [write, read];
        }
        if (this.drawn >= this.steps && !this.colored) {
            this.pass(gl, this.colorMat, this.historyColors);
            this.colored = true;
        }
        gl.setRenderTarget(prevTarget);
        gl.autoClear = prevClear;
    }

    /** History as [x, y, z, 1] and [r, g, b, 1] per (step, particle), step fastest. For verification. */
    read(gl: WebGLRenderer) {
        const w = this.steps + 1, h = this.particles;
        const out = [this.history, this.historyColors].map(rt => {
            const buf = new Float32Array(w * h * 4);
            gl.readRenderTargetPixels(rt, 0, 0, w, h, buf);
            return buf;
        });
        return { positions: out[0], colors: out[1], width: w, height: h };
    }

    dispose() {
        for (const t of [...this.state, this.field, this.history, this.historyColors]) t.dispose();
        for (const t of [...this.inputs, this.seedPos, this.seedDir]) t.dispose();
        for (const m of [this.fieldMat, this.stepMat, this.recordMat, this.colorMat]) m.dispose();
        this.quad.geometry.dispose();
        this.lineGeometry.dispose();
        this.lineMaterial.dispose();
    }
}
