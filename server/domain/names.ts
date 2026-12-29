import { Predicate } from "effect";

export const MAX_NICKNAME_LEN = 20;

const IDENTIFIER_ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

export function isValidNickname(name: unknown): name is string {
  return Predicate.isString(name) && name.trim().length > 0;
}

export function cleanNickname(name: string): string {
  const collapsed = name.trim().split(/\s+/).join(" ");
  if (collapsed.length > MAX_NICKNAME_LEN + 3) {
    return `${collapsed.slice(0, MAX_NICKNAME_LEN)}...`;
  }
  return collapsed;
}

export function generateRandomIdentifier(length = 12): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += IDENTIFIER_ALPHABET[bytes[i] % IDENTIFIER_ALPHABET.length];
  }
  return out;
}

export function pickRandom<T>(items: ReadonlyArray<T>, rng: () => number = Math.random): T {
  return items[Math.floor(rng() * items.length)];
}
