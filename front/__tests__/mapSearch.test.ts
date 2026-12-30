import { beforeEach, describe, expect, it } from "vitest";
import { locale } from "../common/i18n";
import { highlightMatches, searchMaps } from "../common/mapSearch";
import type { DatasetGroup } from "../types/game";

function group(name: string | null, maps: string[]): DatasetGroup {
  return {
    group: name,
    maps: maps.map((map) => ({ map_id: map, name: map, default_level: 0, levels: [] })),
  };
}

const GROUPS = [
  group(null, ["Villes du monde", "Capitales du monde"]),
  group("France", ["Départements de France", "Métro parisien"]),
  group("Par pays", ["Afrique du Sud", "Allemagne", "Équateur", "Norvège"]),
];

const names = (query: string) => searchMaps(GROUPS, query).map((result) => result.name);

beforeEach(() => {
  locale.value = "fr";
});

describe("searchMaps", () => {
  it("ignores accents and case, in the query and in the names", () => {
    expect(names("METRO")).toEqual(["Métro parisien"]);
    expect(names("équa")).toEqual(["Équateur"]);
  });

  it("needs every word, wherever it is, and matches group names", () => {
    expect(names("monde villes")).toEqual(["Villes du monde"]);
    expect(names("pays")).toEqual(["Afrique du Sud", "Allemagne", "Équateur", "Norvège"]);
    expect(names("monde paris")).toEqual([]);
  });

  it("lists names that start with the query before the others", () => {
    expect(names("a").slice(0, 2)).toEqual(["Afrique du Sud", "Allemagne"]);
    expect(names("d")[0]).toBe("Départements de France");
  });

  it("searches and sorts the English names, and keeps hand-ordered groups as they are", () => {
    locale.value = "en";
    expect(names("german")).toEqual(["Germany"]);
    expect(names("")).toEqual([
      "World cities",
      "World capitals",
      "Departments of France",
      "Paris metro",
      "Ecuador",
      "Germany",
      "Norway",
      "South Africa",
    ]);
  });
});

describe("highlightMatches", () => {
  it("marks the accented text that an unaccented query matches", () => {
    expect(highlightMatches("Métro parisien", "metro")).toEqual([
      { text: "Métro", isMatch: true },
      { text: " parisien", isMatch: false },
    ]);
  });
});
