<template>
  <div class="game-info box" id="display-hint">
    <div class="countdown-container">
      <LinearCountdown
        :duration="store.ui.state.duration"
        class="countdown"
        progress="rgba(0, 0, 0, 0.1)"
        background="white"
      />
    </div>
    <div class="game-info">
      <RunIndicator />
      <span id="target">
        {{ parsedHint.main }}
        <ParisSubwayLine
          v-if="currentMap === 'paris_subway' && parsedHint.line"
          :line="parsedHint.line"
        />
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { localize } from "../../common/i18n";
import LinearCountdown from "../../components/LinearCountdown.vue";
import { useGameStore } from "../../stores/game";
import RunIndicator from "./RunIndicator.vue";
import ParisSubwayLine from "./customHintDisplay/ParisSubwayLine.vue";

const store = useGameStore();
const currentMap = computed(() => store.params?.map ?? "");

const parsedHint = computed<{ main: string; line?: string }>(() => {
  const place = localize(store.game.currentPlace, store.game.currentPlaceEn);
  const hint = store.game.currentHint;

  if (currentMap.value === "paris_subway") {
    let station = place;
    let rawLines = hint;
    if (!rawLines && place.includes(" (") && place.endsWith(")")) {
      const idx = place.lastIndexOf(" (");
      station = place.slice(0, idx);
      rawLines = place.slice(idx + 2, -1);
    }
    if (rawLines) {
      const lines = rawLines.split(", ").filter(Boolean);
      const line = lines[Math.floor(Math.random() * lines.length)];
      return { main: station, line };
    }
    return { main: station };
  }

  return {
    main: hint ? `${place} (${hint})` : place,
  };
});
</script>

<style scoped>
.countdown-container {
  position: absolute;
  top: 0;
  right: 0;
  left: 0;
  bottom: 0;
}

.game-info {
  display: flex;
  flex-direction: row;
  align-items: center;
  position: relative;
}

#target {
  color: blue;
  font-size: 2em;
  font-weight: bold;
}
</style>
