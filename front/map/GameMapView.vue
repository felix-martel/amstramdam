<template>
  <div id="map-wrapper" :class="{ shaded, terrain: isTerrain }">
    <div id="mapid"></div>
  </div>
</template>

<script setup lang="ts">
import type * as GeoJSON from "geojson";
import type { MapMouseEvent, Marker } from "maplibre-gl";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  createDistanceField,
  extractBufferContour,
  type GeometryDistanceField,
  geometryExtentPoints,
  shiftGeometryToWorld,
} from "../common/buffer";
import { COLORS, GAME_STATUS, MAP_ANIMATION } from "../common/constants";
import { formatDistance } from "../common/format";
import { locale, localize, messages } from "../common/i18n";
import { placeLabels } from "../common/labelPlacement";
import {
  CREDITS,
  CREDITS_SHORT,
  geodesicCirclePolygon,
  haversineKm,
  moveToSameWorld,
} from "../common/map";
import { useGameSocket } from "../composables/useGameSocket";
import { type MapViewState, type MarkerCreationOptions, useMap } from "../composables/useMap";
import { useBreakpoints } from "../composables/useMediaQuery";
import { useGameStore } from "../stores/game";
import type {
  AnswerCoordinates,
  Coordinates,
  GameSummaryData,
  GuessRecord,
  PlaceSummary,
  ScoreNotification,
  StatusUpdateEvent,
  TargetGeometry,
} from "../types/game";
import { createRulerOverlay, type Ruler } from "./rulerOverlay";

interface OverlayCircleEntry {
  id: string;
  center: Coordinates;
  radiusKm: number;
  color: string;
  fillOpacity: number;
  strokeOpacity: number;
  strokeWidth: number;
  /** Precomputed Buffer Halo polygon when target is a surface or line. */
  customPolygon?: GeoJSON.Polygon | GeoJSON.MultiPolygon | null;
}

interface OverlayTargetShapeEntry {
  id: string;
  geometry: TargetGeometry;
  color: string;
  fillOpacity: number;
  strokeOpacity: number;
  strokeWidth: number;
  casingWidth?: number;
}

interface OverlayLineEntry {
  id: string;
  from: Coordinates;
  to: Coordinates;
  color: string;
  strokeOpacity: number;
  strokeWidth: number;
}

const store = useGameStore();
const socket = useGameSocket();
const { isMobile, isNarrow } = useBreakpoints();
const {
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
} = useMap();

const shaded = ref(false);
const isTerrain = ref(false);

const circles = new Map<string, OverlayCircleEntry>();
const targetShapes = new Map<string, OverlayTargetShapeEntry>();
const lines = new Map<string, OverlayLineEntry>();
/** Rulers and labelled markers of the current round, laid out together to avoid overlaps. */
const rulers = new Map<string, Ruler>();
let roundMarkers: Marker[] = [];
let answerMarkers: Array<{ marker: Marker; name: string; nameEn?: string }> = [];
let rulerOverlay: ReturnType<typeof createRulerOverlay> | undefined;
let answerPoints: Coordinates[] = [];
let hoveredMarkers: Marker[] = [];
let groundTruth: Coordinates | undefined;
let groundTruthHaloGeom: TargetGeometry | undefined;
let groundTruthField: GeometryDistanceField | undefined;
let activeTargetShapeId: string | undefined;
let ownGuess: Coordinates | undefined;
let precorrectionState: MapViewState | undefined;
let maxZoom = 18;
let autozoomTimeout: number | undefined;
let nextOverlayId = 0;

const isRunning = computed(() => store.game.status === GAME_STATUS.RUNNING);

function isPolygonGeometry(geom: TargetGeometry): boolean {
  return geom.type === "Polygon" || geom.type === "MultiPolygon";
}

function getOrBuildDistanceField(requiredRadiusKm: number): GeometryDistanceField | undefined {
  if (!groundTruthHaloGeom || !groundTruth) return undefined;
  if (!groundTruthField || requiredRadiusKm > groundTruthField.maxRadiusKm) {
    groundTruthField = createDistanceField(
      groundTruthHaloGeom,
      Math.max(requiredRadiusKm * 1.15, groundTruthField?.maxRadiusKm ?? 10),
      groundTruth.lon,
      52,
    );
  }
  return groundTruthField;
}

function syncOverlay(): void {
  const features: GeoJSON.Feature[] = [];
  for (const circle of circles.values()) {
    const geometry =
      circle.customPolygon !== undefined
        ? circle.customPolygon
        : geodesicCirclePolygon(circle.center, circle.radiusKm);
    if (!geometry) continue;
    features.push({
      type: "Feature",
      properties: {
        kind: "circle",
        color: circle.color,
        fillOpacity: circle.fillOpacity,
        strokeOpacity: circle.strokeOpacity,
        strokeWidth: circle.strokeWidth,
      },
      geometry,
    });
  }
  for (const shape of targetShapes.values()) {
    const kind = isPolygonGeometry(shape.geometry) ? "target-polygon" : "target-line";
    features.push({
      type: "Feature",
      properties: {
        kind,
        color: shape.color,
        fillOpacity: shape.fillOpacity,
        strokeOpacity: shape.strokeOpacity,
        strokeWidth: shape.strokeWidth,
        ...(typeof shape.casingWidth === "number" ? { casingWidth: shape.casingWidth } : {}),
      },
      geometry: shape.geometry,
    });
  }
  for (const line of lines.values()) {
    features.push({
      type: "Feature",
      properties: {
        kind: "line",
        color: line.color,
        strokeOpacity: line.strokeOpacity,
        strokeWidth: line.strokeWidth,
      },
      geometry: {
        type: "LineString",
        coordinates: [
          [line.from.lon, line.from.lat],
          [line.to.lon, line.to.lat],
        ],
      },
    });
  }
  setOverlayFeatures(features);
}

/** Redraw the rulers, then move each marker's label where it hides the least. */
function layoutRound(): void {
  const canvas = getCanvas();
  if (!canvas || !rulerOverlay) return;
  const obstacles = rulerOverlay.draw(rulers.values());
  for (const panel of document.querySelectorAll(".column .box, .right-corner .box")) {
    obstacles.push(panel.getBoundingClientRect());
  }

  // zIndex already ranks markers: correct answer, own guess, then other players
  const ranked = roundMarkers
    .map((marker) => ({ marker, element: marker.getElement() }))
    .sort((a, b) => Number(b.element.style.zIndex) - Number(a.element.style.zIndex));
  const labels = ranked.map(({ element }) => element.querySelector<HTMLElement>(".icon-label"));
  const anchors = ranked.map(({ marker }, i) => ({
    ...canvas.project(marker.getLngLat()),
    width: labels[i]?.offsetWidth ?? 0,
    height: labels[i]?.offsetHeight ?? 0,
  }));
  const { clientWidth: width, clientHeight: height } = canvas.getContainer();
  placeLabels(anchors, obstacles, { width, height }).forEach(({ dx, dy }, i) => {
    const { offsetWidth } = ranked[i].element;
    if (!labels[i]) return;
    const { x, y, width: w, height: h } = anchors[i];
    const { backgroundColor } = getComputedStyle(ranked[i].element);
    rulerOverlay?.drawLeader({ x, y }, { x: x + dx, y: y + dy, width: w, height: h }, backgroundColor);
    labels[i].style.left = `${dx + offsetWidth / 2}px`;
    labels[i].style.top = `${dy + offsetWidth / 2}px`;
  });
}

function createAnswerMarker(
  coords: Coordinates,
  name: string,
  nameEn: string | undefined,
  options: MarkerCreationOptions,
): Marker {
  const marker = createMarker(coords, localize(name, nameEn), COLORS.TRUE, options);
  answerMarkers.push({ marker, name, nameEn });
  return marker;
}

watch(locale, () => {
  for (const { marker, name, nameEn } of answerMarkers) {
    const label = marker.getElement().querySelector(".icon-label");
    if (label) label.textContent = localize(name, nameEn);
  }
  layoutRound();
});

function addRoundMarker(marker: Marker): void {
  addMarker(marker);
  roundMarkers.push(marker);
  layoutRound();
}

function addRuler(rec: Pick<GuessRecord, "dist" | "inside" | "closest">, guess: Coordinates, key: string): void {
  if (!groundTruth || rec.inside || !rec.dist) return;
  rulers.set(key, {
    from: moveToSameWorld(rec.closest ?? groundTruth, guess),
    to: guess,
    totalKm: rec.dist,
    formatKm: (km) => formatDistance(km, store.game.small).toString(),
  });
  layoutRound();
}

function clearHoverMarkers(): void {
  for (const marker of hoveredMarkers) {
    removeMarker(marker);
  }
  hoveredMarkers = [];
}

function resetTargetFillOpacity(): void {
  const canvas = getCanvas();
  if (canvas?.getLayer("ams_target_polygon_fill")) {
    canvas.setPaintProperty("ams_target_polygon_fill", "fill-opacity", [
      "coalesce",
      ["get", "fillOpacity"],
      0.18,
    ]);
  }
}

function clearMap(): void {
  if (typeof autozoomTimeout !== "undefined") {
    window.clearTimeout(autozoomTimeout);
    autozoomTimeout = undefined;
  }
  cancelAnimations();
  resetTargetFillOpacity();
  clearHoverMarkers();
  clearMarkers();
  circles.clear();
  targetShapes.clear();
  lines.clear();
  rulers.clear();
  roundMarkers = [];
  answerMarkers = [];
  layoutRound();
  clearOverlay();
  answerPoints = [];
  shaded.value = false;
  groundTruth = undefined;
  groundTruthHaloGeom = undefined;
  groundTruthField = undefined;
  activeTargetShapeId = undefined;
  ownGuess = undefined;
}

function addOwnMarker(coords: Coordinates): void {
  ownGuess = coords;
  answerPoints.push(coords);
  const marker = createMarker(coords, store.getPlayerName(store.playerId), COLORS.SELF, {
    zIndex: 15,
  });
  addRoundMarker(marker);
}

function addTrueMarker(answer: AnswerCoordinates): void {
  let target: Coordinates = { lon: answer.lon, lat: answer.lat };
  if (ownGuess) {
    target = moveToSameWorld(target, ownGuess);
  }
  groundTruth = target;
  answerPoints.push(target);

  if (answer.geometry) {
    const shiftedGeom = shiftGeometryToWorld(answer.geometry, target.lon);
    const shiftedHalo = answer.haloGeometry
      ? shiftGeometryToWorld(answer.haloGeometry, target.lon)
      : shiftedGeom;
    groundTruthHaloGeom = shiftedHalo;
    groundTruthField = undefined;

    const shapeId = `target-shape-${(nextOverlayId += 1)}`;
    activeTargetShapeId = shapeId;
    targetShapes.set(shapeId, {
      id: shapeId,
      geometry: shiftedGeom,
      color: COLORS.TRUE,
      fillOpacity: 0.18,
      strokeOpacity: 0.96,
      strokeWidth: isPolygonGeometry(shiftedGeom) ? 1 : 1.5,
      casingWidth: 3,
    });
    for (const pt of geometryExtentPoints(shiftedHalo, target.lon)) {
      answerPoints.push(pt);
    }
    syncOverlay();
  }

  const marker = createAnswerMarker(target, answer.name, answer.name_en, { zIndex: 20 });
  addRoundMarker(marker);
}

function pulseInsideTarget(): Promise<void> {
  const canvas = getCanvas();
  if (!activeTargetShapeId || !canvas?.getLayer("ams_target_polygon_fill")) {
    return Promise.resolve();
  }
  return animateRadius(
    1,
    (progress) => {
      if (!canvas.getLayer("ams_target_polygon_fill")) return;
      canvas.setPaintProperty(
        "ams_target_polygon_fill",
        "fill-opacity",
        0.18 + Math.sin(progress * Math.PI) * 0.22,
      );
    },
    300,
  ).finally(() => {
    resetTargetFillOpacity();
  });
}

function drawAnimatedCircle(
  center: Coordinates,
  radiusKm: number,
  color: string,
  inside = false,
): Promise<void> {
  // Non-point target: render expanding geodesic Buffer Halo around the shape
  if (groundTruthHaloGeom) {
    if (inside || radiusKm <= 0.05) {
      return pulseInsideTarget();
    }
    const field = getOrBuildDistanceField(radiusKm);
    if (!field) return Promise.resolve();

    const id = `halo-${(nextOverlayId += 1)}`;
    const entry: OverlayCircleEntry = {
      id,
      center,
      radiusKm: 0.05,
      color,
      fillOpacity: 0.14,
      strokeOpacity: 0.9,
      strokeWidth: 0.75,
      customPolygon: extractBufferContour(field, 0.05),
    };
    circles.set(id, entry);
    syncOverlay();

    return animateRadius(
      radiusKm,
      (currentKm) => {
        const active = circles.get(id);
        if (!active) return;
        active.radiusKm = currentKm;
        active.customPolygon = extractBufferContour(field, currentKm);
        syncOverlay();
      },
      280,
    );
  }

  const id = `circle-${(nextOverlayId += 1)}`;
  const entry: OverlayCircleEntry = {
    id,
    center,
    radiusKm: 0.01,
    color,
    fillOpacity: 0.14,
    strokeOpacity: 0.9,
    strokeWidth: 0.75,
  };
  circles.set(id, entry);
  syncOverlay();

  return animateRadius(radiusKm, (currentKm) => {
    const active = circles.get(id);
    if (!active) return;
    active.radiusKm = currentKm;
    syncOverlay();
  });
}

function autoZoomOnResults(results: GuessRecord[], waitSec: number): void {
  const canvas = getCanvas();
  if (!canvas || !store.autozoom || results.length === 0 || answerPoints.length === 0) return;

  const refState = getMapState();
  disableZoom();
  canvas.setMaxZoom(maxZoom);

  // Include both markers and circle/halo extents when fitting bounds
  const fitPoints: Coordinates[] = [...answerPoints];
  for (const circle of circles.values()) {
    if (circle.customPolygon) {
      for (const pt of geometryExtentPoints(circle.customPolygon)) {
        fitPoints.push(pt);
      }
    } else {
      const poly = geodesicCirclePolygon(circle.center, circle.radiusKm, 8);
      for (const [lon, lat] of poly.coordinates[0]) {
        fitPoints.push({ lon, lat });
      }
    }
  }
  fitCoordinates(fitPoints, {
    padding: 80,
    durationMs: Math.round(MAP_ANIMATION.duration * 1000),
    maxZoom,
  });

  const resetDelayMs = Math.max(
    0,
    1000 * (waitSec - 2 * MAP_ANIMATION.duration - MAP_ANIMATION.deltaPad),
  );
  autozoomTimeout = window.setTimeout(() => {
    if (refState) {
      setMapState(refState, MAP_ANIMATION.duration);
    }
  }, resetDelayMs);
}

function displayResults(
  answer: AnswerCoordinates,
  results: GuessRecord[],
  waitSec: number,
): void {
  if (!groundTruth) {
    addTrueMarker(answer);
  }
  const truth = groundTruth;
  if (!truth) return;

  // Pre-size the shared distance field once for the widest player miss so all
  // multiplayer Buffer Halos animate from the exact same cached grid.
  if (groundTruthHaloGeom) {
    const maxMiss = results.reduce((acc, rec) => Math.max(acc, rec.dist ?? 0), 0);
    if (maxMiss > 0.05) {
      getOrBuildDistanceField(maxMiss);
    }
  }

  const animations = results.map((rec) => {
    const isSelf = rec.player === store.playerId;
    if (isSelf && ownGuess) {
      return Promise.resolve();
    }
    const color = isSelf ? COLORS.SELF : COLORS.BASE;
    return drawAnimatedCircle(truth, rec.dist ?? 0, color, Boolean(rec.inside)).then(() => {
      const guessCoords = moveToSameWorld(rec.guess, truth);
      answerPoints.push(guessCoords);
      const marker = createMarker(guessCoords, store.getPlayerName(rec.player), color, {
        zIndex: isSelf ? 15 : 10,
      });
      addRoundMarker(marker);
      if (isSelf) addRuler(rec, guessCoords, rec.player);
    });
  });

  void Promise.all(animations).then(() => {
    autoZoomOnResults(results, waitSec);
  });
}

function displayRunSummary(
  records: Array<{ guess: Coordinates; player: string; dist?: number; inside?: boolean }>,
  place: PlaceSummary,
  runIndex: number,
): void {
  const trueCoords: Coordinates = { lat: place.lat, lon: place.lon };
  const truthMarker = createAnswerMarker(trueCoords, place.location, place.location_en, {
    extraClasses: ["summary-icon", "truth-icon"],
    zIndex: 20,
  });
  addMarker(truthMarker);

  const runShapeId = place.geometry ? `summary-shape-${runIndex}` : undefined;
  const runHaloGeom = place.haloGeometry ?? place.geometry;
  if (runShapeId && place.geometry) {
    targetShapes.set(runShapeId, {
      id: runShapeId,
      geometry: place.geometry,
      color: COLORS.TRUE,
      fillOpacity: 0.08,
      strokeOpacity: 0.45,
      strokeWidth: isPolygonGeometry(place.geometry) ? 1.5 : 2.2,
      casingWidth: 4.5,
    });
  }

  const runCircleIds: string[] = [];
  const runLineEntries: OverlayLineEntry[] = [];
  const runGuessMarkers: Array<{ coords: Coordinates; isSelf: boolean; color: string }> = [];

  const maxDist = records.reduce((m, r) => Math.max(m, r.dist ?? 0), 0);
  const summaryField =
    runHaloGeom && maxDist > 0.05
      ? createDistanceField(runHaloGeom, maxDist, trueCoords.lon, 40)
      : undefined;

  for (let idx = 0; idx < records.length; idx += 1) {
    const record = records[idx];
    const isSelf = record.player === store.playerId;
    const color = isSelf ? COLORS.SELF : COLORS.BASE;
    const guessCoords = moveToSameWorld(record.guess, trueCoords);

    const lightMarker = createMarker(guessCoords, "", "black", {
      extraClasses: ["light"],
      zIndex: 5,
    });
    addMarker(lightMarker);

    runGuessMarkers.push({
      coords: guessCoords,
      isSelf,
      color,
    });

    if (!record.inside) {
      runLineEntries.push({
        id: `summary-line-${runIndex}-${idx}`,
        from: trueCoords,
        to: guessCoords,
        color: "purple",
        strokeOpacity: 0.85,
        strokeWidth: 1.6,
      });
    }

    if (isSelf) {
      const distKm = record.dist ?? haversineKm(trueCoords, guessCoords);
      if (!record.inside && distKm > 0.05) {
        const circleId = `summary-circle-${runIndex}-${idx}`;
        runCircleIds.push(circleId);
        circles.set(circleId, {
          id: circleId,
          center: trueCoords,
          radiusKm: distKm,
          color,
          fillOpacity: 0,
          strokeOpacity: 0.5,
          strokeWidth: 1,
          ...(summaryField ? { customPolygon: extractBufferContour(summaryField, distKm) } : {}),
        });
      }
    }
  }

  const truthEl = truthMarker.getElement();
  truthEl.addEventListener("mouseenter", () => {
    shaded.value = true;
    clearHoverMarkers();
    if (runShapeId) {
      const shape = targetShapes.get(runShapeId);
      if (shape) {
        shape.fillOpacity = 0.24;
        shape.strokeOpacity = 0.98;
        shape.strokeWidth = isPolygonGeometry(shape.geometry) ? 2.6 : 3.6;
      }
    }
    for (const id of runCircleIds) {
      const circle = circles.get(id);
      if (circle) {
        circle.fillOpacity = 0.16;
        circle.strokeOpacity = 1;
        circle.strokeWidth = 2;
      }
    }
    for (const line of runLineEntries) {
      lines.set(line.id, line);
    }
    for (const item of runGuessMarkers) {
      const label = item.isSelf ? messages.value.you : "";
      const m = createMarker(item.coords, label, item.color, { zIndex: 18 });
      addMarker(m);
      hoveredMarkers.push(m);
    }
    syncOverlay();
  });

  truthEl.addEventListener("mouseleave", () => {
    shaded.value = false;
    clearHoverMarkers();
    if (runShapeId) {
      const shape = targetShapes.get(runShapeId);
      if (shape) {
        shape.fillOpacity = 0.08;
        shape.strokeOpacity = 0.45;
        shape.strokeWidth = isPolygonGeometry(shape.geometry) ? 1.5 : 2.2;
      }
    }
    for (const id of runCircleIds) {
      const circle = circles.get(id);
      if (circle) {
        circle.fillOpacity = 0;
        circle.strokeOpacity = 0.5;
        circle.strokeWidth = 1;
      }
    }
    for (const line of runLineEntries) {
      lines.delete(line.id);
    }
    syncOverlay();
  });
}

function displayGameSummary({ places, records }: GameSummaryData): void {
  clearMap();
  for (let i = 0; i < records.length; i += 1) {
    if (places[i]) {
      displayRunSummary(records[i], places[i], i);
    }
  }
  syncOverlay();
}

function startCorrectionMode(summary: GameSummaryData): void {
  const canvas = getCanvas();
  if (!canvas) return;
  precorrectionState = getMapState();
  enableZoom();
  canvas.setMaxZoom(maxZoom);
  displayGameSummary(summary);
}

function endCorrection(): void {
  if (precorrectionState) {
    setMapState(precorrectionState, MAP_ANIMATION.duration);
    precorrectionState = undefined;
  }
}

function submitGuess(event: MapMouseEvent): void {
  if (!isRunning.value || store.game.hasAnswered) return;
  const data = {
    lon: event.lngLat.lng,
    lat: event.lngLat.lat,
    player: store.playerId,
  };
  addOwnMarker({ lon: data.lon, lat: data.lat });
  socket.emit("guess", data);
  store.markAnswered();
}

function ctrlClickMap(event: MapMouseEvent): void {
  if (event.originalEvent.ctrlKey) {
    submitGuess(event);
    event.originalEvent.preventDefault();
  }
}

socket.on<StatusUpdateEvent>("status-update", (event) => {
  if (event.status === GAME_STATUS.CORRECTION) {
    displayResults(event.payload.answer, event.payload.results, event.payload.wait_time);
  } else if (
    event.status === GAME_STATUS.RUNNING ||
    event.status === GAME_STATUS.LAUNCHING
  ) {
    clearMap();
    if (event.status === GAME_STATUS.LAUNCHING) {
      endCorrection();
    }
  } else if (event.status === GAME_STATUS.FINISHED) {
    startCorrectionMode(event.payload.full);
  }
});

socket.on<ScoreNotification>("score", ({ answer, dist, inside, closest }) => {
  addTrueMarker(answer);
  if (groundTruth) {
    void drawAnimatedCircle(groundTruth, dist, COLORS.SELF, Boolean(inside)).then(() => {
      if (ownGuess) addRuler({ dist, inside, closest }, ownGuess, "self");
    });
  }
});

onMounted(() => {
  const params = store.params;
  if (!params) return;

  if (params.tiles === "terrain") {
    isTerrain.value = true;
    maxZoom = 9;
  }

  const canvas = initialize("mapid", {
    allowZoom: true,
    bounds: params.bbox,
    maxZoom: (map) => (isMobile.value ? maxZoom : Math.max(maxZoom, map.getZoom() + 1)),
    credits: isNarrow.value ? CREDITS_SHORT : CREDITS,
    borders: params.borders,
    bordersStyle: params.borders_style ?? "outline",
    hideBasemapLayers: params.hide_basemap_layers ?? [],
  });

  if (params.borders_url) {
    void fetch(params.borders_url)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: GeoJSON.Feature | GeoJSON.FeatureCollection | null) => {
        if (data) setBordersData(data);
      })
      .catch(() => {
        // Non-fatal: map stays playable without reference borders
      });
  }

  rulerOverlay = createRulerOverlay(canvas);
  canvas.on("move", layoutRound);
  canvas.on("mousedown", ctrlClickMap);
  canvas.on("click", submitGuess);
});

onBeforeUnmount(() => {
  clearMap();
});
</script>

<style scoped>
#mapid {
  height: 100%;
  background-color: #1c2130;
  cursor: crosshair;
}

#map-wrapper {
  height: 100%;
}
</style>

<style>
#mapid .maplibregl-canvas {
  cursor: crosshair;
}

.ams-rulers {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  z-index: 1;
}

.ams-rulers path {
  fill: none;
}

.ams-rulers .casing {
  stroke: white;
  stroke-width: 3;
  stroke-opacity: 0.4;
}

.ams-rulers .line {
  stroke: #1c2130;
  stroke-width: 1;
}

.ams-rulers text {
  font-size: 10px;
  fill: #1c2130;
  text-anchor: middle;
  dominant-baseline: central;
  stroke: rgba(255, 255, 255, 0.7);
  stroke-width: 2px;
  paint-order: stroke;
}

.shaded .truth-icon:not(:hover) {
  background-color: rgba(0, 0, 0, 0.2) !important;
}

.shaded .truth-icon .icon-label {
  opacity: 0 !important;
}

.truth-icon .icon-label:hover {
  background-color: blue !important;
  opacity: 1 !important;
}
</style>
