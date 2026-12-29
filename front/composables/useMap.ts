import L from "leaflet";
import { onBeforeUnmount } from "vue";
import { COLORS } from "../common/constants";
import { CREDITS, defaultBounds, getIcon, type IconOptions, LAYERS } from "../common/map";
import type { Coordinates } from "../types/game";

export interface MapInitOptions {
  allowZoom?: boolean;
  bounds?: L.LatLngBoundsExpression;
  credits?: string;
  maxZoom?: number | ((canvas: L.Map) => number);
  tiles?: string;
  extraCanvasParams?: L.MapOptions;
  extraTileParams?: L.TileLayerOptions;
  borders?: GeoJSON.Feature | GeoJSON.FeatureCollection | null;
}

export interface MapViewState {
  center: L.LatLng;
  zoom: number;
  maxZoom: number;
  zoomAllowed: boolean;
}

export function useMap() {
  let canvas: L.Map | undefined;
  let baseTileLayer: L.TileLayer | undefined;
  let borderLayers: L.Layer[] = [];
  const activeTimers = new Set<number>();

  function initialize(target: string | HTMLElement, options: MapInitOptions = {}): L.Map {
    const {
      allowZoom = true,
      bounds = defaultBounds,
      credits = CREDITS,
      maxZoom = 18,
      tiles = LAYERS.satellite,
      extraCanvasParams = {},
      extraTileParams = {},
      borders = null,
    } = options;

    canvas = L.map(target, {
      scrollWheelZoom: allowZoom,
      doubleClickZoom: allowZoom,
      zoomControl: false,
      boxZoom: false,
      bounceAtZoomLimits: false,
      ...extraCanvasParams,
    });
    canvas.fitBounds(bounds);

    if (typeof maxZoom === "number") {
      canvas.setMaxZoom(maxZoom);
    } else if (typeof maxZoom === "function") {
      canvas.setMaxZoom(maxZoom(canvas));
    }

    baseTileLayer = L.tileLayer(tiles, {
      attribution: credits,
      ...extraTileParams,
    });
    baseTileLayer.addTo(canvas);

    if (borders) {
      const geojsonData: GeoJSON.GeoJsonObject =
        borders.type === "FeatureCollection"
          ? borders
          : { type: "FeatureCollection", features: [borders] };
      const layerGroup = L.geoJSON(geojsonData, {
        interactive: false,
        style: { color: "white", weight: 3, fillColor: "transparent" },
      }).addTo(canvas);
      borderLayers = layerGroup.getLayers();
    }

    return canvas;
  }

  function getCanvas(): L.Map | undefined {
    return canvas;
  }

  function createMarker(
    coords: Coordinates,
    label: string,
    color: string = COLORS.BASE,
    options?: IconOptions,
  ): L.Marker {
    return L.marker([coords.lat, coords.lon], {
      icon: getIcon(color, label, options),
    });
  }

  function animateCircle(circle: L.Circle, radiusKm: number, timestepMs = 5): Promise<L.Circle> {
    return new Promise((resolve) => {
      const finalRadius = radiusKm * 1000;
      const step = Math.max(finalRadius / timestepMs, 1);
      const id = window.setInterval(() => {
        const current = circle.getRadius();
        if (current < finalRadius) {
          circle.setRadius(Math.min(current + step, finalRadius));
        } else {
          window.clearInterval(id);
          activeTimers.delete(id);
          resolve(circle);
        }
      }, timestepMs);
      activeTimers.add(id);
    });
  }

  function disableZoom(): void {
    canvas?.scrollWheelZoom.disable();
    canvas?.doubleClickZoom.disable();
  }

  function enableZoom(): void {
    canvas?.scrollWheelZoom.enable();
    canvas?.doubleClickZoom.enable();
  }

  function getMapState(): MapViewState | undefined {
    if (!canvas) return undefined;
    return {
      center: canvas.getCenter(),
      zoom: canvas.getZoom(),
      maxZoom: canvas.getMaxZoom(),
      zoomAllowed: canvas.scrollWheelZoom.enabled(),
    };
  }

  function setMapState(state: MapViewState, durationSec?: number): void {
    if (!canvas) return;
    if (typeof durationSec === "undefined") {
      canvas.setView(state.center, state.zoom);
      if (state.maxZoom) canvas.setMaxZoom(state.maxZoom);
      if (state.zoomAllowed) enableZoom();
    } else {
      canvas.flyTo(state.center, state.zoom, { duration: durationSec });
      const id = window.setTimeout(() => {
        activeTimers.delete(id);
        if (!canvas) return;
        if (state.maxZoom) canvas.setMaxZoom(state.maxZoom);
        if (state.zoomAllowed) enableZoom();
      }, durationSec * 1000);
      activeTimers.add(id);
    }
  }

  function removeAllLayers(): void {
    if (!canvas) return;
    canvas.eachLayer((layer) => {
      if (layer === baseTileLayer) return;
      if (borderLayers.includes(layer)) return;
      canvas?.removeLayer(layer);
    });
  }

  onBeforeUnmount(() => {
    for (const id of activeTimers) {
      window.clearInterval(id);
      window.clearTimeout(id);
    }
    activeTimers.clear();
    canvas?.remove();
    canvas = undefined;
  });

  return {
    initialize,
    getCanvas,
    createMarker,
    animateCircle,
    disableZoom,
    enableZoom,
    getMapState,
    setMapState,
    removeAllLayers,
  };
}
