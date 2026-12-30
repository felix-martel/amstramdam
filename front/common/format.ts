import { computed } from "vue";
import { locale } from "./i18n";

export const decimalSeparator = computed(() => (locale.value === "en" ? "." : ","));

/**
 * Format a number the French (1 234,56) or English (1,234.56) way.
 */
export function numberFormatter(n: number | string): string {
  const [integer, decimals] = String(n).split(".");
  const grouped = integer.replace(/\B(?=(?:\d{3})+$)/g, locale.value === "en" ? "," : " ");
  return decimals ? `${grouped}${decimalSeparator.value}${decimals}` : grouped;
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
