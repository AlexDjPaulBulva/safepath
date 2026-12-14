import rawTramTracks from '../data/pragueTramTracks.json';
import { getDistance } from './safety-engine';

interface CompactTramGraphData {
  nodes: [number, number][];
  edges: [number, number, number, [number, number][]][];
}

interface ExpandedEdge {
  u: number;
  v: number;
  lenM: number;
  pts: [number, number][];
}

interface AdjEntry {
  to: number;
  len: number;
  pts: [number, number][];
  ei?: number;
}

interface EdgeHit {
  ei: number;
  d: number;
  pLat: number;
  pLng: number;
  posAlongEdge: number;
}

let cachedGraph: {
  nodes: [number, number][];
  edges: ExpandedEdge[];
  baseAdj: AdjEntry[][];
} | null = null;

function getTramGraph() {
  if (cachedGraph) return cachedGraph;
  const data = rawTramTracks as unknown as CompactTramGraphData;
  const nodes = data.nodes || [];
  const rawEdges = data.edges || [];
  const edges: ExpandedEdge[] = new Array(rawEdges.length);
  const baseAdj: AdjEntry[][] = Array.from({ length: nodes.length }, () => []);

  for (let i = 0; i < rawEdges.length; i++) {
    const [u, v, lenM, midPts] = rawEdges[i];
    const pts: [number, number][] = [nodes[u], ...(midPts || []), nodes[v]];
    edges[i] = { u, v, lenM, pts };
    baseAdj[u].push({ to: v, len: lenM, pts, ei: i });
    baseAdj[v].push({ to: u, len: lenM, pts: [...pts].reverse(), ei: i });
  }

  cachedGraph = { nodes, edges, baseAdj };
  return cachedGraph;
}

function projectStopOntoRailEdges(
  lat: number,
  lng: number,
  edges: ExpandedEdge[],
  maxSnapMeters: number = 320
): EdgeHit[] {
  const cosLat = Math.cos((lat * Math.PI) / 180);
  const hits: EdgeHit[] = [];

  for (let ei = 0; ei < edges.length; ei++) {
    const pts = edges[ei].pts;
    let cumBefore = 0;
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1];
      const b = pts[k];
      const segLen = getDistance(a[0], a[1], b[0], b[1]);
      const px = (lng - a[1]) * 111320 * cosLat;
      const py = (lat - a[0]) * 111320;
      const bx = (b[1] - a[1]) * 111320 * cosLat;
      const by = (b[0] - a[0]) * 111320;
      const lenSq = bx * bx + by * by;
      const t = lenSq > 0 ? Math.max(0, Math.min(1, (px * bx + py * by) / lenSq)) : 0;
      const pLat = a[0] + t * (b[0] - a[0]);
      const pLng = a[1] + t * (b[1] - a[1]);
      const d = getDistance(lat, lng, pLat, pLng);

      if (d <= maxSnapMeters) {
        hits.push({
          ei,
          d,
          pLat,
          pLng,
          posAlongEdge: cumBefore + t * segLen
        });
      }
      cumBefore += segLen;
    }
  }

  if (hits.length === 0) return [];
  hits.sort((a, b) => a.d - b.d);

  // Propojí pouze rovnoběžné koleje téže ulice (do 16 m od nejbližšího napojení), bez skoků přes bloky
  const bestPtLat = hits[0].pLat;
  const bestPtLng = hits[0].pLng;
  const perEdge = new Map<number, EdgeHit>();
  for (const h of hits) {
    if (getDistance(h.pLat, h.pLng, bestPtLat, bestPtLng) > 16) continue;
    if (!perEdge.has(h.ei)) {
      perEdge.set(h.ei, h);
    }
  }
  return Array.from(perEdge.values());
}

function sliceEdgePolyline(
  pts: [number, number][],
  posA: number,
  posB: number,
  ptA: [number, number],
  ptB: [number, number]
): { pts: [number, number][]; len: number } {
  const cum: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + getDistance(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]));
  }
  const lo = Math.min(posA, posB);
  const hi = Math.max(posA, posB);
  const forward = posA <= posB;

  const sub: [number, number][] = [forward ? ptA : ptB];
  for (let i = 0; i < pts.length; i++) {
    if (cum[i] > lo + 0.5 && cum[i] < hi - 0.5) {
      sub.push(pts[i]);
    }
  }
  sub.push(forward ? ptB : ptA);
  if (!forward) {
    sub.reverse();
  }

  let len = 0;
  for (let i = 1; i < sub.length; i++) {
    len += getDistance(sub[i - 1][0], sub[i - 1][1], sub[i][0], sub[i][1]);
  }
  return { pts: sub, len };
}

function dijkstraShortestRailLeg(
  src: number,
  dst: number,
  getNeighbors: (nodeId: number) => AdjEntry[]
): [number, number][][] | null {
  const best = new Map<number, number>([[src, 0]]);
  const prev = new Map<number, { from: number; pts: [number, number][] }>();
  const visited = new Set<number>();
  // Lehká binární halda [cost, nodeId]
  const heap: Array<[number, number]> = [[0, src]];

  const pushHeap = (item: [number, number]) => {
    heap.push(item);
    let idx = heap.length - 1;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (heap[parent][0] <= heap[idx][0]) break;
      [heap[parent], heap[idx]] = [heap[idx], heap[parent]];
      idx = parent;
    }
  };

  const popHeap = (): [number, number] | undefined => {
    if (heap.length === 0) return undefined;
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let idx = 0;
      const n = heap.length;
      while (true) {
        let smallest = idx;
        const left = (idx << 1) + 1;
        const right = left + 1;
        if (left < n && heap[left][0] < heap[smallest][0]) smallest = left;
        if (right < n && heap[right][0] < heap[smallest][0]) smallest = right;
        if (smallest === idx) break;
        [heap[idx], heap[smallest]] = [heap[smallest], heap[idx]];
        idx = smallest;
      }
    }
    return top;
  };

  while (heap.length > 0) {
    const entry = popHeap();
    if (!entry) break;
    const [cost, u] = entry;
    if (visited.has(u)) continue;
    visited.add(u);
    if (u === dst) break;

    const neighbors = getNeighbors(u);
    for (const edge of neighbors) {
      if (visited.has(edge.to)) continue;
      const nc = cost + edge.len;
      if (nc < (best.get(edge.to) ?? Infinity)) {
        best.set(edge.to, nc);
        prev.set(edge.to, { from: u, pts: edge.pts });
        pushHeap([nc, edge.to]);
      }
    }
  }

  if (!best.has(dst)) return null;

  const legSegs: [number, number][][] = [];
  let cur = dst;
  while (cur !== src) {
    const step = prev.get(cur);
    if (!step) return null;
    legSegs.push(step.pts);
    cur = step.from;
  }
  legSegs.reverse();
  return legSegs;
}

/**
 * Vyhledá přesnou geometrii pražské tramvajové tratě (OSM `railway=tram`) mezi všemi
 * zastávkami tramvajového úseku bez použití pěšího ani automobilového OSRM.
 */
export function findTramRailGeometry(stopWaypoints: [number, number][]): [number, number][] | null {
  if (!stopWaypoints || stopWaypoints.length < 2) return null;

  const { nodes, edges, baseAdj } = getTramGraph();
  if (nodes.length === 0 || edges.length === 0) return null;

  const splitByEdge = new Map<number, Array<{ vId: number; pos: number; pt: [number, number] }>>();
  const wpNodeIds: number[] = [];

  for (let wi = 0; wi < stopWaypoints.length; wi++) {
    const [lat, lng] = stopWaypoints[wi];
    const vId = nodes.length + wi;
    wpNodeIds.push(vId);

    const hits = projectStopOntoRailEdges(lat, lng, edges);
    if (hits.length === 0) {
      return null;
    }
    for (const h of hits) {
      const list = splitByEdge.get(h.ei) || [];
      list.push({ vId, pos: h.posAlongEdge, pt: [h.pLat, h.pLng] });
      splitByEdge.set(h.ei, list);
    }
  }

  // Sestavíme pouze překryv pro rozdělené hrany a virtuální uzly, abychom nekopírovali celý graf
  const replacedEdges = new Set<number>(splitByEdge.keys());
  const extraAdj = new Map<number, AdjEntry[]>();
  const addExtraEdge = (u: number, v: number, len: number, pts: [number, number][]) => {
    const uList = extraAdj.get(u) || [];
    uList.push({ to: v, len, pts });
    extraAdj.set(u, uList);
    const vList = extraAdj.get(v) || [];
    vList.push({ to: u, len, pts: [...pts].reverse() });
    extraAdj.set(v, vList);
  };

  for (const [ei, splits] of splitByEdge.entries()) {
    const e = edges[ei];
    splits.sort((a, b) => a.pos - b.pos);
    const chain = [
      { id: e.u, pos: 0, pt: e.pts[0] },
      ...splits.map((s) => ({ id: s.vId, pos: s.pos, pt: s.pt })),
      { id: e.v, pos: e.lenM, pt: e.pts[e.pts.length - 1] }
    ];
    for (let i = 0; i < chain.length - 1; i++) {
      const A = chain[i];
      const B = chain[i + 1];
      const sliced = sliceEdgePolyline(e.pts, A.pos, B.pos, A.pt, B.pt);
      addExtraEdge(A.id, B.id, sliced.len, sliced.pts);
    }
  }

  const getNeighbors = (u: number): AdjEntry[] => {
    const extra = extraAdj.get(u) || [];
    if (u >= nodes.length) return extra;
    const filteredBase = baseAdj[u].filter((edge) => edge.ei === undefined || !replacedEdges.has(edge.ei));
    return extra.length > 0 ? [...filteredBase, ...extra] : filteredBase;
  };

  const railCoords: [number, number][] = [];
  for (let wi = 0; wi < wpNodeIds.length - 1; wi++) {
    const legSegs = dijkstraShortestRailLeg(wpNodeIds[wi], wpNodeIds[wi + 1], getNeighbors);
    if (!legSegs) {
      return null;
    }
    for (const seg of legSegs) {
      for (const pt of seg) {
        if (
          railCoords.length === 0 ||
          getDistance(railCoords[railCoords.length - 1][0], railCoords[railCoords.length - 1][1], pt[0], pt[1]) > 1
        ) {
          railCoords.push(pt);
        }
      }
    }
  }

  if (railCoords.length < 2) return null;

  // Odstraníme případné mrtvé otočkové výběžky k boční větvové zastávce (např. I. P. Pavlova Ječná při jízdě 11/13)
  const cleanedRailCoords = removeBacktrackSpurs(railCoords);

  // Přesné ukotvení koncových bodů ke značkám nástupní a výstupní zastávky
  const boardPt = stopWaypoints[0];
  const alightPt = stopWaypoints[stopWaypoints.length - 1];
  if (getDistance(cleanedRailCoords[0][0], cleanedRailCoords[0][1], boardPt[0], boardPt[1]) > 2) {
    cleanedRailCoords.unshift(boardPt);
  } else {
    cleanedRailCoords[0] = boardPt;
  }
  const lastIdx = cleanedRailCoords.length - 1;
  if (getDistance(cleanedRailCoords[lastIdx][0], cleanedRailCoords[lastIdx][1], alightPt[0], alightPt[1]) > 2) {
    cleanedRailCoords.push(alightPt);
  } else {
    cleanedRailCoords[lastIdx] = alightPt;
  }

  return cleanedRailCoords;
}

/**
 * Odstraní krátké zpětné slepé výběžky (out-and-back spur), kdy kolejová křivka
 * zajede na boční větev (např. ke společné zastávce na kolmé ulici) a vrátí se stejnou stopou zpět.
 */
function removeBacktrackSpurs(pts: [number, number][]): [number, number][] {
  const res = [...pts];
  let changed = true;
  while (changed) {
    changed = false;
    const cum: number[] = [0];
    for (let k = 1; k < res.length; k++) {
      cum.push(cum[k - 1] + getDistance(res[k - 1][0], res[k - 1][1], res[k][0], res[k][1]));
    }
    outer: for (let i = 0; i < res.length - 2; i++) {
      for (let j = res.length - 1; j >= i + 2; j--) {
        const spurLen = cum[j] - cum[i];
        if (spurLen < 45 || spurLen > 550) continue;
        const gap = getDistance(res[i][0], res[i][1], res[j][0], res[j][1]);
        if (gap <= 28) {
          res.splice(i + 1, j - i - 1);
          changed = true;
          break outer;
        }
      }
    }
  }
  return res;
}
