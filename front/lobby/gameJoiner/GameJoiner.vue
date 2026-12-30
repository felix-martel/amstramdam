<template>
  <div>
    <div>
      <i>{{ messages.enterGameName }}</i>
    </div>
    <input
      v-model="targetGame"
      @keydown.enter="goToGame"
      type="text"
      id="game-name"
      size="15"
    />
    <button id="join-game-button" @click="goToGame">{{ messages.join }}</button>

    <h4>
      {{ messages.publicGames }}
      <i class="fas fa-sync-alt refresh-button" @click="retrievePublicGames"></i>
    </h4>
    <GameList :games="games" />
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import { fetchJson } from "../../common/api";
import { messages } from "../../common/i18n";
import type { AvailableGame } from "../../types/game";
import GameList from "./GameList.vue";

const props = withDefaults(
  defineProps<{
    initialGames?: AvailableGame[];
  }>(),
  {
    initialGames: () => [],
  },
);

const games = ref<AvailableGame[]>([...props.initialGames]);
const targetGame = ref("");
let retries = 0;
let pollSeconds = 2;
let timerId: number | undefined;
let disposed = false;

async function retrievePublicGames(): Promise<void> {
  try {
    const results = await fetchJson<AvailableGame[]>("/games");
    if (!disposed) {
      games.value = results;
    }
  } catch (err) {
    console.warn("Failed to refresh public games", err);
  }
}

function goToGame(event: Event): void {
  event.preventDefault();
  const trimmed = targetGame.value.trim();
  if (!trimmed) return;
  const formatted = trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
  window.location.href = `/game/${encodeURIComponent(formatted)}`;
}

function schedulePoll(): void {
  if (disposed) return;
  timerId = window.setTimeout(async () => {
    await retrievePublicGames();
    retries += 1;
    if (retries > 5) {
      pollSeconds = 30;
    }
    schedulePoll();
  }, pollSeconds * 1000);
}

onMounted(schedulePoll);

onBeforeUnmount(() => {
  disposed = true;
  if (typeof timerId !== "undefined") {
    window.clearTimeout(timerId);
  }
});
</script>

<style scoped>
#join-game-button {
  margin-left: 10px;
}

.refresh-button {
  margin-left: 10px;
  color: lightgray;
  cursor: pointer;
  transition:
    transform 0.8s ease,
    color 0.2s ease;
}

.refresh-button:hover {
  color: blue;
}

.refresh-button:active {
  transform: rotate(-360deg);
  transition: none;
}
</style>
