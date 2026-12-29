export async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} while fetching ${url}`);
  }
  return (await response.json()) as T;
}

export function readPageData<T>(elementId: string): T {
  const el = document.getElementById(elementId);
  if (!el?.textContent) {
    throw new Error(`Missing initial page data element #${elementId}`);
  }
  return JSON.parse(el.textContent) as T;
}

export function goToHash(hash: string): void {
  history.pushState({}, "", hash);
  window.dispatchEvent(new PopStateEvent("popstate", { state: {} }));
}
