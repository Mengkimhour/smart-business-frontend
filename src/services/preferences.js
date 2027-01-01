import { api, USE_MOCK } from "./api.js";

const timers = new Map();
/** Debounced best-effort sync of a UI preference to the server (no-op in demo mode; localStorage stays the cache). */
export function syncPreference(key, value) {
  if (USE_MOCK) return;
  clearTimeout(timers.get(key));
  timers.set(key, setTimeout(() => { api.updatePreference(key, value).catch(() => {}); }, 600));
}

/** Preferences that belong to one user: "sbs.dashboard.<user id>", "sbs.layout.<user id>". */
const SYNCED = ["dashboard", "layout"];

/**
 * The server nests the keys at every dot: { sbs: { dashboard: { "5": … } } }.
 * → [["sbs.dashboard.5", …], …]
 */
export function readServerPreferences(prefs, userId) {
  return SYNCED.filter((name) => prefs?.sbs?.[name]?.[userId] !== undefined).map((name) => [`sbs.${name}.${userId}`, prefs.sbs[name][userId]]);
}

/** Load the saved preferences of a user before the first page opens, so another device looks the same. */
export async function hydratePreferences(userId) {
  if (USE_MOCK || !userId) return;
  try {
    readServerPreferences(await api.getPreferences(), userId).forEach(([key, value]) => window.localStorage.setItem(key, JSON.stringify(value)));
  } catch {
    /* no connection or storage full — the local copy is used */
  }
}
