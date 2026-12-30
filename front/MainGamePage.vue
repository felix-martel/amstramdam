<template>
  <div @keyup.alt.enter.prevent="store.showChatBox()">
    <BlinkBorder v-if="store.ui.blinking" />
    <div class="main">
      <GameFooter v-if="!isMobile" />
      <ResultPopup />
      <div class="column" id="left-column-display">
        <div id="left-corner">
          <ScoreBox />
          <Transition name="slide">
            <div id="chat-box-container" v-if="store.ui.chatBox">
              <ChatBox />
            </div>
          </Transition>
        </div>
        <ResultBox v-if="store.showResults" />
      </div>

      <div class="right-corner" id="game-box">
        <GameStateBox />
      </div>
      <GameMapView />
    </div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted } from "vue";
import { CHAT_ITEM_TYPES } from "./common/constants";
import { CookieHandler, IntCookieHandler } from "./common/cookies";
import BlinkBorder from "./components/BlinkBorder.vue";
import { useGameSocket } from "./composables/useGameSocket";
import { useBreakpoints } from "./composables/useMediaQuery";
import GameMapView from "./map/GameMapView.vue";
import ChatBox from "./panels/chatBox/ChatBox.vue";
import GameStateBox from "./panels/hintBox/GameStateBox.vue";
import ResultBox from "./panels/resultBox/ResultBox.vue";
import ResultPopup from "./panels/resultPopup/ResultPopup.vue";
import ScoreBox from "./panels/scoreBox/ScoreBox.vue";
import { useGameStore } from "./stores/game";
import type {
  ChatSocketPayload,
  GameChangePayload,
  GameParams,
  InitPayload,
  NewGuessPayload,
  NewNamePayload,
  NewPlayerPayload,
  ScoreNotification,
  StatusUpdateEvent,
} from "./types/game";
import GameFooter from "./ui/gameFooter/GameFooter.vue";

const props = defineProps<{
  params: GameParams;
}>();

const store = useGameStore();
const socket = useGameSocket();
const { isMobile } = useBreakpoints();

const pseudoCookie = new CookieHandler<string>("amstramdam-pseudo");
const highScoreCookie = new IntCookieHandler(
  `ams-hs-${props.params.map}-${props.params.difficulty}`,
);

store.setGameParams(props.params);
const savedHighScore = highScoreCookie.read();
if (typeof savedHighScore === "number" && !Number.isNaN(savedHighScore)) {
  store.setHighScore(savedHighScore);
}

function syncHashRoute(): void {
  if (window.location.hash === "#results") {
    store.displayResultPopup();
  } else {
    store.hideResultPopup();
  }
}

socket.on("connect", () => {
  const pseudo = pseudoCookie.read() || undefined;
  socket.emit("connection", { pseudo });
});

socket.on<{ url: string }>("redirect", ({ url }) => {
  if (url) {
    window.location.href = url;
  }
});

socket.on<InitPayload>("init", (data) => {
  store.initialize(data);
});

socket.on<NewPlayerPayload>("new-player", (payload) => {
  store.addPlayer(payload);
});

socket.on<GameChangePayload>("game-change", ({ url }) => {
  window.location.href = url;
});

socket.on<{ player: string }>("player-left", ({ player }) => {
  store.removePlayer(player);
});

socket.on<ScoreNotification>("score", (data) => {
  store.setLastRun({
    score: Math.round(data.score),
    distance: data.dist,
    sdistance: Math.round(data.sd),
    delay: Math.round(data.delta * 100) / 100,
    sdelay: Math.round(data.st),
    inside: Boolean(data.inside),
  });
});

socket.on<NewGuessPayload>("new-guess", ({ player, dist, score }) => {
  store.addGuess(player, dist);
  if (score > 0) {
    store.addNotification({
      type: CHAT_ITEM_TYPES.NOTIF_NEW_SCORE,
      player,
      score,
    });
  }
});

socket.on<NewNamePayload>("new-name", ({ player, pseudo }) => {
  store.renamePlayer(player, pseudo);
});

socket.on<StatusUpdateEvent>("status-update", (data) => {
  store.updateStatus(data);
});

socket.on<ChatSocketPayload>("chat:new", (data) => {
  if (data.author !== store.playerId) {
    store.addMessage(data.author, data.message);
  }
});

onMounted(() => {
  syncHashRoute();
  window.addEventListener("popstate", syncHashRoute);
});

onBeforeUnmount(() => {
  window.removeEventListener("popstate", syncHashRoute);
  store.stopRunTimer();
});
</script>

<style>
.slide-enter-active,
.slide-leave-active {
  transition: all 0.15s ease-out;
}

.slide-enter-from,
.slide-leave-to {
  transform: translateX(-250px);
  opacity: 0.5;
}

.column {
  position: fixed;
  top: 20px;
  left: 20px;
  z-index: 1000;
  width: 250px;
}

#left-corner {
  position: relative;
}

#chat-box-container {
  position: absolute;
  top: 0;
  left: 270px;
  width: 250px;
  bottom: 0;
  z-index: -1;
}

.right-corner {
  position: fixed;
  top: 15px;
  right: 15px;
  z-index: 1000;
}

@media screen and (max-width: 600px) {
  .column {
    position: fixed;
    top: -5px;
    left: auto;
    right: -5px;
    bottom: auto;
    width: auto;
  }

  .right-corner {
    bottom: -5px;
    right: -5px;
    left: -5px;
    top: auto;
  }

  .right-corner .box {
    display: flex;
    flex-flow: row nowrap;
    align-items: center;
    justify-content: space-evenly;
    margin-bottom: 0;
  }
}
</style>
