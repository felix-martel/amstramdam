<template>
  <div class="game-list">
    <GameListItem v-for="game in games" :key="game.name" :game="game" />
  </div>
</template>

<script setup lang="ts">
import type { AvailableGame } from "../../types/game";
import GameListItem from "./GameListItem.vue";

defineProps<{
  games: AvailableGame[];
}>();
</script>

<style scoped>
.game-list {
  max-height: 200px;
  overflow-y: auto;
}
</style>
