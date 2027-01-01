/**
 * Demo mode: the whole API runs in the browser with sample data (VITE_USE_MOCK=true).
 * Nothing is saved on a server. Never use it for real sales.
 */
import { loadDb, saveDb, resetDb, nextId } from "./mockDb.js";

/* ------------------------------------------------------------------ */
/* Shared                                                               */
/* ------------------------------------------------------------------ */
import { ApiError, tokenStore, UNAUTHORIZED_EVENT } from "./apiCore.js";
import { hasPermission } from "../config/permissions.js";
import { fromBase, roundTo } from "./currency.js";
import { cashRounding, refundPreview, saleTotals } from "./saleTotals.js";
const emitUnauthorized = () => window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));

const parseLocalDate = (v) => {
  if (!v) return null;
  if (v instanceof Date) return new Date(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const [y, m, d] = v.split("-").map(Number);
    return new Date(y, m - 1, d);
  }
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};
const startOfDay = (d) => {
  d.setHours(0, 0, 0, 0);
  return d;
};
const endOfDay = (d) => {
  d.setHours(23, 59, 59, 999);
  return d;
};

/**
 * Resolve a preset (today, yesterday, last7, last30, thisMonth, lastMonth, thisYear, lastYear)
 * or a custom {from,to} range into bounds, the comparison period and the best series granularity.
 */
function rangeBounds(range = "last30", { from, to } = {}) {
  const now = new Date();
  let start = startOfDay(new Date());
  let end = endOfDay(new Date());
  switch (range) {
    case "today":
      break;
    case "yesterday":
      start.setDate(start.getDate() - 1);
      end.setDate(end.getDate() - 1);
      break;
    case "last7":
      start.setDate(start.getDate() - 6);
      break;
    case "last90":
      start.setDate(start.getDate() - 89);
      break;
    case "thisMonth":
      start.setDate(1);
      break;
    case "lastMonth":
      start = startOfDay(new Date(now.getFullYear(), now.getMonth() - 1, 1));
      end = endOfDay(new Date(now.getFullYear(), now.getMonth(), 0));
      break;
    case "thisYear":
      start = startOfDay(new Date(now.getFullYear(), 0, 1));
      break;
    case "lastYear":
      start = startOfDay(new Date(now.getFullYear() - 1, 0, 1));
      end = endOfDay(new Date(now.getFullYear() - 1, 11, 31));
      break;
    case "custom": {
      const f = parseLocalDate(from);
      const tt = parseLocalDate(to);
      if (f) start = startOfDay(f);
      if (tt) end = endOfDay(tt);
      if (end < start) {
        const swap = start;
        start = startOfDay(new Date(end));
        end = endOfDay(swap);
      }
      break;
    }
    default:
      start.setDate(start.getDate() - 29); // last30
  }
  const span = end.getTime() - start.getTime();
  const prevEnd = new Date(start.getTime() - 1);
  const prevStart = new Date(prevEnd.getTime() - span);
  const days = Math.floor(span / 86400000) + 1;
  const mode = days <= 1 ? "hour" : days > 92 ? "month" : "day";
  return { start, end, prevStart, prevEnd, mode, days };
}

/* ------------------------------------------------------------------ */
/* Mock implementation                                                  */
/* ------------------------------------------------------------------ */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const latency = () => sleep(10);
const clone = (v) => JSON.parse(JSON.stringify(v));
const round2 = (n) => Math.round(n * 100) / 100;
const nameOf = (table, id) => table.find((r) => r.id === Number(id))?.name ?? null;
const between = (d, s, e) => {
  const t = new Date(d).getTime();
  return t >= s.getTime() && t <= e.getTime();
};
const pctChange = (cur, prev) => (prev ? ((cur - prev) / prev) * 100 : cur ? 100 : 0);

function requireAuth() {
  if (!tokenStore.get()) {
    emitUnauthorized();
    throw new ApiError(401, "Unauthorized");
  }
}

function stockStatus(p) {
  if (p.stock <= 0) return "out_of_stock";
  if (p.stock <= (p.reorder_level ?? 10)) return "low_stock";
  return "in_stock";
}

const enrichers = {
  products: (p, db) => ({
    ...p,
    category_name: nameOf(db.categories, p.category_id),
    brand_name: nameOf(db.brands, p.brand_id),
    supplier_name: nameOf(db.suppliers, p.supplier_id),
    stock_status: stockStatus(p),
  }),
  categories: (c, db) => ({ ...c, products_count: db.products.filter((p) => p.category_id === c.id).length }),
  brands: (b, db) => ({ ...b, products_count: db.products.filter((p) => p.brand_id === b.id).length }),
  suppliers: (s, db) => ({ ...s, products_count: db.products.filter((p) => p.supplier_id === s.id).length }),
  customers: (c, db) => {
    const os = db.orders.filter((o) => o.customer_id === c.id && o.status !== "cancelled");
    return {
      ...c,
      orders_count: os.length,
      total_spent: round2(os.reduce((s, o) => s + o.total, 0)),
      last_order_at: os.length ? os.map((o) => o.created_at).sort().at(-1) : null,
    };
  },
  users: (u, db) => {
    const { password, ...rest } = u;
    const role = db.roles.find((r) => r.id === u.role_id);
    return { ...rest, role_name: role?.name ?? null, role_slug: role?.slug ?? null, branch_name: nameOf(db.branches, u.branch_id) };
  },
  roles: (r, db) => ({ ...r, users_count: db.users.filter((u) => u.role_id === r.id).length, permission_ids: (r.permissions || []).map((name) => { const p = db.permissions?.find((x) => x.name === name); return p?.id ?? null; }).filter(Boolean) }),
  branches: (b, db) => ({ ...b, users_count: db.users.filter((u) => u.branch_id === b.id).length }),
  orders: (o, db) => ({
    ...o,
    customer_name: o.customer_id ? nameOf(db.customers, o.customer_id) : null,
    user_name: nameOf(db.users, o.user_id),
    branch_name: nameOf(db.branches, o.branch_id),
    items: o.items.map((i, index) => ({ id: index + 1, ...i })),
    items_count: o.items.reduce((s, i) => s + i.qty, 0),
    payment_currency: o.currency,
    total_in_currency: o.total_in_currency ?? inCurrency(o.total, o),
    refunded_total: refundSummary(o).total,
  }),
  purchases: (p, db) => {
    const paid = p.amount_paid ?? (p.payment_status === "paid" ? p.total : p.payment_status === "partial" ? round2(p.total / 2) : 0);
    return { ...p, supplier_name: nameOf(db.suppliers, p.supplier_id), items_count: p.items.reduce((s, i) => s + i.qty, 0), amount_paid: paid, amount_due: round2(p.total - paid), payments: p.payments || [] };
  },
  expenses: (e, db) => ({ ...e, user_name: nameOf(db.users, e.user_id), amount_in_currency: e.amount_in_currency ?? inCurrency(e.amount, e) }),
  stock_movements: (m, db) => {
    const p = db.products.find((x) => x.id === m.product_id);
    return { ...m, product_name: p?.name ?? "—", product_sku: p?.sku ?? "", product_image: p?.image ?? null, user_name: nameOf(db.users, m.user_id) };
  },
};

const searchable = {
  products: ["name", "sku", "barcode", "category_name", "brand_name"],
  categories: ["name", "description"],
  brands: ["name", "website"],
  suppliers: ["name", "contact_name", "email", "phone"],
  customers: ["name", "email", "phone"],
  users: ["name", "email", "role_name"],
  roles: ["name", "description"],
  branches: ["name", "code", "address", "manager"],
  orders: ["number", "customer_name", "user_name"],
  purchases: ["number", "supplier_name"],
  expenses: ["reference", "category", "note", "user_name"],
  stock_movements: ["product_name", "product_sku", "reference", "reason"],
};

const dateField = { orders: "created_at", purchases: "created_at", expenses: "date", stock_movements: "created_at" };
const defaultSort = {
  categories: { key: "name", dir: "asc" },
  brands: { key: "name", dir: "asc" },
  suppliers: { key: "name", dir: "asc" },
  branches: { key: "name", dir: "asc" },
  roles: { key: "id", dir: "asc" },
};

function enrich(resource, row, db) {
  return enrichers[resource] ? enrichers[resource](row, db) : { ...row };
}

function applyQuery(resource, rows, params = {}, enrichResource = null) {
  const { page = 1, perPage = 10, search = "", sort, filters = {} } = params;
  let list = rows;

  if (search) {
    const q = search.toLowerCase();
    const keys = searchable[resource] || ["name"];
    list = list.filter((r) => keys.some((k) => String(r[k] ?? "").toLowerCase().includes(q)));
  }

  // Archived orders and purchases are only in the list when somebody asks for them
  if (["orders", "purchases"].includes(resource)) list = list.filter((r) => !!r.archived_at === !!filters.archived);

  Object.entries(filters).forEach(([key, value]) => {
    if (key === "archived") return;
    if (key === "cancellation_requested" && value) {
      list = list.filter((r) => r.cancellation_request);
      return;
    }
    if (value === "" || value == null || value === "all") return;
    if (key === "from" || key === "to") {
      const field = dateField[resource] || "created_at";
      const bound = new Date(value);
      if (key === "from") bound.setHours(0, 0, 0, 0);
      else bound.setHours(23, 59, 59, 999);
      list = list.filter((r) => (key === "from" ? new Date(r[field]) >= bound : new Date(r[field]) <= bound));
      return;
    }
    if (resource === "products" && key === "branch_id") return; // one stock number per product in the demo
    list = list.filter((r) => String(r[key]) === String(value));
  });

  const s = sort?.key ? sort : defaultSort[resource] || { key: "created_at", dir: "desc" };
  list = [...list].sort((a, b) => {
    const av = a[s.key];
    const bv = b[s.key];
    if (av == null && bv == null) return 0;
    if (av == null) return 1;
    if (bv == null) return -1;
    const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv), undefined, { numeric: true });
    return s.dir === "desc" ? -cmp : cmp;
  });

  const total = list.length;
  const size = Math.max(1, Number(perPage) || 10);
  const from = (Math.max(1, page) - 1) * size;
  const db = loadDb();
  const paged = list.slice(from, from + size);
  const enriched = enrichResource ? paged.map((r) => enrich(enrichResource, r, db)) : paged;
  return { data: clone(enriched), total, page: Number(page) || 1, perPage: size };
}

function sanitizeUser(u, db) {
  return enrichers.users(u, db);
}

function authUser(db) {
  const token = tokenStore.get();
  const id = Number(token?.split(".")[1]);
  return db.users.find((u) => u.id === id) || db.users[0];
}

const bucketKey = (d, mode) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  if (mode === "month") return `${y}-${m}`;
  if (mode === "hour") return `${y}-${m}-${day}T${String(d.getHours()).padStart(2, "0")}`;
  return `${y}-${m}-${day}`;
};

/** Revenue without tax, like the server. */
const netOf = (o) => round2(o.total - (o.tax || 0));

function buildSeries(orders, start, end, mode = "day") {
  const buckets = new Map();
  const cursor = new Date(start);
  if (mode === "month") cursor.setDate(1);
  while (cursor <= end) {
    const key = bucketKey(cursor, mode);
    if (!buckets.has(key)) buckets.set(key, { date: key, revenue: 0, orders: 0, cogs: 0 });
    if (mode === "month") cursor.setMonth(cursor.getMonth() + 1);
    else if (mode === "hour") cursor.setHours(cursor.getHours() + 1);
    else cursor.setDate(cursor.getDate() + 1);
  }
  orders.forEach((o) => {
    const b = buckets.get(bucketKey(new Date(o.created_at), mode));
    if (!b) return;
    b.revenue = round2(b.revenue + netOf(o));
    b.orders += 1;
    b.cogs = round2(b.cogs + o.items.reduce((s, i) => s + i.qty * (i.cost ?? 0), 0));
  });
  return [...buckets.values()].map((b) => ({ ...b, profit: round2(b.revenue - b.cogs) }));
}

function addMovement(db, { product_id, type, qty, reason, reference, user_id }) {
  db.stock_movements.unshift({ id: nextId(db.stock_movements), product_id, type, qty, reason, reference, user_id, created_at: new Date().toISOString() });
}

function maybeNotifyLowStock(db, product) {
  const status = stockStatus(product);
  if (status === "in_stock") return;
  const title = status === "out_of_stock" ? `Out of stock: ${product.name}` : `Low stock: ${product.name}`;
  if (db.notifications.some((n) => n.title === title && !n.read)) return;
  db.notifications.unshift({
    id: nextId(db.notifications),
    type: status === "out_of_stock" ? "danger" : "warning",
    title,
    message: status === "out_of_stock" ? "Stock reached 0. Consider creating a purchase order." : `Only ${product.stock} units left (reorder at ${product.reorder_level}).`,
    read: false,
    created_at: new Date().toISOString(),
    link: "/inventory",
  });
}

/** Payment currency amount of a USD amount, with the rate saved on the order. */
const inCurrency = (usd, row) => fromBase(usd, row.currency, row.exchange_rate);

/** Like config/sbs.php on the server. */
const DISCOUNT_LIMITS = { super_admin: 100, admin: 100, manager: 30, sales: 10 };
const maxDiscount = (role) => Number(role?.max_discount_percent ?? DISCOUNT_LIMITS[role?.slug] ?? 0);

function refundSummary(order) {
  const refunded = {};
  (order.refunds || []).forEach((r) => r.items.forEach((i) => (refunded[i.sale_item_id] = (refunded[i.sale_item_id] || 0) + i.qty)));
  return { refunded, total: round2((order.refunds || []).reduce((sum, r) => sum + r.total, 0)) };
}

export const mockApi = {
  /* ---- auth ---- */
  async login({ email, password }) {
    await latency();
    const db = loadDb();
    const user = db.users.find((u) => u.email.toLowerCase() === String(email).toLowerCase());
    if (!user || user.password !== password) throw new ApiError(401, "Invalid credentials");
    if (user.status !== "active") throw new ApiError(403, "Account inactive");
    const token = `mock.${user.id}.${Date.now()}`;
    tokenStore.set(token);
    user.last_active_at = new Date().toISOString();
    saveDb();
    return { token, user: this._profile(user, db) };
  },
  async me() {
    requireAuth();
    const db = loadDb();
    const user = authUser(db);
    return this._profile(user, db);
  },
  async logout() {
    tokenStore.clear();
    return true;
  },
  _profile(user, db) {
    const role = db.roles.find((r) => r.id === user.role_id);
    return { ...sanitizeUser(user, db), role: role ? { id: role.id, name: role.name, slug: role.slug } : null, permissions: role?.permissions ?? [], max_discount_percent: maxDiscount(role), branch: db.branches.find((b) => b.id === user.branch_id) ?? null };
  },
  async updateProfile(payload = {}) {
    requireAuth();
    const db = loadDb();
    const user = authUser(db);
    if (typeof payload.name === "string" && payload.name.trim()) user.name = payload.name.trim();
    if (payload.phone !== undefined) user.phone = payload.phone;
    if (payload.avatar !== undefined) user.avatar = payload.avatar || null;
    user.updated_at = new Date().toISOString();
    saveDb();
    return this._profile(user, db);
  },
  async forgotPassword({ email }) {
    await latency();
    return !!email;
  },
  async resetPassword({ email, password }) {
    await latency();
    const db = loadDb();
    const user = db.users.find((u) => u.email.toLowerCase() === String(email).toLowerCase());
    if (!user) throw new ApiError(422, "Validation failed", { email: "unknown" });
    user.password = password;
    saveDb();
    return true;
  },
  async getPreferences() {
    return {};
  },
  async updatePreference() {
    return true;
  },
  async changePassword({ current_password, new_password }) {
    requireAuth();
    const db = loadDb();
    const user = authUser(db);
    if (user.password !== current_password) throw new ApiError(422, "Validation failed", { current_password: "incorrect" });
    user.password = new_password;
    saveDb();
    return true;
  },

  /* ---- generic CRUD ---- */
  async list(resource, params) {
    requireAuth();
    const db = loadDb();
    if (resource === "transfers") db.transfers = db.transfers || [];
    if (resource === "refunds") return { data: clone(this._order(params.filters.sale_id, db).refunds || []), total: 0 };
    if (!db[resource]) throw new ApiError(404, "Not found");
    return applyQuery(resource, db[resource], params, resource);
  },
  async get(resource, id) {
    requireAuth();
    const db = loadDb();
    const row = db[resource]?.find((r) => String(r.id) === String(id));
    if (!row) throw new ApiError(404, "Not found");
    return clone(enrich(resource, row, db));
  },
  async create(resource, payload) {
    requireAuth();
    const db = loadDb();
    if (!db[resource]) throw new ApiError(404, "Not found");
    if (resource === "users" && db.users.some((u) => u.email.toLowerCase() === String(payload.email).toLowerCase())) {
      throw new ApiError(422, "Validation failed", { email: "taken" });
    }
    const row = { ...payload, id: nextId(db[resource]), created_at: new Date().toISOString() };
    if (resource === "users") {
      row.password = payload.password || "password";
      row.avatar = payload.avatar || `https://api.dicebear.com/9.x/initials/svg?seed=${encodeURIComponent(row.name)}&backgroundColor=2d4a9e&textColor=ffffff`;
    }
    if (resource === "roles") {
      row.slug = row.slug || row.name.toLowerCase().replace(/[^a-z0-9]+/g, "_");
      if (payload.permission_ids) {
        row.permissions = payload.permission_ids.map((pid) => { const p = db.permissions?.find((x) => x.id === pid); return p?.name ?? null; }).filter(Boolean);
        delete row.permission_ids;
      }
    }
    if (resource === "products" && !row.image) row.image = `https://picsum.photos/seed/sbs-${row.sku || row.id}/96/96`;
    if (["expenses", "orders", "purchases"].includes(resource)) {
      // Persist the exchange rate in force when the transaction was recorded
      row.currency = row.currency || db.settings.currency || "USD";
      row.exchange_rate = Number(db.settings.exchange_rate) || 4047;
      if (resource === "expenses") {
        row.reference = `EXP-${String(1000 + row.id)}`;
        row.user_id = authUser(db).id;
        row.amount_in_currency = Number(row.amount);
        row.amount = row.currency === "USD" ? round2(row.amount) : round2(row.amount / row.exchange_rate);
      }
    }
    db[resource].unshift(row);
    saveDb();
    return clone(enrich(resource, row, db));
  },
  async update(resource, id, payload) {
    requireAuth();
    const db = loadDb();
    const idx = db[resource]?.findIndex((r) => String(r.id) === String(id));
    if (idx == null || idx < 0) throw new ApiError(404, "Not found");
    const current = db[resource][idx];
    const next = { ...current, ...payload, id: current.id, updated_at: new Date().toISOString() };
    if (resource === "users" && !payload.password) next.password = current.password;
    if (resource === "products" && "stock" in payload) throw new ApiError(422, "Use a stock adjustment to change the stock.");
    if (resource === "expenses" && payload.amount !== undefined) {
      next.amount_in_currency = Number(payload.amount);
      next.amount = next.currency === "USD" ? round2(payload.amount) : round2(payload.amount / next.exchange_rate);
    }
    if (resource === "purchases" && payload.items) {
      if (current.status !== "ordered") throw new ApiError(422, "Only an ordered purchase can be changed.");
      next.supplier_id = Number(payload.supplier_id);
      next.items = payload.items.map((it) => {
        const p = db.products.find((x) => x.id === Number(it.product_id));
        return { product_id: p.id, name: p.name, sku: p.sku, qty: Number(it.qty), cost: Number(it.cost) };
      });
      next.total = round2(next.items.reduce((sum, i) => sum + i.qty * i.cost, 0));
    }
    if (resource === "roles" && payload.permission_ids) {
      next.permissions = payload.permission_ids.map((pid) => { const p = db.permissions?.find((x) => x.id === pid); return p?.name ?? null; }).filter(Boolean);
    }
    db[resource][idx] = next;
    saveDb();
    return clone(enrich(resource, next, db));
  },
  async remove(resource, id) {
    requireAuth();
    const db = loadDb();
    const row = db[resource]?.find((r) => String(r.id) === String(id));
    if (!row) throw new ApiError(404, "Not found");
    if (resource === "roles" && row.system) throw new ApiError(403, "System roles cannot be deleted");
    if (resource === "users" && row.id === authUser(db).id) throw new ApiError(403, "You cannot delete your own account");
    if (["orders", "purchases"].includes(resource)) row.archived_at = new Date().toISOString();
    else db[resource] = db[resource].filter((r) => r.id !== row.id);
    saveDb();
    return true;
  },
  async bulkRemove(resource, ids) {
    requireAuth();
    const db = loadDb();
    const set = new Set(ids.map(String));
    const me = authUser(db).id;
    const chosen = db[resource].filter((r) => set.has(String(r.id)));
    const kept = chosen.filter((r) => (resource === "roles" && r.system) || (resource === "users" && r.id === me));
    if (["orders", "purchases"].includes(resource)) {
      const closed = (r) => r.status === "cancelled" || r.status === "ordered";
      kept.push(...chosen.filter((r) => !closed(r)));
      chosen.filter(closed).forEach((r) => (r.archived_at = new Date().toISOString()));
    } else db[resource] = db[resource].filter((r) => !chosen.includes(r) || kept.includes(r));
    saveDb();
    return {
      deleted: chosen.length - kept.length,
      skipped: kept.map((r) => ({ id: r.id, name: r.name ?? r.number, reason: r.number ? "Only cancelled records can be archived." : resource === "roles" ? "System roles cannot be deleted." : "You cannot delete your own account." })),
      not_found: ids.length - chosen.length,
    };
  },
  async exportRows(resource, params) {
    requireAuth();
    const db = loadDb();
    return applyQuery(resource, db[resource], { ...params, page: 1, perPage: 20000 }, resource).data;
  },

  /* ---- dashboard ---- */
  async dashboard({ range = "last30", from, to } = {}) {
    requireAuth();
    const db = loadDb();
    const { start, end, prevStart, prevEnd, mode } = rangeBounds(range, { from, to });
    const valid = db.orders.filter((o) => o.status !== "cancelled");
    const cur = valid.filter((o) => between(o.created_at, start, end));
    const prev = valid.filter((o) => between(o.created_at, prevStart, prevEnd));
    const sum = (list) => round2(list.reduce((s, o) => s + netOf(o), 0));
    const units = (list) => list.reduce((s, o) => s + o.items.reduce((x, i) => x + i.qty, 0), 0);
    const cogsOf = (list) => list.reduce((s, o) => s + o.items.reduce((x, i) => x + i.qty * (i.cost ?? 0), 0), 0);
    const newCustomers = (s, e) => db.customers.filter((c) => between(c.created_at, s, e)).length;
    const revenue = sum(cur);
    const prevRevenue = sum(prev);
    const grossProfit = round2(revenue - cogsOf(cur));
    const prevGrossProfit = round2(prevRevenue - cogsOf(prev));
    const inventoryValue = round2(db.products.reduce((s, p) => s + p.stock * p.cost_price, 0));
    const lowStockProducts = db.products
      .filter((p) => p.status === "active" && stockStatus(p) !== "in_stock")
      .sort((a, b) => a.stock - b.stock)
      .map((p) => enrich("products", p, db));

    const byCategoryMap = {};
    const byProductMap = {};
    const byPaymentMap = {};
    cur.forEach((o) => {
      byPaymentMap[o.payment_method] = round2((byPaymentMap[o.payment_method] || 0) + o.total);
      o.items.forEach((i) => {
        const p = db.products.find((x) => x.id === i.product_id);
        const cat = nameOf(db.categories, p?.category_id) || "Other";
        byCategoryMap[cat] = round2((byCategoryMap[cat] || 0) + i.qty * i.price);
        if (!byProductMap[i.product_id]) byProductMap[i.product_id] = { id: i.product_id, name: i.name, image: p?.image, qty: 0, revenue: 0 };
        byProductMap[i.product_id].qty += i.qty;
        byProductMap[i.product_id].revenue = round2(byProductMap[i.product_id].revenue + i.qty * i.price);
      });
    });

    return {
      kpis: {
        revenue: { value: revenue, change: pctChange(revenue, prevRevenue) },
        orders: { value: cur.length, change: pctChange(cur.length, prev.length) },
        itemsSold: { value: units(cur), change: pctChange(units(cur), units(prev)) },
        customers: { value: newCustomers(start, end), change: pctChange(newCustomers(start, end), newCustomers(prevStart, prevEnd)) },
        avgOrder: { value: cur.length ? round2(revenue / cur.length) : 0, change: pctChange(cur.length ? revenue / cur.length : 0, prev.length ? prevRevenue / prev.length : 0) },
        inventoryValue: { value: inventoryValue, change: null },
        lowStock: { value: lowStockProducts.length, change: null },
        tax: { value: round2(cur.reduce((s, o) => s + (o.tax || 0), 0)), change: null },
        refunds: { value: 0, change: null },
        grossProfit: { value: grossProfit, change: pctChange(grossProfit, prevGrossProfit) },
      },
      series: buildSeries(cur, start, end, mode),
      byCategory: Object.entries(byCategoryMap).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
      byPayment: Object.entries(byPaymentMap).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
      topProducts: Object.values(byProductMap).sort((a, b) => b.revenue - a.revenue).slice(0, 5),
      recentOrders: [...db.orders].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 6).map((o) => enrich("orders", o, db)),
      lowStockProducts: lowStockProducts.slice(0, 6),
    };
  },

  /* ---- reports ---- */
  async reports({ range = "last30", from, to } = {}) {
    requireAuth();
    const db = loadDb();
    const { start, end, mode } = rangeBounds(range, { from, to });
    const cur = db.orders.filter((o) => o.status !== "cancelled" && between(o.created_at, start, end));
    const revenue = round2(cur.reduce((s, o) => s + netOf(o), 0));
    const cogs = round2(cur.reduce((s, o) => s + o.items.reduce((x, i) => x + i.qty * (i.cost ?? 0), 0), 0));
    const expensesList = db.expenses.filter((e) => e.status === "approved" && between(e.date, start, end));
    const expensesTotal = round2(expensesList.reduce((s, e) => s + e.amount, 0));
    const series = buildSeries(cur, start, end, mode);

    const productMap = {};
    const customerMap = {};
    cur.forEach((o) => {
      if (o.customer_id) {
        if (!customerMap[o.customer_id]) customerMap[o.customer_id] = { id: o.customer_id, name: nameOf(db.customers, o.customer_id), orders: 0, revenue: 0 };
        customerMap[o.customer_id].orders += 1;
        customerMap[o.customer_id].revenue = round2(customerMap[o.customer_id].revenue + netOf(o));
      }
      o.items.forEach((i) => {
        if (!productMap[i.product_id]) productMap[i.product_id] = { id: i.product_id, name: i.name, sku: i.sku, qty: 0, revenue: 0, profit: 0 };
        productMap[i.product_id].qty += i.qty;
        productMap[i.product_id].revenue = round2(productMap[i.product_id].revenue + i.qty * i.price);
        productMap[i.product_id].profit = round2(productMap[i.product_id].profit + i.qty * (i.price - (i.cost ?? 0)));
      });
    });
    const expByCat = {};
    expensesList.forEach((e) => {
      expByCat[e.category] = round2((expByCat[e.category] || 0) + e.amount);
    });
    const stockByCat = {};
    db.products.forEach((p) => {
      const cat = nameOf(db.categories, p.category_id) || "Other";
      if (!stockByCat[cat]) stockByCat[cat] = { name: cat, value: 0, units: 0 };
      stockByCat[cat].value = round2(stockByCat[cat].value + p.stock * p.cost_price);
      stockByCat[cat].units += p.stock;
    });

    return {
      sales: {
        revenue,
        tax: round2(cur.reduce((s, o) => s + (o.tax || 0), 0)),
        refunds: 0,
        refundCount: 0,
        collected: round2(cur.filter((o) => o.payment_status === "paid").reduce((s, o) => s + o.total, 0)),
        orders: cur.length,
        unitsSold: cur.reduce((s, o) => s + o.items.reduce((x, i) => x + i.qty, 0), 0),
        avgOrder: cur.length ? round2(revenue / cur.length) : 0,
        series,
        topProducts: Object.values(productMap).sort((a, b) => b.revenue - a.revenue).slice(0, 10),
        topCustomers: Object.values(customerMap).sort((a, b) => b.revenue - a.revenue).slice(0, 5),
      },
      profit: {
        revenue,
        cogs,
        grossProfit: round2(revenue - cogs),
        expenses: expensesTotal,
        netProfit: round2(revenue - cogs - expensesTotal),
        margin: revenue ? round2(((revenue - cogs) / revenue) * 100) : 0,
        series,
      },
      inventory: {
        stockValue: round2(db.products.reduce((s, p) => s + p.stock * p.cost_price, 0)),
        retailValue: round2(db.products.reduce((s, p) => s + p.stock * p.selling_price, 0)),
        totalUnits: db.products.reduce((s, p) => s + p.stock, 0),
        lowStock: db.products.filter((p) => stockStatus(p) === "low_stock").length,
        outOfStock: db.products.filter((p) => stockStatus(p) === "out_of_stock").length,
        byCategory: Object.values(stockByCat).sort((a, b) => b.value - a.value),
      },
      expenses: {
        total: expensesTotal,
        count: expensesList.length,
        byCategory: Object.entries(expByCat).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
        list: expensesList.map((e) => enrich("expenses", e, db)).sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 10),
      },
    };
  },

  /* ---- POS ---- */
  async checkout({ items, customer_id, discount_percent = 0, payment_method = "cash", received, currency, branch_id, mode, idempotency_key, expected_total, approval_token }) {
    requireAuth();
    const db = loadDb();
    const me = authUser(db);
    const saved = idempotency_key && db.orders.find((o) => o.idempotency_key === idempotency_key);
    if (saved) return clone(enrich("orders", saved, db));
    if (!items?.length) throw new ApiError(422, "Cart is empty");
    if (!["cash", "card", "bank_transfer"].includes(payment_method)) throw new ApiError(422, "This payment method is not available. Choose cash, card or bank transfer.");
    const role = db.roles.find((r) => r.id === me.role_id);
    const tooHigh = discount_percent > maxDiscount(role);
    const notAllowed = mode === "wholesale" && !hasPermission(role?.permissions, "sales.wholesale");
    const approval = (db.approvals || []).find((a) => a.token === approval_token);
    if ((tooHigh || notAllowed) && !(approval && !approval.used && discount_percent <= Math.max(approval.discount_percent, maxDiscount(role)) && (!notAllowed || approval.wholesale))) {
      throw new ApiError(422, "A manager must approve this sale.", { approval_token: ["A manager must approve this sale."] });
    }
    const lines = items.map((it) => {
      const p = db.products.find((x) => x.id === it.product_id);
      if (!p) throw new ApiError(404, "Product not found");
      if (p.stock < it.qty) throw new ApiError(422, `Insufficient stock for ${p.name}.`);
      return { product: p, qty: it.qty };
    });
    const totals = saleTotals(lines, { wholesale: mode === "wholesale", discountPercent: discount_percent, taxRate: db.settings.tax_rate });
    if (expected_total !== undefined && Math.abs(totals.total - expected_total) > 0.01 * lines.length) throw new ApiError(422, "A price changed. Reload the products and check the total.");
    const rate = Number(db.settings.exchange_rate) || 4047;
    const pay = currency || db.settings.currency || "USD";
    const totalInCurrency = fromBase(totals.total, pay, rate);
    const rounding = payment_method === "cash" ? cashRounding(totalInCurrency, pay, db.settings.cash_rounding_increment, db.settings.cash_rounding_method) : 0;
    const payable = totalInCurrency + rounding;
    const cash = payment_method === "cash" ? Number(received ?? payable) : payable;
    if (cash + 1e-9 < payable) throw new ApiError(422, "Amount received is less than the total.");
    const id = nextId(db.orders);
    const order = {
      id,
      number: `ORD-${String(10000 + id)}`,
      customer_id: customer_id || null,
      user_id: me.id,
      branch_id: branch_id ?? me.branch_id,
      items: totals.lines.map((l) => ({ product_id: l.product.id, name: l.product.name, sku: l.product.sku, qty: l.qty, price: l.price, cost: l.product.cost_price })),
      subtotal: totals.subtotal,
      discount: totals.discount,
      tax: totals.tax,
      total: totals.total,
      payment_method,
      payment_status: "paid",
      status: "completed",
      // In the payment currency, like the server
      total_in_currency: totalInCurrency,
      cash_rounding: rounding,
      payable_in_currency: payable,
      discount_percent,
      approved_by: tooHigh || notAllowed ? approval.approved_by : null,
      paid_at: new Date().toISOString(),
      received: cash,
      change: roundTo(cash - payable, pay === "KHR" ? 0 : 2),
      currency: pay,
      exchange_rate: rate,
      idempotency_key,
      created_at: new Date().toISOString(),
    };
    db.orders.push(order);
    if (order.approved_by) approval.used = true;
    lines.forEach(({ product: p, qty }) => {
      p.stock = roundTo(p.stock - qty, 3);
      addMovement(db, { product_id: p.id, type: "out", qty: -qty, reason: "Sale", reference: order.number, user_id: me.id });
      maybeNotifyLowStock(db, p);
    });
    saveDb();
    return clone(enrich("orders", order, db));
  },

  _order(id, db) {
    const order = db.orders.find((o) => String(o.id) === String(id));
    if (!order) throw new ApiError(404, "Not found");
    return order;
  },
  async approveSale({ email, password, discount_percent = 0, wholesale = false }) {
    requireAuth();
    const db = loadDb();
    const manager = db.users.find((u) => u.email.toLowerCase() === String(email).toLowerCase() && u.password === password && u.status === "active");
    if (!manager) throw new ApiError(422, "Validation failed", { password: ["Invalid email or password."] });
    if (manager.id === authUser(db).id) throw new ApiError(403, "Another person must approve this sale.");
    const role = db.roles.find((r) => r.id === manager.role_id);
    if (discount_percent > maxDiscount(role)) throw new ApiError(403, "This manager may not approve such a high discount.");
    if (wholesale && !hasPermission(role?.permissions, "sales.wholesale")) throw new ApiError(403, "This manager may not approve wholesale prices.");
    const token = `mock-${Date.now()}`;
    db.approvals = [...(db.approvals || []), { token, approved_by: manager.name, discount_percent, wholesale, used: false }];
    saveDb();
    return { approval_token: token, approved_by: manager.name, discount_percent, wholesale };
  },
  async cancelOrder(id, { reason, refund_method }) {
    const db = loadDb();
    const order = this._order(id, db);
    const me = authUser(db);
    const paid = order.payment_status === "paid";
    if (paid && !hasPermission(db.roles.find((r) => r.id === me.role_id)?.permissions, "orders.cancel")) throw new ApiError(403, "This order is paid. Ask a manager to cancel it.");
    await this.updateOrder(id, { status: "cancelled" });
    Object.assign(order, { cancel_reason: reason, cancelled_by: me.name, cancelled_at: new Date().toISOString(), cancellation_request: null, refund_unconfirmed: paid && refund_method !== "cash" });
    saveDb();
    return clone(enrich("orders", order, db));
  },
  async requestCancellation(id, { reason }) {
    requireAuth();
    const db = loadDb();
    const order = this._order(id, db);
    if (order.cancellation_request) throw new ApiError(409, "Somebody already asked to cancel this order.");
    order.cancellation_request = { id: order.id, reason, requested_by: authUser(db).name, requested_at: new Date().toISOString() };
    saveDb();
    return clone(enrich("orders", order, db));
  },
  async decideCancellation(id, decision, payload) {
    requireAuth();
    const db = loadDb();
    const order = db.orders.find((o) => o.cancellation_request?.id === id);
    if (!order) throw new ApiError(404, "Not found");
    if (decision === "approve") return this.cancelOrder(order.id, { reason: order.cancellation_request.reason, ...payload });
    order.cancellation_request = null;
    saveDb();
    return clone(enrich("orders", order, db));
  },
  async updateOrder(id, { status }) {
    requireAuth();
    const db = loadDb();
    const order = this._order(id, db);
    if (order.status === "cancelled") throw new ApiError(422, "A cancelled order cannot be changed.");
    if (order.refunds?.length) throw new ApiError(422, "This order has refunds and cannot be cancelled.");
    if (status === "cancelled") {
      order.items.forEach((l) => {
        const p = db.products.find((x) => x.id === l.product_id);
        if (p) {
          p.stock += l.qty;
          addMovement(db, { product_id: p.id, type: "in", qty: l.qty, reason: "Order cancelled", reference: order.number, user_id: authUser(db).id });
        }
      });
      if (order.payment_status === "paid") order.payment_status = "refunded";
    }
    if (status) order.status = status;
    order.updated_at = new Date().toISOString();
    saveDb();
    return clone(enrich("orders", order, db));
  },
  async markOrderPaid(id, { method }) {
    requireAuth();
    const db = loadDb();
    const order = this._order(id, db);
    if (order.status === "cancelled" || order.payment_status !== "unpaid") throw new ApiError(422, "Only an unpaid order can be marked as paid.");
    Object.assign(order, { payment_status: "paid", status: "completed", payment_method: method, updated_at: new Date().toISOString() });
    saveDb();
    return clone(enrich("orders", order, db));
  },
  async refundOptions(id) {
    requireAuth();
    const db = loadDb();
    const order = enrich("orders", this._order(id, db), db);
    const { refunded, total } = refundSummary(order);
    return clone({
      refundable: order.status === "completed" && ["paid", "partially_refunded"].includes(order.payment_status),
      payment_method: order.payment_method,
      subtotal: order.subtotal,
      discount: order.discount,
      tax: order.tax,
      refunded_total: total,
      items: order.items.map((i) => ({ sale_item_id: i.id, name: i.name, sku: i.sku, qty: i.qty, refunded_qty: refunded[i.id] || 0, price: i.price, line_total: round2(i.qty * i.price) })),
    });
  },
  async createRefund(id, { items, method, reason }) {
    requireAuth();
    const db = loadDb();
    const order = this._order(id, db);
    const options = await this.refundOptions(id);
    if (!options.refundable) throw new ApiError(422, "Only a completed and paid order can be refunded.");
    items.forEach((r) => {
      const line = options.items.find((i) => i.sale_item_id === r.sale_item_id);
      if (!line || r.qty > line.qty - line.refunded_qty) throw new ApiError(422, "The quantity is more than what can still be returned.");
      const product = db.products.find((p) => p.id === order.items[r.sale_item_id - 1].product_id);
      if (product && r.restock !== false) {
        product.stock += r.qty;
        addMovement(db, { product_id: product.id, type: "in", qty: r.qty, reason: "Customer return", reference: order.number, user_id: authUser(db).id });
      }
    });
    const total = refundPreview(options, Object.fromEntries(items.map((r) => [r.sale_item_id, r])));
    const refund = { id: (order.refunds?.length || 0) + 1, number: `RF-${order.id}-${(order.refunds?.length || 0) + 1}`, method, reason, status: method === "cash" ? "confirmed" : "recorded", total, items: items.map((r) => ({ ...r, name: options.items.find((i) => i.sale_item_id === r.sale_item_id).name })), created_at: new Date().toISOString() };
    order.refunds = [...(order.refunds || []), refund];
    const done = refundSummary(order).refunded;
    order.payment_status = options.items.every((i) => (done[i.sale_item_id] || 0) >= i.qty) ? "refunded" : "partially_refunded";
    saveDb();
    return clone(refund);
  },

  async createPurchase(payload) {
    requireAuth();
    const db = loadDb();
    const items = (payload.items || []).map((it) => {
      const p = db.products.find((x) => x.id === Number(it.product_id));
      if (!p) throw new ApiError(422, "Invalid product");
      return { product_id: p.id, name: p.name, sku: p.sku, qty: Number(it.qty), cost: Number(it.cost) };
    });
    if (!items.length) throw new ApiError(422, "No items");
    const id = nextId(db.purchases);
    const purchase = {
      id,
      number: `PO-${String(5000 + id)}`,
      supplier_id: Number(payload.supplier_id),
      items,
      total: round2(items.reduce((s, i) => s + i.qty * i.cost, 0)),
      status: "ordered",
      payment_status: payload.payment_status || "unpaid",
      ...(payload.payment_status === "partial" ? { amount_paid: Number(payload.amount_paid) } : {}),
      note: payload.note || "",
      currency: payload.currency || db.settings.currency || "USD",
      exchange_rate: Number(payload.exchange_rate) > 0 ? Number(payload.exchange_rate) : Number(db.settings.exchange_rate) || 4047,
      created_at: new Date().toISOString(),
      expected_at: payload.expected_at ? new Date(payload.expected_at).toISOString() : null,
      received_at: null,
    };
    db.purchases.unshift(purchase);
    saveDb();
    return clone(enrich("purchases", purchase, db));
  },

  async receivePurchase(id) {
    requireAuth();
    const db = loadDb();
    const purchase = db.purchases.find((p) => String(p.id) === String(id));
    if (!purchase) throw new ApiError(404, "Not found");
    if (purchase.status !== "ordered") throw new ApiError(422, "Only an ordered purchase can be received.");
    purchase.status = "received";
    purchase.received_at = new Date().toISOString();
    purchase.items.forEach((l) => {
      const p = db.products.find((x) => x.id === l.product_id);
      if (p) {
        p.stock += l.qty;
        addMovement(db, { product_id: p.id, type: "in", qty: l.qty, reason: "Purchase received", reference: purchase.number, user_id: authUser(db).id });
      }
    });
    saveDb();
    return clone(enrich("purchases", purchase, db));
  },

  _purchase(id, db) {
    const purchase = db.purchases.find((p) => String(p.id) === String(id));
    if (!purchase) throw new ApiError(404, "Not found");
    return purchase;
  },
  async cancelPurchase(id) {
    requireAuth();
    const db = loadDb();
    const purchase = this._purchase(id, db);
    if (purchase.status !== "ordered") throw new ApiError(422, "Only an ordered purchase can be cancelled.");
    purchase.status = "cancelled";
    purchase.cancelled_at = new Date().toISOString();
    saveDb();
    return clone(enrich("purchases", purchase, db));
  },
  async payPurchase(id, { amount, method, reference }) {
    requireAuth();
    const db = loadDb();
    const purchase = this._purchase(id, db);
    const { amount_paid, amount_due } = enrich("purchases", purchase, db);
    if (!(amount > 0) || amount > amount_due) throw new ApiError(422, "The amount is more than what is still to pay.");
    purchase.amount_paid = round2(amount_paid + amount);
    purchase.payment_status = purchase.amount_paid >= purchase.total ? "paid" : "partial";
    purchase.payments = [...(purchase.payments || []), { id: Date.now(), amount, method, reference, paid_at: new Date().toISOString() }];
    saveDb();
    return clone(enrich("purchases", purchase, db));
  },

  async adjustStock({ product_id, type, qty, reason }) {
    requireAuth();
    const db = loadDb();
    const p = db.products.find((x) => String(x.id) === String(product_id));
    if (!p) throw new ApiError(404, "Not found");
    const delta = type === "out" ? -Math.abs(Number(qty)) : Math.abs(Number(qty));
    if (p.stock + delta < 0) throw new ApiError(422, "Insufficient stock");
    p.stock += delta;
    addMovement(db, { product_id: p.id, type: "adjustment", qty: delta, reason: reason || "Manual adjustment", reference: `ADJ-${nextId(db.stock_movements)}`, user_id: authUser(db).id });
    maybeNotifyLowStock(db, p);
    saveDb();
    return clone(enrich("products", p, db));
  },

  async googleExchange() {
    await latency();
    const db = loadDb();
    const user = db.users.find((u) => u.status === "active") || db.users[0];
    if (!user) throw new ApiError(404, "No active user");
    const token = `mock.${user.id}.${Date.now()}`;
    tokenStore.set(token);
    return { token, user: this._profile(user, db) };
  },

  async transferStock({ from_branch_id, to_branch_id, items, note }) {
    requireAuth();
    const db = loadDb();
    if (String(from_branch_id) === String(to_branch_id)) throw new ApiError(422, "Source and destination branches must be different.");
    const from = db.branches.find((b) => String(b.id) === String(from_branch_id));
    const to = db.branches.find((b) => String(b.id) === String(to_branch_id));
    if (!from || !to) throw new ApiError(422, "Both branches must be active.");
    const rows = items.map((item) => {
      const product = db.products.find((p) => String(p.id) === String(item.product_id));
      if (!product || product.stock < item.quantity) throw new ApiError(422, `Insufficient stock for ${product?.name ?? "this product"}.`);
      return { product_id: product.id, product_name: product.name, sku: product.sku, quantity: item.quantity };
    });
    db.transfers = db.transfers || [];
    const id = nextId(db.transfers);
    const transfer = { id, reference: `TRF-${1000 + id}`, from_branch_id: from.id, from_branch_name: from.name, to_branch_id: to.id, to_branch_name: to.name, status: "completed", note, created_by_name: authUser(db).name, items: rows, created_at: new Date().toISOString() };
    db.transfers.unshift(transfer);
    rows.forEach((r) => {
      // The demo keeps one stock number per product, so a transfer only writes the history.
      addMovement(db, { product_id: r.product_id, type: "out", qty: -r.quantity, reason: `Transfer to ${to.name}`, reference: transfer.reference, user_id: authUser(db).id });
      addMovement(db, { product_id: r.product_id, type: "in", qty: r.quantity, reason: `Transfer from ${from.name}`, reference: transfer.reference, user_id: authUser(db).id });
    });
    saveDb();
    return clone(transfer);
  },
  async branchOptions() {
    requireAuth();
    return clone(loadDb().branches.filter((b) => b.status === "active").map(({ id, name, code }) => ({ id, name, code })));
  },
  async permissions() {
    requireAuth();
    return clone(loadDb().permissions || []);
  },
  async inventorySummary() {
    return (await this.reports({ range: "today" })).inventory;
  },
  async expensesSummary(params) {
    const { total, count, byCategory } = (await this.reports(params)).expenses;
    return { total, count, byCategory, pending: 0 };
  },
  async reportsExport(params) {
    return this.reports(params);
  },

  /* ---- settings & notifications ---- */
  async getPublicSettings() {
    const s = loadDb().settings;
    // Branding/currency only — never expose anything sensitive before login
    return clone({ business_name: s.business_name, business_subtitle: s.business_subtitle, business_logo: s.business_logo, currency: s.currency, exchange_rate: s.exchange_rate, tax_rate: s.tax_rate });
  },
  async getSettingsContext() {
    return this.getSettings();
  },
  async getSettings() {
    requireAuth();
    return clone(loadDb().settings);
  },
  async updateSettings(payload) {
    requireAuth();
    const db = loadDb();
    db.settings = { ...db.settings, ...payload };
    saveDb();
    return clone(db.settings);
  },
  async notifications() {
    requireAuth();
    return clone(loadDb().notifications);
  },
  async markNotificationsRead(ids) {
    requireAuth();
    const db = loadDb();
    db.notifications.forEach((n) => {
      if (!ids || ids.includes(n.id)) n.read = true;
    });
    saveDb();
    return clone(db.notifications);
  },
  async globalSearch(q) {
    requireAuth();
    const db = loadDb();
    const s = q.toLowerCase();
    return {
      products: db.products.filter((p) => p.name.toLowerCase().includes(s) || p.sku.toLowerCase().includes(s)).slice(0, 5),
      customers: db.customers.filter((c) => c.name.toLowerCase().includes(s) || c.email.toLowerCase().includes(s)).slice(0, 4),
      orders: db.orders.filter((o) => o.number.toLowerCase().includes(s)).slice(0, 4),
    };
  },
  async resetDemo() {
    resetDb();
    return true;
  },
};
