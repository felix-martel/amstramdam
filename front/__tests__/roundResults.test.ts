import { describe, expect, it } from "vitest";
import { type Box, placeLabels } from "../common/labelPlacement";
import { greatCirclePoint, rulerSteps } from "../common/ruler";

const VIEWPORT = { width: 800, height: 600 };

function layout(points: Array<[number, number]>, obstacles: Box[] = []): Box[] {
  const labels = points.map(([x, y]) => ({ x, y, width: 80, height: 20 }));
  return placeLabels(labels, obstacles, VIEWPORT).map(({ dx, dy }, i) => ({
    ...labels[i],
    x: labels[i].x + dx,
    y: labels[i].y + dy,
  }));
}

function overlaps(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
  );
}

describe("placeLabels", () => {
  it("keeps the labels of close markers apart", () => {
    const boxes = layout([
      [400, 300],
      [412, 304],
      [396, 312],
      [408, 290],
    ]);
    const pairs = boxes.flatMap((a, i) => boxes.slice(i + 1).map((b) => overlaps(a, b)));
    expect(pairs).not.toContain(true);
  });

  it("keeps a label on screen next to the edge, and off an obstacle", () => {
    const [corner] = layout([[795, 595]]);
    expect(corner.x + corner.width).toBeLessThanOrEqual(VIEWPORT.width);
    expect(corner.y + corner.height).toBeLessThanOrEqual(VIEWPORT.height);

    const panel = { x: 405, y: 0, width: 200, height: 600 };
    expect(overlaps(layout([[400, 300]], [panel])[0], panel)).toBe(false);
  });
});

describe("rulerSteps", () => {
  it("picks round steps that leave room for labels and ticks at any zoom", () => {
    expect(rulerSteps(273, 400)).toEqual({ majorKm: 50, minorKm: 10 });
    for (const [km, px] of [
      [273, 400],
      [273, 4000],
      [0.8, 300],
      [9000, 150],
    ]) {
      const { majorKm, minorKm } = rulerSteps(km, px);
      expect((majorKm * px) / km).toBeGreaterThanOrEqual(60);
      expect((minorKm * px) / km).toBeGreaterThanOrEqual(8);
    }
  });
});

describe("greatCirclePoint", () => {
  it("follows the great circle, across the antimeridian too", () => {
    const north = greatCirclePoint({ lon: 0, lat: 60 }, { lon: 90, lat: 60 }, 0.5);
    expect(north.lon).toBeCloseTo(45, 6);
    expect(north.lat).toBeCloseTo(67.79, 1); // atan(√2 · tan 60°)

    const pacific = greatCirclePoint({ lon: 170, lat: 0 }, { lon: 190, lat: 0 }, 0.75);
    expect(pacific.lon).toBeCloseTo(185, 6);
  });
});
