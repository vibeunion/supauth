export function readQueryParam(key: string): string | null {
  if (typeof globalThis.window === "undefined") return null;
  try {
    return new URLSearchParams(globalThis.window.location.search).get(key);
  } catch {
    return null;
  }
}

export function syncQueryParams(
  updates: Record<string, string | number | null | undefined>,
) {
  if (typeof globalThis.window === "undefined") return;
  try {
    const url = new URL(globalThis.window.location.href);
    let changed = false;
    for (const [key, value] of Object.entries(updates)) {
      const normalized =
        value === null || value === undefined ? "" : String(value).trim();
      const existing = url.searchParams.get(key) ?? "";
      if (!normalized) {
        if (url.searchParams.has(key)) {
          url.searchParams.delete(key);
          changed = true;
        }
      } else if (existing !== normalized) {
        url.searchParams.set(key, normalized);
        changed = true;
      }
    }
    if (changed) {
      globalThis.window.history.replaceState(
        globalThis.window.history.state,
        "",
        `${url.pathname}${url.search}${url.hash}`,
      );
    }
  } catch {
    // Ignore history API restrictions.
  }
}
