<template>
  <div class="box" id="results">
    <div class="individual-results">
      <div id="answer-name" class="title"></div>
      <div class="distance">
        <span v-if="store.lastRun.inside" class="inside-hit">{{ messages.inside }}</span>
        <AnimatedCount
          v-else
          :value="lastRunDistance.distance"
          :unit="lastRunDistance.unit"
          :float="lastRunDistance.float"
        />
      </div>
      <div class="deets">
        <div class="score-dist">
          <template v-if="store.lastRun.inside">{{ messages.insideArea }}</template>
          <AnimatedCount
            v-else
            :value="lastRunDistance.distance"
            :unit="lastRunDistance.unit"
            :float="lastRunDistance.float"
          />
          =
          <AnimatedCount :value="store.lastRun.sdistance" /> pts
        </div>
        <div class="score-time">
          <AnimatedCount :value="store.lastRun.delay" :float="true" /> s =
          <AnimatedCount :value="store.lastRun.sdelay" /> pts
        </div>
      </div>
    </div>

    <div class="score">
      <AnimatedCount :prefix="isMobile ? '+ ' : ''" :value="store.lastRun.score" /> pts
    </div>

    <div class="collective-results">
      <ul id="current-results">
        <li v-for="(guess, idx) in store.guesses" :key="`${guess.name}-${idx}`">
          <span class="pname">{{ store.getPlayerName(guess.name) }}</span>
          <span class="pscore">{{ asDistance(guess.distance) }}</span>
        </li>
      </ul>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { formatDistance } from "../../common/format";
import { messages } from "../../common/i18n";
import AnimatedCount from "../../components/AnimatedCount.vue";
import { useBreakpoints } from "../../composables/useMediaQuery";
import { useGameStore } from "../../stores/game";

const store = useGameStore();
const { isMobile } = useBreakpoints();

const lastRunDistance = computed(() =>
  formatDistance(store.lastRun.distance, store.game.small),
);

function asDistance(d: number): string {
  return formatDistance(d, store.game.small).toString();
}
</script>

<style scoped>
.title {
  font-size: 1.1em;
}

.distance {
  font-size: 2em;
  font-weight: bold;
}

.inside-hit {
  color: blue;
}

.deets {
  margin-top: 10px;
}

.score {
  margin-top: 10px;
  font-size: 2em;
  font-weight: bold;
  padding-bottom: 10px;
  border-bottom: 1px solid lightgray;
}

ul {
  width: 100%;
  margin: 10px 0 0;
  list-style: none;
  padding: 0;
}

li {
  width: 100%;
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  align-items: flex-end;
}

li:last-of-type {
  margin-bottom: 0;
}

.pscore {
  color: gray;
  text-align: right;
  font-style: italic;
  white-space: nowrap;
}

.pname {
  text-align: left;
  margin-right: 10px;
}

@media screen and (max-width: 600px) {
  .score {
    border: none;
    margin: 0;
    padding: 0;
  }

  ul {
    margin: 5px 0 0;
    display: inline-block;
    width: auto;
  }

  li {
    display: none;
    background-color: blue;
    color: white;
    padding: 1px 5px;
    margin-bottom: 1px;
  }

  li:nth-last-of-type(1),
  li:nth-last-of-type(2),
  li:nth-last-of-type(3) {
    display: block;
    width: auto;
  }

  .pscore {
    color: white;
  }

  #results {
    background-color: transparent;
    color: blue;
    border: none;
    text-align: right;
    padding-top: 0;
  }
}
</style>
