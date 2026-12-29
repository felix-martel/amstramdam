<template>
  <div>
    <HintBox v-if="store.ui.state.hint" />
    <TransitionBox :duration="store.ui.state.duration" v-else-if="store.ui.state.transition" />
  </div>
</template>

<script setup lang="ts">
import { useGameStore } from "../../stores/game";
import HintBox from "./HintBox.vue";
import TransitionBox from "./TransitionBox.vue";

const store = useGameStore();
</script>
