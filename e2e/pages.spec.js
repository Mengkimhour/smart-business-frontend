import { expect, test } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import { api, dialog, openAs, unique } from "./helpers.js";

const PAGES = ["/", "/products", "/categories", "/brands", "/customers", "/suppliers", "/sales", "/orders", "/purchases", "/inventory", "/expenses", "/users", "/roles", "/branches", "/reports", "/settings", "/profile"];
const SIZES = { desktop: { width: 1440, height: 900 }, tablet: { width: 820, height: 1180 }, mobile: { width: 390, height: 844 } };

for (const [name, viewport] of Object.entries(SIZES)) {
  for (const lang of name === "tablet" ? ["en"] : ["en", "km"]) {
    test(`every page opens without errors: ${name}, ${lang}`, async ({ page }) => {
      const problems = [];
      page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
      page.on("pageerror", (e) => problems.push(String(e)));
      page.on("response", (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`));
      await page.setViewportSize(viewport);
      await openAs(page, "owner", "/profile");
      await expect(page.locator("main h1")).toBeVisible();
      await page.evaluate((l) => localStorage.setItem("sbs.lang", l), lang);
      await page.reload();
      for (const path of PAGES) {
        await page.goto(`/#${path}`);
        await expect(page.locator("main h1")).toBeVisible();
        await page.waitForLoadState("networkidle");
        const { wide, keys } = await page.evaluate(() => ({
          wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          // A missing translation shows its key
          keys: [...document.querySelectorAll("main, aside, header")].flatMap((e) => e.innerText.match(/\b(common|pos|orders|refunds|payments|purchases|reports|products|inventory|settings|roles|status|expenses|dashboard)\.[a-z]\w+/g) || []),
        }));
        expect(wide, `${path} is wider than the screen`).toBeLessThanOrEqual(1);
        expect(keys, path).toEqual([]);
        await expect(page.locator("main"), path).not.toContainText(/NaN|undefined|\[object/);
      }
      expect(problems).toEqual([]);
    });
  }
}

test("accessibility rules (WCAG 2.1 A and AA, without colour contrast)", async ({ page }) => {
  // Colours can be chosen by every business, so contrast is not checked here
  const check = async (name) => {
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).disableRules(["color-contrast"]).analyze();
    expect.soft(violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.html.slice(0, 160)).join(" | ")}`), name).toEqual([]);
  };
  await page.goto("/#/login");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await check("login");
  await openAs(page, "owner", "/profile");
  for (const path of PAGES) {
    await page.goto(`/#${path}`);
    await expect(page.locator("main h1")).toBeVisible();
    await page.waitForLoadState("networkidle");
    await check(path);
  }
  await page.goto("/#/products");
  await page.getByRole("button", { name: "Add product" }).first().click();
  await expect(dialog(page)).toBeVisible();
  await check("product form");
});

test("a lost connection shows a message and a retry button, and keeps the session", async ({ page }) => {
  await openAs(page, "admin", "/customers");
  await expect(page.locator("tbody tr").first()).toBeVisible();
  await page.route("**/api/v1/suppliers*", (route) => route.abort());
  await page.goto("/#/suppliers");
  await expect(page.getByText(/Network error/)).toBeVisible();
  await page.unroute("**/api/v1/suppliers*");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator("tbody tr").first()).toBeVisible();
});

test("names with HTML are shown as text", async ({ page }) => {
  const name = `${unique("E2E")} <img src=x onerror=window.hacked=1>`;
  await api("admin").post("/categories", { name, status: "active" });
  await openAs(page, "admin", "/categories");
  await page.locator("main").getByRole("searchbox").fill(name);
  await expect(page.locator("tbody").getByText(name)).toBeVisible();
  expect(await page.evaluate(() => window.hacked)).toBeUndefined();
});

test("two businesses never see each other", async ({ page }) => {
  const email = process.env.E2E_OTHER_EMAIL;
  test.skip(!email, "E2E_OTHER_EMAIL is not set (owner of a second business, same password)");
  const login = await api("x").call("POST", "/auth/login", { email, password: process.env.E2E_PASSWORD });
  const other = api(login.data.token);
  for (const path of ["products", "customers", "suppliers", "orders", "purchases", "expenses", "inventory/movements"]) expect(await other.get(`/${path}`), path).toEqual([]);
  const [product] = await api("owner").get("/products?per_page=1");
  const [order] = await api("owner").get("/orders?per_page=1");
  const branch = (await api("owner").get("/branches/options"))[0];
  expect((await other.call("GET", `/products/${product.id}`)).status).toBe(404);
  expect((await other.call("DELETE", `/products/${product.id}`)).status).toBe(404);
  expect((await other.call("GET", `/orders/${order.id}`)).status).toBe(404);
  expect((await other.call("GET", `/dashboard?branch_id=${branch.id}`)).status).toBe(422);
  expect((await other.call("POST", "/pos/checkout", { items: [{ product_id: product.id, qty: 1 }], branch_id: branch.id, payment_method: "card", currency: "USD", mode: "quick", idempotency_key: "e2e-cross-tenant" })).status).toBe(422);

  await page.goto("/#/login");
  await page.evaluate((token) => localStorage.setItem("sbs.token", token), login.data.token);
  await page.goto("/#/products");
  await page.reload();
  await expect(page.getByText("No products yet")).toBeVisible();
});
