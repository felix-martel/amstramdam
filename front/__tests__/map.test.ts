import { describe, expect, it } from "vitest";
import { escapeHtml, getIcon, getWorldId, moveToSameWorld } from "../common/map";

describe("escapeHtml & getIcon", () => {
  it("escapes HTML special characters to prevent XSS in marker labels", () => {
    const payload = `<img src=x onerror="alert('xss')">`;
    expect(escapeHtml(payload)).toBe("&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot;&gt;");

    const icon = getIcon("red", payload);
    const html = String(icon.options.html);
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });

  it("omits label markup when name is empty", () => {
    const icon = getIcon("blue", "", { small: true });
    expect(icon.options.html).toBe("");
    expect(icon.options.iconSize).toEqual([5, 5]);
  });
});

describe("world wrapping math", () => {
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
