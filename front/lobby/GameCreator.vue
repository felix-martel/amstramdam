<template>
  <div class="game-creator">
    <form id="game-creator" :action="action.url" :method="action.method">
      <div class="fieldset">
        <label for="map-selector">{{ messages.map }}</label>
        <MapSelector :datasets="datasets" v-model="currentMap" />
      </div>

      <div class="fieldset diffset" v-if="currentMap?.levels && currentMap.levels.length > 1">
        <label>{{ messages.difficulty }}</label>
        <div class="slidecontainer">
          <button
            v-for="level in currentMap.levels"
            :key="level.index"
            type="button"
            @click.prevent="difficultyChange(level.index)"
            :class="{ selected: level.index === difficulty }"
          >
            {{ localizeMapName(level.name) }}
          </button>
          <input type="hidden" :value="difficulty" name="difficulty" />
        </div>
      </div>

      <div class="fieldset">
        <label
          for="public-checkbox"
          :data-tooltip="messages.publicGameTooltip"
        >
          {{ messages.publicGame }}
        </label>
        <input id="public-checkbox" v-model="isPublic" name="public" type="checkbox" />
      </div>

      <div class="buttons">
        <div class="left-buttons">
          <button @click="submit" id="new-game-button" type="submit">
            {{ messages.letsGo }}
          </button>
          <slot />
        </div>
      </div>
    </form>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { localizeMapName, messages } from "../common/i18n";
import type { CreateGameFormValues, DatasetGroup, DatasetInfo } from "../types/game";
import MapSelector from "./MapSelector.vue";

export interface FormAction {
  method: string;
  url?: string;
}

const props = withDefaults(
  defineProps<{
    datasets: DatasetGroup[];
    action?: FormAction;
  }>(),
  {
    action: () => ({ method: "emit", url: "" }),
  },
);

const emit = defineEmits<{
  "map-change": [map: DatasetInfo];
  "difficulty-change": [level: number];
  launch: [params: CreateGameFormValues];
}>();

const selectedMap = ref<DatasetInfo | null>(null);
const difficulty = ref(0);
const isPublic = ref(true);

const currentMap = computed<DatasetInfo | null>({
  get: () => selectedMap.value,
  set: (value) => {
    selectedMap.value = value;
    if (value) {
      emit("map-change", value);
      difficultyChange(value.default_level || 0);
    }
  },
});

const gameParams = computed<CreateGameFormValues>(() => ({
  map: selectedMap.value?.map_id ?? "world",
  difficulty: difficulty.value,
  public: isPublic.value,
}));

function difficultyChange(value: number): void {
  difficulty.value = value;
  emit("difficulty-change", value);
}

function submit(event: Event): void {
  if (props.action.method === "emit") {
    event.preventDefault();
    emit("launch", gameParams.value);
  }
}
</script>

<style scoped>
.buttons {
  display: flex;
  flex-flow: row nowrap;
  justify-content: space-between;
  align-items: center;
  margin-top: 25px;
}

.slidecontainer {
  white-space: nowrap;
}

.fieldset.diffset {
  display: flex;
  flex-flow: row nowrap;
  align-items: center;
}

button.selected {
  border-color: gray;
}
</style>
