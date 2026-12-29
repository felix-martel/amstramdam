<template>
  <div class="section">
    <div class="section-controller">
      <slot name="control" />
    </div>
    <div
      ref="containerRef"
      :class="{ collapsed }"
      :style="{ maxWidth: collapsed ? '0px' : width }"
      class="section-collapsible"
    >
      <slot name="content" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";

defineProps<{
  collapsed: boolean;
}>();

const containerRef = ref<HTMLElement | null>(null);
const width = ref<string>("0px");

onMounted(() => {
  const el = containerRef.value;
  if (!el) return;
  el.style.maxWidth = "none";
  width.value = getComputedStyle(el).width;
  el.style.maxWidth = "0px";
});
</script>

<style scoped>
.section {
  display: flex;
  flex-flow: row nowrap;
  justify-content: flex-start;
  align-items: center;
}

.section-collapsible {
  transition: all 0.4s ease;
  overflow-x: hidden;
}

.section-collapsible.collapsed {
  opacity: 0;
}
</style>
