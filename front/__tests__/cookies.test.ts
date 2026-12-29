import { beforeEach, describe, expect, it } from "vitest";
import { BooleanCookieHandler, CookieHandler, IntCookieHandler } from "../common/cookies";

describe("CookieHandler", () => {
  beforeEach(() => {
    for (const part of document.cookie.split(";")) {
      const key = part.split("=")[0]?.trim();
      if (key) {
        document.cookie = `${key}=; expires=Thu, 01 Jan 1970 00:00:01 GMT; path=/`;
      }
    }
  });

  it("reads, writes, encodes, and removes string cookies", () => {
    const handler = new CookieHandler<string>("amstramdam-pseudo");
    expect(handler.exists()).toBe(false);
    expect(handler.read()).toBeUndefined();

    handler.write("Félix = 1; test");
    expect(handler.exists()).toBe(true);
    expect(handler.read()).toBe("Félix = 1; test");

    handler.remove();
    expect(handler.exists()).toBe(false);
  });

  it("supports boolean and integer specializations", () => {
    const boolCookie = new BooleanCookieHandler("ams_autozoom");
    boolCookie.write(true);
    expect(boolCookie.read()).toBe(true);
    boolCookie.write(false);
    expect(boolCookie.read()).toBe(false);

    const intCookie = new IntCookieHandler("ams-hs-world-0");
    intCookie.write(14250);
    expect(intCookie.read()).toBe(14250);
  });
});
