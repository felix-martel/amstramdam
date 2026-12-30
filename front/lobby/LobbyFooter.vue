<template>
  <footer id="game-sharing-link">
    <span>Amstramdam {{ version }}</span>
    <a href="https://github.com/felix-martel/amstramdam" target="_blank" rel="noopener">{{
      messages.about
    }}</a>
    <a href="https://github.com/felix-martel/amstramdam/issues" target="_blank" rel="noopener"
      >{{ messages.reportBug }}</a
    >
    <span>{{ messages.original }}</span>
    <a href="https://www.jeux-geographiques.com/" target="_blank" rel="noopener"
      >Jeux-Géographiques.com</a
    >
    <LocaleSwitch />
  </footer>
</template>

<script setup lang="ts">
import { messages } from "../common/i18n";
import LocaleSwitch from "../ui/LocaleSwitch.vue";

defineProps<{
  version: string;
  isStaging: boolean;
}>();
</script>

<style scoped>
footer {
  position: fixed;
  bottom: 0;
  left: 0;
  background: blue;
  color: white;
  z-index: 1003;
  padding: 2px 10px;
  font-size: 0.9em;
  display: flex;
  flex-flow: row nowrap;
  justify-content: flex-start;
  align-items: center;
}

footer a,
footer a:visited,
footer a:hover,
footer > span {
  color: white;
  margin-right: 10px;
}

@media screen and (max-width: 600px) {
  footer > :not(.locale-switch) {
    display: none;
  }

  footer > .locale-switch {
    margin: 0 6px 0 0;
  }
}
</style>
