<template>
  <div class="box" id="display-timer">
    <RunIndicator :light="true" />
    <span class="timer-text">
      <span id="timer-legend">{{ legend }}&nbsp;</span>
      <span id="run-timer">{{ count }}</span>...
    </span>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { messages } from "../../common/i18n";
import { useGameStore } from "../../stores/game";
import RunIndicator from "./RunIndicator.vue";

const props = defineProps<{
  duration: number;
}>();

const store = useGameStore();
const legend = computed(() => {
  const key = store.ui.state.message;
  return key && messages.value[key];
});
const count = ref(Math.ceil(props.duration));
let intervalId: number | undefined;

function clearTimer(): void {
  if (typeof intervalId !== "undefined") {
    window.clearInterval(intervalId);
    intervalId = undefined;
  }
}

function start(duration: number): void {
  clearTimer();
  const endsAt = performance.now() + duration * 1000;
  count.value = Math.ceil(duration);
  intervalId = window.setInterval(() => {
    // Durations can be fractional (2.5 s), so count down from the end time
    count.value = Math.max(0, Math.ceil((endsAt - performance.now()) / 1000));
    if (count.value === 0) {
      clearTimer();
    }
  }, 100);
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
