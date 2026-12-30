import type { Coordinates } from "../types/game";

const MIN_LABEL_SPACING_PX = 60;
const MIN_TICK_SPACING_PX = 8;

/** Point at `fraction` of the great circle from `from` to `to`, on `from`'s side of the antimeridian. */
export function greatCirclePoint(from: Coordinates, to: Coordinates, fraction: number): Coordinates {
  const rad = Math.PI / 180;
  const toVector = ({ lon, lat }: Coordinates): [number, number, number] => [
    Math.cos(lat * rad) * Math.cos(lon * rad),
    Math.cos(lat * rad) * Math.sin(lon * rad),
    Math.sin(lat * rad),
  ];
  const a = toVector(from);
  const b = toVector(to);
  const angle = Math.acos(Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
  if (angle < 1e-9) return from;
  const wa = Math.sin((1 - fraction) * angle) / Math.sin(angle);
  const wb = Math.sin(fraction * angle) / Math.sin(angle);
  const [x, y, z] = [0, 1, 2].map((i) => wa * a[i] + wb * b[i]);
  const lon = Math.atan2(y, x) / rad;
  return {
    lon: lon + 360 * Math.round((from.lon - lon) / 360),
    lat: Math.atan2(z, Math.hypot(x, y)) / rad,
  };
}

/**
 * Round tick spacing (1, 2, or 5 × 10ⁿ km) for a ruler of `totalKm` drawn over
 * `lengthPx`, so that labels and ticks stay readable at any zoom.
 */
export function rulerSteps(totalKm: number, lengthPx: number): { majorKm: number; minorKm: number } {
  const kmPerPx = totalKm / lengthPx;
  const minMajorKm = MIN_LABEL_SPACING_PX * kmPerPx;
  const power = 10 ** Math.floor(Math.log10(minMajorKm));
  const majorKm = power * ([1, 2, 5].find((m) => m * power >= minMajorKm) ?? 10);
  const minorKm = majorKm / (majorKm / 10 / kmPerPx >= MIN_TICK_SPACING_PX ? 10 : 5);
  return { majorKm, minorKm };
}
