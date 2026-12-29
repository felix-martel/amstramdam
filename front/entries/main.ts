import "@fortawesome/fontawesome-free/css/all.min.css";
import "maplibre-gl/dist/maplibre-gl.css";
import { createPinia } from "pinia";
import { createApp } from "vue";
import { readPageData } from "../common/api";
import { createGameSocket, SOCKET_KEY } from "../composables/useGameSocket";
import MainGamePage from "../MainGamePage.vue";
import type { GameParams } from "../types/game";

const params = readPageData<GameParams>("game-params");
const app = createApp(MainGamePage, { params });
app.use(createPinia());
app.provide(SOCKET_KEY, createGameSocket());
app.mount("#amstramdam");
