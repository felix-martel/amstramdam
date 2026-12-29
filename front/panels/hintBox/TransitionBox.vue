<template>
  <div class="box" id="display-timer">
    <RunIndicator :light="true" />
    <span class="timer-text">
      <span id="timer-legend">{{ store.ui.state.message }}</span>
      <span id="run-timer">{{ count }}</span>...
    </span>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useGameStore } from "../../stores/game";
import RunIndicator from "./RunIndicator.vue";

const props = defineProps<{
  duration: number;
}>();

const store = useGameStore();
const count = ref(props.duration);
let intervalId: number | undefined;

function clearTimer(): void {
  if (typeof intervalId !== "undefined") {
    window.clearInterval(intervalId);
    intervalId = undefined;
  }
}

function start(duration: number): void {
  clearTimer();
  count.value = duration;
  intervalId = window.setInterval(() => {
    count.value -= 1;
    if (count.value <= 0) {
      clearTimer();
    }
  }, 1000);
}

onMounted(() => start(props.duration));

watch(
  () => props.duration,
  (newDuration) => start(newDuration),
);

onBeforeUnmount(clearTimer);
</script>

<style scoped>
#run-timer {
  font-weight: bold;
  font-size: 1.2em;
  color: blue;
}
</style>
