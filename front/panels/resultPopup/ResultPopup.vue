<template>
  <ModalPopup :visible="store.ui.resultPopup">
    <i class="close fas fa-times" @click="close"></i>
    <div class="popup-left" v-if="!isMobile">
      <div class="chat">
        <ChatInner />
      </div>
    </div>
    <div class="popup-main">
      <template v-if="store.ui.showGameCreator">
        <h2 class="blue">{{ messages.changeGame }}</h2>
        <div class="creator-wrapper">
          <GameCreator
            :datasets="datasets"
            :action="{ method: 'emit' }"
            @launch="createNewGame"
          >
            <button type="button" class="cancel-button" @click="store.hideGameCreator()">
              {{ messages.cancel }}
            </button>
          </GameCreator>
        </div>
      </template>
      <template v-else>
        <h2 class="blue">{{ title }}</h2>
        <h4 class="high-score-notif" id="new-highscore-notif" v-if="store.newHighScore">
          {{ messages.bestScore }}
        </h4>
        <ResultTable :leaderboard="store.leaderboard" />
        <div class="popup-buttons">
          <button @click="close">{{ messages.seeAnswers }}</button>
          <button id="relaunch-from-popup" @click="relaunch" class="main-button">
            {{ messages.newGame }}
          </button>
          <button @click="store.showGameCreator()">{{ messages.pickAnotherMap }}</button>
        </div>
        <div style="margin-top: 15px">
          <a href="/" class="low-key">{{ messages.backHome }}</a>
        </div>
      </template>
    </div>
  </ModalPopup>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { fetchJson, goToHash } from "../../common/api";
import { GAME_STATUS } from "../../common/constants";
import { IntCookieHandler } from "../../common/cookies";
import { messages } from "../../common/i18n";
import ChatInner from "../../components/ChatInner.vue";
import ModalPopup from "../../components/ModalPopup.vue";
import { useGameSocket } from "../../composables/useGameSocket";
import { useBreakpoints } from "../../composables/useMediaQuery";
import GameCreator from "../../lobby/GameCreator.vue";
import { useGameStore } from "../../stores/game";
import type { CreateGameFormValues, DatasetGroup } from "../../types/game";
import ResultTable from "./ResultTable.vue";

const store = useGameStore();
const socket = useGameSocket();
const { isMobile } = useBreakpoints();

const datasets = ref<DatasetGroup[]>([]);

const title = computed(() =>
  store.game.status === GAME_STATUS.FINISHED
    ? messages.value.gameOver
    : messages.value.gameRunning,
);

onMounted(async () => {
  try {
    datasets.value = await fetchJson<DatasetGroup[]>("/datasets");
  } catch (err) {
    console.warn("Failed to load datasets for game switcher", err);
  }
});

watch(
  () => store.newHighScore,
  (isNewHigh) => {
    if (isNewHigh && typeof store.finalScore !== "undefined" && store.params) {
      const cookie = new IntCookieHandler(
        `ams-hs-${store.params.map}-${store.params.difficulty}`,
      );
      cookie.write(store.finalScore, true);
    }
  },
);

function close(): void {
  goToHash(" ");
}

function relaunch(): void {
  socket.emit("launch");
}

function createNewGame(data: CreateGameFormValues): void {
  socket.emit("request-game-change", data);
}
</script>

<style scoped>
.popup-left {
  position: fixed;
  top: 0;
  left: 0;
  bottom: 0;
  min-height: 0;
  width: 180px;
  border-right: 1px solid lightgray;
  margin-bottom: 0;
  overflow-x: hidden;
  overflow-y: auto;
  resize: horizontal;
  background-color: white;
  transition: width 0.2s ease;
}

.popup-left:hover,
.popup-left:focus {
  width: 220px;
}

.popup-main {
  margin-left: 200px;
}

.close {
  position: absolute;
  top: 7px;
  right: 7px;
  color: #a1a1a1;
  cursor: pointer;
  z-index: 1;
}

.close:hover {
  color: blue;
}

.high-score-notif {
  margin-top: 0;
  font-style: italic;
  color: gray;
}

.popup-buttons {
  margin: 15px auto 0;
}

.popup-buttons button {
  margin-right: 10px;
}

.creator-wrapper button {
  margin-left: 10px;
}

@media screen and (max-width: 600px) {
  #popup .popup-main {
    display: flex;
    flex-flow: column nowrap;
    justify-content: center;
    margin: 0;
  }

  #popup.popup-top {
    justify-content: start;
  }
}
</style>
