<template>
  <div id="dataset-display" :data-size="nPoints" :data-selected="difficulty"></div>
</template>

<script setup lang="ts">
import type * as GeoJSON from "geojson";
import { computed, onMounted, ref, watch } from "vue";
import { geometryExtentPoints } from "../common/buffer";
import { COLORS } from "../common/constants";
import { useMap } from "../composables/useMap";
import type { Coordinates, GeometryPoint } from "../types/game";

const props = withDefaults(
  defineProps<{
    points?: GeometryPoint[];
    difficulty: number;
  }>(),
  {
    points: () => [],
  },
);

const {
  initialize,
  getCanvas,
  createMarker,
  addMarker,
  setOverlayFeatures,
  fitCoordinates,
  removeAllLayers,
} = useMap();
const nPoints = ref(0);

const maxRank = computed(() => Math.max(10, props.difficulty * props.points.length));

function renderPoints(points: GeometryPoint[]): void {
  const canvas = getCanvas();
  if (!canvas) return;
  removeAllLayers();
  if (points.length === 0) {
    nPoints.value = 0;
    return;
  }

  let count = 0;
  const coordsList: Coordinates[] = [];
  const overlayFeatures: GeoJSON.Feature[] = [];

  for (const point of points) {
    const [lat, lon] = point.coords;
    const isVisible = point.data.group <= props.difficulty;
    if (point.data.rank <= maxRank.value) {
      count += 1;
    }

    if (point.geometry) {
      const isPoly = point.geometry.type === "Polygon" || point.geometry.type === "MultiPolygon";
      if (isVisible) {
        overlayFeatures.push({
          type: "Feature",
          properties: {
            kind: isPoly ? "target-polygon" : "target-line",
            color: COLORS.TRUE,
            fillOpacity: 0.12,
            strokeOpacity: 0.72,
            strokeWidth: isPoly ? 1.1 : 1.8,
            casingWidth: 3.2,
          },
          geometry: point.geometry,
        });
      }
      for (const pt of geometryExtentPoints(point.geometry)) {
        coordsList.push(pt);
      }
      continue;
    }

    const extraClasses: string[] = [];
    if (point.data.rank > maxRank.value) {
      extraClasses.push("hidden");
    }
    if (typeof point.data.group !== "undefined") {
      extraClasses.push(`icon-group-${point.data.group}`);
    }
    const marker = createMarker({ lat, lon }, "", COLORS.TRUE, {
      small: true,
      extraClasses,
    });
    addMarker(marker);
    coordsList.push({ lat, lon });
  }

  setOverlayFeatures(overlayFeatures);
  nPoints.value = count;
  fitCoordinates(coordsList, { padding: 24, durationMs: 450 });
}

watch(
  () => [props.points, props.difficulty] as const,
  ([points]) => {
    renderPoints(points);
  },
);

onMounted(() => {
  initialize("dataset-display", { credits: "", showLabels: false });
  if (props.points.length > 0) {
    renderPoints(props.points);
  }
});
</script>

<style>
.icon-group-0 {
  opacity: 1;
}

.icon-group-1,
.icon-group-2 {
  opacity: 0;
}

div[data-selected="1"] .icon-group-1,
div[data-selected="2"] .icon-group-1 {
  opacity: 1;
}

div[data-selected="2"] .icon-group-2 {
  opacity: 1;
}
</style>

<style scoped>
#dataset-display {
  height: 100%;
  width: 100%;
  background-color: #1c2130;
}

#dataset-display:after {
  content: attr(data-size);
  display: inline-block;
  position: absolute;
  color: red;
}
</style>
