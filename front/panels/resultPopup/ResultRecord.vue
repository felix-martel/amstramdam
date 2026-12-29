<template>
  <tr>
    <td class="rank">{{ index + 1 }}</td>
    <td class="player-name">
      {{ name }}
      <i class="fas fa-crown first-place" v-if="isWinner"></i>
    </td>
    <td class="player-score-deets"><i class="fas fa-ruler"></i>{{ distance }}</td>
    <td class="player-score-deets"><i class="fas fa-clock"></i>{{ delay }}</td>
    <td class="player-score">{{ score }}</td>
  </tr>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { GAME_STATUS } from "../../common/constants";
import { formatDistance, numberFormatter } from "../../common/format";
import { useGameStore } from "../../stores/game";
import type { LeaderboardEntry } from "../../types/game";

const props = defineProps<{
  index: number;
  record: LeaderboardEntry;
}>();

const store = useGameStore();

function formatNumber(value: number | "-", unit: string, prec = 0): string {
  if (value === "-") return "-";
  const factor = 10 ** prec;
  const rounded = Math.round(value * factor) / factor;
  return `${numberFormatter(rounded)} ${unit}`;
}

const name = computed(() => store.getPlayerName(props.record.player));
const isWinner = computed(
  () => store.game.status === GAME_STATUS.FINISHED && props.index === 0,
);
const distance = computed(() =>
  formatDistance(props.record.dist, store.game.small).toString(),
);
const score = computed(() => formatNumber(props.record.score, "pts"));
const delay = computed(() => formatNumber(props.record.delta, "s", 2));
</script>

<style scoped>
.player-score-deets {
  font-size: 0.6em;
}

.player-score-deets .fas {
  color: lightgray;
  margin-right: 5px;
}

.fa-crown.first-place {
  color: gold;
}
</style>
