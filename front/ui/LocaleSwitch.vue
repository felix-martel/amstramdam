<template>
  <span class="locale-switch">
    <button
      v-for="option in LOCALES"
      :key="option.locale"
      type="button"
      :lang="option.locale"
      :title="option.name"
      :aria-label="option.name"
      :aria-pressed="option.locale === locale"
      @click="setLocale(option.locale)"
    >
      {{ option.locale.toUpperCase() }}
    </button>
  </span>
</template>

<script setup lang="ts">
import { type Locale, locale, setLocale } from "../common/i18n";

const LOCALES: ReadonlyArray<{ locale: Locale; name: string }> = [
  { locale: "fr", name: "Français" },
  { locale: "en", name: "English" },
];
</script>

<style scoped>
.locale-switch {
  margin-left: 10px;
  white-space: nowrap;
}

button {
  margin: 0 0 0 6px;
  padding: 0;
  border: none;
  background: none;
  color: white;
  font: inherit;
  opacity: 0.7;
  text-decoration: underline;
  cursor: pointer;
}

/* Outweighs the site-wide blue hover, unreadable on the blue footer */
.locale-switch button:hover {
  color: white;
  opacity: 1;
}

button[aria-pressed="true"] {
  opacity: 1;
  font-weight: bold;
  text-decoration: none;
}
</style>
