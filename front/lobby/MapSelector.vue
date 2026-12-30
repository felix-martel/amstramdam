<template>
  <div class="map-selector" @focusout="onFocusOut">
    <input
      id="map-selector"
      ref="inputRef"
      type="text"
      role="combobox"
      autocomplete="off"
      spellcheck="false"
      aria-autocomplete="list"
      aria-controls="map-options"
      :aria-expanded="isOpen"
      :aria-activedescendant="isOpen && results.length > 0 ? `map-option-${activeIndex}` : undefined"
      :value="isOpen ? query : selectedName"
      :placeholder="selectedName"
      @focus="open"
      @click="open"
      @input="onInput"
      @keydown="onKeydown"
    />
    <i class="fas fa-chevron-down" aria-hidden="true"></i>
    <input type="hidden" name="map" :value="modelValue?.map_id ?? ''" />

    <ul v-if="isOpen" id="map-options" ref="listRef" role="listbox" @mousedown.prevent>
      <template v-for="(result, index) in results" :key="result.map.map_id">
        <li
          v-if="!isFiltering && result.group && result.group !== results[index - 1]?.group"
          class="group"
          role="presentation"
        >
          {{ result.group }}
        </li>
        <li
          :id="`map-option-${index}`"
          role="option"
          class="option"
          :class="{ active: index === activeIndex }"
          :aria-selected="result.map.map_id === modelValue?.map_id"
          @mousemove="activeIndex = index"
          @click="choose(result.map)"
        >
          <span>
            <template v-for="(part, i) in highlightMatches(result.name, query)" :key="i">
              <b v-if="part.isMatch">{{ part.text }}</b>
              <template v-else>{{ part.text }}</template>
            </template>
          </span>
          <span v-if="isFiltering" class="option-group">{{ result.group }}</span>
        </li>
      </template>
      <li v-if="results.length === 0" class="empty">{{ messages.noMapFound }}</li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { localizeMapName, messages } from "../common/i18n";
import { highlightMatches, searchMaps } from "../common/mapSearch";
import type { DatasetGroup, DatasetInfo } from "../types/game";

const props = defineProps<{
  datasets: DatasetGroup[];
  modelValue: DatasetInfo | null;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: DatasetInfo];
}>();

const inputRef = ref<HTMLInputElement | null>(null);
const listRef = ref<HTMLElement | null>(null);
const isOpen = ref(false);
const query = ref("");
const activeIndex = ref(0);

const isFiltering = computed(() => query.value.trim().length > 0);
const selectedName = computed(() => localizeMapName(props.modelValue?.name ?? ""));
const results = computed(() => searchMaps(props.datasets, query.value));

watch(
  () => props.datasets[0]?.maps[0],
  (first) => {
    if (first && !props.modelValue) {
      emit("update:modelValue", first);
    }
  },
  { immediate: true },
);

function scrollToActive(block: "center" | "nearest"): void {
  void nextTick(() => {
    listRef.value?.querySelector(".active")?.scrollIntoView({ block });
  });
}

function open(): void {
  if (isOpen.value) return;
  isOpen.value = true;
  query.value = "";
  const selected = results.value.findIndex(({ map }) => map.map_id === props.modelValue?.map_id);
  activeIndex.value = Math.max(0, selected);
  scrollToActive("center");
}

function close(): void {
  isOpen.value = false;
}

function choose(map: DatasetInfo): void {
  emit("update:modelValue", map);
  close();
}

function onInput(event: Event): void {
  isOpen.value = true;
  query.value = (event.target as HTMLInputElement).value;
  activeIndex.value = 0;
  scrollToActive("nearest");
}

function onFocusOut(event: FocusEvent): void {
  if (event.relatedTarget !== inputRef.value) close();
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    if (!isOpen.value) {
      open();
      return;
    }
    const step = event.key === "ArrowDown" ? 1 : -1;
    const count = results.value.length;
    if (count > 0) activeIndex.value = (activeIndex.value + step + count) % count;
    scrollToActive("nearest");
  } else if (event.key === "Enter" && isOpen.value) {
    event.preventDefault();
    const active = results.value[activeIndex.value];
    if (active) choose(active.map);
  } else if (event.key === "Escape") {
    close();
  }
}
</script>

<style scoped>
.map-selector {
  position: relative;
  width: 230px;
}

#map-selector {
  width: 100%;
  box-sizing: border-box;
  padding-right: 28px;
  text-overflow: ellipsis;
  background: white;
}

#map-selector[aria-expanded="true"] {
  border-color: blue;
}

.fa-chevron-down {
  position: absolute;
  right: 10px;
  top: 50%;
  transform: translateY(-50%);
  font-size: 0.7em;
  color: gray;
  pointer-events: none;
}

#map-options {
  position: absolute;
  top: calc(100% - 1px);
  right: 0;
  z-index: 10;
  width: 320px;
  max-height: 280px;
  box-sizing: border-box;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
  font-size: 0.9em;
  text-align: left;
  background: white;
  border: 1px solid blue;
}

#map-options li {
  padding: 5px 10px;
}

#map-options .group {
  padding-top: 12px;
  font-size: 0.8em;
  color: gray;
  border-top: 1px solid lightgray;
}

.option {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 10px;
  cursor: pointer;
}

.option[aria-selected="true"] {
  color: blue;
}

.option.active {
  color: white;
  background: blue;
}

.option-group {
  flex-shrink: 0;
  font-size: 0.8em;
  color: gray;
}

.option.active .option-group {
  color: white;
}

.empty {
  color: gray;
  font-style: italic;
}

@media screen and (max-width: 600px) {
  #map-options {
    width: 100%;
  }
}
</style>
