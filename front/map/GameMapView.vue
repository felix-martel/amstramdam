<template>
  <div id="map-wrapper" :class="{ shaded, terrain: isTerrain }">
    <div id="mapid"></div>
  </div>
</template>

<script setup lang="ts">
import type * as GeoJSON from "geojson";
import type { MapMouseEvent, Marker } from "maplibre-gl";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { COLORS, GAME_STATUS, MAP_ANIMATION } from "../common/constants";
import {
  CREDITS,
  CREDITS_SHORT,
  geodesicCirclePolygon,
  haversineKm,
  moveToSameWorld,
} from "../common/map";
import { useGameSocket } from "../composables/useGameSocket";
import { type MapViewState, useMap } from "../composables/useMap";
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
} from "../types/game";

interface OverlayCircleEntry {
  id: string;
  center: Coordinates;
  radiusKm: number;
  color: string;
  fillOpacity: number;
  strokeOpacity: number;
  strokeWidth: number;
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
const lines = new Map<string, OverlayLineEntry>();
let answerPoints: Coordinates[] = [];
let hoveredMarkers: Marker[] = [];
let groundTruth: Coordinates | undefined;
let ownGuess: Coordinates | undefined;
let precorrectionState: MapViewState | undefined;
let maxZoom = 18;
let autozoomTimeout: number | undefined;
let nextOverlayId = 0;

const isRunning = computed(() => store.game.status === GAME_STATUS.RUNNING);

function syncOverlay(): void {
  const features: GeoJSON.Feature[] = [];
  for (const circle of circles.values()) {
    features.push({
      type: "Feature",
      properties: {
        kind: "circle",
        color: circle.color,
        fillOpacity: circle.fillOpacity,
        strokeOpacity: circle.strokeOpacity,
        strokeWidth: circle.strokeWidth,
      },
      geometry: geodesicCirclePolygon(circle.center, circle.radiusKm),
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

function clearHoverMarkers(): void {
  for (const marker of hoveredMarkers) {
    removeMarker(marker);
  }
  hoveredMarkers = [];
}

function clearMap(): void {
  if (typeof autozoomTimeout !== "undefined") {
    window.clearTimeout(autozoomTimeout);
    autozoomTimeout = undefined;
  }
  cancelAnimations();
  clearHoverMarkers();
  clearMarkers();
  circles.clear();
  lines.clear();
  clearOverlay();
  answerPoints = [];
  shaded.value = false;
  groundTruth = undefined;
  ownGuess = undefined;
}

function addOwnMarker(coords: Coordinates): void {
  ownGuess = coords;
  answerPoints.push(coords);
  const marker = createMarker(coords, store.getPlayerName(store.playerId), COLORS.SELF, {
    zIndex: 15,
  });
  addMarker(marker);
}

function addTrueMarker(answer: AnswerCoordinates): void {
  let target: Coordinates = { lon: answer.lon, lat: answer.lat };
  if (ownGuess) {
    target = moveToSameWorld(target, ownGuess);
  }
  groundTruth = target;
  answerPoints.push(target);
  const marker = createMarker(target, answer.name, COLORS.TRUE, { zIndex: 20 });
  addMarker(marker);
}

function drawAnimatedCircle(
  center: Coordinates,
  radiusKm: number,
  color: string,
): Promise<void> {
  const id = `circle-${(nextOverlayId += 1)}`;
  const entry: OverlayCircleEntry = {
    id,
    center,
    radiusKm: 0.01,
    color,
    fillOpacity: 0.14,
    strokeOpacity: 0.9,
    strokeWidth: 2,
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

function autoZoomOnResults(results: GuessRecord[]): void {
  const canvas = getCanvas();
  if (!canvas || !store.autozoom || results.length === 0 || answerPoints.length === 0) return;

  const refState = getMapState();
  disableZoom();
  canvas.setMaxZoom(maxZoom);

  // Include both markers and circle extents when fitting bounds
  const fitPoints: Coordinates[] = [...answerPoints];
  for (const circle of circles.values()) {
    const poly = geodesicCirclePolygon(circle.center, circle.radiusKm, 8);
    for (const [lon, lat] of poly.coordinates[0]) {
      fitPoints.push({ lon, lat });
    }
  }
  fitCoordinates(fitPoints, {
    padding: 80,
    durationMs: Math.round(MAP_ANIMATION.duration * 1000),
    maxZoom,
  });

  const waitSec = store.params?.wait_time ?? 5;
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

function displayResults(answer: AnswerCoordinates, results: GuessRecord[]): void {
  if (!groundTruth) {
    addTrueMarker(answer);
  }
  const truth = groundTruth;
  if (!truth) return;

  const animations = results.map((rec) => {
    const isSelf = rec.player === store.playerId;
    if (isSelf && ownGuess) {
      return Promise.resolve();
    }
    const color = isSelf ? COLORS.SELF : COLORS.BASE;
    return drawAnimatedCircle(truth, rec.dist ?? 0, color).then(() => {
      const guessCoords = moveToSameWorld(rec.guess, truth);
      answerPoints.push(guessCoords);
      const marker = createMarker(guessCoords, store.getPlayerName(rec.player), color, {
        zIndex: isSelf ? 15 : 10,
      });
      addMarker(marker);
    });
  });

  void Promise.all(animations).then(() => {
    autoZoomOnResults(results);
  });
}

function displayRunSummary(
  records: Array<{ guess: Coordinates; player: string }>,
  place: PlaceSummary,
  runIndex: number,
): void {
  const trueCoords: Coordinates = { lat: place.lat, lon: place.lon };
  const truthMarker = createMarker(trueCoords, place.location, COLORS.TRUE, {
    extraClasses: ["summary-icon", "truth-icon"],
    zIndex: 20,
  });
  addMarker(truthMarker);

  const runCircleIds: string[] = [];
  const runLineEntries: OverlayLineEntry[] = [];
  const runGuessMarkers: Array<{ coords: Coordinates; label: string; color: string }> = [];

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
      label: isSelf ? "Vous" : "",
      color,
    });

    runLineEntries.push({
      id: `summary-line-${runIndex}-${idx}`,
      from: trueCoords,
      to: guessCoords,
      color: "purple",
      strokeOpacity: 0.85,
      strokeWidth: 1.6,
    });

    if (isSelf) {
      const circleId = `summary-circle-${runIndex}-${idx}`;
      runCircleIds.push(circleId);
      circles.set(circleId, {
        id: circleId,
        center: trueCoords,
        radiusKm: haversineKm(trueCoords, guessCoords),
        color,
        fillOpacity: 0,
        strokeOpacity: 0.5,
        strokeWidth: 1,
      });
    }
  }

  const truthEl = truthMarker.getElement();
  truthEl.addEventListener("mouseenter", () => {
    shaded.value = true;
    clearHoverMarkers();
    for (const id of runCircleIds) {
      const circle = circles.get(id);
      if (circle) {
        circle.fillOpacity = 0.2;
        circle.strokeOpacity = 1;
        circle.strokeWidth = 2;
      }
    }
    for (const line of runLineEntries) {
      lines.set(line.id, line);
    }
    for (const item of runGuessMarkers) {
      const m = createMarker(item.coords, item.label, item.color, { zIndex: 18 });
      addMarker(m);
      hoveredMarkers.push(m);
    }
    syncOverlay();
  });

  truthEl.addEventListener("mouseleave", () => {
    shaded.value = false;
    clearHoverMarkers();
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
    displayResults(event.payload.answer, event.payload.results);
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

socket.on<ScoreNotification>("score", ({ answer, dist }) => {
  addTrueMarker(answer);
  if (groundTruth) {
    void drawAnimatedCircle(groundTruth, dist, COLORS.SELF);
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
    showLabels: false,
    borders: params.borders,
  });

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
