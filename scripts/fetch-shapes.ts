import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  pointInPolygon,
  simplifyGeometry,
  type Position,
  type TargetGeometry,
} from "../server/domain/geo";

const ROOT = resolve(import.meta.dirname, "..");

const CONTINENT_FR: Record<string, string> = {
  Europe: "Europe",
  Asia: "Asie",
  Africa: "Afrique",
  "North America": "Amérique du Nord",
  "South America": "Amérique du Sud",
  Oceania: "Océanie",
  "Seven seas (open ocean)": "Océans",
};

const RIVER_NAME_FR: Record<string, string> = {
  Nile: "Nil",
  Amazon: "Amazone",
  Amazonas: "Amazone",
  Yangtze: "Yangtsé",
  "Chang Jiang": "Yangtsé",
  "Huang He": "Fleuve Jaune",
  Mississippi: "Mississippi",
  Missouri: "Missouri",
  Donau: "Danube",
  Danube: "Danube",
  Rhine: "Rhin",
  Rhin: "Rhin",
  Rhein: "Rhin",
  Loire: "Loire",
  Seine: "Seine",
  Rhône: "Rhône",
  Rhone: "Rhône",
  Garonne: "Garonne",
  Thames: "Tamise",
  Volga: "Volga",
  Mekong: "Mékong",
  Ganges: "Gange",
  Indus: "Indus",
  Congo: "Congo",
  Niger: "Niger",
  Zambezi: "Zambèze",
  Tigris: "Tigre",
  Euphrates: "Euphrate",
  Paraná: "Paraná",
  Parana: "Paraná",
  Orinoco: "Orénoque",
  "St. Lawrence": "Saint-Laurent",
  "Saint Lawrence": "Saint-Laurent",
  "Rio Grande": "Rio Grande",
  Colorado: "Colorado",
  Amur: "Amour",
  Yenisey: "Ienisseï",
  Yenisei: "Ienisseï",
  Ob: "Ob",
  Lena: "Léna",
  Elbe: "Elbe",
  Tagus: "Tage",
  Tajo: "Tage",
  Ebro: "Èbre",
  Po: "Pô",
  Dnieper: "Dniepr",
  Dnipro: "Dniepr",
  Vistula: "Vistule",
  Wisla: "Vistule",
  Maas: "Meuse",
  Meuse: "Meuse",
  Mosel: "Moselle",
  Moselle: "Moselle",
  Sane: "Saône",
  Saône: "Saône",
  Saone: "Saône",
  Schelde: "Escaut",
  Escaut: "Escaut",
  Dordogne: "Dordogne",
  Marne: "Marne",
  Oise: "Oise",
  Yonne: "Yonne",
  Doubs: "Doubs",
  Allier: "Allier",
  Cher: "Cher",
  Vienne: "Vienne",
  Lot: "Lot",
  Tarn: "Tarn",
  Durance: "Durance",
  Isère: "Isère",
  Isere: "Isère",
  Adour: "Adour",
  Charente: "Charente",
  Somme: "Somme",
  Vilaine: "Vilaine",
  Ariège: "Ariège",
  Ariege: "Ariège",
  Aisne: "Aisne",
  Sarthe: "Sarthe",
  Mayenne: "Mayenne",
  Loir: "Loir",
  Indre: "Indre",
  Creuse: "Creuse",
  Aude: "Aude",
  Hérault: "Hérault",
  Herault: "Hérault",
  Var: "Var",
  Orne: "Orne",
  Meurthe: "Meurthe",
  Sèvre: "Sèvre",
  Aveyron: "Aveyron",
  Gers: "Gers",
  Baïse: "Baïse",
  Corrèze: "Corrèze",
  Vézère: "Vézère",
  Gard: "Gardon",
  Ardèche: "Ardèche",
  Drôme: "Drôme",
  Ain: "Ain",
  Aube: "Aube",
  Eure: "Eure",
  Ognon: "Ognon",
  Lys: "Lys",
  Sambre: "Sambre",
  Ill: "Ill",
  Rance: "Rance",
  Blavet: "Blavet",
  Aulne: "Aulne",
  Odet: "Odet",
  Têt: "Têt",
  Orb: "Orb",
  Agout: "Agout",
  Viaur: "Viaur",
  Truyère: "Truyère",
  Sioule: "Sioule",
  Armançon: "Armançon",
  Serein: "Serein",
  Loing: "Loing",
  Essonne: "Essonne",
  Vire: "Vire",
  Dives: "Dives",
  Touques: "Touques",
  Risle: "Risle",
  Authie: "Authie",
  Canche: "Canche",
  Aa: "Aa",
};

const FRANCE_MAJOR_RIVERS = new Set([
  "Loire",
  "Seine",
  "Rhône",
  "Garonne",
  "Rhin",
  "Meuse",
  "Moselle",
  "Saône",
  "Dordogne",
  "Marne",
  "Oise",
  "Allier",
  "Cher",
  "Vienne",
  "Lot",
  "Tarn",
  "Durance",
  "Isère",
  "Adour",
  "Charente",
  "Somme",
  "Vilaine",
  "Doubs",
  "Yonne",
]);

interface RawFeature {
  readonly type: "Feature";
  readonly properties: Record<string, unknown>;
  readonly geometry: TargetGeometry | null;
}

interface RawCollection {
  readonly type: "FeatureCollection";
  readonly features: ReadonlyArray<RawFeature>;
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  return (await res.json()) as T;
}

function extractLines(geom: TargetGeometry): Array<ReadonlyArray<Position>> {
  if (geom.type === "LineString") return [geom.coordinates];
  if (geom.type === "MultiLineString") return [...geom.coordinates];
  return [];
}

function buildWorldCountries(raw: RawCollection): RawCollection {
  const features: Array<RawFeature> = [];
  const seen = new Set<string>();

  for (const f of raw.features) {
    if (!f.geometry || (f.geometry.type !== "Polygon" && f.geometry.type !== "MultiPolygon")) {
      continue;
    }
    const props = f.properties;
    const type = String(props.TYPE ?? "");
    const continent = String(props.CONTINENT ?? "");
    if (continent === "Antarctica" || continent === "Seven seas (open ocean)") continue;
    // Keep sovereign countries and well-known entities; skip tiny overseas territories with same sovereign
    if (type !== "Sovereign country" && type !== "Country") continue;

    const name = String(props.NAME_FR ?? props.NAME ?? "").trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);

    const pop = Number(props.POP_EST ?? 0);
    const group = pop >= 20_000_000 ? 0 : pop >= 3_000_000 ? 1 : 2;
    const simplified = simplifyGeometry(f.geometry, 0.08, 3, 0.05);

    features.push({
      type: "Feature",
      properties: {
        name,
        continent: CONTINENT_FR[continent] ?? continent,
        iso2: String(props.ISO_A2_EH ?? props.ISO_A2 ?? ""),
        group,
      },
      geometry: simplified,
    });
  }

  features.sort((a, b) => String(a.properties.name).localeCompare(String(b.properties.name), "fr"));
  return { type: "FeatureCollection", features };
}

function mergeNamedRivers(
  rawFeatures: ReadonlyArray<RawFeature>,
  filterFn: (f: RawFeature, name: string, lines: Array<ReadonlyArray<Position>>) => boolean,
  toleranceDeg: number,
  groupFn: (name: string, minScalerank: number) => number,
): RawCollection {
  const grouped = new Map<
    string,
    { lines: Array<ReadonlyArray<Position>>; minRank: number }
  >();

  for (const f of rawFeatures) {
    if (!f.geometry || (f.geometry.type !== "LineString" && f.geometry.type !== "MultiLineString")) {
      continue;
    }
    const props = f.properties;
    const featurecla = String(props.featurecla ?? "");
    if (featurecla !== "River") continue;

    const rawName = String(props.name_fr ?? props.name_en ?? props.name ?? "").trim();
    if (!rawName || rawName === "null") continue;
    const name = RIVER_NAME_FR[rawName] ?? rawName;
    const lines = extractLines(f.geometry);
    if (!filterFn(f, name, lines)) continue;

    const rank = Number(props.scalerank ?? 9);
    const existing = grouped.get(name);
    if (existing) {
      existing.lines.push(...lines);
      existing.minRank = Math.min(existing.minRank, rank);
    } else {
      grouped.set(name, { lines: [...lines], minRank: rank });
    }
  }

  const features: Array<RawFeature> = [];
  for (const [name, { lines, minRank }] of grouped.entries()) {
    const rawGeom: TargetGeometry =
      lines.length === 1
        ? { type: "LineString", coordinates: lines[0] }
        : { type: "MultiLineString", coordinates: lines };
    const simplified = simplifyGeometry(rawGeom, toleranceDeg, 3);
    features.push({
      type: "Feature",
      properties: {
        name,
        scalerank: minRank,
        group: groupFn(name, minRank),
      },
      geometry: simplified,
    });
  }

  features.sort((a, b) => String(a.properties.name).localeCompare(String(b.properties.name), "fr"));
  return { type: "FeatureCollection", features };
}

function loadFrancePolygons(): ReadonlyArray<ReadonlyArray<ReadonlyArray<Position>>> {
  const regions = JSON.parse(
    readFileSync(resolve(ROOT, "data/shapes/france.regions.geojson"), "utf-8"),
  ) as RawCollection;
  const polys: Array<ReadonlyArray<ReadonlyArray<Position>>> = [];
  for (const f of regions.features) {
    if (!f.geometry) continue;
    const code = String(f.properties.code ?? "");
    // Metropolitan regions only (exclude DOM-TOM 01..06)
    if (Number(code) < 11) continue;
    if (f.geometry.type === "Polygon") {
      polys.push(f.geometry.coordinates);
    } else if (f.geometry.type === "MultiPolygon") {
      polys.push(...f.geometry.coordinates);
    }
  }
  return polys;
}

function pointInFrance(lon: number, lat: number, frPolys: ReadonlyArray<ReadonlyArray<ReadonlyArray<Position>>>): boolean {
  if (lon < -5.3 || lon > 9.7 || lat < 41.2 || lat > 51.2) return false;
  for (const poly of frPolys) {
    if (pointInPolygon({ lon, lat }, poly)) return true;
  }
  return false;
}

async function main(): Promise<void> {
  console.log("Fetching Natural Earth Public Domain geometries...");
  const [countriesRaw, worldRiversRaw, europeRiversRaw] = await Promise.all([
    fetchJson<RawCollection>(
      "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson",
    ),
    fetchJson<RawCollection>(
      "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_rivers_lake_centerlines.geojson",
    ),
    fetchJson<RawCollection>(
      "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_rivers_europe.geojson",
    ),
  ]);

  const worldCountries = buildWorldCountries(countriesRaw);
  writeFileSync(
    resolve(ROOT, "data/shapes/world.countries.geojson"),
    JSON.stringify(worldCountries),
    "utf-8",
  );
  console.log(`Wrote world.countries.geojson (${worldCountries.features.length} countries)`);

  const worldRivers = mergeNamedRivers(
    worldRiversRaw.features,
    (f) => Number(f.properties.scalerank ?? 99) <= 5,
    0.08,
    (_name, rank) => (rank <= 2 ? 0 : rank <= 4 ? 1 : 2),
  );
  writeFileSync(
    resolve(ROOT, "data/shapes/world.rivers.geojson"),
    JSON.stringify(worldRivers),
    "utf-8",
  );
  console.log(`Wrote world.rivers.geojson (${worldRivers.features.length} rivers)`);

  const frPolys = loadFrancePolygons();
  const combinedEurope = [...worldRiversRaw.features, ...europeRiversRaw.features];
  const franceRivers = mergeNamedRivers(
    combinedEurope,
    (_f, name, lines) => {
      // Require at least 25% of sampled points (or >= 3 points) inside metropolitan France
      let total = 0;
      let inside = 0;
      for (const line of lines) {
        const step = Math.max(1, Math.floor(line.length / 20));
        for (let i = 0; i < line.length; i += step) {
          total += 1;
          if (pointInFrance(line[i][0], line[i][1], frPolys)) inside += 1;
        }
      }
      if (name === "Rhin" || name === "Rhône" || name === "Meuse" || name === "Moselle") {
        return inside >= 2;
      }
      return inside >= 3 && inside / Math.max(1, total) >= 0.35;
    },
    0.02,
    (name) => (FRANCE_MAJOR_RIVERS.has(name) ? 0 : 1),
  );
  writeFileSync(
    resolve(ROOT, "data/shapes/france.rivers.geojson"),
    JSON.stringify(franceRivers),
    "utf-8",
  );
  console.log(
    `Wrote france.rivers.geojson (${franceRivers.features.length} rivers: ${franceRivers.features.map((f) => f.properties.name).slice(0, 25).join(", ")})`,
  );
}

void main();
