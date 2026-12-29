<template>
  <span class="line-icon" :style="lineStyle" v-if="isValid">
    <span>{{ line }}</span>
  </span>
</template>

<script setup lang="ts">
import { computed } from "vue";

const LINE_COLORS: Record<string, string> = {
  "1": "#FFCD00",
  "2": "#003CA6",
  "3": "#837902",
  "3b": "#6EC4E8",
  "4": "#CF009E",
  "5": "#FF7E2E",
  "6": "#6ECA97",
  "7": "#FA9ABA",
  "7b": "#6ECA97",
  "8": "#E19BDF",
  "9": "#B6BD00",
  "10": "#C9910D",
  "11": "#704B1C",
  "12": "#007852",
  "13": "#6EC4E8",
  "14": "#62259D",
};

const LIGHT_TEXT_LINES = new Set(["2", "3", "4", "11", "12", "14"]);

const props = defineProps<{
  line?: string;
}>();

const isValid = computed(() => Boolean(props.line && props.line in LINE_COLORS));

const lineStyle = computed(() => {
  const key = props.line ?? "";
  return {
    backgroundColor: LINE_COLORS[key],
    color: LIGHT_TEXT_LINES.has(key) ? "white" : "black",
  };
});
</script>

<style scoped>
.line-icon {
  display: inline-block;
  background-color: dimgray;
  color: black;
  height: 30px;
  width: 30px;
  position: relative;
  border-radius: 50%;
  font-family: sans-serif;
  font-weight: bold;
  font-size: 22px;
  transform: translate(7px, 3px);
  margin-right: 10px;
}

.line-icon span {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
}
</style>
