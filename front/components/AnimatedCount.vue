<template>
  <span ref="animableRef"></span>
  <span>{{ displayedUnit }}</span>
</template>

<script setup lang="ts">
import { CountUp } from "countup.js";
import { computed, onMounted, ref, watch } from "vue";
import { decimalSeparator } from "../common/format";

const props = withDefaults(
  defineProps<{
    value: number | "-";
    float?: boolean;
    unit?: string;
    prefix?: string;
  }>(),
  {
    float: false,
    unit: "",
    prefix: "",
  },
);

const animableRef = ref<HTMLElement | null>(null);
let counter: CountUp | undefined;

const displayedUnit = computed(() => (props.unit.length > 0 ? ` ${props.unit}` : ""));

function numericValue(v: number | "-"): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

onMounted(() => {
  if (!animableRef.value) return;
  counter = new CountUp(animableRef.value, numericValue(props.value), {
    separator: "",
    decimal: decimalSeparator.value,
    decimalPlaces: props.float ? 2 : 0,
    prefix: props.prefix,
  });
  counter.start();
});

watch(decimalSeparator, (separator) => {
  if (!counter?.options) return;
  counter.options.decimal = separator;
  counter.printValue(numericValue(props.value));
});

watch(
  () => props.value,
  (newValue) => {
    counter?.update(numericValue(newValue));
  },
);
</script>
