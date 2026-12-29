<template>
  <FooterCollapsibleSection :collapsed="collapsed">
    <template #control>
      <span @click="collapsed = !collapsed" class="control">Options</span>
    </template>
    <template #content>
      <span class="option-bar">
        <input
          v-model="autozoom"
          type="checkbox"
          name="autozoom"
          id="autozoom-check"
        />
        <label for="autozoom-check">Autozoom</label>
      </span>
    </template>
  </FooterCollapsibleSection>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { BooleanCookieHandler } from "../../common/cookies";
import { useGameStore } from "../../stores/game";
import FooterCollapsibleSection from "./FooterCollapsibleSection.vue";

const store = useGameStore();
const cookie = new BooleanCookieHandler("ams_autozoom");
const collapsed = ref(true);

onMounted(() => {
  if (cookie.exists()) {
    const saved = cookie.read();
    if (typeof saved === "boolean") {
      store.updateParam("autozoom", saved);
    }
  }
});

const autozoom = computed<boolean>({
  get: () => store.playerParams.autozoom,
  set: (value) => {
    cookie.write(value);
    store.updateParam("autozoom", value);
  },
});
</script>

<style scoped>
.control {
  cursor: pointer;
}

.option-bar {
  white-space: nowrap;
}
</style>
