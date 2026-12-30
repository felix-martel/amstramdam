import { Effect, Schema } from "effect";

export class InvalidCoordinatesError extends Schema.TaggedError<InvalidCoordinatesError>()(
  "InvalidCoordinatesError",
  {
    lon: Schema.Unknown,
    lat: Schema.Unknown,
    message: Schema.String,
  },
) {}

export interface LonLat {
  readonly lon: number;
  readonly lat: number;
}

export type Position = readonly [number, number];

export type TargetGeometry =
  | {
      readonly type: "Polygon";
      readonly coordinates: ReadonlyArray<ReadonlyArray<Position>>;
    }
  | {
      readonly type: "MultiPolygon";
      readonly coordinates: ReadonlyArray<ReadonlyArray<ReadonlyArray<Position>>>;
    }
  | {
      readonly type: "LineString";
      readonly coordinates: ReadonlyArray<Position>;
    }
  | {
      readonly type: "MultiLineString";
      readonly coordinates: ReadonlyArray<ReadonlyArray<Position>>;
    };

export type GeometryKind = "point" | "polygon" | "line";

export function getGeometryKind(geometry?: TargetGeometry | null): GeometryKind {
  if (!geometry) return "point";
  if (geometry.type === "Polygon" || geometry.type === "MultiPolygon") return "polygon";
  return "line";
}

const WGS84_A = 6378137.0;
const WGS84_F = 1 / 298.257223563;
const WGS84_B = (1 - WGS84_F) * WGS84_A;
const DEG_TO_RAD = Math.PI / 180;
const EARTH_MEAN_RADIUS_KM = 6371.0088;

/**
 * Validate finite coordinates and wrap longitude into [-180, 180).
 * Matches Python `amstramdam.game.geo.normalize_coordinates`.
 */
export const normalizeCoordinates = Effect.fnUntraced(function* (
  lon: number,
  lat: number,
): Effect.fn.Return<LonLat, InvalidCoordinatesError> {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
    return yield* new InvalidCoordinatesError({
      lon,
      lat,
      message: `Coordinates must be finite numbers, got (${String(lon)}, ${String(lat)})`,
    });
  }
  if (lat < -90 || lat > 90) {
    return yield* new InvalidCoordinatesError({
      lon,
      lat,
      message: `Latitude must be in [-90, 90], got ${lat}`,
    });
  }
  const wrappedLon = ((((lon + 180) % 360) + 360) % 360) - 180;
  return { lon: wrappedLon === 0 ? 0 : wrappedLon, lat: lat === 0 ? 0 : lat };
});

function haversineKm(a: LonLat, b: LonLat): number {
  const dLat = (b.lat - a.lat) * DEG_TO_RAD;
  const dLon = (b.lon - a.lon) * DEG_TO_RAD;
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;
  const sinLat = Math.sin(dLat / 2);
  const sinLon = Math.sin(dLon / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;
  return 2 * EARTH_MEAN_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Geodesic distance in kilometers on the WGS-84 ellipsoid (Vincenty inverse
 * formula with haversine fallback for nearly antipodal points).
 */
export function geodesicDistanceKm(a: LonLat, b: LonLat): number {
  if (a.lat === b.lat && a.lon === b.lon) {
    return 0;
  }

  const phi1 = a.lat * DEG_TO_RAD;
  const phi2 = b.lat * DEG_TO_RAD;
  const L = (b.lon - a.lon) * DEG_TO_RAD;

  const U1 = Math.atan((1 - WGS84_F) * Math.tan(phi1));
  const U2 = Math.atan((1 - WGS84_F) * Math.tan(phi2));
  const sinU1 = Math.sin(U1);
  const cosU1 = Math.cos(U1);
  const sinU2 = Math.sin(U2);
  const cosU2 = Math.cos(U2);

  let lambda = L;
  let sinSigma = 0;
  let cosSigma = 0;
  let sigma = 0;
  let cosSqAlpha = 0;
  let cos2SigmaM = 0;
  let converged = false;

  for (let i = 0; i < 100; i += 1) {
    const sinLambda = Math.sin(lambda);
    const cosLambda = Math.cos(lambda);
    const t1 = cosU2 * sinLambda;
    const t2 = cosU1 * sinU2 - sinU1 * cosU2 * cosLambda;
    sinSigma = Math.sqrt(t1 * t1 + t2 * t2);
    if (sinSigma === 0) {
      return 0;
    }
    cosSigma = sinU1 * sinU2 + cosU1 * cosU2 * cosLambda;
    sigma = Math.atan2(sinSigma, cosSigma);
    const sinAlpha = (cosU1 * cosU2 * sinLambda) / sinSigma;
    cosSqAlpha = 1 - sinAlpha * sinAlpha;
    cos2SigmaM = cosSqAlpha !== 0 ? cosSigma - (2 * sinU1 * sinU2) / cosSqAlpha : 0;
    const C = (WGS84_F / 16) * cosSqAlpha * (4 + WGS84_F * (4 - 3 * cosSqAlpha));
    const prevLambda = lambda;
    lambda =
      L +
      (1 - C) *
        WGS84_F *
        sinAlpha *
        (sigma +
          C * sinSigma * (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM)));
    if (Math.abs(lambda - prevLambda) <= 1e-12) {
      converged = true;
      break;
    }
  }

  if (!converged) {
    return haversineKm(a, b);
  }

  const uSq = (cosSqAlpha * (WGS84_A * WGS84_A - WGS84_B * WGS84_B)) / (WGS84_B * WGS84_B);
  const A = 1 + (uSq / 16384) * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq)));
  const B = (uSq / 1024) * (256 + uSq * (-128 + uSq * (74 - 47 * uSq)));
  const deltaSigma =
    B *
    sinSigma *
    (cos2SigmaM +
      (B / 4) *
        (cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM) -
          (B / 6) * cos2SigmaM * (-3 + 4 * sinSigma * sinSigma) * (-3 + 4 * cos2SigmaM * cos2SigmaM)));

  return (WGS84_B * A * (sigma - deltaSigma)) / 1000;
}

function wrapDeltaLon(lon: number, refLon: number): number {
  let d = lon - refLon;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

function normalizeLon(lon: number): number {
  const wrapped = ((((lon + 180) % 360) + 360) % 360) - 180;
  return wrapped === 0 ? 0 : wrapped;
}

/**
 * Ray-casting point-in-ring test in longitude shifted relative to `point.lon`
 * so polygons straddling the antimeridian still test accurately.
 */
export function pointInRing(point: LonLat, ring: ReadonlyArray<Position>): boolean {
  if (ring.length < 3) return false;
  let inside = false;
  const py = point.lat;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const xi = wrapDeltaLon(ring[i][0], point.lon);
    const yi = ring[i][1];
    const xj = wrapDeltaLon(ring[j][0], point.lon);
    const yj = ring[j][1];
    // Skip degenerate edges spanning >180 deg across an unwrapped seam
    if (Math.abs(xi - xj) > 180) continue;
    const intersects = yi > py !== yj > py && 0 < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

/**
 * Test if `point` lies inside a GeoJSON polygon (inside exterior ring[0] and
 * outside any interior hole rings[1..]).
 */
export function pointInPolygon(
  point: LonLat,
  rings: ReadonlyArray<ReadonlyArray<Position>>,
): boolean {
  if (rings.length === 0) return false;
  if (!pointInRing(point, rings[0])) return false;
  for (let i = 1; i < rings.length; i += 1) {
    if (pointInRing(point, rings[i])) return false;
  }
  return true;
}

/**
 * Shortest geodesic distance (km) and closest point from `point` to a polyline
 * or closed ring. Segment projection happens in a local tangent plane around
 * `point.lat`, then exact WGS-84 geodesic distance is computed to the winner.
 */
export function distanceToPolylineKm(
  point: LonLat,
  coords: ReadonlyArray<Position>,
  closed: boolean,
): { readonly distKm: number; readonly closest: LonLat } {
  if (coords.length === 0) {
    return { distKm: Infinity, closest: point };
  }
  if (coords.length === 1) {
    const c: LonLat = { lon: normalizeLon(coords[0][0]), lat: coords[0][1] };
    return { distKm: geodesicDistanceKm(point, c), closest: c };
  }

  const cosLat = Math.max(0.05, Math.cos(point.lat * DEG_TO_RAD));
  let bestPlanarSq = Infinity;
  let bestCandidate: LonLat = { lon: normalizeLon(coords[0][0]), lat: coords[0][1] };

  const segCount = closed ? coords.length : coords.length - 1;
  for (let i = 0; i < segCount; i += 1) {
    const a = coords[i];
    const b = coords[(i + 1) % coords.length];
    const dLonA = wrapDeltaLon(a[0], point.lon);
    const dLonB = wrapDeltaLon(b[0], point.lon);
    if (Math.abs(dLonA - dLonB) > 180) continue;

    const ax = dLonA * cosLat;
    const ay = a[1] - point.lat;
    const bx = dLonB * cosLat;
    const by = b[1] - point.lat;
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    let t = lenSq === 0 ? 0 : (-ax * dx - ay * dy) / lenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;

    const px = ax + t * dx;
    const py = ay + t * dy;
    const distSq = px * px + py * py;
    if (distSq < bestPlanarSq) {
      bestPlanarSq = distSq;
      bestCandidate = {
        lon: normalizeLon(point.lon + dLonA + t * (dLonB - dLonA)),
        lat: a[1] + t * (b[1] - a[1]),
      };
    }
  }

  return {
    distKm: geodesicDistanceKm(point, bestCandidate),
    closest: bestCandidate,
  };
}

export interface GeometryDistanceResult {
  readonly distKm: number;
  readonly inside: boolean;
  readonly closest: LonLat;
}

/**
 * Geodesic distance from a guessed point to a non-point target geometry:
 * - Polygon / MultiPolygon: 0 km when inside (and not inside a hole);
 *   otherwise shortest distance to the closest boundary ring.
 * - LineString / MultiLineString: shortest distance to the closest line segment.
 */
export function distanceToGeometryKm(
  point: LonLat,
  geometry: TargetGeometry,
): GeometryDistanceResult {
  if (geometry.type === "Polygon") {
    if (pointInPolygon(point, geometry.coordinates)) {
      return { distKm: 0, inside: true, closest: point };
    }
    let best: { readonly distKm: number; readonly closest: LonLat } = {
      distKm: Infinity,
      closest: point,
    };
    for (const ring of geometry.coordinates) {
      const res = distanceToPolylineKm(point, ring, true);
      if (res.distKm < best.distKm) best = res;
    }
    return { distKm: best.distKm, inside: false, closest: best.closest };
  }

  if (geometry.type === "MultiPolygon") {
    for (const poly of geometry.coordinates) {
      if (pointInPolygon(point, poly)) {
        return { distKm: 0, inside: true, closest: point };
      }
    }
    let best: { readonly distKm: number; readonly closest: LonLat } = {
      distKm: Infinity,
      closest: point,
    };
    for (const poly of geometry.coordinates) {
      for (const ring of poly) {
        const res = distanceToPolylineKm(point, ring, true);
        if (res.distKm < best.distKm) best = res;
      }
    }
    return { distKm: best.distKm, inside: false, closest: best.closest };
  }

  if (geometry.type === "LineString") {
    const res = distanceToPolylineKm(point, geometry.coordinates, false);
    return { distKm: res.distKm, inside: false, closest: res.closest };
  }

  let best: { readonly distKm: number; readonly closest: LonLat } = {
    distKm: Infinity,
    closest: point,
  };
  for (const line of geometry.coordinates) {
    const res = distanceToPolylineKm(point, line, false);
    if (res.distKm < best.distKm) best = res;
  }
  return { distKm: best.distKm, inside: false, closest: best.closest };
}

function roundCoord(val: number, factor: number): number {
  const r = Math.round(val * factor) / factor;
  return r === 0 ? 0 : r;
}

/**
 * Douglas-Peucker polyline simplification in degree space.
 */
export function simplifyPolyline(
  coords: ReadonlyArray<Position>,
  toleranceDeg: number,
  decimals = 4,
): Array<Position> {
  const factor = 10 ** decimals;
  const roundPt = (p: Position): Position => [roundCoord(p[0], factor), roundCoord(p[1], factor)];
  if (coords.length <= 2 || toleranceDeg <= 0) {
    return coords.map(roundPt);
  }

  const tolSq = toleranceDeg * toleranceDeg;
  const keep = new Uint8Array(coords.length);
  keep[0] = 1;
  keep[coords.length - 1] = 1;

  const stack: Array<[number, number]> = [[0, coords.length - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    if (end - start <= 1) continue;
    const [x1, y1] = coords[start];
    const [x2, y2] = coords[end];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;

    let maxDistSq = -1;
    let maxIdx = -1;
    for (let i = start + 1; i < end; i += 1) {
      const [x, y] = coords[i];
      let t = lenSq === 0 ? 0 : ((x - x1) * dx + (y - y1) * dy) / lenSq;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const px = x1 + t * dx;
      const py = y1 + t * dy;
      const dSq = (x - px) * (x - px) + (y - py) * (y - py);
      if (dSq > maxDistSq) {
        maxDistSq = dSq;
        maxIdx = i;
      }
    }

    if (maxDistSq > tolSq && maxIdx !== -1) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }

  const out: Array<Position> = [];
  for (let i = 0; i < coords.length; i += 1) {
    if (keep[i]) out.push(roundPt(coords[i]));
  }
  return out;
}

export function simplifyRing(
  ring: ReadonlyArray<Position>,
  toleranceDeg: number,
  decimals = 4,
): Array<Position> {
  if (ring.length < 4) {
    return simplifyPolyline(ring, 0, decimals);
  }
  const simplified = simplifyPolyline(ring, toleranceDeg, decimals);
  if (simplified.length < 4) {
    // Keep at least a valid triangle + closing point from original ring
    const step = Math.max(1, Math.floor((ring.length - 1) / 3));
    const fallback = simplifyPolyline(
      [ring[0], ring[step], ring[Math.min(ring.length - 2, step * 2)], ring[0]],
      0,
      decimals,
    );
    return fallback;
  }
  const first = simplified[0];
  const last = simplified[simplified.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    simplified.push([first[0], first[1]]);
  }
  return simplified;
}

function ringPlanarArea(ring: ReadonlyArray<Position>): number {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    area += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  }
  return Math.abs(area) * 0.5;
}

/**
 * Simplify any TargetGeometry cleanly while preserving closed polygon rings
 * and dropping micro-rings below `minRingAreaDeg2` (except the largest ring).
 */
export function simplifyGeometry(
  geometry: TargetGeometry,
  toleranceDeg: number,
  decimals = 4,
  minRingAreaDeg2 = 0,
): TargetGeometry {
  if (geometry.type === "Polygon") {
    return {
      type: "Polygon",
      coordinates: geometry.coordinates
        .map((ring, idx) =>
          idx === 0 || ringPlanarArea(ring) >= minRingAreaDeg2
            ? simplifyRing(ring, toleranceDeg, decimals)
            : null,
        )
        .filter((r): r is Array<Position> => r !== null && r.length >= 4),
    };
  }
  if (geometry.type === "MultiPolygon") {
    const scored = geometry.coordinates.map((poly) => ({
      poly,
      area: poly.length > 0 ? ringPlanarArea(poly[0]) : 0,
    }));
    const maxArea = scored.reduce((m, s) => Math.max(m, s.area), 0);
    const kept = scored
      .filter((s) => s.area >= minRingAreaDeg2 || s.area === maxArea)
      .map((s) =>
        s.poly
          .map((ring, idx) =>
            idx === 0 || ringPlanarArea(ring) >= minRingAreaDeg2
              ? simplifyRing(ring, toleranceDeg, decimals)
              : null,
          )
          .filter((r): r is Array<Position> => r !== null && r.length >= 4),
      )
      .filter((p) => p.length > 0);
    if (kept.length === 1) {
      return { type: "Polygon", coordinates: kept[0] };
    }
    return { type: "MultiPolygon", coordinates: kept };
  }
  if (geometry.type === "LineString") {
    return {
      type: "LineString",
      coordinates: simplifyPolyline(geometry.coordinates, toleranceDeg, decimals),
    };
  }
  const lines = geometry.coordinates
    .map((line) => simplifyPolyline(line, toleranceDeg, decimals))
    .filter((l) => l.length >= 2);
  if (lines.length === 1) {
    return { type: "LineString", coordinates: lines[0] };
  }
  return { type: "MultiLineString", coordinates: lines };
}

function forEachPosition(geometry: TargetGeometry, fn: (pos: Position) => void): void {
  if (geometry.type === "LineString") {
    for (const p of geometry.coordinates) fn(p);
  } else if (geometry.type === "MultiLineString" || geometry.type === "Polygon") {
    for (const part of geometry.coordinates) {
      for (const p of part) fn(p);
    }
  } else {
    for (const poly of geometry.coordinates) {
      for (const ring of poly) {
        for (const p of ring) fn(p);
      }
    }
  }
}

/**
 * Compute backend [[maxLat, minLon], [minLat, maxLon]] bbox for a TargetGeometry.
 */
export function computeGeometryBbox(
  geometry: TargetGeometry,
): [[number, number], [number, number]] {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  forEachPosition(geometry, ([lon, lat]) => {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
  });
  if (!Number.isFinite(minLat)) {
    return [
      [0, 0],
      [0, 0],
    ];
  }
  return [
    [maxLat, minLon],
    [minLat, maxLon],
  ];
}

function lineMidpoint(coords: ReadonlyArray<Position>): LonLat {
  if (coords.length === 0) return { lon: 0, lat: 0 };
  if (coords.length === 1) return { lon: coords[0][0], lat: coords[0][1] };

  const segLengths: Array<number> = [];
  let total = 0;
  for (let i = 0; i < coords.length - 1; i += 1) {
    const d = geodesicDistanceKm(
      { lon: coords[i][0], lat: coords[i][1] },
      { lon: coords[i + 1][0], lat: coords[i + 1][1] },
    );
    segLengths.push(d);
    total += d;
  }
  const half = total / 2;
  let acc = 0;
  for (let i = 0; i < segLengths.length; i += 1) {
    if (acc + segLengths[i] >= half && segLengths[i] > 0) {
      const t = (half - acc) / segLengths[i];
      return {
        lon: coords[i][0] + t * (coords[i + 1][0] - coords[i][0]),
        lat: coords[i][1] + t * (coords[i + 1][1] - coords[i][1]),
      };
    }
    acc += segLengths[i];
  }
  const mid = coords[Math.floor(coords.length / 2)];
  return { lon: mid[0], lat: mid[1] };
}

function polygonVisualCenter(rings: ReadonlyArray<ReadonlyArray<Position>>): LonLat {
  const outer = rings[0];
  if (!outer || outer.length === 0) return { lon: 0, lat: 0 };

  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lon, lat] of outer) {
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }

  let best: LonLat = { lon: (minLon + maxLon) / 2, lat: (minLat + maxLat) / 2 };
  let bestDist = -1;

  const evalGrid = (
    loLon: number,
    hiLon: number,
    loLat: number,
    hiLat: number,
    steps: number,
  ): void => {
    for (let ix = 1; ix < steps; ix += 1) {
      const lon = loLon + ((hiLon - loLon) * ix) / steps;
      for (let iy = 1; iy < steps; iy += 1) {
        const lat = loLat + ((hiLat - loLat) * iy) / steps;
        const candidate: LonLat = { lon, lat };
        if (!pointInPolygon(candidate, rings)) continue;
        let minEdge = Infinity;
        for (const ring of rings) {
          const d = distanceToPolylineKm(candidate, ring, true).distKm;
          if (d < minEdge) minEdge = d;
        }
        if (minEdge > bestDist) {
          bestDist = minEdge;
          best = candidate;
        }
      }
    }
  };

  // Coarse pass + local refinement around best interior cell
  evalGrid(minLon, maxLon, minLat, maxLat, 14);
  if (bestDist > 0) {
    const stepLon = (maxLon - minLon) / 14;
    const stepLat = (maxLat - minLat) / 14;
    evalGrid(
      best.lon - stepLon,
      best.lon + stepLon,
      best.lat - stepLat,
      best.lat + stepLat,
      10,
    );
  } else {
    // Fallback for extremely thin slivers: average of vertices
    let sumLon = 0;
    let sumLat = 0;
    for (const [lon, lat] of outer) {
      sumLon += lon;
      sumLat += lat;
    }
    best = { lon: sumLon / outer.length, lat: sumLat / outer.length };
  }

  return best;
}

/**
 * Compute a representative label/anchor point strictly inside the largest ring
 * of a Polygon/MultiPolygon (pole of inaccessibility) or at the arc-length
 * midpoint of the longest LineString/MultiLineString.
 */
export function computeVisualCenter(geometry: TargetGeometry): LonLat {
  if (geometry.type === "Polygon") {
    return polygonVisualCenter(geometry.coordinates);
  }
  if (geometry.type === "MultiPolygon") {
    let bestPoly = geometry.coordinates[0] ?? [];
    let bestArea = -1;
    for (const poly of geometry.coordinates) {
      const area = poly.length > 0 ? ringPlanarArea(poly[0]) : 0;
      if (area > bestArea) {
        bestArea = area;
        bestPoly = poly;
      }
    }
    return polygonVisualCenter(bestPoly);
  }
  if (geometry.type === "LineString") {
    return lineMidpoint(geometry.coordinates);
  }
  let longest: ReadonlyArray<Position> = geometry.coordinates[0] ?? [];
  let bestLen = -1;
  for (const line of geometry.coordinates) {
    let len = 0;
    for (let i = 0; i < line.length - 1; i += 1) {
      len += geodesicDistanceKm(
        { lon: line[i][0], lat: line[i][1] },
        { lon: line[i + 1][0], lat: line[i + 1][1] },
      );
    }
    if (len > bestLen) {
      bestLen = len;
      longest = line;
    }
  }
  return lineMidpoint(longest);
}
