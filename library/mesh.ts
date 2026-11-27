// Polygon meshes: GH Mesh Sphere, Weaverbird Catmull-Clark, face centres/normals and edges.

export type Mesh = {
    /** Flat xyz. */
    vertices: Float64Array;
    /** Faces as vertex index lists (triangles or quads; Catmull-Clark output is all quads). */
    faces: number[][];
};

/**
 * GH "Mesh Sphere" (RhinoCommon Mesh.CreateFromSphere) with an XY-aligned equator: a south pole,
 * `rings - 1` latitude rings of `around` vertices each (starting on +X, counter-clockwise), a
 * north pole; triangle fans at the poles and quads between, normals outward.
 */
export function meshSphere(center: ArrayLike<number>, radius: number, around: number, rings: number): Mesh {
    const v: number[] = [center[0], center[1], center[2] - radius];
    for (let j = 1; j < rings; j++) {
        const polar = (Math.PI * j) / rings;
        const z = -radius * Math.cos(polar);
        const r = radius * Math.sin(polar);
        for (let i = 0; i < around; i++) {
            const a = (2 * Math.PI * i) / around;
            v.push(center[0] + r * Math.cos(a), center[1] + r * Math.sin(a), center[2] + z);
        }
    }
    v.push(center[0], center[1], center[2] + radius);
    const north = v.length / 3 - 1;
    const ring = (j: number, i: number) => 1 + (j - 1) * around + (i % around);
    const faces: number[][] = [];
    for (let i = 0; i < around; i++) faces.push([0, ring(1, i + 1), ring(1, i)]);
    for (let j = 1; j < rings - 1; j++) for (let i = 0; i < around; i++) faces.push([ring(j, i), ring(j, i + 1), ring(j + 1, i + 1), ring(j + 1, i)]);
    for (let i = 0; i < around; i++) faces.push([ring(rings - 1, i), ring(rings - 1, i + 1), north]);
    return { vertices: Float64Array.from(v), faces };
}

/** Undirected edges of a mesh as [a, b] with a < b, and for each the faces using it. */
export function meshEdges(m: Mesh): { edges: [number, number][]; faces: number[][] } {
    const index = new Map<string, number>();
    const edges: [number, number][] = [];
    const faces: number[][] = [];
    m.faces.forEach((f, fi) => {
        for (let k = 0; k < f.length; k++) {
            const a = f[k], b = f[(k + 1) % f.length];
            const key = a < b ? `${a},${b}` : `${b},${a}`;
            let e = index.get(key);
            if (e === undefined) {
                index.set(key, (e = edges.length));
                edges.push(a < b ? [a, b] : [b, a]);
                faces.push([]);
            }
            faces[e].push(fi);
        }
    });
    return { edges, faces };
}

/**
 * One level of Catmull-Clark subdivision of a closed mesh (Weaverbird's wbCatmullClark on a
 * closed input): face points, edge points (ends + adjacent face points), and vertices moved to
 * (F + 2R + (n - 3) P) / n. Output vertex order: original vertices, face points, edge points.
 */
export function catmullClark(m: Mesh): Mesh {
    const V = m.vertices;
    const nv = V.length / 3;
    const nf = m.faces.length;
    const { edges, faces: edgeFaces } = meshEdges(m);
    const out = new Float64Array((nv + nf + edges.length) * 3);
    const facePoint = (fi: number, k: number) => out[(nv + fi) * 3 + k];
    m.faces.forEach((f, fi) => {
        for (const v of f) for (let k = 0; k < 3; k++) out[(nv + fi) * 3 + k] += V[v * 3 + k] / f.length;
    });
    edges.forEach(([a, b], e) => {
        const [f0, f1] = edgeFaces[e];
        for (let k = 0; k < 3; k++) out[(nv + nf + e) * 3 + k] = (V[a * 3 + k] + V[b * 3 + k] + facePoint(f0, k) + facePoint(f1, k)) / 4;
    });
    // Vertex points: accumulate adjacent face points and edge midpoints.
    const F = new Float64Array(nv * 3), R = new Float64Array(nv * 3);
    const nF = new Uint32Array(nv), nE = new Uint32Array(nv);
    m.faces.forEach((f, fi) => {
        for (const v of f) {
            nF[v]++;
            for (let k = 0; k < 3; k++) F[v * 3 + k] += facePoint(fi, k);
        }
    });
    for (const [a, b] of edges) {
        for (const v of [a, b]) {
            nE[v]++;
            for (let k = 0; k < 3; k++) R[v * 3 + k] += (V[a * 3 + k] + V[b * 3 + k]) / 2;
        }
    }
    for (let v = 0; v < nv; v++) {
        const n = nE[v];
        for (let k = 0; k < 3; k++) out[v * 3 + k] = (F[v * 3 + k] / nF[v] + (2 * R[v * 3 + k]) / n + (n - 3) * V[v * 3 + k]) / n;
    }
    const edgeIndex = new Map<string, number>();
    edges.forEach(([a, b], e) => edgeIndex.set(`${a},${b}`, nv + nf + e));
    const ep = (a: number, b: number) => edgeIndex.get(a < b ? `${a},${b}` : `${b},${a}`)!;
    const faces: number[][] = [];
    m.faces.forEach((f, fi) => {
        for (let k = 0; k < f.length; k++) {
            const prev = f[(k + f.length - 1) % f.length], cur = f[k], next = f[(k + 1) % f.length];
            faces.push([cur, ep(cur, next), nv + fi, ep(prev, cur)]);
        }
    });
    return { vertices: out, faces };
}

/** Face centres (vertex averages) and unit normals (Rhino: cross of the diagonals for quads), flat xyz. */
export function faceCentersAndNormals(m: Mesh): { centers: Float64Array; normals: Float64Array } {
    const V = m.vertices;
    const centers = new Float64Array(m.faces.length * 3);
    const normals = new Float64Array(m.faces.length * 3);
    m.faces.forEach((f, fi) => {
        for (const v of f) for (let k = 0; k < 3; k++) centers[fi * 3 + k] += V[v * 3 + k] / f.length;
        const [a, b, c, d = f[2]] = f;
        const p = [0, 1, 2].map(k => V[c * 3 + k] - V[a * 3 + k]);
        const q = f.length === 4 ? [0, 1, 2].map(k => V[d * 3 + k] - V[b * 3 + k]) : [0, 1, 2].map(k => V[b * 3 + k] - V[a * 3 + k]);
        // Triangles: (b - a) x (c - a); quads: (c - a) x (d - b).
        const [u, w] = f.length === 4 ? [p, q] : [q, p];
        const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        const l = Math.hypot(n[0], n[1], n[2]);
        for (let k = 0; k < 3; k++) normals[fi * 3 + k] = n[k] / l;
    });
    return { centers, normals };
}
