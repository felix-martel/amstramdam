<template>
  <div class="self">
    <div
      class="name"
      id="player-name"
      :contenteditable="nameExists"
      @keydown.enter="onEnter"
      @focusout="onFocusOut"
    >
      {{ displayName || messages.notConnected }}
    </div>
    <div class="total-score"><span id="total-score">{{ store.selfScore }}</span> pts</div>
    <div class="high-score" id="high-score-container" v-if="store.score.high">
      <i class="fas fa-trophy high-score-icon"></i>
      <span id="high-score">{{ store.score.high }}</span>pts
      <span id="high-score-diff" v-if="diffScore !== ''" :class="diffScoreClass">{{
        diffScore
      }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { GAME_STATUS } from "../../common/constants";
import { CookieHandler } from "../../common/cookies";
import { messages } from "../../common/i18n";
import { useGameSocket } from "../../composables/useGameSocket";
import { useGameStore } from "../../stores/game";

const store = useGameStore();
const socket = useGameSocket();
const pseudoCookie = new CookieHandler<string>("amstramdam-pseudo");

const displayName = computed(() => store.playerName);
const nameExists = computed(() => displayName.value.length > 0);

const completedRuns = computed(() => {
  const run = store.game.currentRun;
  return store.game.status === GAME_STATUS.CORRECTION ||
    store.game.status === GAME_STATUS.FINISHED
    ? run
    : run - 1;
});

const diffScore = computed<number | "">(() => {
  const high = store.score.high;
  if (!high || !store.game.launched || store.game.nRuns <= 0) {
    return "";
  }
  const expectedPace = (high / store.game.nRuns) * completedRuns.value;
  return Math.round(store.selfScore - expectedPace);
});

const diffScoreClass = computed(() =>
  typeof diffScore.value === "number" && diffScore.value > 0 ? "pos-score" : "neg-score",
);

function onEnter(event: KeyboardEvent): void {
  event.preventDefault();
  (event.target as HTMLElement | null)?.blur();
}

function onFocusOut(event: FocusEvent): void {
  const target = event.target as HTMLElement | null;
  const newPseudo = (target?.innerText ?? "").trim();
  socket.emit("name-change", { name: newPseudo });
  if (newPseudo) {
    pseudoCookie.write(newPseudo);
  } else {
    pseudoCookie.remove();
  }
}
</script>

<style scoped>
.self {
  padding-bottom: 10px;
  border-bottom: 1px solid lightgray;
}

.self .total-score {
  font-size: 2em;
  font-weight: bold;
}

.high-score {
  padding-top: 5px;
  color: gray;
}

.high-score-icon {
  color: gold;
  margin-right: 5px;
}

#high-score-diff.pos-score {
  color: green;
}

#high-score-diff.neg-score {
  color: orangered;
}

@media screen and (max-width: 600px) {
  #player-name {
    color: white;
    background-color: red;
    margin-right: 9px;
    padding: 1px 5px;
  }

  #player-name.name:after {
    color: transparent;
    display: none;
  }

  .box .self {
    display: flex;
    flex-flow: row nowrap;
    justify-content: flex-end;
    align-items: center;
    border: none;
    padding-bottom: 0;
  }

  .high-score {
    display: none;
  }
}
</style>
