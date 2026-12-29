<template>
  <table id="final-results">
    <tbody>
      <ResultRecord
        v-for="(record, index) in leaderboard"
        :key="record.player"
        :index="index"
        :record="record"
      />
    </tbody>
  </table>
</template>

<script setup lang="ts">
import type { LeaderboardEntry } from "../../types/game";
import ResultRecord from "./ResultRecord.vue";

defineProps<{
  leaderboard: LeaderboardEntry[];
}>();
</script>

<style scoped>
table {
  width: 100%;
  font-size: 1.5em;
  vertical-align: center;
}
</style>
