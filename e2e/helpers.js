import fs from "node:fs";
import { expect } from "@playwright/test";

export const API = process.env.E2E_API_URL || "http://127.0.0.1:8000/api/v1";
export const TOKENS = "test-results/.tokens.json";

/** Demo accounts of the Laravel seeder. PP = Phnom Penh branch, SR = Siem Reap branch. */
export const USERS = {
  owner: "sokha@sbs.com",
  admin: "dara@sbs.com",
  manager: "vanna@sbs.com",
  accountant: "sreyneang@sbs.com",
  cashier: "piseth@sbs.com",
  inventorySR: "bopha@sbs.com",
};

export function password() {
  const value = process.env.E2E_PASSWORD;
  if (!value) throw new Error("Set E2E_PASSWORD to the password of the demo accounts (DEMO_USER_PASSWORD of the API).");
  return value;
}

const tokens = () => JSON.parse(fs.readFileSync(TOKENS, "utf8"));

/** Direct requests to the API, to prepare data and to compare the page with the database. */
export function api(role) {
  const call = async (method, path, body) => {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: `Bearer ${tokens()[role] ?? role}` },
      body: body && JSON.stringify(body),
    });
    const json = await res.json().catch(() => null);
    return { status: res.status, ...json };
  };
  const must = async (...args) => {
    const result = await call(...args);
    if (result.status >= 400) throw new Error(`${args[0]} ${args[1]}: ${result.status} ${result.message} ${JSON.stringify(result.errors ?? "")}`);
    return result.data;
  };
  return {
    call,
    get: (path) => must("GET", path),
    post: (path, body = {}) => must("POST", path, body),
    put: (path, body) => must("PUT", path, body),
    patch: (path, body) => must("PATCH", path, body),
  };
}

/** Open a page as a user, without the sign-in form. Can be used again in the same test for another user. */
export async function openAs(page, role, path = "/") {
  await page.goto("/#/login");
  await page.evaluate((token) => {
    window.localStorage.setItem("sbs.token", token);
    window.localStorage.setItem("sbs.lang", "en");
  }, tokens()[role] ?? role);
  await page.goto("about:blank");
  await page.goto(`/#${path}`);
}

let counter = 0;
// The worker number: two workers can ask for a name in the same millisecond
export const unique = (text) => `${text} ${Date.now().toString(36)}${process.env.TEST_PARALLEL_INDEX ?? ""}x${(counter++).toString(36)}`;

/** A new product with stock in the branch of the user, so tests do not disturb each other. */
export async function newProduct(role = "admin", values = {}) {
  const name = values.name || unique("E2E Item");
  const category = (await api(role).get("/categories?per_page=1"))[0];
  return api(role).post("/products", { name, sku: name.replace(/\W+/g, "-").toUpperCase(), category_id: category.id, cost_price: 6, selling_price: 10, wholesale_price: 8, stock: 20, reorder_level: 2, unit: "pcs", status: "active", ...values });
}

export const stockOf = async (id, branch) => (await api("owner").get(`/products/${id}${branch ? `?branch_id=${branch}` : ""}`)).stock;

export const row = (page, text) => page.locator("tbody tr").filter({ hasText: text });

export async function search(page, text) {
  await page.locator("main").getByRole("searchbox").first().fill(text);
  await expect(row(page, text).first()).toBeVisible();
}

export async function rowAction(page, text, action) {
  const line = row(page, text).first();
  const direct = line.getByRole("button", { name: action, exact: true });
  if (await direct.count()) return direct.click();
  await line.getByRole("button", { name: "More" }).click();
  return page.getByRole("menuitem", { name: action, exact: true }).click();
}

export const dialog = (page) => page.getByRole("dialog").last();
export const toast = (page, text) => expect(page.getByRole("status").filter({ hasText: text }).first()).toBeVisible();

/** A finished cash sale, made through the API. */
export async function newSale(product, qty = 2, values = {}, role = "admin") {
  const me = await api(role).get("/auth/me");
  return api(role).post("/pos/checkout", { items: [{ product_id: product.id, qty }], branch_id: me.branch_id, payment_method: "cash", received: 100000, currency: "USD", mode: "standard", discount_percent: 0, idempotency_key: unique("e2e-key").replace(" ", "-"), ...values });
}
