import type * as GeoJSON from "geojson";
import type { Coordinates, TargetGeometry } from "../types/game";

const DEG_TO_RAD = Math.PI / 180;
const KM_PER_DEG_LAT = 111.195;

interface PlanarSegment {
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
}

type PlanarRing = ReadonlyArray<readonly [number, number]>;

export interface GeometryDistanceField {
  readonly lon0: number;
  readonly lat0: number;
  readonly kmPerDegLon: number;
  readonly minX: number;
  readonly minY: number;
  readonly stepX: number;
  readonly stepY: number;
  readonly cols: number;
  readonly rows: number;
  readonly values: Float32Array;
  readonly maxRadiusKm: number;
}

function pointInPlanarRing(x: number, y: number, ring: PlanarRing): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function distSqToSegment(x: number, y: number, s: PlanarSegment): number {
  const dx = s.bx - s.ax;
  const dy = s.by - s.ay;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq === 0 ? 0 : ((x - s.ax) * dx + (y - s.ay) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const px = s.ax + t * dx;
  const py = s.ay + t * dy;
  const ex = x - px;
  const ey = y - py;
  return ex * ex + ey * ey;
}

function unwrapLonNear(lon: number, refLon: number): number {
  let l = lon;
  while (l - refLon > 180) l -= 360;
  while (l - refLon < -180) l += 360;
  return l;
}

/**
 * Extract all vertex coordinates of a TargetGeometry (for map auto-zoom bounds).
 */
export function geometryExtentPoints(
  geometry: TargetGeometry,
  referenceLon?: number,
): Coordinates[] {
  const pts: Coordinates[] = [];
  const pushPos = (pos: GeoJSON.Position): void => {
    const lon = referenceLon !== undefined ? unwrapLonNear(pos[0], referenceLon) : pos[0];
    pts.push({ lon, lat: pos[1] });
  };
  if (geometry.type === "LineString") {
    for (const p of geometry.coordinates) pushPos(p);
  } else if (geometry.type === "MultiLineString" || geometry.type === "Polygon") {
    for (const part of geometry.coordinates) {
      for (const p of part) pushPos(p);
    }
  } else {
    for (const poly of geometry.coordinates) {
      for (const ring of poly) {
        for (const p of ring) pushPos(p);
      }
    }
  }
  return pts;
}

/**
 * Shift a TargetGeometry's longitudes to lie near `referenceLon` so polygons and
 * lines render cleanly across the antimeridian alongside player markers.
 */
export function shiftGeometryToWorld(
  geometry: TargetGeometry,
  referenceLon: number,
): TargetGeometry {
  const shiftPos = (pos: GeoJSON.Position): GeoJSON.Position => [
    unwrapLonNear(pos[0], referenceLon),
    pos[1],
  ];
  if (geometry.type === "LineString") {
    return { type: "LineString", coordinates: geometry.coordinates.map(shiftPos) };
  }
  if (geometry.type === "MultiLineString") {
    return {
      type: "MultiLineString",
      coordinates: geometry.coordinates.map((l) => l.map(shiftPos)),
    };
  }
  if (geometry.type === "Polygon") {
    return {
      type: "Polygon",
      coordinates: geometry.coordinates.map((r) => r.map(shiftPos)),
    };
  }
  return {
    type: "MultiPolygon",
    coordinates: geometry.coordinates.map((poly) => poly.map((r) => r.map(shiftPos))),
  };
}

/**
 * Precompute a 2D tangent-plane signed distance field (km) around `geometry`.
 * Computed once per round (~0.5 ms), then reused for every animation frame and
 * every player's Buffer Halo via marching-squares iso-contour extraction.
 */
export function createDistanceField(
  geometry: TargetGeometry,
  maxRadiusKm: number,
  referenceLon?: number,
  gridSize = 52,
): GeometryDistanceField {
  const allPts = geometryExtentPoints(geometry, referenceLon);
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const p of allPts) {
    if (p.lon < minLon) minLon = p.lon;
    if (p.lon > maxLon) maxLon = p.lon;
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
  }

  const lon0 = Number.isFinite(minLon) ? (minLon + maxLon) / 2 : 0;
  const lat0 = Number.isFinite(minLat) ? (minLat + maxLat) / 2 : 0;
  const kmPerDegLon = KM_PER_DEG_LAT * Math.max(0.18, Math.cos(lat0 * DEG_TO_RAD));

  const toPlanar = (pos: GeoJSON.Position): readonly [number, number] => {
    const lon = referenceLon !== undefined ? unwrapLonNear(pos[0], referenceLon) : pos[0];
    return [(lon - lon0) * kmPerDegLon, (pos[1] - lat0) * KM_PER_DEG_LAT];
  };

  const segments: PlanarSegment[] = [];
  const polygonRings: Array<{ outer: PlanarRing; holes: PlanarRing[] }> = [];

  const addRingSegments = (ring: PlanarRing): void => {
    for (let i = 0; i < ring.length; i += 1) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      if (a[0] === b[0] && a[1] === b[1]) continue;
      segments.push({ ax: a[0], ay: a[1], bx: b[0], by: b[1] });
    }
  };

  const addLineSegments = (line: PlanarRing): void => {
    for (let i = 0; i < line.length - 1; i += 1) {
      const a = line[i];
      const b = line[i + 1];
      if (a[0] === b[0] && a[1] === b[1]) continue;
      segments.push({ ax: a[0], ay: a[1], bx: b[0], by: b[1] });
    }
  };

  if (geometry.type === "Polygon") {
    const rings = geometry.coordinates.map((r) => r.map(toPlanar));
    if (rings.length > 0) {
      polygonRings.push({ outer: rings[0], holes: rings.slice(1) });
      for (const r of rings) addRingSegments(r);
    }
  } else if (geometry.type === "MultiPolygon") {
    for (const poly of geometry.coordinates) {
      const rings = poly.map((r) => r.map(toPlanar));
      if (rings.length > 0) {
        polygonRings.push({ outer: rings[0], holes: rings.slice(1) });
        for (const r of rings) addRingSegments(r);
      }
    }
  } else if (geometry.type === "LineString") {
    addLineSegments(geometry.coordinates.map(toPlanar));
  } else {
    for (const line of geometry.coordinates) {
      addLineSegments(line.map(toPlanar));
    }
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const s of segments) {
    if (s.ax < minX) minX = s.ax;
    if (s.ax > maxX) maxX = s.ax;
    if (s.bx < minX) minX = s.bx;
    if (s.bx > maxX) maxX = s.bx;
    if (s.ay < minY) minY = s.ay;
    if (s.ay > maxY) maxY = s.ay;
    if (s.by < minY) minY = s.by;
    if (s.by > maxY) maxY = s.by;
  }
  if (!Number.isFinite(minX)) {
    minX = -10;
    maxX = 10;
    minY = -10;
    maxY = 10;
  }

  const safeMaxR = Math.max(1, maxRadiusKm);
  const pad = safeMaxR * 1.18 + Math.max(2, 0.05 * Math.max(maxX - minX, maxY - minY));
  minX -= pad;
  maxX += pad;
  minY -= pad;
  maxY += pad;

  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const cols = Math.max(16, Math.round(gridSize * Math.min(1.4, Math.max(0.7, spanX / Math.max(1, spanY)))));
  const rows = Math.max(16, Math.round(gridSize * Math.min(1.4, Math.max(0.7, spanY / Math.max(1, spanX)))));
  const stepX = spanX / cols;
  const stepY = spanY / rows;

  const values = new Float32Array((cols + 1) * (rows + 1));
  const isPoly = polygonRings.length > 0;

  for (let iy = 0; iy <= rows; iy += 1) {
    const y = minY + iy * stepY;
    const rowOff = iy * (cols + 1);
    for (let ix = 0; ix <= cols; ix += 1) {
      const x = minX + ix * stepX;
      let minD2 = Infinity;
      for (let s = 0; s < segments.length; s += 1) {
        const d2 = distSqToSegment(x, y, segments[s]);
        if (d2 < minD2) minD2 = d2;
      }
      let dist = Math.sqrt(minD2);
      if (isPoly) {
        for (let p = 0; p < polygonRings.length; p += 1) {
          const pr = polygonRings[p];
          if (pointInPlanarRing(x, y, pr.outer)) {
            let inHole = false;
            for (let h = 0; h < pr.holes.length; h += 1) {
              if (pointInPlanarRing(x, y, pr.holes[h])) {
                inHole = true;
                break;
              }
            }
            if (!inHole) {
              dist = -dist;
              break;
            }
          }
        }
      }
      values[rowOff + ix] = dist;
    }
  }

  return {
    lon0,
    lat0,
    kmPerDegLon,
    minX,
    minY,
    stepX,
    stepY,
    cols,
    rows,
    values,
    maxRadiusKm: safeMaxR,
  };
}

// Marching squares lookup table for cell bitmask (TL=8, TR=4, BR=2, BL=1)
// Edge IDs: 0=top, 1=right, 2=bottom, 3=left.
// Directed so interior (val <= level) stays on the left of each segment.
const MS_TABLE: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [], // 0
  [[3, 2]], // 1: BL
  [[2, 1]], // 2: BR
  [[3, 1]], // 3: BL,BR
  [[1, 0]], // 4: TR
  [
    [3, 0],
    [1, 2],
  ], // 5: BL,TR (saddle)
  [[2, 0]], // 6: BR,TR
  [[3, 0]], // 7: BL,BR,TR
  [[0, 3]], // 8: TL
  [[0, 2]], // 9: TL,BL
  [
    [0, 1],
    [2, 3],
  ], // 10: TL,BR (saddle)
  [[0, 1]], // 11: TL,BL,BR
  [[1, 3]], // 12: TL,TR
  [[1, 2]], // 13: TL,TR,BL
  [[2, 3]], // 14: TL,TR,BR
  [], // 15
];

function signedRingArea(ring: ReadonlyArray<[number, number]>): number {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    area += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1]);
  }
  return area * 0.5;
}

/**
 * Extract an exact zero-self-intersection Buffer Halo GeoJSON polygon/multipolygon
 * at `radiusKm` from a precomputed `GeometryDistanceField`.
 */
export function extractBufferContour(
  field: GeometryDistanceField,
  radiusKm: number,
): GeoJSON.Polygon | GeoJSON.MultiPolygon | null {
  const level = Math.max(0.05, radiusKm);
  const { cols, rows, minX, minY, stepX, stepY, values, lon0, lat0, kmPerDegLon } = field;
  const stride = cols + 1;

  // Map start edge key -> { toKey, ptA, ptB }
  const nextEdge = new Map<string, { toKey: string; x1: number; y1: number; x2: number; y2: number }>();

  const edgeKey = (ix: number, iy: number, edge: number): string => {
    if (edge === 0) return `H:${ix}:${iy}`;
    if (edge === 2) return `H:${ix}:${iy + 1}`;
    if (edge === 3) return `V:${ix}:${iy}`;
    return `V:${ix + 1}:${iy}`;
  };

  const interp = (v1: number, v2: number): number => {
    const denom = v2 - v1;
    if (Math.abs(denom) < 1e-9) return 0.5;
    return Math.max(0.001, Math.min(0.999, (level - v1) / denom));
  };

  const edgePoint = (
    ix: number,
    iy: number,
    edge: number,
    tl: number,
    tr: number,
    br: number,
    bl: number,
  ): [number, number] => {
    const x0 = minX + ix * stepX;
    const y0 = minY + iy * stepY;
    if (edge === 0) return [x0 + interp(tl, tr) * stepX, y0];
    if (edge === 1) return [x0 + stepX, y0 + interp(tr, br) * stepY];
    if (edge === 2) return [x0 + interp(bl, br) * stepX, y0 + stepY];
    return [x0, y0 + interp(tl, bl) * stepY];
  };

  for (let iy = 0; iy < rows; iy += 1) {
    const r0 = iy * stride;
    const r1 = (iy + 1) * stride;
    for (let ix = 0; ix < cols; ix += 1) {
      const tl = values[r0 + ix];
      const tr = values[r0 + ix + 1];
      const bl = values[r1 + ix];
      const br = values[r1 + ix + 1];
      const mask =
        (tl <= level ? 8 : 0) |
        (tr <= level ? 4 : 0) |
        (br <= level ? 2 : 0) |
        (bl <= level ? 1 : 0);
      if (mask === 0 || mask === 15) continue;

      const pairs = MS_TABLE[mask];
      for (let p = 0; p < pairs.length; p += 1) {
        const [eFrom, eTo] = pairs[p];
        const kFrom = edgeKey(ix, iy, eFrom);
        const kTo = edgeKey(ix, iy, eTo);
        const [x1, y1] = edgePoint(ix, iy, eFrom, tl, tr, br, bl);
        const [x2, y2] = edgePoint(ix, iy, eTo, tl, tr, br, bl);
        nextEdge.set(kFrom, { toKey: kTo, x1, y1, x2, y2 });
      }
    }
  }

  if (nextEdge.size === 0) return null;

  const visited = new Set<string>();
  const outerRings: Array<Array<[number, number]>> = [];
  const holeRings: Array<Array<[number, number]>> = [];

  for (const startKey of nextEdge.keys()) {
    if (visited.has(startKey)) continue;
    const planarLoop: Array<[number, number]> = [];
    let curr = startKey;
    let guard = 0;
    while (!visited.has(curr) && guard < 20_000) {
      visited.add(curr);
      const seg = nextEdge.get(curr);
      if (!seg) break;
      planarLoop.push([seg.x1, seg.y1]);
      curr = seg.toKey;
      guard += 1;
      if (curr === startKey) break;
    }
    if (planarLoop.length < 3) continue;

    const geoRing: Array<[number, number]> = planarLoop.map(([px, py]) => [
      lon0 + px / kmPerDegLon,
      Math.max(-85, Math.min(85, lat0 + py / KM_PER_DEG_LAT)),
    ]);
    geoRing.push([geoRing[0][0], geoRing[0][1]]);

    // Separate exterior loops vs interior holes by winding sign
    const area = signedRingArea(planarLoop);
    if (area >= 0) outerRings.push(geoRing);
    else holeRings.push(geoRing);
  }

  if (outerRings.length === 0) {
    if (holeRings.length === 0) return null;
    return holeRings.length === 1
      ? { type: "Polygon", coordinates: [holeRings[0]] }
      : { type: "MultiPolygon", coordinates: holeRings.map((r) => [r]) };
  }

  if (outerRings.length === 1) {
    return {
      type: "Polygon",
      coordinates: [outerRings[0], ...holeRings],
    };
  }

  // Attach any hole rings to their containing outer ring (simple bbox check)
  const polys: Array<Array<Array<[number, number]>>> = outerRings.map((r) => [r]);
  for (const hole of holeRings) {
    const sample = hole[0];
    let attached = false;
    for (const poly of polys) {
      const outer = poly[0];
      if (pointInPlanarRing(sample[0], sample[1], outer)) {
        poly.push(hole);
        attached = true;
        break;
      }
    }
    if (!attached) {
      polys[0].push(hole);
    }
  }

  return { type: "MultiPolygon", coordinates: polys };
}
