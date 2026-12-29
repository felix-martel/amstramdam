<template>
  <select name="map" id="map-selector" :value="selectedId" @change="updateSelected">
    <option
      v-for="dataset in primaryMaps"
      :key="dataset.map_id"
      :value="dataset.map_id"
    >
      {{ dataset.name }}
    </option>
    <optgroup
      v-for="datagroup in groupedDatasets"
      :key="datagroup.group ?? 'group'"
      :label="datagroup.group ?? ''"
    >
      <option
        v-for="dataset in datagroup.maps"
        :key="dataset.map_id"
        :value="dataset.map_id"
      >
        {{ dataset.name }}
      </option>
    </optgroup>
  </select>
</template>

<script setup lang="ts">
import { computed, watch } from "vue";
import type { DatasetGroup, DatasetInfo } from "../types/game";

const props = defineProps<{
  datasets: DatasetGroup[];
  modelValue: DatasetInfo | null;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: DatasetInfo];
}>();

const primaryMaps = computed(() => props.datasets[0]?.maps ?? []);
const groupedDatasets = computed(() => props.datasets.slice(1));

const valueMapper = computed<Record<string, DatasetInfo>>(() => {
  const map: Record<string, DatasetInfo> = {};
  for (const group of props.datasets) {
    for (const dataset of group.maps ?? []) {
      map[dataset.map_id] = dataset;
    }
  }
  return map;
});

const defaultMap = computed<DatasetInfo | undefined>(() => primaryMaps.value[0]);

const selectedId = computed(() => props.modelValue?.map_id ?? defaultMap.value?.map_id ?? "");

watch(
  defaultMap,
  (first) => {
    if (first && !props.modelValue) {
      emit("update:modelValue", first);
    }
  },
  { immediate: true },
);

function updateSelected(event: Event): void {
  const target = event.target as HTMLSelectElement;
  const chosen = valueMapper.value[target.value];
  if (chosen) {
    emit("update:modelValue", chosen);
  }
}
</script>
