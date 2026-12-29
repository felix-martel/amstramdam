<template>
  <i class="fas fa-question-circle tooltip-icon">
    <div class="tooltip-content" :style="positioningStyle">
      {{ content }}
    </div>
  </i>
</template>

<script setup lang="ts">
import { computed, type CSSProperties } from "vue";

const props = withDefaults(
  defineProps<{
    content: string;
    position?: string;
    width?: number;
  }>(),
  {
    position: "bottom right",
    width: 150,
  },
);

const positioningStyle = computed<CSSProperties>(() => {
  const [vert, horiz] = props.position.split(" ");
  const y = vert === "top" ? "bottom" : "top";
  const x = horiz === "left" ? "right" : "left";
  return {
    width: `${props.width}px`,
    [y]: "100%",
    [x]: "100%",
    transformOrigin: `${y} ${x}`,
  };
});
</script>

<style scoped>
.tooltip-icon {
  position: relative;
  color: lightgrey;
  margin-left: 5px;
  transform: translateY(-1px);
}

.tooltip-icon:hover {
  color: gray;
}

.tooltip-content {
  position: absolute;
  background-color: rgba(0, 0, 0, 0.8);
  color: white;
  max-width: 300px;
  padding: 5px 10px;
  font-size: 0.8em;
  font-weight: normal;
  transform: scale(0);
  opacity: 0;
  transition: all 0.1s ease-out;
}

.tooltip-icon:hover .tooltip-content {
  transform: scale(1);
  opacity: 1;
}
</style>
