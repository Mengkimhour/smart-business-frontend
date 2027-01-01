import { expect, test } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import en from "../src/i18n/en.js";
import km from "../src/i18n/km.js";
import { api, dialog, newProduct, openAs, unique } from "./helpers.js";

const PAGES = ["/", "/products", "/categories", "/brands", "/customers", "/suppliers", "/sales", "/orders", "/purchases", "/inventory", "/expenses", "/users", "/roles", "/branches", "/reports", "/settings", "/profile"];
// Most of the time of the browser tests is here, and no test changes what another one reads
test.describe.configure({ mode: "parallel" });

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
  test.slow();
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

/** The standard colours. Every business can choose its own, so only the default theme is checked. */
for (const theme of ["light", "dark"]) {
  for (const [name, viewport] of Object.entries(SIZES)) {
    for (const lang of ["en", "km"]) {
      test(`contrast of every text is at least 4.5: ${theme}, ${name}, ${lang}`, async ({ page }) => {
        test.slow();
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.setViewportSize(viewport);
        const check = async (where) => {
          const { violations } = await new AxeBuilder({ page }).withRules(["color-contrast"]).analyze();
          const found = violations.flatMap((v) => v.nodes.map((n) => `${n.any[0]?.data?.contrastRatio} ${n.any[0]?.data?.fgColor} on ${n.any[0]?.data?.bgColor}: ${n.html.slice(0, 120)}`));
          expect.soft([...new Set(found)].slice(0, 12), where).toEqual([]);
        };
        const prepare = () => page.evaluate(([l, mode]) => (localStorage.setItem("sbs.lang", l), localStorage.setItem("sbs.theme", JSON.stringify(mode))), [lang, theme]);
        await page.goto("/#/login");
        await prepare();
        await page.reload();
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await check("login");
        await openAs(page, "owner", "/profile");
        await expect(page.locator("main h1")).toBeVisible();
        await prepare();
        await page.reload();
        for (const path of PAGES) {
          await page.goto(`/#${path}`);
          await expect(page.locator("main h1")).toBeVisible();
          await page.waitForLoadState("networkidle");
          await check(path);
        }
        // Labels, hints and placeholders of a form
        await page.goto("/#/products");
        await page.locator("main").getByRole("button", { name: { en, km }[lang].products.add }).first().click();
        await expect(dialog(page)).toBeVisible();
        await check("product form");
      });
    }
  }
}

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
  for (const path of ["products", "customers", "suppliers", "orders", "purchases", "expenses", "inventory/movements"]) {
    // Another test sells in the second business, so its own lists are not always empty
    const first = new Set((await api("owner").get(`/${path}?per_page=100`)).map((r) => r.id));
    expect(first.size, path).toBeGreaterThan(0);
    expect((await other.get(`/${path}?per_page=100`)).filter((r) => first.has(r.id)), path).toEqual([]);
  }
  const product = await newProduct();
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
  await expect(page.locator("main h1")).toHaveText("Products");
  const answer = page.waitForResponse((r) => r.url().includes("/products?") && r.url().includes(encodeURIComponent(product.name).replace(/%20/g, "+")));
  await page.locator("main").getByRole("searchbox").first().fill(product.name);
  expect((await (await answer).json()).data).toEqual([]);
  await expect(page.locator("main").getByText(product.name, { exact: true })).toHaveCount(0);
});
