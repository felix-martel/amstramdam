<template>
  <div id="dataset-display" :data-size="nPoints" :data-selected="difficulty"></div>
</template>

<script setup lang="ts">
import L from "leaflet";
import { computed, onMounted, ref, watch } from "vue";
import { COLORS } from "../common/constants";
import { useMap } from "../composables/useMap";
import type { GeometryPoint } from "../types/game";

const props = withDefaults(
  defineProps<{
    points?: GeometryPoint[];
    difficulty: number;
  }>(),
  {
    points: () => [],
  },
);

const { initialize, getCanvas, createMarker, removeAllLayers } = useMap();
const nPoints = ref(0);

const maxRank = computed(() => Math.max(10, props.difficulty * props.points.length));

function renderPoints(points: GeometryPoint[]): void {
  const canvas = getCanvas();
  if (!canvas) return;
  removeAllLayers();
  const group = L.featureGroup().addTo(canvas);
  if (points.length === 0) return;

  let count = 0;
  for (const point of points) {
    const [lat, lon] = point.coords;
    const extraClasses: string[] = [];
    if (point.data.rank <= maxRank.value) {
      count += 1;
    } else {
      extraClasses.push("hidden");
    }
    if (typeof point.data.group !== "undefined") {
      extraClasses.push(`icon-group-${point.data.group}`);
    }
    const marker = createMarker({ lat, lon }, "", COLORS.TRUE, {
      small: true,
      extraClasses,
    });
    group.addLayer(marker);
  }
  nPoints.value = count;
  canvas.flyToBounds(group.getBounds());
}

watch(
  () => props.points,
  (points) => {
    renderPoints(points);
  },
);

onMounted(() => {
  initialize("dataset-display", { credits: "" });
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
  background-color: black;
}

#dataset-display:after {
  content: attr(data-size);
  display: inline-block;
  position: absolute;
  color: red;
}
</style>
