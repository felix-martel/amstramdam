<template>
  <div class="main">
    <LobbyFooter :is-staging="appConfig.is_staging" :version="appConfig.version" />
    <ModalPopup :visible="true">
      <div class="main-title">
        <h1 class="blue">
          <span id="title" :class="{ beta: appConfig.is_staging }">am·stram·dam</span>
        </h1>
        <div><i>{{ messages.tagline }}</i></div>
      </div>

      <div class="game-panel-container">
        <div class="new-game game-panel">
          <h2>{{ messages.createGame }}</h2>
          <GameCreator
            :datasets="datasets"
            :action="formAction"
            @map-change="loadMapPoints"
            @difficulty-change="setDifficulty"
          />
        </div>
        <div class="vsep padded"></div>
        <div class="existing-game game-panel">
          <h2>{{ messages.joinGame }}</h2>
          <GameJoiner :initial-games="games" />
        </div>
      </div>

      <div class="map-container" :class="{ loading }" v-if="!isMobile">
        <div class="map-container-inner">
          <DatasetDisplay :difficulty="difficulty" :points="points" />
        </div>
      </div>
    </ModalPopup>
  </div>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { fetchJson } from "./common/api";
import { messages } from "./common/i18n";
import ModalPopup from "./components/ModalPopup.vue";
import { useBreakpoints } from "./composables/useMediaQuery";
import DatasetDisplay from "./lobby/DatasetDisplay.vue";
import GameCreator from "./lobby/GameCreator.vue";
import LobbyFooter from "./lobby/LobbyFooter.vue";
import GameJoiner from "./lobby/gameJoiner/GameJoiner.vue";
import type {
  AppConfig,
  AvailableGame,
  DatasetGeometryResponse,
  DatasetGroup,
  DatasetInfo,
  GeometryPoint,
} from "./types/game";

defineProps<{
  datasets: DatasetGroup[];
  games: AvailableGame[];
  appConfig: AppConfig;
}>();

const { isMobile } = useBreakpoints();
const points = ref<GeometryPoint[]>([]);
const loading = ref(true);
const difficulty = ref(1);
const formAction = { method: "post", url: "/new" };

async function loadMapPoints(map: DatasetInfo): Promise<void> {
  loading.value = true;
  points.value = [];
  try {
    const data = await fetchJson<DatasetGeometryResponse>(
      `/points/${encodeURIComponent(map.map_id)}`,
    );
    points.value = data.points;
  } catch (err) {
    console.warn("Failed to load preview points for map", map.map_id, err);
  } finally {
    loading.value = false;
  }
}

function setDifficulty(level: number): void {
  difficulty.value = level;
}
</script>

<style scoped>
#title {
  position: relative;
  font-style: italic;
  font-weight: 900;
}

#title.beta:after {
  display: block;
  content: "beta";
  color: red;
  position: absolute;
  left: 100%;
  top: 0;
  font-size: 0.4em;
  font-style: normal;
  text-transform: uppercase;
}

.map-container {
  height: 220px;
  width: 100%;
  position: relative;
}

.map-container-inner {
  position: absolute;
  top: 0;
  left: -20px;
  right: -20px;
  bottom: -20px;
  background-color: black;
}
</style>
