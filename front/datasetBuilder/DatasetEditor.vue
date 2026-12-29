<template>
  <div class="data-builder">
    <div id="vertical-target"></div>
    <div id="horizontal-target"></div>
    <div class="controls box">
      <div class="stats">
        <MapSelector :datasets="datasets" v-model="baseMap" />
        <div class="slidecontainer" v-for="(selected, level) in levels" :key="level">
          <button
            class="group-selector"
            :class="{ selected }"
            @click="levels[level] = !levels[level]"
          >
            G{{ level }}
          </button>
        </div>
        <div class="auth-container">
          <input type="password" v-model="authKey" placeholder="Mot de passe" />
        </div>
      </div>

      <table>
        <tbody>
          <tr>
            <td v-for="column in columns" :key="column">{{ column }}</td>
          </tr>
          <tr ref="datarowRef">
            <td v-for="column in columns" :key="column" class="cell-inputable">
              <input
                type="text"
                :value="typeof currentData[column] === 'undefined' ? '' : String(currentData[column])"
                @input="processChange($event, currentPid, column)"
                @keydown.enter="focusOnMap"
                :readonly="column === 'pid'"
              />
            </td>
          </tr>
        </tbody>
      </table>

      <div class="dataset-control">
        <button @click="createPoint">Nouveau</button>
        <button @click="downloadChanges">Télécharger</button>
      </div>
    </div>

    <div id="map" :data-group="selectedGroups">
      <div id="map-element" ref="mapElementRef" tabindex="0"></div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { Marker } from "maplibre-gl";
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { fetchJson } from "../common/api";
import { toLngLatBounds } from "../common/map";
import { useMap } from "../composables/useMap";
import MapSelector from "../lobby/MapSelector.vue";
import type { DatasetGroup, DatasetInfo, EditableDatasetResponse } from "../types/game";

defineProps<{
  datasets: DatasetGroup[];
}>();

const { initialize, getCanvas, createMarker, addMarker, removeMarker, removeAllLayers } = useMap();

const levels = ref<boolean[]>([true, false, false, false, false, false]);
const columns = ref<string[]>([]);
const baseMap = ref<DatasetInfo | null>(null);
const authKey = ref("");
const currentPid = ref<number | undefined>(undefined);
const converter = ref<Record<string, string>>({});
const dataframe = reactive<Record<number, Record<string, unknown>>>({});
const changes = reactive<{
  update: Record<number, Record<string, unknown>>;
  create: Array<Record<string, unknown>>;
}>({
  update: {},
  create: [],
});

const mapElementRef = ref<HTMLElement | null>(null);
const datarowRef = ref<HTMLTableRowElement | null>(null);

let markers: Record<number, Marker> = {};
let dragging = false;

const selectedGroupsArray = computed(() =>
  levels.value.reduce<number[]>((acc, isSelected, idx) => {
    if (isSelected) acc.push(idx);
    return acc;
  }, []),
);

const selectedGroups = computed(() => selectedGroupsArray.value.join(""));
const lonCol = computed(() => converter.value.lon || "lon");
const latCol = computed(() => converter.value.lat || "lat");
const labelCol = computed(() => converter.value.place || "place");
const groupCol = computed(() => converter.value.group || "group");

const currentData = computed<Record<string, unknown>>(() => {
  if (typeof currentPid.value === "undefined" || !(currentPid.value in dataframe)) {
    return {};
  }
  return dataframe[currentPid.value];
});

function renderPoint(pid: number): Marker | undefined {
  const canvas = getCanvas();
  if (!canvas || !(pid in dataframe)) return undefined;
  const row = dataframe[pid];
  const lat = Number(row[latCol.value]);
  const lon = Number(row[lonCol.value]);
  const group = Number(row[groupCol.value] ?? 0);
  const name = String(row[labelCol.value] ?? "");

  const marker = createMarker({ lat, lon }, name, `g${group}`, { draggable: true });
  markers[pid] = marker;

  marker.getElement().addEventListener("click", (ev) => {
    ev.stopPropagation();
    currentPid.value = pid;
  });
  marker.on("dragstart", () => {
    currentPid.value = pid;
    dragging = true;
  });
  marker.on("dragend", () => {
    const pos = marker.getLngLat();
    dragging = false;
    setValue(pos.lat, pid, latCol.value);
    setValue(pos.lng, pid, lonCol.value);
  });

  addMarker(marker);
  return marker;
}

function updateMarker(pid: number): void {
  if (markers[pid]) {
    removeMarker(markers[pid]);
    delete markers[pid];
    renderPoint(pid);
  }
}

function setValue(value: unknown, pid: number, column: string): void {
  if (!(pid in dataframe)) return;
  dataframe[pid][column] = value;
  if (!(pid in changes.update)) {
    changes.update[pid] = {};
  }
  changes.update[pid][column] = value;
  updateMarker(pid);
}

function processChange(event: Event, pid: number | undefined, column: string): void {
  if (typeof pid === "undefined") return;
  const target = event.target as HTMLInputElement;
  setValue(target.value.trim(), pid, column);
}

function focusOnMap(): void {
  mapElementRef.value?.focus();
}

async function loadPoints(map: DatasetInfo | null): Promise<void> {
  if (!map?.map_id) return;
  const canvas = getCanvas();
  if (!canvas) return;

  try {
    const query = authKey.value ? `?auth=${encodeURIComponent(authKey.value)}` : "";
    const data = await fetchJson<EditableDatasetResponse>(
      `/dataset/${encodeURIComponent(map.map_id)}${query}`,
    );
    removeAllLayers();
    markers = {};
    for (const key of Object.keys(dataframe)) {
      delete dataframe[Number(key)];
    }
    for (const pt of data.points) {
      const pid = Number(pt.pid);
      dataframe[pid] = { ...pt };
    }
    columns.value = data.columns;
    converter.value = data.converter;
    if (data.bbox) {
      canvas.fitBounds(toLngLatBounds(data.bbox), { padding: 24, duration: 0 });
    }
    for (const key of Object.keys(dataframe)) {
      renderPoint(Number(key));
    }
  } catch (err) {
    console.warn("Failed to load editable dataset", err);
  }
}

function createPoint(): void {
  const canvas = getCanvas();
  if (!canvas) return;
  const existingPids = Object.keys(dataframe).map(Number);
  const pid = existingPids.length > 0 ? Math.max(...existingPids) + 1 : 0;
  const { lat, lng } = canvas.getCenter();

  const row: Record<string, unknown> = {};
  for (const col of columns.value) {
    row[col] = "";
  }
  row[latCol.value] = lat;
  row[lonCol.value] = lng;
  row.pid = pid;
  row[labelCol.value] = "";
  row[groupCol.value] =
    selectedGroupsArray.value.length > 0 ? Math.min(...selectedGroupsArray.value) : 0;

  changes.create.push(row);
  dataframe[pid] = row;
  renderPoint(pid);
  currentPid.value = pid;

  const firstInput = datarowRef.value?.querySelector("input");
  firstInput?.focus();
}

async function downloadChanges(): Promise<void> {
  if (!baseMap.value) return;
  const response = await fetch(`/commit/${encodeURIComponent(baseMap.value.map_id)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      update: changes.update,
      create: changes.create,
      output: "download",
      auth: authKey.value,
    }),
  });
  if (!response.ok) {
    console.warn("Failed to download dataset changes:", response.status);
    return;
  }
  const blob = await response.blob();
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.style.display = "none";
  link.href = url;
  link.download = `${baseMap.value.map_id}_edited.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}

function handleKeyDown(event: KeyboardEvent): void {
  if (event.key === "Escape" && dragging && typeof currentPid.value === "number") {
    const marker = markers[currentPid.value];
    const row = dataframe[currentPid.value];
    if (marker && row) {
      marker.setDraggable(false);
      marker.setLngLat([Number(row[lonCol.value]), Number(row[latCol.value])]);
      marker.setDraggable(true);
      dragging = false;
    }
  }
}

function handleKeyUp(event: KeyboardEvent): void {
  if (event.key === "n") {
    createPoint();
  }
}

watch(baseMap, (nextMap) => {
  void loadPoints(nextMap);
});

onMounted(() => {
  initialize("map-element", {
    allowZoom: true,
    maxZoom: 18,
    showLabels: true,
  });

  mapElementRef.value?.addEventListener("keydown", handleKeyDown);
  mapElementRef.value?.addEventListener("keyup", handleKeyUp);

  if (baseMap.value) {
    void loadPoints(baseMap.value);
  }
});

onBeforeUnmount(() => {
  mapElementRef.value?.removeEventListener("keydown", handleKeyDown);
  mapElementRef.value?.removeEventListener("keyup", handleKeyUp);
});
</script>

<style scoped>
.data-builder {
  position: absolute;
  top: -8px;
  bottom: 0;
  left: 0;
  right: 0;
}

#horizontal-target {
  position: fixed;
  left: 0;
  right: 0;
  top: 50%;
  height: 1px;
  background-color: cyan;
  z-index: 2;
}

#vertical-target {
  position: fixed;
  top: 0;
  bottom: 0;
  left: 50%;
  width: 1px;
  background-color: cyan;
  z-index: 2;
}

#map {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
}

table,
td {
  border: 1px solid lightgrey;
  border-collapse: collapse;
}

table {
  margin: 15px 0;
}

td {
  padding: 5px;
  max-width: 100px;
  overflow: hidden;
  font-size: 0.9em;
}

td.cell-inputable {
  padding-top: 3px;
}

table input {
  width: 100%;
  height: 100%;
  border: none;
  border-bottom: 1px solid lightgray;
  box-sizing: border-box;
}

table input:hover {
  border-color: blue;
}

#map-element {
  height: 100%;
  z-index: 1;
}

.controls {
  position: fixed;
  top: 10px;
  left: 10px;
  z-index: 3;
}

.stats {
  display: flex;
  flex-flow: row nowrap;
}

.slidecontainer {
  margin-left: 10px;
  display: flex;
  flex-flow: row nowrap;
}

.dataset-control button {
  margin-left: 10px;
}

.auth-container input {
  height: 100%;
  box-sizing: border-box;
  margin-left: 10px;
}

button.selected {
  border-color: black;
}
</style>

<style>
.ams-icon {
  transition: background-color 0.2s ease-out;
}

.ams-icon.g0,
.ams-icon.g1,
.ams-icon.g2,
.ams-icon.g3,
.ams-icon.g4,
.ams-icon.g5 {
  opacity: 0;
  display: none;
}

#map[data-group*="0"] .ams-icon.g0 {
  opacity: 1;
  display: block;
  background-color: #fd0d0d;
}

#map[data-group*="1"] .ams-icon.g1 {
  opacity: 1;
  display: block;
  background-color: red;
}

#map[data-group*="2"] .ams-icon.g2 {
  opacity: 1;
  display: block;
  background-color: #d90101;
}

#map[data-group*="3"] .ams-icon.g3 {
  opacity: 1;
  display: block;
  background-color: #a70000;
}

#map[data-group*="4"] .ams-icon.g4 {
  opacity: 1;
  display: block;
  background-color: #8b0000;
}

#map[data-group*="5"] .ams-icon.g5 {
  opacity: 0.6;
  display: block;
  background-color: gray;
}
</style>
