import { ApiError, tokenStore, USE_MOCK, API_URL, UNAUTHORIZED_EVENT, errorKey, errorMessage, fieldErrors } from "./apiCore.js";
import { http } from "./http.js";
import { mockApi } from "./mockApi.js";
export { ApiError, tokenStore, USE_MOCK, API_URL, UNAUTHORIZED_EVENT, errorKey, errorMessage, fieldErrors };

/* ------------------------------------------------------------------ */
/* Laravel REST API (/api/v1). mockApi.js has the same interface.       */
/* ------------------------------------------------------------------ */
const listParams = (params = {}) => ({
  page: params.page,
  per_page: params.perPage,
  search: params.search,
  sort_by: params.sort?.key,
  sort_dir: params.sort?.dir,
  ...(params.filters || {}),
});
const paginated = (res, params = {}) => {
  const data = Array.isArray(res) ? res : res?.data || [];
  const meta = res?.meta || {};
  return { data, total: meta.total ?? data.length, page: meta.current_page ?? params.page ?? 1, perPage: meta.per_page ?? params.perPage ?? data.length };
};
const RESOURCE_PATHS = { stock_movements: "inventory/movements", transfers: "inventory/transfers" };
const pathFor = (resource) => `/${RESOURCE_PATHS[resource] || resource.replace(/_/g, "-")}`;

const httpApi = {
  async login(credentials) {
    const data = await http.post("/auth/login", credentials);
    if (data?.token) tokenStore.set(data.token);
    return data;
  },
  me: () => http.get("/auth/me"),
  async logout() {
    // The request already has the token. Remove it here at once: a slow answer must not
    // leave it in the browser, or delete the token of the next user.
    const answer = http.post("/auth/logout");
    tokenStore.clear();
    await answer;
    return true;
  },
  googleExchange: (payload) => http.post("/auth/google/exchange", payload),
  googleLinkStart: (payload) => http.post("/auth/google/link/start", payload),
  googleLink: (payload) => http.post("/auth/google/link", payload),
  googleUnlink: (payload) => http.delete("/auth/google/link", { body: payload }),
  invitations: async () => (await http.get("/auth/invitations")).invitations,
  createInvitation: (payload) => http.post("/auth/invitations", payload),
  invitationEmailStatus: async (ids) => (await http.get(`/auth/invitations/email-status?${ids.map((id) => `ids[]=${id}`).join("&")}`)).invitations,
  resendInvitation: async (id) => (await http.post(`/auth/invitations/${id}/resend`)).invitation,
  revokeInvitation: (id) => http.delete(`/auth/invitations/${id}`),
  previewInvitation: (payload) => http.post("/auth/invitations/preview", payload),
  register: (payload) => http.post("/auth/register", payload),
  forgotPassword: (payload) => http.post("/auth/forgot-password", payload),
  resetPassword: (payload) => http.post("/auth/reset-password", payload),
  changePassword: (payload) => http.post("/auth/change-password", payload),
  updateProfile: (payload) => http.put("/auth/profile", payload),

  list: async (resource, params = {}) => paginated(await http.get(pathFor(resource), listParams(params)), params),
  get: (resource, id, params) => http.get(`${pathFor(resource)}/${id}`, params),
  create: (resource, payload) => http.post(pathFor(resource), payload),
  update: (resource, id, payload) => http.put(`${pathFor(resource)}/${id}`, payload),
  remove: (resource, id) => http.delete(`${pathFor(resource)}/${id}`),
  /** → { deleted, skipped: [{ id, name, reason }], not_found } */
  bulkRemove: (resource, ids) => http.post(`${pathFor(resource)}/bulk-delete`, { ids }),
  /** Every row that matches the filters (products, customers). */
  exportRows: (resource, params = {}) => http.get(`${pathFor(resource)}/export`, listParams(params)),

  dashboard: (params) => http.get("/dashboard", params),
  reports: (params) => http.get("/reports/overview", params),
  reportsExport: (params) => http.get("/reports/export", params),
  inventorySummary: (params) => http.get("/inventory/summary", params),
  expensesSummary: (params) => http.get("/expenses/summary", params),

  checkout: (payload) => http.post("/pos/checkout", payload),
  reviewPayment: (id, payload) => http.post(`/payments/${id}/review`, payload),
  /** A manager signs in for one sale → { approval_token, approved_by, discount_percent, wholesale } */
  approveSale: (payload) => http.post("/pos/approvals", payload),
  cancelOrder: (id, payload) => http.post(`/orders/${id}/cancel`, payload),
  requestCancellation: (id, payload) => http.post(`/orders/${id}/cancellation-requests`, payload),
  /** decision: "approve" or "reject" */
  decideCancellation: (id, decision, payload) => http.post(`/cancellation-requests/${id}/${decision}`, payload),
  updateOrder: (id, payload) => http.patch(`/orders/${id}`, payload),
  markOrderPaid: (id, payload) => http.post(`/orders/${id}/mark-paid`, payload),
  refundOptions: (id) => http.get(`/orders/${id}/refund-options`),
  createRefund: (id, payload) => http.post(`/orders/${id}/refunds`, payload),
  confirmRefund: (id, payload) => http.post(`/refunds/${id}/confirm`, payload),

  createPurchase: (payload) => http.post("/purchases", payload),
  receivePurchase: (id) => http.post(`/purchases/${id}/receive`),
  cancelPurchase: (id, payload) => http.post(`/purchases/${id}/cancel`, payload),
  payPurchase: (id, payload) => http.post(`/purchases/${id}/payments`, payload),

  adjustStock: (payload) => http.post("/inventory/adjust", payload),
  transferStock: (payload) => http.post("/inventory/transfers", payload),
  /** The branches where this user may work. With { all: 1 } also the other branches, as the target of a transfer. */
  branchOptions: (params) => http.get("/branches/options", params),
  permissions: () => http.get("/permissions"),

  getPublicSettings: () => http.get("/settings/public"),
  /** What every signed-in user needs (names, currency, tax). */
  getSettingsContext: () => http.get("/settings/context"),
  getSettings: () => http.get("/settings"),
  updateSettings: (payload) => http.put("/settings", payload),
  getPreferences: () => http.get("/preferences"),
  updatePreference: (key, value) => http.put(`/preferences/${key}`, { value }),
  notifications: () => http.get("/notifications"),
  markNotificationsRead: (ids) => http.post("/notifications/read", ids ? { ids } : { all: true }),
  globalSearch: (q) => http.get("/search", { q }),
  resetDemo: async () => false,
};

export const api = USE_MOCK ? mockApi : httpApi;

/** Search for the product fields in forms. With a branch, "stock" is the stock of that branch. */
export const searchProducts = (search, branchId) =>
  api.list("products", { perPage: 20, search, sort: { key: "name", dir: "asc" }, filters: { status: "active", branch_id: branchId || undefined } }).then((r) => r.data);

/** A new key for one attempt. The server saves the same key only once, also when it is sent again. */
export function requestKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  // Pages opened over plain http in a local network have no randomUUID
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}
