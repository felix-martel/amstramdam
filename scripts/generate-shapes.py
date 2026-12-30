#!/usr/bin/env python3
"""
Generate simplified, valid GeoJSON shape datasets under data/shapes/ from open sources:
- Régions naturelles de France (defuneste/region_nats, digitized Raymond Tarrit map)
- Vignobles & vins AOP de France (INAO Open Licence 2.0 + communes GeoJSON)
- Fromages AOP de France (INAO Open Licence 2.0 + communes GeoJSON)
- Produits & terroirs AOP/AOC de France (INAO Open Licence 2.0 + communes GeoJSON)
- Provinces de l'Empire romain AD 130 (Urbes et Orbis, 2-Clause BSD)
- Empires & royaumes historiques (Seshat Cliopatria / World Empires, CC-BY 4.0 + Wikidata fr)

Run: uv run --with shapely python3 scripts/generate-shapes.py
"""

from __future__ import annotations

import csv
import glob
import json
import math
import os
import re
import unicodedata
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

from shapely.geometry import MultiPolygon, Polygon, mapping, shape
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parent.parent
SHAPES_DIR = ROOT / "data" / "shapes"
CACHE_DIR = Path("/tmp/amstramdam-shapes-cache")
CACHE_DIR.mkdir(parents=True, exist_ok=True)
SHAPES_DIR.mkdir(parents=True, exist_ok=True)


def download(url: str, dest: Path) -> Path:
    if dest.exists() and dest.stat().st_size > 100:
        return dest
    print(f"Downloading {url} -> {dest.name} ...")
    req = urllib.request.Request(url, headers={"User-Agent": "Amstramdam/4.0 (geogame)"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        dest.write_bytes(resp.read())
    return dest


def round_coords(obj: Any, digits: int = 4) -> Any:
    if isinstance(obj, (list, tuple)):
        if len(obj) >= 2 and isinstance(obj[0], (int, float)) and isinstance(obj[1], (int, float)):
            return [round(float(obj[0]), digits), round(float(obj[1]), digits)]
        return [round_coords(x, digits) for x in obj]
    return obj


def clean_polygon_geom(
    geom: Any,
    simplify_tol: float,
    min_part_ratio: float = 0.015,
    min_part_area: float = 0.0005,
    digits: int = 4,
) -> dict[str, Any] | None:
    if geom is None or geom.is_empty:
        return None
    if not geom.is_valid:
        geom = geom.buffer(0)
    if geom.is_empty:
        return None

    # Extract polygons only
    polys: list[Polygon] = []
    if isinstance(geom, Polygon):
        polys = [geom]
    elif isinstance(geom, MultiPolygon):
        polys = list(geom.geoms)
    elif hasattr(geom, "geoms"):
        for g in geom.geoms:
            if isinstance(g, Polygon):
                polys.append(g)
            elif isinstance(g, MultiPolygon):
                polys.extend(g.geoms)
    if not polys:
        return None

    polys.sort(key=lambda p: p.area, reverse=True)
    largest = polys[0].area
    kept = [
        p
        for p in polys
        if p.area >= min_part_area and (p.area >= largest * min_part_ratio or len(polys) <= 3)
    ]
    if not kept:
        kept = [polys[0]]
    # Cap sub-polygons to avoid huge archipelagos bloating payloads
    kept = kept[:12]

    merged = kept[0] if len(kept) == 1 else MultiPolygon(kept)
    if simplify_tol > 0:
        simplified = merged.simplify(simplify_tol, preserve_topology=True)
        if not simplified.is_empty:
            merged = simplified
    if not merged.is_valid:
        merged = merged.buffer(0)
    if merged.is_empty:
        return None

    # Re-filter to Polygon / MultiPolygon
    if isinstance(merged, Polygon):
        out_geom = merged
    elif isinstance(merged, MultiPolygon):
        parts = [p for p in merged.geoms if p.area > 0]
        if not parts:
            return None
        out_geom = parts[0] if len(parts) == 1 else MultiPolygon(parts)
    elif hasattr(merged, "geoms"):
        parts = [g for g in merged.geoms if isinstance(g, Polygon) and g.area > 0]
        if not parts:
            return None
        out_geom = parts[0] if len(parts) == 1 else MultiPolygon(parts)
    else:
        return None

    m = mapping(out_geom)
    return {"type": m["type"], "coordinates": round_coords(m["coordinates"], digits)}


def norm_key(s: str) -> str:
    s = unicodedata.normalize("NFKD", s.lower())
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    s = re.sub(r"[^a-z0-9]+", " ", s).strip()
    return s


def write_fc(path: Path, features: list[dict[str, Any]]) -> None:
    fc = {"type": "FeatureCollection", "features": features}
    text = json.dumps(fc, ensure_ascii=False, separators=(",", ":"))
    path.write_text(text, encoding="utf-8")
    print(f"Wrote {path.relative_to(ROOT)}: {len(features)} features ({len(text) / 1024:.1f} KB)")


# ─────────────────────────────────────────────────────────────────────────────
# 1. Régions naturelles de France (defuneste/region_nats)
# ─────────────────────────────────────────────────────────────────────────────

REG_NAT_FIXES: dict[str, str] = {
    "Ouessan": "Ouessant",
    "Leon": "Léon",
    "Tregor": "Trégor",
    "Pays de ST Brieuc": "Pays de Saint-Brieuc",
    "Pays de ST Malo": "Pays de Saint-Malo",
    "Pays de Vitre": "Pays de Vitré",
    "Pays de la Villaine": "Pays de la Vilaine",
    "Marais Breton Vendéem": "Marais Breton Vendéen",
    "Plaine Vendéene": "Plaine Vendéenne",
    "Gatine": "Gâtine poitevine",
    "Thoarsais": "Thouarsais",
    "Avranchain": "Avranchin",
    "Pays de ST Lo": "Pays de Saint-Lô",
    "Pays de Coutance": "Pays de Coutances",
    "Perigord": "Périgord",
    "Cevennes": "Cévennes",
    "Medoc": "Médoc",
    "Bearn": "Béarn",
    "Flandre Francaise": "Flandre française",
    "Gatinais": "Gâtinais",
    "Saintonge": "Saintonge",
}

REG_NAT_FAMOUS: set[str] = {
    norm_key(x)
    for x in [
        "Beauce",
        "Sologne",
        "Camargue",
        "Vercors",
        "Cévennes",
        "Perche",
        "Morvan",
        "Aubrac",
        "Larzac",
        "Causse du Larzac",
        "Landes",
        "Landes de Gascogne",
        "Pays Basque",
        "Cornouaille",
        "Cotentin",
        "Flandre",
        "Flandre française",
        "Brie",
        "Champagne",
        "Champagne crayeuse",
        "Sundgau",
        "Bresse",
        "Dombes",
        "Chartreuse",
        "Bauges",
        "Maurienne",
        "Tarentaise",
        "Queyras",
        "Luberon",
        "Crau",
        "Alpilles",
        "Corbières",
        "Lauragais",
        "Périgord",
        "Quercy",
        "Rouergue",
        "Limagne",
        "Ségala",
        "Médoc",
        "Armagnac",
        "Béarn",
        "Bigorre",
        "Bocage normand",
        "Pays d'Auge",
        "Pays de Caux",
        "Pays de Bray",
        "Vexin",
        "Gâtinais",
        "Puisaye",
        "Berry",
        "Sancerrois",
        "Brenne",
        "Marais Poitevin",
        "Bocage Vendéen",
        "Mauges",
        "Trégor",
        "Léon",
        "Vannetais",
        "Artois",
        "Thiérache",
        "Argonne",
        "Woëvre",
        "Vosges",
        "Jura",
        "Bugey",
        "Beaujolais",
        "Charolais",
        "Mâconnais",
        "Nivernais",
        "Bourbonnais",
        "Touraine",
        "Anjou",
        "Maine",
        "Saintonge",
        "Aunis",
        "Angoumois",
        "Poitou",
        "Limousin",
        "Auvergne",
        "Velay",
        "Vivarais",
        "Gévaudan",
        "Comtat Venaissin",
        "Roussillon",
        "Cerdagne",
        "Minervois",
        "Albigeois",
        "Agenais",
        "Gascogne",
        "Chalosse",
        "Soule",
        "Labourd",
        "Basse-Navarre",
        "Picardie",
        "Boulonnais",
        "Ponthieu",
        "Santerre",
        "Soissonnais",
        "Valois",
        "Tardenois",
        "Bassigny",
        "Barrois",
        "Saintois",
        "Chablais",
        "Faucigny",
        "Genevois",
        "Oisans",
        "Trièves",
        "Diois",
        "Baronnies",
        "Grésivaudan",
        "Balagne",
        "Cap Corse",
        "Castagniccia",
    ]
}


def build_regions_naturelles() -> None:
    raw = download(
        "https://raw.githubusercontent.com/defuneste/region_nats/main/data/reg_nat_4326.geojson",
        CACHE_DIR / "reg_nat_4326.geojson",
    )
    data = json.loads(raw.read_text(encoding="utf-8"))

    # Also read legacy data/france/france.region.csv names so those get priority in group 0/1
    legacy_names: set[str] = set()
    legacy_csv = ROOT / "data" / "france" / "france.region.csv"
    if legacy_csv.exists():
        with legacy_csv.open(encoding="utf-8") as f:
            for row in csv.DictReader(f):
                if row.get("city"):
                    legacy_names.add(norm_key(row["city"]))

    grouped: dict[str, tuple[str, list[Any]]] = {}
    for feat in data["features"]:
        props = feat.get("properties") or {}
        raw_name = (props.get("reg_nat") or "").strip()
        if not raw_name or raw_name.lower() in {"na", "null", "none", "?"}:
            continue
        name = REG_NAT_FIXES.get(raw_name, raw_name)
        name = re.sub(r"\bST\b", "Saint", name)
        name = re.sub(r"\bSte\b", "Sainte", name)
        name = re.sub(r"\s+", " ", name).strip()
        key = norm_key(name)
        if not key or not feat.get("geometry"):
            continue
        try:
            g = shape(feat["geometry"])
            if not g.is_valid:
                g = g.buffer(0)
            if g.is_empty:
                continue
        except Exception:
            continue
        if key not in grouped:
            grouped[key] = (name, [])
        grouped[key][1].append(g)

    items: list[tuple[float, str, str, Any]] = []
    for key, (name, geoms) in grouped.items():
        merged = unary_union(geoms)
        cleaned = clean_polygon_geom(merged, simplify_tol=0.012, min_part_area=0.001)
        if not cleaned:
            continue
        area = shape(cleaned).area
        if area < 0.003:
            continue
        items.append((area, key, name, cleaned))

    items.sort(key=lambda x: -x[0])

    features: list[dict[str, Any]] = []
    for idx, (area, key, name, geom) in enumerate(items):
        if key in REG_NAT_FAMOUS or any(
            famous == key or (len(famous) >= 6 and famous in key) for famous in REG_NAT_FAMOUS
        ):
            grp = 0
        elif key in legacy_names or idx < 140:
            grp = 1
        else:
            grp = 2
        features.append(
            {
                "type": "Feature",
                "properties": {"name": name, "group": grp},
                "geometry": geom,
            }
        )

    counts = {g: sum(1 for f in features if f["properties"]["group"] == g) for g in (0, 1, 2)}
    print("  Régions naturelles group counts:", counts)
    write_fc(SHAPES_DIR / "france.regions_naturelles.geojson", features)


# ─────────────────────────────────────────────────────────────────────────────
# 2, 3, 4. INAO French Vignobles, Fromages AOP, and AOP/AOC Spécialités
# ─────────────────────────────────────────────────────────────────────────────

CLEAN_INAO_NAMES: dict[str, str] = {
    "Cognac ou Eau-de-vie de Cognac ou Eau-de-vie des Charentes": "Cognac",
    "Volaille de Bresse ou poulet de Bresse, poularde de Bresse, chapon de": "Volaille de Bresse",
    "Coppa de Corse ou Coppa de Corse - Coppa di Corsica": "Coppa de Corse",
    "Jambon sec de Corse ou Jambon sec de Corse - Prisuttu": "Jambon sec de Corse",
    "Lonzo de Corse ou Lonzo de Corse - Lonzu": "Lonzo de Corse",
    "Miel de Corse - Mele di Corsica": "Miel de Corse",
    "Huile d'olive de Corse - Oliu di Corsica": "Huile d'olive de Corse",
    "Farine de châtaigne corse – Farina castagnina corsa": "Farine de châtaigne corse",
    "Farine de châtaigne corse - Farina castagnina corsa": "Farine de châtaigne corse",
    "Whisky breton ou Whisky de Bretagne": "Whisky de Bretagne",
    "Cidre Cotentin ou Cotentin": "Cidre du Cotentin",
    "Cantal ou Fourme de Cantal": "Cantal",
    "Epoisses": "Époisses",
    "Huile essentielle de lavande de Haute-Provence": "Lavande de Haute-Provence",
    "Bleu de Gex Haut-Jura ou Bleu de Septmoncel": "Bleu de Gex",
    "Mont d'Or ou Vacherin du Haut-Doubs": "Mont d'Or",
    "Chavignol ou Crottin de Chavignol": "Crottin de Chavignol",
    "Crottin de Chavignol ou Chavignol": "Crottin de Chavignol",
    "Valençay": "Valençay",
    "Laguiole": "Laguiole",
    "Brie de Meaux": "Brie de Meaux",
    "Brie de Melun": "Brie de Melun",
    "Munster ou Munster-Géromé": "Munster",
    "Maroilles ou Marolles": "Maroilles",
    "Reblochon ou Reblochon de Savoie": "Reblochon",
    "Saint-Nectaire": "Saint-Nectaire",
    "Vin de Savoie ou Savoie": "Vin de Savoie",
    "Alsace ou Vin d'Alsace": "Alsace",
    "Bourgogne": "Bourgogne",
    "Côtes du Rhône": "Côtes du Rhône",
    "Muscadet": "Muscadet",
    "Touraine": "Touraine",
    "Anjou": "Anjou",
    "Saumur": "Saumur",
    "Bordeaux": "Bordeaux",
    "Languedoc": "Languedoc",
    "Côtes de Provence": "Côtes de Provence",
    "Beaujolais": "Beaujolais",
    "Champagne": "Champagne",
    "Armagnac": "Armagnac",
}

FAMOUS_WINES: set[str] = {
    norm_key(x)
    for x in [
        "Champagne",
        "Alsace",
        "Chablis",
        "Bourgogne",
        "Beaujolais",
        "Côtes du Jura",
        "Arbois",
        "Vin de Savoie",
        "Côtes du Rhône",
        "Châteauneuf-du-Pape",
        "Côte-Rôtie",
        "Hermitage",
        "Crozes-Hermitage",
        "Condrieu",
        "Gigondas",
        "Tavel",
        "Vacqueyras",
        "Bordeaux",
        "Saint-Émilion",
        "Médoc",
        "Haut-Médoc",
        "Pauillac",
        "Margaux",
        "Saint-Estèphe",
        "Saint-Julien",
        "Sauternes",
        "Pomerol",
        "Graves",
        "Pessac-Léognan",
        "Entre-Deux-Mers",
        "Cognac",
        "Armagnac",
        "Pineau des Charentes",
        "Cahors",
        "Madiran",
        "Jurançon",
        "Gaillac",
        "Bergerac",
        "Monbazillac",
        "Irouléguy",
        "Fronton",
        "Muscadet",
        "Anjou",
        "Saumur",
        "Chinon",
        "Bourgueil",
        "Vouvray",
        "Sancerre",
        "Pouilly-Fumé",
        "Touraine",
        "Côtes de Provence",
        "Bandol",
        "Cassis",
        "Languedoc",
        "Corbières",
        "Minervois",
        "Fitou",
        "Banyuls",
        "Collioure",
        "Pic Saint-Loup",
        "Faugères",
        "Saint-Chinian",
        "Limoux",
        "Patrimonio",
        "Ajaccio",
        "Côtes du Roussillon",
        "Coteaux d'Aix-en-Provence",
        "Luberon",
        "Ventoux",
        "Cahors",
        "Gevrey-Chambertin",
        "Meursault",
        "Pommard",
        "Nuits-Saint-Georges",
        "Mâcon",
        "Pouilly-Fuissé",
        "Brouilly",
        "Morgon",
        "Fleurie",
        "Saint-Amour",
        "Bugey",
    ]
}

FAMOUS_CHEESES: set[str] = {
    norm_key(x)
    for x in [
        "Comté",
        "Roquefort",
        "Camembert de Normandie",
        "Reblochon",
        "Cantal",
        "Beaufort",
        "Brie de Meaux",
        "Brie de Melun",
        "Munster",
        "Époisses",
        "Ossau-Iraty",
        "Saint-Nectaire",
        "Maroilles",
        "Crottin de Chavignol",
        "Rocamadour",
        "Morbier",
        "Abondance",
        "Bleu d'Auvergne",
        "Fourme d'Ambert",
        "Salers",
        "Laguiole",
        "Pont-l'Évêque",
        "Livarot",
        "Neufchâtel",
        "Sainte-Maure de Touraine",
        "Brocciu",
        "Banon",
        "Picodon",
        "Pélardon",
        "Chabichou du Poitou",
        "Chaource",
        "Langres",
        "Valençay",
        "Bleu du Vercors-Sassenage",
        "Bleu des Causses",
        "Bleu de Gex",
        "Mont d'Or",
        "Pouligny-Saint-Pierre",
        "Selles-sur-Cher",
        "Tome des Bauges",
        "Fourme de Montbrison",
        "Charolais",
        "Brousse du Rove",
        "Chevrotin",
        "Mâconnais",
        "Rigotte de Condrieu",
        "Mothais sur feuille",
    ]
}

FAMOUS_FOODS: set[str] = FAMOUS_CHEESES | {
    norm_key(x)
    for x in [
        "Beurre d'Isigny",
        "Crème d'Isigny",
        "Beurre Charentes-Poitou",
        "Beurre de Bresse",
        "Volaille de Bresse",
        "Dinde de Bresse",
        "Piment d'Espelette",
        "Lentille verte du Puy",
        "Noix de Grenoble",
        "Noix du Périgord",
        "Huile d'olive de Provence",
        "Huile d'olive de Nyons",
        "Huile d'olive de la Vallée des Baux-de-Provence",
        "Huile d'olive de Corse",
        "Châtaigne d'Ardèche",
        "Farine de châtaigne corse",
        "Mirabelle de Lorraine",
        "Prés-salés du Mont-Saint-Michel",
        "Prés-salés de la baie de Somme",
        "Porc noir de Bigorre",
        "Jambon noir de Bigorre",
        "Coppa de Corse",
        "Jambon sec de Corse",
        "Bœuf de Charolles",
        "Maine-Anjou",
        "Taureau de Camargue",
        "Calvados",
        "Pommeau de Normandie",
        "Miel de sapin des Vosges",
        "Miel de Corse",
        "Coco de Paimpol",
        "Chasselas de Moissac",
        "Oignon doux des Cévennes",
        "Oignon de Roscoff",
        "Figue de Solliès",
        "Pomme du Limousin",
        "Lavande de Haute-Provence",
        "Foin de Crau",
        "Barèges-Gavarnie",
        "Kintoa",
        "Cidre Pays d'Auge",
        "Cidre de Cornouaille",
        "Cidre du Cotentin",
    ]
}


def clean_inao_name(raw: str) -> str:
    s = raw.strip()
    if s in CLEAN_INAO_NAMES:
        return CLEAN_INAO_NAMES[s]
    # Remove trailing " ou ..." verbose aliases when long
    if " ou " in s and len(s) > 36:
        s = s.split(" ou ")[0].strip()
    if " - " in s and len(s) > 36:
        s = s.split(" - ")[0].strip()
    if " – " in s and len(s) > 36:
        s = s.split(" – ")[0].strip()
    return s


def classify_non_wine_category(name: str, norm_n: str) -> str | None:
    """Return French product category for non-wine AOP/AOCs, or None if wine/other."""
    if norm_n in FAMOUS_CHEESES or any(
        w in norm_n
        for w in [
            "fromage",
            "bleu ",
            "brie ",
            "fourme ",
            "tome ",
            "tomme ",
            "crottin",
            "brousse",
            "chevrotin",
            "rigotte",
            "mothais",
            "picodon",
            "pelardon",
            "chabichou",
            "chaource",
            "langres",
            "valencay",
            "pouligny",
            "selles sur cher",
            "ossau iraty",
            "saint nectaire",
            "camembert",
            "roquefort",
            "comte",
            "morbier",
            "munster",
            "epoisses",
            "reblochon",
            "beaufort",
            "cantal",
            "salers",
            "laguiole",
            "abondance",
            "maroilles",
            "livarot",
            "neufchatel",
            "pont l eveque",
            "sainte maure",
            "brocciu",
            "banon",
            "rocamadour",
            "mont d or",
        ]
    ):
        return "Fromage"
    if any(w in norm_n for w in ["beurre", "creme"]):
        return "Beurre / Crème"
    if any(
        w in norm_n
        for w in [
            "volaille",
            "poulet",
            "dinde",
            "boeuf",
            "porc",
            "jambon",
            "coppa",
            "lonzo",
            "pres sales",
            "taureau",
            "agneau",
            "bareges",
            "maine anjou",
            "fin gras",
            "kintoa",
        ]
    ):
        return "Viande / Charcuterie"
    if any(w in norm_n for w in ["huile", "olive", "lucques"]):
        return "Huile / Olive"
    if any(
        w in norm_n
        for w in [
            "noix",
            "chataigne",
            "lentille",
            "coco de paimpol",
            "chasselas",
            "oignon",
            "figue",
            "pomme ",
            "poire ",
            "abricot",
            "mirabelle",
            "ail ",
            "haricot",
            "beurre",
            "cerise",
            "farine",
            "raisin",
        ]
    ):
        return "Fruit / Légume"
    if any(w in norm_n for w in ["piment", "miel", "lavande", "foin", "bois "]):
        return "Terroir / Miel"
    if any(w in norm_n for w in ["calvados", "pommeau", "cidre", "poire ", "whisky", "eau de vie de cidre"]):
        return "Cidre / Eau-de-vie"
    return None


def build_inao_datasets() -> None:
    communes_path = download(
        "https://raw.githubusercontent.com/gregoiredavid/france-geojson/master/communes-version-simplifiee.geojson",
        CACHE_DIR / "communes-version-simplifiee.geojson",
    )
    ao_csv_path = download(
        "https://static.data.gouv.fr/resources/aires-geographiques-des-aoc-aop/20251009-122320/2025-10-09-comagri-communes-aires-ao.csv",
        CACHE_DIR / "inao_communes_ao.csv",
    )
    prod_csv_path = download(
        "https://static.data.gouv.fr/resources/aires-et-produits-aoc-aop-et-igp/20251009-122906/2025-03-10-comagri-aires-produits.csv",
        CACHE_DIR / "inao_aires_produits.csv",
    )

    print("Loading French communes GeoJSON...")
    communes_data = json.loads(communes_path.read_text(encoding="utf-8"))
    commune_geoms: dict[str, Any] = {}
    for feat in communes_data["features"]:
        code = (feat["properties"].get("code") or "").strip()
        if not code or not feat.get("geometry"):
            continue
        try:
            g = shape(feat["geometry"])
            if not g.is_valid:
                g = g.buffer(0)
            if not g.is_empty:
                commune_geoms[code] = g
        except Exception:
            continue
    print(f"  Loaded {len(commune_geoms)} communes")

    prod_by_ida: dict[str, list[tuple[str, str, str]]] = {}
    with prod_csv_path.open(encoding="cp1252", errors="replace") as f:
        for row in csv.DictReader(f, delimiter=";"):
            ida = row["IDA"].strip()
            prod_by_ida.setdefault(ida, []).append(
                (row["Signe FR"].strip(), row["Signe UE"].strip(), row["Produit"].strip())
            )

    areas: dict[str, tuple[str, set[str]]] = {}
    with ao_csv_path.open(encoding="cp1252", errors="replace") as f:
        for row in csv.DictReader(f, delimiter=";"):
            ida = row["IDA"].strip()
            name = row["Aire géographique"].strip()
            ci = row["CI"].strip()
            if ida not in areas:
                areas[ida] = (name, set())
            areas[ida][1].add(ci)

    # Also inspect legacy wine.csv names so we prioritize them
    legacy_wines: set[str] = set()
    wine_csv = ROOT / "data" / "france" / "wine.csv"
    if wine_csv.exists():
        with wine_csv.open(encoding="utf-8") as f:
            for row in csv.DictReader(f):
                c = (row.get("city") or "").strip()
                c = re.sub(r"^Vin (d'|de |du |des )", "", c, flags=re.I)
                if c:
                    legacy_wines.add(norm_key(c))

    # Deduplicate wine & food entries by cleaned name (keep largest commune set)
    wine_candidates: dict[str, tuple[str, set[str]]] = {}
    food_candidates: dict[str, tuple[str, str, set[str]]] = {}

    skip_wine_variants = (
        " blanc",
        " rouge",
        " rosé",
        " clairet",
        " mousseux",
        " supérieur",
        " primeur",
        " villages",
        " grand cru",
        " premier cru",
        " passe-tout-grains",
        " aligoté",
        " crémant",
        " fine ",
        " marc ",
        " coteaux champenois",
        " haute",
        " bas armagnac",
        " haut armagnac",
        " armagnac-ténarèze",
        " blanche armagnac",
        " fins bois",
        " bons bois",
        " petite champagne",
        " grande champagne",
        " borderies",
        " bois ordinaires",
        " clairette",
        " rosé de loire",
    )

    for ida, (raw_name, cis) in areas.items():
        # Mainland + Corsica only (exclude DOM 97x)
        metro_cis = {c for c in cis if not c.startswith("97") and c in commune_geoms}
        if len(metro_cis) < 2:
            continue
        name = clean_inao_name(raw_name)
        nkey = norm_key(name)
        prods = prod_by_ida.get(ida, [])
        low_prods = " ".join(p[2].lower() for p in prods)

        # Check non-wine AOP first (excluding wine names like "Charolais" cheese vs wine)
        cat = classify_non_wine_category(name, nkey)
        is_explicit_wine_name = any(
            w in nkey
            for w in [
                "vin ",
                "cotes ",
                "coteaux ",
                "cremant",
                "bourgogne",
                "bordeaux",
                "champagne",
                "cognac",
                "armagnac",
                "pineau",
                "floc de gascogne",
                "macvin",
                "muscat",
                "muscadet",
                "beaujolais",
                "alsace",
                "chablis",
                "sancerre",
                "languedoc",
                "medoc",
                "sauternes",
                "saint emilion",
                "pomerol",
                "bandol",
                "cahors",
                "madiran",
                "jurancon",
                "gaillac",
                "bergerac",
                "corbieres",
                "minervois",
                "banyuls",
                "fitou",
                "chinon",
                "vouvray",
                "anjou",
                "saumur",
                "touraine",
                "bugey",
                "arbois",
                "patrimonio",
                "ajaccio",
                "roussette",
            ]
        )

        if cat and not is_explicit_wine_name:
            if nkey not in food_candidates or len(metro_cis) > len(food_candidates[nkey][2]):
                food_candidates[nkey] = (name, cat, metro_cis)
            continue

        # Wine / spirits AOP
        is_wine = is_explicit_wine_name or any(
            w in low_prods for w in [" rouge", " blanc", " rosé", " mousseux", " doux naturel", " crémant"]
        )
        if not is_wine:
            continue
        low_n = name.lower()
        # Skip redundant sub-variants unless explicitly in FAMOUS_WINES
        if nkey not in FAMOUS_WINES and any(v in low_n for v in skip_wine_variants):
            continue
        if nkey.startswith("marc ") or nkey.startswith("fine ") or nkey.startswith("eau de vie"):
            continue
        if nkey not in wine_candidates or len(metro_cis) > len(wine_candidates[nkey][1]):
            wine_candidates[nkey] = (name, metro_cis)

    def dissolve_communes(cis: set[str], tol: float = 0.012) -> dict[str, Any] | None:
        geoms = [commune_geoms[c] for c in cis if c in commune_geoms]
        if not geoms:
            return None
        merged = unary_union(geoms)
        # Tiny buffer-close to seal micro-slivers between simplified commune polygons
        merged = merged.buffer(0.002).buffer(-0.002)
        return clean_polygon_geom(merged, simplify_tol=tol, min_part_ratio=0.02, min_part_area=0.001)

    # Build Fromages AOP (france.fromages.geojson) and AOP/AOC Spécialités (france.aop.geojson)
    cheese_features: list[dict[str, Any]] = []
    aop_features: list[dict[str, Any]] = []

    food_sorted = sorted(food_candidates.items(), key=lambda x: -len(x[1][2]))
    for nkey, (name, cat, cis) in food_sorted:
        geom = dissolve_communes(cis, tol=0.012)
        if not geom:
            continue
        is_famous_cheese = nkey in FAMOUS_CHEESES
        is_famous_food = nkey in FAMOUS_FOODS
        if cat == "Fromage":
            cheese_features.append(
                {
                    "type": "Feature",
                    "properties": {"name": name, "hint": cat, "group": 0 if is_famous_cheese else 1},
                    "geometry": geom,
                }
            )
        aop_features.append(
            {
                "type": "Feature",
                "properties": {"name": name, "hint": cat, "group": 0 if is_famous_food else 1},
                "geometry": geom,
            }
        )

    write_fc(SHAPES_DIR / "france.fromages.geojson", cheese_features)
    print(
        "  Fromages groups:",
        {g: sum(1 for f in cheese_features if f["properties"]["group"] == g) for g in (0, 1)},
    )

    # Build Vignobles & vins AOP (france.vignobles.geojson)
    # Keep famous wines + top ~180 multi-commune appellations (at least 4 communes unless famous)
    wine_sorted = sorted(wine_candidates.items(), key=lambda x: -len(x[1][1]))
    wine_features: list[dict[str, Any]] = []
    for nkey, (name, cis) in wine_sorted:
        is_famous = nkey in FAMOUS_WINES
        is_legacy = nkey in legacy_wines
        if not is_famous and not is_legacy and len(cis) < 5:
            continue
        geom = dissolve_communes(cis, tol=0.010)
        if not geom:
            continue
        if is_famous:
            grp = 0
        elif is_legacy or len(cis) >= 18:
            grp = 1
        else:
            grp = 2
        wine_features.append(
            {
                "type": "Feature",
                "properties": {"name": name, "hint": "Vin AOP", "group": grp},
                "geometry": geom,
            }
        )
        if len(wine_features) >= 210:
            break

    write_fc(SHAPES_DIR / "france.vignobles.geojson", wine_features)
    print(
        "  Vignobles groups:",
        {g: sum(1 for f in wine_features if f["properties"]["group"] == g) for g in (0, 1, 2)},
    )

    # Add top iconic wines (group 0) into france.aop.geojson as group 0/1 with hint "Vin / Spiritueux"
    # so "AOP & spécialités françaises" showcases the full breadth of French AOP terroirs
    existing_aop_keys = {norm_key(f["properties"]["name"]) for f in aop_features}
    for wf in wine_features:
        if wf["properties"]["group"] == 0:
            wn = wf["properties"]["name"]
            if norm_key(wn) not in existing_aop_keys:
                hint = "Spiritueux" if norm_key(wn) in {"cognac", "armagnac", "pineau des charentes"} else "Vin AOP"
                aop_features.append(
                    {
                        "type": "Feature",
                        "properties": {"name": wn, "hint": hint, "group": 0},
                        "geometry": wf["geometry"],
                    }
                )
    write_fc(SHAPES_DIR / "france.aop.geojson", aop_features)
    print(
        "  AOP spécialités groups:",
        {g: sum(1 for f in aop_features if f["properties"]["group"] == g) for g in (0, 1)},
    )


# ─────────────────────────────────────────────────────────────────────────────
# 5. Provinces de l'Empire romain AD 130 (Urbes et Orbis, 2-Clause BSD)
# ─────────────────────────────────────────────────────────────────────────────

ROMAN_PROVINCE_FR: dict[str, tuple[str, int]] = {
    "Italia": ("Italie", 0),
    "Sicilia": ("Sicile", 0),
    "Sardinia et Corsica": ("Sardaigne et Corse", 0),
    "Gallia Narbonensis": ("Gaule narbonnaise", 0),
    "Gallia Aquitania": ("Gaule aquitaine", 0),
    "Gallia Lugdunensis": ("Gaule lyonnaise", 0),
    "Gallia Belgica": ("Gaule belgique", 0),
    "Britannia": ("Bretagne", 0),
    "Hispania Tarraconensis": ("Hispanie tarraconaise", 0),
    "Hispania Baetica": ("Bétique", 0),
    "Lusitania": ("Lusitanie", 0),
    "Aegyptus": ("Égypte", 0),
    "Africa Proconsularis": ("Afrique proconsulaire", 0),
    "Mauretania Tingitana": ("Maurétanie tingitane", 1),
    "Mauretania Caesariensis": ("Maurétanie césarienne", 1),
    "Creta et Cyrenaica": ("Crète et Cyrénaïque", 0),
    "Achaia": ("Achaïe", 0),
    "Macedonia": ("Macédoine", 0),
    "Epirus": ("Épire", 1),
    "Thracia": ("Thrace", 0),
    "Asia": ("Asie", 0),
    "Bithynia et Pontus": ("Bithynie et Pont", 1),
    "Galatia et Cappadocia": ("Galatie et Cappadoce", 0),
    "Cilicia": ("Cilicie", 1),
    "Lycia et Pamphylia": ("Lycie et Pamphylie", 1),
    "Cyprus": ("Chypre", 0),
    "Syria": ("Syrie", 0),
    "Iudaea": ("Judée", 0),
    "Arabia Petraea": ("Arabie pétrée", 0),
    "Germania Inferior": ("Germanie inférieure", 0),
    "Germania Superior": ("Germanie supérieure", 0),
    "Raetia": ("Rhétie", 1),
    "Noricum": ("Norique", 1),
    "Pannonia Superior": ("Pannonie supérieure", 1),
    "Pannonia Inferior": ("Pannonie inférieure", 1),
    "Dalmatia": ("Dalmatie", 0),
    "Moesia Superior": ("Mésie supérieure", 1),
    "Moesia Inferior": ("Mésie inférieure", 1),
    "Dacia Superior": ("Dacie supérieure", 0),
    "Dacia Inferior": ("Dacie inférieure", 1),
    "Dacia Porolissensis": ("Dacie porolissense", 1),
    "Alpes Maritimae": ("Alpes maritimes", 1),
    "Alpes Cottiae": ("Alpes cottiennes", 1),
    "Alpes Graiae et Poeninae": ("Alpes grées et pénines", 1),
}


def mercator_to_wgs84_coords(obj: Any) -> Any:
    if isinstance(obj, (list, tuple)):
        if len(obj) >= 2 and isinstance(obj[0], (int, float)) and isinstance(obj[1], (int, float)):
            x, y = float(obj[0]), float(obj[1])
            lon = (x / 20037508.342789244) * 180.0
            lat = math.degrees(2.0 * math.atan(math.exp((y / 20037508.342789244) * math.pi)) - math.pi / 2.0)
            return [lon, lat]
        return [mercator_to_wgs84_coords(c) for c in obj]
    return obj


def build_roman_provinces() -> None:
    raw = download(
        "https://urbesetorbis.com/downloads/empire2.geojson",
        CACHE_DIR / "roman_empire2.geojson",
    )
    data = json.loads(raw.read_text(encoding="utf-8"))
    features: list[dict[str, Any]] = []
    for feat in data["features"]:
        latin = (feat["properties"].get("Title") or "").strip()
        if not latin or not feat.get("geometry"):
            continue
        fr_name, grp = ROMAN_PROVINCE_FR.get(latin, (latin, 1))
        raw_geom = feat["geometry"]
        wgs84_geom = {
            "type": raw_geom["type"],
            "coordinates": mercator_to_wgs84_coords(raw_geom["coordinates"]),
        }
        geom = clean_polygon_geom(shape(wgs84_geom), simplify_tol=0.06, min_part_area=0.01)
        if not geom:
            continue
        features.append(
            {
                "type": "Feature",
                "properties": {"name": fr_name, "hint": latin, "group": grp},
                "geometry": geom,
            }
        )
    write_fc(SHAPES_DIR / "roman.provinces.geojson", features)


# ─────────────────────────────────────────────────────────────────────────────
# 6. Empires & royaumes historiques (Seshat Cliopatria / World Empires CC-BY 4.0)
# ─────────────────────────────────────────────────────────────────────────────

EPOCHS = [
    "bc500",
    "bc323",
    "bc200",
    "100",
    "400",
    "600",
    "800",
    "1000",
    "1279",
    "1400",
    "1500",
    "1600",
    "1700",
    "1800",
]

# Well-known historical empires/kingdoms prioritized in Facile (group 0)
FAMOUS_EMPIRE_QIDS: set[str] = {
    "Q12544",  # Roman Empire
    "Q42834",  # Western Roman Empire
    "Q112039853",  # Byzantine Empire
    "Q12560",  # Ottoman Empire
    "Q12557",  # Mongol Empire
    "Q389688",  # Achaemenid Empire
    "Q83958",  # Macedonian Empire
    "Q146246",  # Kingdom of the Franks / Carolingian
    "Q12548",  # Holy Roman Empire
    "Q12536",  # Abbasid Caliphate
    "Q160307",  # Fatimid Caliphate
    "Q1661685",  # Sasanian Empire
    "Q1986139",  # Parthian Empire
    "Q705904",  # Seleucid Empire
    "Q62943",  # Maurya Empire
    "Q11774",  # Gupta Empire
    "Q33296",  # Mughal Empire
    "Q229411",  # Delhi Sultanate
    "Q1068371",  # Han Dynasty
    "Q9683",  # Tang Dynasty
    "Q7462",  # Song Dynasty
    "Q9903",  # Ming Dynasty
    "Q8733",  # Qing Dynasty
    "Q28573",  # Inca Empire
    "Q12542",  # Aztec Empire
    "Q28567",  # Mayan City-States
    "Q184536",  # Mali Empire
    "Q202687",  # Songhai Empire
    "Q206789",  # Ghana Empire
    "Q241790",  # Kingdom of Kush
    "Q207521",  # Ethiopian Empire
    "Q796583",  # Kingdom of Kongo
    "Q172107",  # Polish-Lithuanian Commonwealth
    "Q49683",  # Grand Duchy of Lithuania
    "Q215443",  # Swedish Empire
    "Q34266",  # Russian Empire
    "Q1108445",  # Kievan Rus'
    "Q161205",  # Safavid Dynasty
    "Q484195",  # Timurid Empire
    "Q282428",  # Mamluk Sultanate
    "Q79965",  # Golden Horde
    "Q49326",  # Majapahit
    "Q201705",  # Khmer Empire
    "Q62623",  # Kalmar Union
    "Q80702",  # Spanish Empire
    "Q200464",  # Portuguese Empire
    "Q8680",  # British Empire
    "Q179876",  # Kingdom of England
    "Q70972",  # Kingdom of France
    "Q4948",  # Republic of Venice
    "Q205662",  # Tokugawa Shogunate
    "Q28179",  # Joseon
    "Q2431480",  # Tibetan Empire
    "Q173282",  # Khazaria
    "Q131802",  # Scythia
    "Q45813",  # Huns
    "Q25979",  # Kushan Empire
    "Q66504140",  # Habsburg Monarchy
    "Q83618",  # Maratha Empire
}

# Skip modern/anachronistic or overly vague parenthetical entries
SKIP_EMPIRE_QIDS: set[str] = {
    "Q30",  # United States of America (1800)
    "Q34",  # Kingdom of Sweden (duplicate of Swedish Empire)
    "Q186096",  # Tsardom of Russia (duplicate of Russian Empire)
    "Q19927420",  # Mongol Khanate (duplicate of Mongol Empire)
    "Q8959",  # Northern Yuan
    "Q185063",  # Warring States China
    "Q185047",  # Spring and Autumn States
    "Q877619",  # French Consulate
    "Q187985",  # Tibetans (duplicate of Tibetan Empire)
    "Q521263",  # Tibet (duplicate)
    "Q847420",  # Mamluk Dynasty (Delhi duplicate)
    "Q12567",  # Viking settlements (too scattered)
}


def fetch_wikidata_fr_labels(qids: list[str]) -> dict[str, str]:
    labels: dict[str, str] = {}
    clean_qids = [q for q in qids if re.fullmatch(r"Q\d+", q)]
    for i in range(0, len(clean_qids), 50):
        batch = clean_qids[i : i + 50]
        params = urllib.parse.urlencode(
            {
                "action": "wbgetentities",
                "ids": "|".join(batch),
                "props": "labels",
                "languages": "fr|en",
                "format": "json",
            }
        )
        url = f"https://www.wikidata.org/w/api.php?{params}"
        req = urllib.request.Request(url, headers={"User-Agent": "Amstramdam/4.0 (geogame)"})
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            for qid, entity in (data.get("entities") or {}).items():
                lbls = entity.get("labels") or {}
                if "fr" in lbls:
                    labels[qid] = lbls["fr"]["value"]
                elif "en" in lbls:
                    labels[qid] = lbls["en"]["value"]
        except Exception as exc:
            print(f"  Wikidata batch warning: {exc}")
    return labels


# Explicit French overrides for polities whose Wikidata QID in source data is off or verbose
EMPIRE_FR_OVERRIDES: dict[str, str] = {
    "Roman Empire": "Empire romain",
    "Byzantine Empire": "Empire byzantin",
    "Han Dynasty": "Dynastie Han",
    "Sasanian Empire": "Empire sassanide",
    "Swedish Empire": "Empire suédois",
    "Habsburg Monarchy": "Monarchie de Habsbourg",
    "Macedonian Empire": "Empire macédonien",
    "Kingdom of the Franks": "Empire carolingien",
    "Safavid Dynasty": "Empire séfévide",
    "Seleucid Empire": "Empire séleucide",
    "Khazaria": "Khaganat khazar",
    "Aztec Empire": "Empire aztèque",
    "Kingdom of France": "Royaume de France",
    "Joseon": "Dynastie Joseon",
    "Portuguese Empire": "Empire portugais",
    "Polish-Lithuanian Commonwealth": "République des Deux Nations",
}


def format_year_fr(yr: int) -> str:
    if yr < 0:
        return f"vers {-yr} av. J.-C."
    return f"vers {yr}"


def build_world_empires() -> None:
    best: dict[str, tuple[float, str, str, int, Any]] = {}
    for ep in EPOCHS:
        dest = download(
            f"https://worldempires.co.uk/map/world_{ep}.geojson",
            CACHE_DIR / f"world_{ep}.geojson",
        )
        yr = -int(ep[2:]) if ep.startswith("bc") else int(ep)
        data = json.loads(dest.read_text(encoding="utf-8"))
        for feat in data.get("features", []):
            props = feat.get("properties") or {}
            raw_name = (props.get("name") or "").strip().strip("()")
            qid = (props.get("wikidata") or "").strip()
            if not raw_name or not feat.get("geometry"):
                continue
            if qid in SKIP_EMPIRE_QIDS:
                continue
            key = qid if re.fullmatch(r"Q\d+", qid) else norm_key(raw_name)
            try:
                g = shape(feat["geometry"])
                if not g.is_valid:
                    g = g.buffer(0)
                area = g.area
            except Exception:
                continue
            if area < 4.0 and qid not in FAMOUS_EMPIRE_QIDS:
                continue
            if key not in best or area > best[key][0]:
                best[key] = (area, raw_name, qid, yr, g)

    # Keep all famous empires + top 140 by peak territorial area
    ranked = sorted(best.values(), key=lambda x: (0 if x[2] in FAMOUS_EMPIRE_QIDS else 1, -x[0]))
    selected = ranked[:150]

    print(f"Fetching French Wikidata labels for {len(selected)} historical polities...")
    qids = [x[2] for x in selected if re.fullmatch(r"Q\d+", x[2])]
    fr_labels = fetch_wikidata_fr_labels(qids)

    seen_names: set[str] = set()
    features: list[dict[str, Any]] = []
    for idx, (area, en_name, qid, yr, geom_obj) in enumerate(selected):
        name = EMPIRE_FR_OVERRIDES.get(en_name) or fr_labels.get(qid, en_name).strip()
        # Capitalize first letter cleanly
        if name and name[0].islower():
            name = name[0].upper() + name[1:]
        nkey = norm_key(name)
        if nkey in seen_names:
            continue
        seen_names.add(nkey)

        cleaned = clean_polygon_geom(
            geom_obj, simplify_tol=0.22, min_part_ratio=0.015, min_part_area=0.08, digits=3
        )
        if not cleaned:
            continue

        if qid in FAMOUS_EMPIRE_QIDS:
            grp = 0
        elif idx < 95:
            grp = 1
        else:
            grp = 2

        features.append(
            {
                "type": "Feature",
                "properties": {
                    "name": name,
                    "hint": format_year_fr(yr),
                    "group": grp,
                },
                "geometry": cleaned,
            }
        )

    counts = {g: sum(1 for f in features if f["properties"]["group"] == g) for g in (0, 1, 2)}
    print("  World empires group counts:", counts)
    write_fc(SHAPES_DIR / "world.empires.geojson", features)


if __name__ == "__main__":
    build_regions_naturelles()
    build_inao_datasets()
    build_roman_provinces()
    build_world_empires()
    print("Done!")
