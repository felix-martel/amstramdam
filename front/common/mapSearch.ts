import type { DatasetGroup, DatasetInfo } from "../types/game";
import { localizeMapName } from "./i18n";

export interface MapSearchResult {
  map: DatasetInfo;
  /** Names of the map and its group, in the current language. */
  name: string;
  group: string | null;
}

const { compare } = new Intl.Collator("en");

/** Every map with its localized names. Groups in alphabetical order in French stay so in any language. */
function listMaps(groups: DatasetGroup[]): MapSearchResult[] {
  return groups.flatMap(({ group, maps }) => {
    const results = maps.map((map) => ({
      map,
      name: localizeMapName(map.name),
      group: group && localizeMapName(group),
    }));
    const isAlphabetical = maps.every((map, i) => i === 0 || compare(maps[i - 1].name, map.name) <= 0);
    return isAlphabetical ? results.sort((a, b) => compare(a.name, b.name)) : results;
  });
}

/** Lowercase, without accents, one space for each apostrophe or hyphen. Keeps the length of French text. */
function normalize(text: string): string {
  return Array.from(text, (char) =>
    char
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .replace(/['’-]/g, " ")
      .toLowerCase()
      .slice(0, char.length),
  ).join("");
}

function toTokens(query: string): string[] {
  return normalize(query).split(/\s+/).filter(Boolean);
}

/** Lower is better: name starts with the query, then a word of the name does, then the rest. */
function rank(name: string, query: string): number {
  if (name.startsWith(query)) return 0;
  return name.includes(` ${query}`) ? 1 : 2;
}

/** Maps whose name or group contains every word of `query`, best matches first. */
export function searchMaps(groups: DatasetGroup[], query: string): MapSearchResult[] {
  const all = listMaps(groups);
  const tokens = toTokens(query);
  if (tokens.length === 0) return all;
  const phrase = tokens.join(" ");
  return all
    .filter(({ name, group }) => {
      const text = normalize(`${name} ${group ?? ""}`);
      return tokens.every((token) => text.includes(token));
    })
    .sort((a, b) => rank(normalize(a.name), phrase) - rank(normalize(b.name), phrase));
}

/** Split `name` into parts, marking those that match a word of `query`. */
export function highlightMatches(
  name: string,
  query: string,
): Array<{ text: string; isMatch: boolean }> {
  const text = normalize(name);
  const marked = new Array<boolean>(name.length).fill(false);
  for (const token of toTokens(query)) {
    const at = text.indexOf(token);
    if (at >= 0) marked.fill(true, at, at + token.length);
  }
  const parts: Array<{ text: string; isMatch: boolean }> = [];
  for (let i = 0; i < name.length; i += 1) {
    const last = parts[parts.length - 1];
    if (last && last.isMatch === marked[i]) last.text += name[i];
    else parts.push({ text: name[i], isMatch: marked[i] });
  }
  return parts;
}
