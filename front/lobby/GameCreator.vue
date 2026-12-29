<template>
  <div class="game-creator">
    <form id="game-creator" :action="action.url" :method="action.method">
      <div class="fieldset">
        <label for="map-selector">Carte</label>
        <MapSelector :datasets="datasets" v-model="currentMap" />
      </div>

      <div class="fieldset diffset" v-if="currentMap?.levels && currentMap.levels.length > 1">
        <label>Difficulté</label>
        <div class="slidecontainer">
          <button
            v-for="level in currentMap.levels"
            :key="level.index"
            type="button"
            @click.prevent="difficultyChange(level.index)"
            :class="{ selected: level.index === difficulty }"
          >
            {{ level.name }}
          </button>
          <input type="hidden" :value="difficulty" name="difficulty" />
        </div>
      </div>

      <div class="fieldset">
        <label
          for="public-checkbox"
          data-tooltip="La partie apparaîtra dans la liste des parties publiques"
        >
          Partie publique
        </label>
        <input id="public-checkbox" v-model="isPublic" name="public" type="checkbox" />
      </div>

      <CollapsibleDiv :collapsed="!showOptions">
        <div class="fieldset">
          <label for="n-runs-input">Manches</label>
          <input type="number" name="runs" id="n-runs-input" v-model.number="runs" min="1" max="50" />
        </div>
        <div class="fieldset">
          <label for="duration-input">Durée d'une manche</label>
          <input
            type="number"
            name="duration"
            id="duration-input"
            v-model.number="duration"
            min="2"
            max="60"
          />
        </div>
        <div class="fieldset">
          <label for="wait-input">Durée entre les manches</label>
          <input
            type="number"
            name="wait_time"
            id="wait-input"
            v-model.number="waitDuration"
            min="1"
            max="30"
          />
        </div>
        <div class="fieldset">
          <label for="precision_mode">
            Mode Précision
            <HelpTooltip :content="precisionTooltip" position="top right" />
          </label>
          <input
            type="checkbox"
            name="precision_mode"
            id="precision_mode"
            v-model="precisionMode"
          />
        </div>
      </CollapsibleDiv>

      <div class="buttons">
        <div class="left-buttons">
          <button @click="submit" id="new-game-button" type="submit">C'est parti</button>
          <slot />
        </div>
        <a class="low-key" @click="showOptions = !showOptions">
          {{ showOptions ? "Moins d'options" : "Plus d'options" }}
        </a>
      </div>
    </form>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import CollapsibleDiv from "../components/CollapsibleDiv.vue";
import HelpTooltip from "../components/HelpTooltip.vue";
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

const runs = ref(10);
const selectedMap = ref<DatasetInfo | null>(null);
const difficulty = ref(0);
const duration = ref(10);
const waitDuration = ref(7);
const allowZoom = ref(true);
const isPublic = ref(true);
const showOptions = ref(false);
const precisionMode = ref(false);

const precisionTooltip =
  "En mode Précision, le temps n'est pas pris en compte dans le calcul du score";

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
  runs: runs.value,
  duration: duration.value,
  wait_time: waitDuration.value,
  zoom: allowZoom.value,
  public: isPublic.value,
  precision_mode: precisionMode.value,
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
