<template>
  <div class="collapsible">
    <div ref="containerRef" :style="{ height: currentHeight }" class="collapsible-inner">
      <slot />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";

const props = defineProps<{
  collapsed: boolean;
}>();

const containerRef = ref<HTMLElement | null>(null);
const measuredHeight = ref<string>("0px");

const currentHeight = computed(() => (props.collapsed ? "0px" : measuredHeight.value));

onMounted(() => {
  const el = containerRef.value;
  if (!el) return;
  el.style.height = "auto";
  measuredHeight.value = getComputedStyle(el).height;
  el.style.height = "0px";
});
</script>

<style scoped>
.collapsible-inner {
  overflow: hidden;
  transition: 0.5s;
}
</style>
