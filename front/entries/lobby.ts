import "@fortawesome/fontawesome-free/css/all.min.css";
import "maplibre-gl/dist/maplibre-gl.css";
import { createApp } from "vue";
import { readPageData } from "../common/api";
import MainLobbyPage from "../MainLobbyPage.vue";
import type { LobbyPageData } from "../types/game";

const data = readPageData<LobbyPageData>("lobby-data");
createApp(MainLobbyPage, {
  datasets: data.datasets,
  games: data.games,
  appConfig: data.appConfig,
}).mount("#amstramdam-lobby");
