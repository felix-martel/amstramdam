<template>
  <div id="map-wrapper" :class="{ shaded, terrain: isTerrain }">
    <div id="mapid"></div>
  </div>
</template>

<script setup lang="ts">
import L from "leaflet";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { COLORS, GAME_STATUS, MAP_ANIMATION } from "../common/constants";
import {
  CREDITS,
  CREDITS_SHORT,
  getIcon,
  LAYERS,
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

const store = useGameStore();
const socket = useGameSocket();
const { isMobile, isNarrow } = useBreakpoints();
const {
  initialize,
  getCanvas,
  createMarker,
  animateCircle,
  disableZoom,
  enableZoom,
  getMapState,
  setMapState,
} = useMap();

const shaded = ref(false);
const isTerrain = ref(false);

let answersLayer: L.FeatureGroup | undefined;
let summaryLayers: L.FeatureGroup[] = [];
let groundTruth: Coordinates | undefined;
let ownGuess: Coordinates | undefined;
let precorrectionState: MapViewState | undefined;
let maxZoom = 18;
let autozoomTimeout: number | undefined;

const isRunning = computed(() => store.game.status === GAME_STATUS.RUNNING);

function ensureAnswersLayer(): L.FeatureGroup | undefined {
  const canvas = getCanvas();
  if (!canvas) return undefined;
  if (!answersLayer) {
    answersLayer = L.featureGroup().addTo(canvas);
  }
  return answersLayer;
}

function clearSummary(): void {
  for (const group of summaryLayers) {
    group.clearLayers();
    group.remove();
  }
  summaryLayers = [];
}

function clearAnswers(): void {
  if (!answersLayer) return;
  answersLayer.clearLayers();
  answersLayer.remove();
  answersLayer = undefined;
}

function clearMap(): void {
  if (typeof autozoomTimeout !== "undefined") {
    window.clearTimeout(autozoomTimeout);
    autozoomTimeout = undefined;
  }
  clearSummary();
  clearAnswers();
  groundTruth = undefined;
  ownGuess = undefined;
}

function addOwnMarker(coords: Coordinates): void {
  ownGuess = coords;
  const layer = ensureAnswersLayer();
  if (!layer) return;
  const marker = createMarker(coords, store.getPlayerName(store.playerId), COLORS.SELF);
  layer.addLayer(marker);
}

function addTrueMarker(answer: AnswerCoordinates): void {
  let target: Coordinates = { lon: answer.lon, lat: answer.lat };
  if (ownGuess) {
    target = moveToSameWorld(target, ownGuess);
  }
  groundTruth = target;
  const layer = ensureAnswersLayer();
  if (!layer) return;
  const marker = createMarker(target, answer.name, COLORS.TRUE);
  layer.addLayer(marker);
}

function drawAnimatedCircle(
  center: Coordinates,
  radiusKm: number,
  color: string,
): Promise<L.Circle> {
  const layer = ensureAnswersLayer();
  const circle = L.circle([center.lat, center.lon], {
    color,
    radius: 0.01,
  });
  layer?.addLayer(circle);
  return animateCircle(circle, radiusKm);
}

function autoZoomOnResults(results: GuessRecord[]): void {
  const canvas = getCanvas();
  if (!canvas || !answersLayer || !store.autozoom || results.length === 0) return;
  const refState = getMapState();
  disableZoom();
  canvas.setMaxZoom(maxZoom);
  const bounds = answersLayer.getBounds().pad(0.5);
  canvas.flyToBounds(bounds, { duration: MAP_ANIMATION.duration });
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
      const layer = ensureAnswersLayer();
      if (!layer) return;
      const marker = createMarker(
        moveToSameWorld(rec.guess, truth),
        store.getPlayerName(rec.player),
        color,
      );
      layer.addLayer(marker);
    });
  });

  Promise.all(animations).then(() => {
    autoZoomOnResults(results);
  });
}

function displayRunSummary(
  records: Array<{ guess: Coordinates; player: string }>,
  place: PlaceSummary,
): void {
  const canvas = getCanvas();
  if (!canvas) return;
  const trueCoords = L.latLng(place.lat, place.lon);
  const truth = L.marker([place.lat, place.lon], {
    zIndexOffset: 20,
    icon: getIcon(COLORS.TRUE, place.location, {
      extraClasses: ["summary-icon", "truth-icon"],
    }),
  });

  const runCircles = L.featureGroup().addTo(canvas);
  const runIcons = L.featureGroup();
  const runLines = L.featureGroup().addTo(canvas);
  const runLightIcons = L.featureGroup().addTo(canvas);
  const run = L.featureGroup([truth]).addTo(canvas);

  const circleOn: L.PathOptions = { fillOpacity: 0.2, stroke: true, weight: 2, opacity: 1 };
  const circleOff: L.PathOptions = { fillOpacity: 0, opacity: 0.5, weight: 1 };
  const lineOn: L.PathOptions = { opacity: 1, color: "purple" };
  const lineOff: L.PathOptions = { opacity: 0.2, color: "black" };

  for (const record of records) {
    const isSelf = record.player === store.playerId;
    const color = isSelf ? COLORS.SELF : COLORS.BASE;
    const marker = createMarker(record.guess, isSelf ? "Vous" : "", color);
    const lightMarker = createMarker(record.guess, "", "black", { extraClasses: ["light"] });
    const guessCoords = L.latLng(record.guess.lat, record.guess.lon);

    runIcons.addLayer(marker);
    runLightIcons.addLayer(lightMarker);
    if (isSelf) {
      const circle = L.circle(trueCoords, {
        radius: trueCoords.distanceTo(guessCoords),
        color,
        ...circleOff,
      });
      runCircles.addLayer(circle);
    }
  }

  run.on("mouseover", () => {
    shaded.value = true;
    runCircles.setStyle(circleOn);
    runLines.setStyle(lineOn);
    runIcons.addTo(canvas);
  });

  run.on("mouseout", () => {
    shaded.value = false;
    runCircles.setStyle(circleOff);
    runLines.setStyle(lineOff);
    runIcons.remove();
  });

  summaryLayers.push(runCircles, runLines, runLightIcons, runIcons, run);
}

function displayGameSummary({ places, records }: GameSummaryData): void {
  clearMap();
  for (let i = 0; i < records.length; i += 1) {
    if (places[i]) {
      displayRunSummary(records[i], places[i]);
    }
  }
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

function submitGuess(event: L.LeafletMouseEvent): void {
  if (!isRunning.value || store.game.hasAnswered) return;
  const data = {
    lon: event.latlng.lng,
    lat: event.latlng.lat,
    player: store.playerId,
  };
  addOwnMarker({ lon: data.lon, lat: data.lat });
  socket.emit("guess", data);
  store.markAnswered();
}

function ctrlClickMap(event: L.LeafletMouseEvent): void {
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
    tiles: LAYERS.satellite,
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
  background-color: black;
  cursor: crosshair;
}

#map-wrapper {
  height: 100%;
}
</style>

<style>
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
