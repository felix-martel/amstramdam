<template>
  <div class="footer" id="game-sharing-link">
    <div class="current-game">
      <i class="fas fa-map"></i>
      <b>{{ localizeMapName(store.game.displayName) }}</b>
      <a class="change-game" @click="openChangePopup" v-if="canEdit">{{
        messages.changeMap
      }}</a>
    </div>
    <GameSharingLink />
    <FooterOptions />
    <LocaleSwitch />
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { GAME_STATUS } from "../../common/constants";
import { localizeMapName, messages } from "../../common/i18n";
import { useGameStore } from "../../stores/game";
import LocaleSwitch from "../LocaleSwitch.vue";
import FooterOptions from "./FooterOptions.vue";
import GameSharingLink from "./GameSharingLink.vue";

const store = useGameStore();
const canEdit = computed(() => store.game.status === GAME_STATUS.FINISHED);

function openChangePopup(): void {
  if (canEdit.value) {
    store.showGameCreator();
    store.displayResultPopup();
  }
}
</script>

<style scoped>
.current-game {
  margin-right: 10px;
}

.change-game {
  margin-left: 5px;
  color: white !important;
  text-decoration: underline;
  font-size: 0.9em;
  cursor: pointer;
}

.current-game .fas {
  margin-right: 8px;
}

.footer {
  position: fixed;
  bottom: 0;
  left: 0;
  background: blue;
  color: white;
  z-index: 1000;
  padding: 2px 10px;
  font-size: 0.9em;
  display: flex;
  flex-flow: row nowrap;
  justify-content: flex-start;
  align-items: center;
}

.footer .sharing-link {
  color: white;
  margin-right: 15px;
  font-size: 1.1em;
  font-weight: bold;
}
</style>
