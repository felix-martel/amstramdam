<template>
  <div class="game-item">
    <a :href="url">{{ game.name }}</a>
    <span class="game-infos">
      <span class="game-info">
        <i class="fas fa-map"></i>
        <span>{{ localizeMapName(game.map) }}</span>
      </span>
      <span class="game-info">
        <i class="fas fa-users"></i>
        <span>{{ game.players }}</span>
      </span>
    </span>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { localizeMapName } from "../../common/i18n";
import type { AvailableGame } from "../../types/game";

const props = defineProps<{
  game: AvailableGame;
}>();

const url = computed(() => `/game/${encodeURIComponent(props.game.name)}`);
</script>

<style scoped>
.game-item {
  margin: 2px 0;
}

.game-info {
  margin-left: 10px;
}

.game-info .fas {
  color: #c4c4c4;
  margin-right: 5px;
}
</style>
