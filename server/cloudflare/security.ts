import * as HttpServerResponse from "effect/http/HttpServerResponse";

export function generateCspNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function buildCspHeader(nonce: string): string {
  const directives: Record<string, ReadonlyArray<string>> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", `'nonce-${nonce}'`],
    "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
    "font-src": ["'self'", "data:", "https://fonts.gstatic.com"],
    "img-src": [
      "'self'",
      "data:",
      "blob:",
      "https://tiles.openfreemap.org",
      "https://s3.amazonaws.com",
    ],
    "connect-src": [
      "'self'",
      "ws:",
      "wss:",
      "https://tiles.openfreemap.org",
      "https://s3.amazonaws.com",
    ],
    "worker-src": ["'self'", "blob:"],
    "child-src": ["'self'", "blob:"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");
}

export function escapeJsonForHtml(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function injectPageData(
  html: string,
  scriptId: string,
  data: unknown,
  nonce: string,
): string {
  const scriptTag = `<script id="${scriptId}" type="application/json" nonce="${nonce}">${escapeJsonForHtml(data)}</script>`;
  return html.replace("<!--PAGE_DATA-->", scriptTag);
}

export function withSecurityHeaders(
  response: HttpServerResponse.HttpServerResponse,
  options: { readonly nonce: string; readonly isHttps: boolean },
): HttpServerResponse.HttpServerResponse {
  const headers: Record<string, string> = {
    "Content-Security-Policy": buildCspHeader(options.nonce),
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "geolocation=(), microphone=(), camera=()",
  };
  if (options.isHttps) {
    headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
  }
  return HttpServerResponse.setHeaders(response, headers);
}

export function constantTimeEqual(a: string | null | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i += 1) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}
