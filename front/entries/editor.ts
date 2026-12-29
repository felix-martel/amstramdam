import "@fortawesome/fontawesome-free/css/all.min.css";
import "maplibre-gl/dist/maplibre-gl.css";
import { createApp } from "vue";
import { readPageData } from "../common/api";
import DatasetEditor from "../datasetBuilder/DatasetEditor.vue";
import type { EditorPageData } from "../types/game";

const data = readPageData<EditorPageData>("editor-data");
createApp(DatasetEditor, { datasets: data.datasets }).mount("#amstramdam-builder");
