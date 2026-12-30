import type * as GeoJSON from "geojson";
import maplibregl, { type GeoJSONSource, type LngLat, type MapOptions } from "maplibre-gl";
import { onBeforeUnmount } from "vue";
import { COLORS } from "../common/constants";
import {
  BORDERS_SOURCE_ID,
  buildMonolithTopoStyle,
  createMarkerElement,
  CREDITS,
  defaultBounds,
  type IconOptions,
  OVERLAY_SOURCE_ID,
  toLngLatBounds,
} from "../common/map";
import type { BorderDisplayStyle, Coordinates } from "../types/game";

export interface MapInitOptions {
  allowZoom?: boolean;
  /** Bounding box in backend [[lat1, lon1], [lat2, lon2]] format. */
  bounds?: [[number, number], [number, number]];
  credits?: string;
  maxZoom?: number | ((map: maplibregl.Map) => number);
  showLabels?: boolean;
  extraCanvasParams?: Partial<MapOptions>;
  borders?: GeoJSON.Feature | GeoJSON.FeatureCollection | null;
  bordersStyle?: BorderDisplayStyle;
  hideBasemapLayers?: ReadonlyArray<string>;
}

export interface MapViewState {
  center: LngLat;
  zoom: number;
  maxZoom: number;
  zoomAllowed: boolean;
}

export interface MarkerCreationOptions extends IconOptions {
  draggable?: boolean;
  zIndex?: number;
}

export function useMap() {
  let map: maplibregl.Map | undefined;
  let zoomEnabled = true;
  let pendingOverlay: GeoJSON.FeatureCollection | null = null;
  let pendingBorders: GeoJSON.FeatureCollection | null = null;
  const managedMarkers = new Set<maplibregl.Marker>();
  const activeTimers = new Set<number>();
  const activeFrames = new Set<number>();

  function flushOverlay(): void {
    if (!map) return;
    if (pendingOverlay) {
      const source = map.getSource(OVERLAY_SOURCE_ID) as GeoJSONSource | undefined;
      if (source) {
        source.setData(pendingOverlay);
        pendingOverlay = null;
      }
    }
    if (pendingBorders) {
      const bSource = map.getSource(BORDERS_SOURCE_ID) as GeoJSONSource | undefined;
      if (bSource) {
        bSource.setData(pendingBorders);
        pendingBorders = null;
      }
    }
  }

  function setBordersData(data: GeoJSON.Feature | GeoJSON.FeatureCollection | null): void {
    const fc: GeoJSON.FeatureCollection =
      data === null
        ? { type: "FeatureCollection", features: [] }
        : data.type === "FeatureCollection"
          ? data
          : { type: "FeatureCollection", features: [data] };
    if (!map) {
      pendingBorders = fc;
      return;
    }
    const source = map.getSource(BORDERS_SOURCE_ID) as GeoJSONSource | undefined;
    if (source) {
      source.setData(fc);
      pendingBorders = null;
    } else {
      pendingBorders = fc;
    }
  }

  function initialize(target: string | HTMLElement, options: MapInitOptions = {}): maplibregl.Map {
    const {
      allowZoom = true,
      bounds = defaultBounds,
      credits = CREDITS,
      maxZoom = 18,
      showLabels = false,
      extraCanvasParams = {},
      borders = null,
      bordersStyle = "outline",
      hideBasemapLayers = [],
    } = options;

    zoomEnabled = allowZoom;

    map = new maplibregl.Map({
      container: target,
      style: buildMonolithTopoStyle({ showLabels, borders, bordersStyle, hideBasemapLayers }),
      bounds: toLngLatBounds(bounds),
      fitBoundsOptions: { padding: 12 },
      scrollZoom: allowZoom,
      doubleClickZoom: allowZoom,
      dragRotate: false,
      touchPitch: false,
      pitchWithRotate: false,
      attributionControl: false,
      ...extraCanvasParams,
    });

    if (credits) {
      map.addControl(
        new maplibregl.AttributionControl({
          compact: false,
          customAttribution: credits,
        }),
        "bottom-right",
      );
    }

    if (typeof maxZoom === "number") {
      map.setMaxZoom(maxZoom);
    } else if (typeof maxZoom === "function") {
      map.setMaxZoom(maxZoom(map));
    }

    map.on("load", flushOverlay);
    map.on("styledata", flushOverlay);

    return map;
  }

  function getCanvas(): maplibregl.Map | undefined {
    return map;
  }

  function createMarker(
    coords: Coordinates,
    label: string,
    color: string = COLORS.BASE,
    options: MarkerCreationOptions = {},
  ): maplibregl.Marker {
    const { draggable = false, zIndex, ...iconOptions } = options;
    const element = createMarkerElement(color, label, iconOptions);
    if (typeof zIndex === "number") {
      element.style.zIndex = String(zIndex);
    }
    const marker = new maplibregl.Marker({
      element,
      anchor: "center",
      draggable,
    }).setLngLat([coords.lon, coords.lat]);
    return marker;
  }

  function addMarker(marker: maplibregl.Marker): maplibregl.Marker {
    if (map) {
      marker.addTo(map);
      managedMarkers.add(marker);
    }
    return marker;
  }

  function removeMarker(marker: maplibregl.Marker): void {
    marker.remove();
    managedMarkers.delete(marker);
  }

  function clearMarkers(): void {
    for (const marker of managedMarkers) {
      marker.remove();
    }
    managedMarkers.clear();
  }

  function setOverlayFeatures(features: GeoJSON.Feature[]): void {
    const fc: GeoJSON.FeatureCollection = { type: "FeatureCollection", features };
    if (!map) {
      pendingOverlay = fc;
      return;
    }
    const source = map.getSource(OVERLAY_SOURCE_ID) as GeoJSONSource | undefined;
    if (source) {
      source.setData(fc);
      pendingOverlay = null;
    } else {
      pendingOverlay = fc;
    }
  }

  function clearOverlay(): void {
    setOverlayFeatures([]);
  }

  function cancelAnimations(): void {
    for (const frameId of activeFrames) {
      window.cancelAnimationFrame(frameId);
    }
    activeFrames.clear();
  }

  function animateRadius(
    radiusKm: number,
    onFrame: (currentKm: number) => void,
    durationMs = 240,
  ): Promise<void> {
    if (radiusKm <= 0.01) {
      onFrame(radiusKm);
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const start = performance.now();
      const step = (now: number): void => {
        const progress = Math.min(1, (now - start) / durationMs);
        // Ease-out cubic for snappy, readable expansion
        const eased = 1 - (1 - progress) ** 3;
        onFrame(Math.max(0.01, radiusKm * eased));
        if (progress < 1) {
          const nextId = window.requestAnimationFrame((t) => {
            activeFrames.delete(nextId);
            step(t);
          });
          activeFrames.add(nextId);
        } else {
          resolve();
        }
      };
      const firstId = window.requestAnimationFrame((t) => {
        activeFrames.delete(firstId);
        step(t);
      });
      activeFrames.add(firstId);
    });
  }

  function disableZoom(): void {
    zoomEnabled = false;
    map?.scrollZoom.disable();
    map?.doubleClickZoom.disable();
    map?.touchZoomRotate.disable();
  }

  function enableZoom(): void {
    zoomEnabled = true;
    map?.scrollZoom.enable();
    map?.doubleClickZoom.enable();
    map?.touchZoomRotate.enable();
    map?.touchZoomRotate.disableRotation();
  }

  function getMapState(): MapViewState | undefined {
    if (!map) return undefined;
    return {
      center: map.getCenter(),
      zoom: map.getZoom(),
      maxZoom: map.getMaxZoom(),
      zoomAllowed: zoomEnabled,
    };
  }

  function setMapState(state: MapViewState, durationSec?: number): void {
    if (!map) return;
    if (typeof durationSec === "undefined") {
      map.jumpTo({ center: state.center, zoom: state.zoom });
      if (state.maxZoom) map.setMaxZoom(state.maxZoom);
      if (state.zoomAllowed) enableZoom();
    } else {
      map.flyTo({
        center: state.center,
        zoom: state.zoom,
        duration: Math.round(durationSec * 1000),
      });
      const id = window.setTimeout(() => {
        activeTimers.delete(id);
        if (!map) return;
        if (state.maxZoom) map.setMaxZoom(state.maxZoom);
        if (state.zoomAllowed) enableZoom();
      }, durationSec * 1000);
      activeTimers.add(id);
    }
  }

  function fitCoordinates(
    points: Coordinates[],
    options: { padding?: number; durationMs?: number; maxZoom?: number } = {},
  ): void {
    if (!map || points.length === 0) return;
    const { padding = 60, durationMs = 500, maxZoom } = options;
    const bounds = new maplibregl.LngLatBounds();
    for (const pt of points) {
      bounds.extend([pt.lon, pt.lat]);
    }
    map.fitBounds(bounds, {
      padding,
      duration: durationMs,
      ...(typeof maxZoom === "number" ? { maxZoom } : {}),
    });
  }

  function removeAllLayers(): void {
    cancelAnimations();
    clearMarkers();
    clearOverlay();
  }

  onBeforeUnmount(() => {
    cancelAnimations();
    for (const id of activeTimers) {
      window.clearTimeout(id);
    }
    activeTimers.clear();
    clearMarkers();
    map?.remove();
    map = undefined;
  });

  return {
    initialize,
    getCanvas,
    createMarker,
    addMarker,
    removeMarker,
    clearMarkers,
    setOverlayFeatures,
    setBordersData,
    clearOverlay,
    animateRadius,
    cancelAnimations,
    disableZoom,
    enableZoom,
    getMapState,
    setMapState,
    fitCoordinates,
    removeAllLayers,
  };
}
