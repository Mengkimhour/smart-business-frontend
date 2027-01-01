/** Shared primitives for both the demo API and the real HTTP API. */
export class ApiError extends Error {
  constructor(status, message, errors, code) {
    super(message || "Request failed");
    this.name = "ApiError";
    this.status = status;
    this.errors = errors || null;
    this.code = code || null;
  }
}

const TOKEN_KEY = "sbs.token";
export const tokenStore = {
  get: () => window.localStorage.getItem(TOKEN_KEY),
  set: (t) => window.localStorage.setItem(TOKEN_KEY, t),
  clear: () => window.localStorage.removeItem(TOKEN_KEY),
};

/**
 * The real Laravel API (VITE_API_URL, default /api/v1) is the default.
 * Demo data is used only when VITE_USE_MOCK is exactly "true".
 */
export const USE_MOCK = import.meta.env.VITE_USE_MOCK === "true";
export const API_URL = (import.meta.env.VITE_API_URL || "/api/v1").replace(/\/$/, "");

export const UNAUTHORIZED_EVENT = "sbs:unauthorized";

/** Map any error to a user-friendly i18n key. */
export function errorKey(error) {
  const status = error?.status;
  if (status === 0) return "errors.network";
  if (status === 401) return "errors.unauthorized";
  if (status === 403) return "errors.forbidden";
  if (status === 404) return "errors.notFound";
  if (status === 409) return "errors.conflict";
  if (status === 422) return "errors.validation";
  if (status === 429) return "errors.rateLimited";
  if (status >= 500) return "errors.server";
  return "errors.generic";
}

/** Server answers that say nothing useful to the user. */
const GENERIC_MESSAGES = new Set(["", "Forbidden", "Request failed", "Validation failed", "This action is unauthorized.", "The given data was invalid.", "Unprocessable Content", "Unprocessable Entity", "Conflict"]);

const firstText = (value) => String((Array.isArray(value) ? value[0] : value) ?? "");

function translated(text, t) {
  // The demo API sends short codes ("taken"), the server sends full sentences.
  const key = `validation.${text}`;
  if (!/\s/.test(text)) return t(key) !== key ? t(key) : t("errors.validation");
  return text;
}

/** Field name → text for a 422 answer. "items.0.quantity" is also available as "items". */
export function fieldErrors(error, t) {
  const out = {};
  if (error?.status !== 422 || !error.errors || typeof error.errors !== "object") return out;
  Object.entries(error.errors).forEach(([field, value]) => {
    const text = translated(firstText(value), t);
    out[field] = text;
    const parent = field.split(".")[0];
    if (parent !== field && !out[parent]) out[parent] = text;
  });
  return out;
}

/**
 * Text to show for an error. The reason given by the server is shown for errors the
 * user can solve (403, 404, 409, 422). Network and server faults get a general text,
 * so internal details never reach the page.
 */
export function errorMessage(error, t) {
  const status = error?.status;
  if (status === 422) {
    const first = Object.values(fieldErrors(error, t))[0];
    if (first) return first;
  }
  if ([403, 404, 409, 422].includes(status)) {
    const message = String(error?.message || "");
    if (!GENERIC_MESSAGES.has(message) && /\s/.test(message) && !/^No query results/.test(message)) return message;
  }
  return t(errorKey(error));
}
