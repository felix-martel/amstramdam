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
  return { lon: wrappedLon === -0 ? 0 : wrappedLon, lat: lat === -0 ? 0 : lat };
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
