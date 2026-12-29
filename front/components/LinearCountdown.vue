<template>
  <div class="countdown-outer" :style="outerStyle">
    <div class="countdown-inner" :class="{ running: !ended }" :style="innerStyle"></div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";

const props = withDefaults(
  defineProps<{
    duration: number;
    background?: string;
    progress?: string;
  }>(),
  {
    background: "blue",
    progress: "darkblue",
  },
);

const ended = ref(true);
let startTimer: number | undefined;

const outerStyle = computed(() => ({
  backgroundColor: props.background,
}));

const innerStyle = computed(() => ({
  backgroundColor: props.progress,
  transition: `all ${props.duration}s linear`,
}));

function start(): void {
  if (typeof startTimer !== "undefined") {
    window.clearTimeout(startTimer);
  }
  ended.value = true;
  startTimer = window.setTimeout(() => {
    ended.value = false;
  }, 50);
}

onMounted(start);

watch(() => props.duration, start);

onBeforeUnmount(() => {
  if (typeof startTimer !== "undefined") {
    window.clearTimeout(startTimer);
  }
});
</script>

<style scoped>
.countdown-outer {
  box-sizing: border-box;
  height: 100%;
  width: 100%;
  overflow: hidden;
}

.countdown-inner {
  height: 100%;
  width: 100%;
  transform: translateX(-100%);
  transition: transform 1s linear;
}

.countdown-inner.running {
  transform: translate(0);
}
</style>
