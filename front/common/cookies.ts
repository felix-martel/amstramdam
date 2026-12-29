export class CookieHandler<T = string> {
  readonly name: string;

  constructor(name: string) {
    this.name = encodeURIComponent(name);
  }

  encode(value: T): string {
    return encodeURIComponent(String(value));
  }

  decode(value: string): T {
    return decodeURIComponent(value) as T;
  }

  write(value: T, neverExpire = false): void {
    const expires = neverExpire ? "; max-age=31536000" : "";
    document.cookie = `${this.name}=${this.encode(value)}${expires}; path=/; SameSite=Lax`;
  }

  read(): T | undefined {
    const row = document.cookie
      .split("; ")
      .find((entry) => entry.startsWith(`${this.name}=`));
    if (typeof row === "undefined") {
      return undefined;
    }
    const rawValue = row.slice(this.name.length + 1);
    return this.decode(rawValue);
  }

  remove(): void {
    document.cookie = `${this.name}=; expires=Thu, 01 Jan 1970 00:00:01 GMT; path=/; SameSite=Lax`;
  }

  exists(): boolean {
    return document.cookie.split("; ").some((entry) => entry.startsWith(`${this.name}=`));
  }
}

export class BooleanCookieHandler extends CookieHandler<boolean> {
  override encode(value: boolean): string {
    return value ? "1" : "0";
  }

  override decode(value: string): boolean {
    return value === "1";
  }
}

export class IntCookieHandler extends CookieHandler<number> {
  override decode(value: string): number {
    return Number.parseInt(value, 10);
  }
}
