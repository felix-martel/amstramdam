<template>
  <ul id="player-list">
    <TransitionGroup name="leaderboard-change" tag="ul">
      <li v-for="el in store.leaderboard" :key="el.player">
        <span
          class="pname"
          :class="{ self: el.player === store.playerId && store.leaderboard.length > 1 }"
        >
          {{ store.getPlayerName(el.player) }}
        </span>
        <span class="pscore">{{ el.score }} pts</span>
      </li>
    </TransitionGroup>
  </ul>
</template>

<script setup lang="ts">
import { useGameStore } from "../../stores/game";

const store = useGameStore();
</script>

<style scoped>
ul {
  width: 100%;
  margin: 10px 0;
  list-style: none;
  padding: 0;
}

li {
  width: 100%;
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  align-items: flex-end;
}

.pscore {
  color: gray;
  text-align: right;
  font-style: italic;
  white-space: nowrap;
}

.pname {
  text-align: left;
  margin-right: 10px;
}

.pname.self {
  font-weight: bold;
}

.leaderboard-change-move {
  transition: transform 1s;
}
</style>
