import { expect, test } from "@playwright/test";
import { api, dialog, newProduct, newSale, openAs, row, rowAction, search, stockOf, toast, unique } from "./helpers.js";

/** Problems from PROJECT_AUDIT_REPORT.md that can only be seen in the page. */

test("ISSUE-001: a new name does not change the stock of two branches", async ({ page }) => {
  const product = await newProduct("admin", { stock: 10 });
  const { branch_id: own } = await api("admin").get("/auth/me");
  const other = (await api("admin").get("/branches/options")).find((b) => b.id !== own);
  await api("admin").post("/inventory/adjust", { product_id: product.id, type: "in", qty: 10, branch_id: other.id, reason: "Recount" });
  await openAs(page, "admin", "/products");
  await search(page, product.name);
  await rowAction(page, product.name, "Edit");
  await dialog(page).getByLabel(/^Name/).fill(`${product.name} new`);
  await dialog(page).getByRole("button", { name: "Save changes" }).click();
  await expect(row(page, `${product.name} new`)).toBeVisible();
  expect(await stockOf(product.id)).toBe(20);
  expect(await api("admin").get(`/inventory/movements?search=${encodeURIComponent(product.name)}`)).toHaveLength(2);
});

test("ISSUE-021: the POS shows and sells the stock of the chosen branch", async ({ page }) => {
  const product = await newProduct("admin", { stock: 5 });
  const { branch_id: own } = await api("admin").get("/auth/me");
  const other = (await api("admin").get("/branches/options")).find((b) => b.id !== own);
  await openAs(page, "admin", "/sales");
  const branch = page.getByRole("combobox", { name: "Branch" });
  await branch.selectOption(String(own));
  const box = page.locator("main").getByRole("searchbox").first();
  await box.fill(product.name);
  await expect(page.getByRole("button", { name: new RegExp(`^${product.name} —`) })).toBeEnabled();
  await branch.selectOption(String(other.id));
  await box.fill(product.name);
  await expect(page.locator("main").getByText("Out of stock").first()).toBeVisible();
  await box.press("Enter");
  await toast(page, /out of stock/i);

  // A cashier works only in the own branch: no menu, and the server gives nothing of another branch
  await openAs(page, "cashier", "/sales");
  await expect(page.locator("main").getByRole("searchbox").first()).toBeVisible();
  await expect(page.getByRole("button", { name: / — \$/ }).first()).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Branch" })).toHaveCount(0);
  await api("admin").post("/inventory/adjust", { product_id: product.id, type: "in", qty: 2, branch_id: other.id, reason: "Count" });
  await newSale(product, 1, { branch_id: other.id });
  expect((await api("admin").get(`/orders?branch_id=${other.id}`)).length).toBeGreaterThan(0);
  expect(await api("cashier").get(`/orders?branch_id=${other.id}`)).toEqual([]);
  expect((await api("cashier").call("GET", `/products?branch_id=${other.id}`)).status).toBe(403);
});

test("a user without cost permission never gets a cost price", async ({ page }) => {
  const product = await newProduct();
  await newSale(product, 1, {}, "cashier");
  const answers = [];
  page.on("response", async (r) => r.url().includes("/api/v1/") && r.request().method() === "GET" && answers.push(await r.text().catch(() => "")));
  await openAs(page, "cashier", "/products");
  await search(page, product.name);
  await row(page, product.name).getByText(product.name).click();
  await expect(dialog(page).getByText("Selling price")).toBeVisible();
  await expect(dialog(page).getByText(/Cost price|Margin/)).toHaveCount(0);
  for (const path of ["/", "/sales", "/orders"]) {
    await page.goto(`/#${path}`);
    await expect(page.locator("main h1")).toBeVisible();
    await page.waitForLoadState("networkidle");
  }
  expect(answers.length).toBeGreaterThan(5);
  expect(answers.join("\n")).not.toMatch(/"(cost_price|unit_cost|cost|grossProfit|inventoryValue|stockValue)":\s*"?\d/);
});

test("ISSUE-029: every column that can be sorted works in both directions", async ({ page }) => {
  test.slow();
  const problems = [];
  page.on("response", (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`));
  await openAs(page, "owner", "/profile");
  for (const path of ["/products", "/categories", "/brands", "/customers", "/suppliers", "/orders", "/purchases", "/inventory", "/expenses", "/users", "/branches"]) {
    await page.goto(`/#${path}`);
    await expect(page.locator("tbody tr").first()).toBeVisible();
    const headers = page.locator("thead button");
    const count = await headers.count();
    expect(count, path).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      for (let click = 0; click < 2; click++) {
        const answer = page.waitForResponse((r) => r.url().includes("sort_by="));
        await headers.nth(i).click();
        expect((await answer).status(), `${path} column ${i}`).toBe(200);
      }
    }
  }
  expect(problems).toEqual([]);
});

test("ISSUE-039: bulk delete tells what was kept", async ({ page }) => {
  const customer = await api("admin").post("/customers", { name: unique("E2E Buyer"), type: "retail", status: "active" });
  const product = await newProduct();
  const [first, second] = [await newSale(product, 1, { customer_id: customer.id }), await newSale(product, 1, { customer_id: customer.id })];
  await api("admin").patch(`/orders/${first.id}`, { status: "cancelled", reason: "Wrong order" });
  await openAs(page, "admin", "/orders");
  await search(page, customer.name);
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await row(page, first.number).getByRole("checkbox").check();
  await row(page, second.number).getByRole("checkbox").check();
  await page.getByRole("button", { name: /Archive selected/ }).click();
  await dialog(page).getByRole("button", { name: "Archive" }).click();
  await toast(page, "1 items archived.");
  await toast(page, "1 not archived");
  await expect(row(page, second.number)).toBeVisible();
  await expect(row(page, first.number)).toHaveCount(0);
});

test("ISSUE-043: a manager opens the own profile, but not the business settings", async ({ page }) => {
  await openAs(page, "manager", "/profile");
  await expect(page.getByLabel("Current password")).toBeVisible();
  await expect(page.getByLabel("Business name")).toHaveCount(0);
});

test("ISSUE-052: the session stays when the server is away during a reload", async ({ page }) => {
  await openAs(page, "admin", "/customers");
  await expect(page.locator("tbody tr").first()).toBeVisible();
  await page.route("**/api/v1/**", (route) => route.abort());
  await page.reload();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await page.unroute("**/api/v1/**");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Customers" })).toBeVisible();
});

test("ISSUE-053 and 054: a new category is in the product form, and errors explain the reason", async ({ page }) => {
  const name = unique("E2E Category");
  const product = await newProduct();
  await openAs(page, "admin", "/products");
  await page.getByRole("button", { name: "Add product" }).first().click();
  await expect(dialog(page).getByLabel(/^Category/)).not.toContainText(name);
  await page.keyboard.press("Escape");
  await page.goto("/#/categories");
  await page.getByRole("button", { name: "Add category" }).first().click();
  await dialog(page).getByLabel(/^Name/).fill(name);
  await dialog(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect(row(page, name)).toBeVisible();
  await page.goto("/#/products");
  await page.getByRole("button", { name: "Add product" }).first().click();
  const form = dialog(page);
  await form.getByLabel(/^Category/).selectOption({ label: name });
  await form.getByLabel(/^Name/).fill("Same SKU");
  await form.getByLabel(/^SKU/).fill(product.sku);
  await form.getByLabel(/^Cost price/).fill("1");
  await form.getByLabel(/^Selling price/).fill("2");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form.getByText(/already (been taken|used)/i)).toBeVisible();
});

test("ISSUE-055: inventory staff see correct numbers without the report permission", async ({ page }) => {
  const answer = page.waitForResponse((r) => r.url().includes("/inventory/summary"));
  await openAs(page, "inventorySR", "/inventory");
  const { data } = await (await answer).json();
  const label = page.locator("main p").filter({ hasText: /^Stock value$/ }).first();
  await expect(label.locator("xpath=following::p[1]")).toHaveText(`$${Number(data.stockValue).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
});

test("ISSUE-065: a Google error is a friendly message without details", async ({ page }) => {
  await page.goto("/#/login?error=google_unavailable");
  await expect(page.getByRole("alert").or(page.getByRole("status")).filter({ hasText: /Google/ }).first()).toBeVisible();
  // A made-up text in the link is never shown
  await page.goto("about:blank");
  await page.goto(`/#/login?error=${encodeURIComponent("Call 012 345 678 to unlock")}`);
  await expect(page.getByText("Google sign-in failed. Please try again.")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("012 345 678");
});
