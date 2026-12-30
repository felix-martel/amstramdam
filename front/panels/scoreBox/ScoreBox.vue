<template>
  <div class="box" id="main-info-box">
    <div class="nav">
      <a href="/">{{ messages.home }}</a><span></span>
      <i
        class="fas fa-comments"
        id="chat-toggle-button"
        :class="{ 'unread-message': store.chat.unread }"
        @click="store.toggleChatBox()"
      ></i>
    </div>
    <ScoreBoxSelf />

    <div class="ranking">
      <ScoreBoxRanking />
      <div class="controls">
        <button v-if="canViewResults" @click="openResultPopup">
          {{ messages.results }}
        </button>
        <button
          id="launch"
          v-if="!store.game.launched"
          @click="launchGame"
          :disabled="store.game.launched"
        >
          {{ launchButtonLabel }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { GAME_STATUS } from "../../common/constants";
import { messages } from "../../common/i18n";
import { useGameSocket } from "../../composables/useGameSocket";
import { useGameStore } from "../../stores/game";
import ScoreBoxRanking from "./ScoreBoxRanking.vue";
import ScoreBoxSelf from "./ScoreBoxSelf.vue";

const store = useGameStore();
const socket = useGameSocket();

const launchButtonLabel = computed(() =>
  store.firstLaunch ? messages.value.start : messages.value.restart,
);

const canViewResults = computed(() => store.game.status === GAME_STATUS.FINISHED);

function launchGame(event: MouseEvent): void {
  event.preventDefault();
  event.stopPropagation();
  if (!store.game.launched) {
    socket.emit("launch");
  }
}

function openResultPopup(): void {
  if (canViewResults.value) {
    store.hideGameCreator();
    store.displayResultPopup();
  }
}
</script>

<style scoped>
.nav {
  text-align: left;
  margin-bottom: 15px;
  margin-top: -10px;
  color: blue;
}

.nav a,
.nav a:visited,
.nav a:active,
.nav a:link {
  color: blue;
}

.controls {
  position: relative;
}

.controls button {
  margin-right: 5px;
}

#chat-toggle-button {
  position: absolute;
  top: 15px;
  right: 19px;
  color: blue;
  cursor: pointer;
}

#chat-toggle-button.unread-message:after {
  display: block;
  width: 6px;
  height: 6px;
  border-radius: 3px;
  background: red;
  content: " ";
  position: absolute;
  top: 0;
  right: 0;
}

#chat-toggle-button:hover {
  color: #000085;
}

@media screen and (max-width: 600px) {
  .nav {
    display: none;
  }

  #launch:not(:disabled) {
    z-index: 1001;
  }

  .controls button:disabled {
    display: none;
  }

  .controls button:not(:disabled) {
    position: fixed;
    bottom: 20px;
    left: 50%;
    transform: translate(-50%, 0);
    background-color: white;
    padding: 10px 20px;
    font-size: 1.2em;
    border-color: red;
    color: red;
    border-width: 2px;
  }

  #main-info-box {
    text-align: right;
    background-color: transparent;
    color: red;
    border: none;
    margin: 0;
    padding-bottom: 0;
  }

  #main-info-box.toggled .self {
    display: none;
  }

  #main-info-box:not(.toggled) #player-list {
    display: none;
  }
}
</style>
