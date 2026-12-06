import { ensureLocaleLoaded } from "#lib/i18n.js";

export const ssr = false;

/** @returns {Promise<void>} */
export async function load() {
  await ensureLocaleLoaded();
}
