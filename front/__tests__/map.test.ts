import { describe, expect, it } from "vitest";
import {
  buildMonolithTopoStyle,
  createMarkerElement,
  escapeHtml,
  geodesicCirclePolygon,
  getWorldId,
  haversineKm,
  moveToSameWorld,
  toLngLatBounds,
} from "../common/map";

describe("escapeHtml & createMarkerElement", () => {
  it("escapes HTML special characters", () => {
    const payload = `<img src=x onerror="alert('xss')">`;
    expect(escapeHtml(payload)).toBe("&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot;&gt;");
  });

  it("renders marker labels via textContent so HTML payloads cannot execute", () => {
    const payload = `<img src=x onerror="alert('xss')">`;
    const el = createMarkerElement("red", payload);
    expect(el.classList.contains("ams-icon")).toBe(true);
    expect(el.classList.contains("red")).toBe(true);
    expect(el.querySelector("img")).toBeNull();
    expect(el.querySelector(".icon-label")?.textContent).toBe(payload);
  });

  it("omits label markup when name is empty and applies small class", () => {
    const el = createMarkerElement("blue", "", { small: true });
    expect(el.querySelector(".icon-label")).toBeNull();
    expect(el.classList.contains("small")).toBe(true);
  });
});

describe("buildMonolithTopoStyle", () => {
  it("strips all symbol label layers by default for label-free gameplay", () => {
    const style = buildMonolithTopoStyle();
    const symbolLayers = style.layers.filter((layer) => layer.type === "symbol");
    expect(symbolLayers).toHaveLength(0);
    expect(style.glyphs).toBeUndefined();
    expect(style.layers.some((layer) => layer.id === "relief_dem" && layer.type === "hillshade")).toBe(true);
    expect(style.layers.some((layer) => layer.id === "contours_major")).toBe(true);
  });

  it("adds place label layers and glyphs when showLabels is enabled for the editor", () => {
    const style = buildMonolithTopoStyle({ showLabels: true });
    const symbolLayers = style.layers.filter((layer) => layer.type === "symbol");
    expect(symbolLayers.length).toBeGreaterThan(0);
    expect(style.glyphs).toContain("openfreemap.org/fonts");
  });
});

describe("coordinate & geometry utilities", () => {
  it("converts backend [lat, lon] bboxes to sorted MapLibre [lon, lat] bounds with latitude clamping", () => {
    expect(
      toLngLatBounds([
        [66.95, 179.2],
        [-54.28, -178.15],
      ]),
    ).toEqual([
      [-178.15, -54.28],
      [179.2, 66.95],
    ]);

    expect(
      toLngLatBounds([
        [90, 10],
        [-90, -10],
      ]),
    ).toEqual([
      [-10, -85],
      [10, 85],
    ]);
  });

  it("computes haversine distance and closed geodesic circle polygons", () => {
    // Paris to Lyon is ~392 km
    const dist = haversineKm({ lat: 48.8566, lon: 2.3522 }, { lat: 45.764, lon: 4.8357 });
    expect(dist).toBeGreaterThan(385);
    expect(dist).toBeLessThan(400);

    const poly = geodesicCirclePolygon({ lat: 45.777, lon: 3.087 }, 100, 36);
    expect(poly.type).toBe("Polygon");
    const ring = poly.coordinates[0];
    expect(ring).toHaveLength(37);
    expect(ring[0]).toEqual(ring[ring.length - 1]);
  });

  it("identifies world copies correctly across boundaries", () => {
    expect(getWorldId({ lon: 0, lat: 0 })).toBe(0);
    expect(getWorldId({ lon: 185, lat: 0 })).toBe(1);
    expect(getWorldId({ lon: -185, lat: 0 })).toBe(-1);
  });

  it("moves points across the antimeridian to the nearest copy of reference", () => {
    const moved = moveToSameWorld({ lon: -179, lat: 10 }, { lon: 179, lat: 10 });
    expect(moved.lon).toBeCloseTo(181);
    expect(moved.lat).toBe(10);

    const movedWest = moveToSameWorld({ lon: 179, lat: -5 }, { lon: -179, lat: -5 });
    expect(movedWest.lon).toBeCloseTo(-181);
  });
});
