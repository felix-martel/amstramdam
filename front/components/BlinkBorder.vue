<template>
  <div class="blink-wrapper" :class="{ off: !blinking }" id="blink-wrapper">
    <div class="blink-item" id="left"></div>
    <div class="blink-item" id="right"></div>
    <div class="blink-item" id="top"></div>
    <div class="blink-item" id="bottom"></div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";

const BLINK_DURATION_MS = 100;
const BLINK_INTERVAL_MS = 500;

const blinking = ref(false);
let intervalId: number | undefined;
let timeoutId: number | undefined;

function blink(): void {
  blinking.value = true;
  if (typeof timeoutId !== "undefined") {
    window.clearTimeout(timeoutId);
  }
  timeoutId = window.setTimeout(() => {
    blinking.value = false;
  }, BLINK_DURATION_MS);
}

onMounted(() => {
  intervalId = window.setInterval(blink, BLINK_INTERVAL_MS);
});

onBeforeUnmount(() => {
  if (typeof intervalId !== "undefined") {
    window.clearInterval(intervalId);
  }
  if (typeof timeoutId !== "undefined") {
    window.clearTimeout(timeoutId);
  }
});
</script>

<style scoped>
.blink-wrapper {
  z-index: 1000;
}

.blink-item {
  position: fixed;
  background-color: blue;
  opacity: 1;
  transition: 0.1s ease-in-out;
  z-index: 10;
}

.off .blink-item {
  opacity: 0;
}

#top {
  top: 0;
  left: 0;
  right: 0;
  height: 5px;
}

#left {
  top: 0;
  left: 0;
  bottom: 0;
  width: 5px;
}

#right {
  top: 0;
  bottom: 0;
  right: 0;
  width: 5px;
}

#bottom {
  bottom: 0;
  left: 0;
  right: 0;
  height: 5px;
}
</style>
