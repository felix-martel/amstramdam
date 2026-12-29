/**
 * Format a number with French thousands whitespace and decimal comma.
 */
export function numberFormatter(n: number | string): string {
  return String(n)
    .replace(/(?!^)(?=(?:\d{3})+(?:\.|$))/gm, " ")
    .replace(".", ",");
}

export interface FormattedDistance {
  distance: number | "-";
  unit: string;
  float: boolean;
  toString: () => string;
}

/**
 * Format a distance in km or m depending on map scale.
 */
export function formatDistance(d: number | "-", useMeters = true): FormattedDistance {
  let distance: number | "-";
  let unit: string;

  if (d === "-") {
    distance = "-";
    unit = "";
  } else if (useMeters) {
    if (d >= 2) {
      distance = Math.round(d * 100) / 100;
      unit = "km";
    } else {
      distance = Math.round(d * 1000);
      unit = "m";
    }
  } else {
    distance = Math.round(d);
    unit = "km";
  }

  return {
    distance,
    unit,
    float: useMeters && unit === "km",
    toString: () => (unit ? `${numberFormatter(distance)} ${unit}` : String(distance)),
  };
}
