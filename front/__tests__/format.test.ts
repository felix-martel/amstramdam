import { beforeEach, describe, expect, it } from "vitest";
import { formatDistance, numberFormatter } from "../common/format";
import { locale } from "../common/i18n";

beforeEach(() => {
  locale.value = "fr";
});

describe("numberFormatter", () => {
  it("formats thousands with space and decimals with comma", () => {
    expect(numberFormatter(1234567)).toBe("1 234 567");
    expect(numberFormatter(1234.56)).toBe("1 234,56");
    expect(numberFormatter(42)).toBe("42");
  });

  it("formats thousands with comma and decimals with point in English", () => {
    locale.value = "en";
    expect(numberFormatter(1234567.891)).toBe("1,234,567.891");
    expect(numberFormatter(123)).toBe("123");
  });
});

describe("formatDistance", () => {
  it("handles missing sentinel '-'", () => {
    const res = formatDistance("-");
    expect(res.distance).toBe("-");
    expect(res.unit).toBe("");
    expect(res.toString()).toBe("-");
  });

  it("formats small distances in meters when useMeters is enabled", () => {
    const close = formatDistance(0.425, true);
    expect(close.distance).toBe(425);
    expect(close.unit).toBe("m");
    expect(close.float).toBe(false);
    expect(close.toString()).toBe("425 m");

    const medium = formatDistance(3.456, true);
    expect(medium.distance).toBe(3.46);
    expect(medium.unit).toBe("km");
    expect(medium.float).toBe(true);
    expect(medium.toString()).toBe("3,46 km");
  });

  it("rounds to whole kilometers when useMeters is disabled", () => {
    const far = formatDistance(1245.7, false);
    expect(far.distance).toBe(1246);
    expect(far.unit).toBe("km");
    expect(far.float).toBe(false);
    expect(far.toString()).toBe("1 246 km");
  });
});
