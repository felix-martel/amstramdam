import L from "leaflet";
import type { Coordinates } from "../types/game";

export const LAYERS = {
  default: "https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png",
  labelled:
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}",
  terrainSSL:
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Terrain_Base/MapServer/tile/{z}/{y}/{x}",
  bwSSL: "https://tiles.stadiamaps.com/tiles/stamen_toner_background/{z}/{x}/{y}{r}.png",
  satellite:
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
} as const;

export const CREDITS = `Map tiles by <a href="https://www.esri.com">Esri</a> &amp; <a href="http://stamen.com">Stamen Design</a>.
Data by <a href="https://www.openstreetmap.org">OpenStreetMap</a> (ODbL) and
<a href="https://simplemaps.com/data/world-cities">World Cities Database</a> (CC BY 4.0)`;

export const CREDITS_SHORT = `Credits: <a href="https://www.esri.com">Esri</a> &amp; <a href="https://github.com/felix-martel/amstramdam">more</a>`;

export const defaultView = {
  center: [23.7, 7.6] as [number, number],
  zoom: 1,
};

export const defaultBounds: [[number, number], [number, number]] = [
  [66.95, 179.2166],
  [-54.2806, -178.1583],
];

const HTML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(raw: string): string {
  return raw.replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch] ?? ch);
}

export interface IconOptions {
  labelOnly?: boolean;
  extraClasses?: string[];
  small?: boolean;
}

export function getIcon(
  color = "red",
  name = "",
  { labelOnly = false, extraClasses = [], small = false }: IconOptions = {},
): L.DivIcon {
  const iconColor = labelOnly ? "transparent" : color;
  const html = name ? `<span class="icon-label">${escapeHtml(name)}</span>` : "";
  const className = [...extraClasses, "ams-icon", iconColor].join(" ");
  const size = small ? 5 : 10;
  return L.divIcon({
    className,
    iconSize: [size, size],
    html,
  });
}

/**
 * World copy number k such that 360*k - 180 <= lon < 360*k + 180.
 */
export function getWorldId(point: Coordinates): number {
  return Math.floor((point.lon + 180) / 360);
}

export function moveToWorld(point: Coordinates, worldId: number): Coordinates {
  return {
    lat: point.lat,
    lon: point.lon + (worldId - getWorldId(point)) * 360,
  };
}

/**
 * Shift `point` horizontally by multiples of 360 deg so it lies on the nearest
 * world copy to `reference` (prevents antimeridian lines spanning the map).
 */
export function moveToSameWorld(point: Coordinates, reference: Coordinates): Coordinates {
  const world = getWorldId(reference);
  const moved = moveToWorld(point, world);
  if (moved.lon > reference.lon + 180) {
    moved.lon -= 360;
  } else if (moved.lon < reference.lon - 180) {
    moved.lon += 360;
  }
  return moved;
}
