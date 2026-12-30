import type { Map as MapLibreMap } from "maplibre-gl";
import type { Box } from "../common/labelPlacement";
import { greatCirclePoint, rulerSteps } from "../common/ruler";
import type { Coordinates } from "../types/game";

export interface Ruler {
  from: Coordinates;
  to: Coordinates;
  totalKm: number;
  formatKm: (km: number) => string;
}

const SVG_NS = "http://www.w3.org/2000/svg";
const CURVE_STEPS = 48;
const MIN_LENGTH_PX = 24;
const MIN_LEADER_PX = 16;
const LABEL_HEIGHT = 12;
const LABEL_CHAR_WIDTH = 5.3;
const LABEL_DISTANCE = 13;
const LABEL_MARGIN = 10;

function svg(tag: string, attrs: Record<string, string | number>, text?: string): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  if (text) el.textContent = text;
  return el;
}

/** SVG layer under the markers that draws graduated distance rulers in screen space. */
export function createRulerOverlay(map: MapLibreMap) {
  const root = svg("svg", { class: "ams-rulers" });
  map.getCanvasContainer().appendChild(root);

  function drawRuler({ from, to, totalKm, formatKm }: Ruler): Box[] {
    const project = (fraction: number) => {
      const { lon, lat } = greatCirclePoint(from, to, fraction);
      return map.project([lon, lat]);
    };
    const curve = Array.from({ length: CURVE_STEPS + 1 }, (_, i) => project(i / CURVE_STEPS));
    let lengthPx = 0;
    for (let i = 1; i < curve.length; i += 1) lengthPx += curve[i].dist(curve[i - 1]);
    if (lengthPx < MIN_LENGTH_PX) return [];

    const { majorKm, minorKm } = rulerSteps(totalKm, lengthPx);
    const kmToPx = lengthPx / totalKm;
    let ticks = "";
    const labels: SVGElement[] = [];
    const boxes: Box[] = curve.map(({ x, y }) => ({ x: x - 3, y: y - 3, width: 6, height: 6 }));

    // Unit vector along the ruler at `fraction`, and its normal pointing down-screen
    const frameAt = (fraction: number) => {
      const before = project(Math.max(0, fraction - 0.01));
      const dir = project(Math.min(1, fraction + 0.01)).sub(before).unit();
      const normal = dir.x >= 0 ? { x: -dir.y, y: dir.x } : { x: dir.y, y: -dir.x };
      let angle = (Math.atan2(dir.y, dir.x) * 180) / Math.PI;
      if (Math.abs(angle) > 90) angle += 180;
      return { point: project(fraction), normal, angle };
    };

    const addTick = (km: number, size: number) => {
      const { point, normal } = frameAt(km / totalKm);
      ticks += `M${point.x} ${point.y}l${normal.x * size} ${normal.y * size}`;
    };
    const addLabel = (km: number, atKm = km) => {
      const { point, normal, angle } = frameAt(atKm / totalKm);
      const text = formatKm(km);
      const x = point.x + normal.x * LABEL_DISTANCE;
      const y = point.y + normal.y * LABEL_DISTANCE;
      labels.push(svg("text", { x, y, transform: `rotate(${angle} ${x} ${y})` }, text));
      const width = text.length * LABEL_CHAR_WIDTH;
      const cos = Math.abs(Math.cos((angle * Math.PI) / 180));
      const sin = Math.abs(Math.sin((angle * Math.PI) / 180));
      const w = width * cos + LABEL_HEIGHT * sin;
      const h = width * sin + LABEL_HEIGHT * cos;
      boxes.push({ x: x - w / 2, y: y - h / 2, width: w, height: h });
    };

    // The total sits at the far end, clear of the marker; drop round labels that would touch it
    const totalWidth = formatKm(totalKm).length * LABEL_CHAR_WIDTH;
    const totalOffset = totalWidth / 2 + LABEL_MARGIN;
    const count = Math.floor(totalKm / minorKm);
    const minorPerMajor = Math.round(majorKm / minorKm);
    for (let i = 1; i <= count; i += 1) {
      const km = i * minorKm;
      const isMajor = i % minorPerMajor === 0;
      addTick(km, isMajor ? 6 : 3);
      if (isMajor && (totalKm - km) * kmToPx > totalOffset + totalWidth + LABEL_MARGIN) addLabel(km);
    }

    const line = `M${curve.map((p) => `${p.x} ${p.y}`).join("L")}`;
    root.append(svg("path", { d: line + ticks, class: "casing" }));
    root.append(svg("path", { d: line + ticks, class: "line" }));
    addLabel(totalKm, totalKm - Math.min(totalKm / 2, totalOffset / kmToPx));
    root.append(...labels);
    return boxes;
  }

  return {
    /** Tie a label pushed away from its marker back to it. */
    drawLeader(from: { x: number; y: number }, label: Box, color: string): void {
      const x = Math.min(Math.max(from.x, label.x), label.x + label.width);
      const y = Math.min(Math.max(from.y, label.y), label.y + label.height);
      if (Math.hypot(x - from.x, y - from.y) < MIN_LEADER_PX) return;
      root.append(svg("path", { d: `M${from.x} ${from.y}L${x} ${y}`, stroke: color }));
    },

    /** Redraw every ruler for the current view and return the pixels they occupy. */
    draw(rulers: Iterable<Ruler>): Box[] {
      root.replaceChildren();
      return [...rulers].flatMap(drawRuler);
    },
  };
}
