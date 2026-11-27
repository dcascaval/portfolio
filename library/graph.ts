// Weighted undirected graphs over an edge list: Dijkstra shortest-path trees and the walks they
// imply. Stands in for the "Shortest Walk in Gh" plugin (McNeel Europe), which runs one A* search
// per wanted path with Euclidean distance as the heuristic. Its lengths are never shorter than the
// straight edge, so that heuristic is admissible and every walk it returns is a true shortest path.
// One Dijkstra tree from the shared start gives the same walks (up to exact ties) for all targets
// at once.

/** Edges as vertex index pairs: edge e joins `edges[2e]` and `edges[2e + 1]`. */
export type EdgeList = Int32Array;

export type ShortestPathTree = {
    root: number;
    /** Total weight from the root, Infinity where unreachable. */
    dist: Float64Array;
    /** Previous vertex on the shortest path, -1 at the root and where unreachable. */
    prev: Int32Array;
    /** Edge index used to reach each vertex, -1 at the root and where unreachable. */
    prevEdge: Int32Array;
};

/** Dijkstra from `root` over `vertexCount` vertices. `weights[e]` must be >= 0. */
export function shortestPathTree(vertexCount: number, edges: EdgeList, weights: ArrayLike<number>, root: number): ShortestPathTree {
    // CSR adjacency.
    const degree = new Int32Array(vertexCount + 1);
    const m = edges.length / 2;
    for (let e = 0; e < m; e++) {
        degree[edges[2 * e] + 1]++;
        degree[edges[2 * e + 1] + 1]++;
    }
    for (let v = 0; v < vertexCount; v++) degree[v + 1] += degree[v];
    const adjVertex = new Int32Array(2 * m);
    const adjEdge = new Int32Array(2 * m);
    const fill = degree.slice(0, vertexCount);
    for (let e = 0; e < m; e++) {
        const a = edges[2 * e], b = edges[2 * e + 1];
        adjVertex[fill[a]] = b;
        adjEdge[fill[a]++] = e;
        adjVertex[fill[b]] = a;
        adjEdge[fill[b]++] = e;
    }

    const dist = new Float64Array(vertexCount).fill(Infinity);
    const prev = new Int32Array(vertexCount).fill(-1);
    const prevEdge = new Int32Array(vertexCount).fill(-1);
    const done = new Uint8Array(vertexCount);
    // Binary heap of (distance, vertex) with lazy deletion.
    const heapD: number[] = [];
    const heapV: number[] = [];
    const push = (d: number, v: number) => {
        let i = heapD.length;
        heapD.push(d);
        heapV.push(v);
        while (i > 0) {
            const p = (i - 1) >> 1;
            if (heapD[p] <= d) break;
            heapD[i] = heapD[p];
            heapV[i] = heapV[p];
            i = p;
        }
        heapD[i] = d;
        heapV[i] = v;
    };
    const pop = (): number => {
        const top = heapV[0];
        const d = heapD.pop()!;
        const v = heapV.pop()!;
        const n = heapD.length;
        if (n > 0) {
            let i = 0;
            for (;;) {
                let c = 2 * i + 1;
                if (c >= n) break;
                if (c + 1 < n && heapD[c + 1] < heapD[c]) c++;
                if (heapD[c] >= d) break;
                heapD[i] = heapD[c];
                heapV[i] = heapV[c];
                i = c;
            }
            heapD[i] = d;
            heapV[i] = v;
        }
        return top;
    };

    dist[root] = 0;
    push(0, root);
    while (heapD.length > 0) {
        const u = pop();
        if (done[u]) continue;
        done[u] = 1;
        for (let k = degree[u]; k < degree[u + 1]; k++) {
            const v = adjVertex[k];
            const d = dist[u] + weights[adjEdge[k]];
            if (d < dist[v]) {
                dist[v] = d;
                prev[v] = u;
                prevEdge[v] = adjEdge[k];
                push(d, v);
            }
        }
    }
    return { root, dist, prev, prevEdge };
}

/** Vertices of the shortest walk from the tree's root to `target`, root first; empty if unreachable. */
export function pathTo(tree: ShortestPathTree, target: number): number[] {
    if (tree.prev[target] < 0 && target !== tree.root) return [];
    const path = [target];
    while (path[path.length - 1] !== tree.root) path.push(tree.prev[path[path.length - 1]]);
    return path.reverse();
}

/** Euclidean length of each edge of `points` (flat xyz). */
export function edgeLengths(points: ArrayLike<number>, edges: EdgeList): Float64Array {
    const out = new Float64Array(edges.length / 2);
    for (let e = 0; e < out.length; e++) {
        const a = edges[2 * e] * 3, b = edges[2 * e + 1] * 3;
        out[e] = Math.hypot(points[a] - points[b], points[a + 1] - points[b + 1], points[a + 2] - points[b + 2]);
    }
    return out;
}
