<template>
  <span class="run-info" :class="{ light }">
    <span id="run-current">{{ store.game.currentRun }}</span>
    /
    <span id="run-total">{{ store.game.nRuns }}</span>
  </span>
</template>

<script setup lang="ts">
import { useGameStore } from "../../stores/game";

withDefaults(
  defineProps<{
    light?: boolean;
  }>(),
  {
    light: true,
  },
);

const store = useGameStore();
</script>

<style scoped>
.run-info {
  margin-right: 10px;
}

.run-info.light {
  font-size: 0.9em;
  color: gray;
}
</style>
