import { expect, test } from "@playwright/test";
import { api, dialog, newProduct, newSale, openAs, row, rowAction, search, unique } from "./helpers.js";

const usd = (value) => `${value < 0 ? "-" : ""}$${Math.abs(Number(value)).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** The number under the label of a card */
const card = (page, label) => page.locator("main p").filter({ hasText: new RegExp(`^${label}$`) }).first().locator("xpath=following::p[1]");
const read = async (download) => (await (await download.createReadStream()).toArray()).join("");

test("an expense counts only after it is approved, in the right currency", async ({ page }) => {
  // A day without other business, because other test files sell at the same time
  const day = "2024-02-29";
  const report = `/reports/overview?range=custom&from=${day}&to=${day}`;
  const before = await api("owner").get(report);
  const note = unique("E2E delivery");
  // A manager may create but not approve
  await openAs(page, "manager", "/expenses");
  await page.getByRole("button", { name: "Add expense" }).first().click();
  const form = dialog(page);
  await expect(form.getByLabel(/^Status/)).toHaveCount(0);
  await form.getByLabel(/category/i).selectOption({ index: 1 });
  await form.getByLabel(/^Amount/).fill("404700");
  await form.getByLabel(/^Currency/).selectOption("KHR");
  await form.getByLabel(/^Note/).fill(note);
  await form.getByLabel(/^Date/).fill(day);
  await form.getByRole("button", { name: "Save" }).click();
  await expect(row(page, note).getByText("Pending")).toBeVisible();
  await expect(row(page, note).getByText("$100.00")).toBeVisible();
  await expect(row(page, note).getByText("៛404,700")).toBeVisible();

  const waiting = await api("owner").get(report);
  expect(waiting.profit.netProfit).toBeCloseTo(before.profit.netProfit, 2);

  const [expense] = await api("owner").get(`/expenses?search=${encodeURIComponent(note)}`);
  await openAs(page, "accountant", "/expenses");
  await search(page, note);
  await rowAction(page, note, "Edit");
  await expect(dialog(page).getByLabel(/^Amount/)).toHaveValue("404700");
  await dialog(page).getByLabel(/^Status/).selectOption("approved");
  await dialog(page).getByRole("button", { name: "Save changes" }).click();
  await expect(row(page, note).getByText("Approved")).toBeVisible();
  const after = await api("owner").get(report);
  expect(after.expenses.total - before.expenses.total).toBeCloseTo(100, 2);
  expect(after.profit.netProfit - before.profit.netProfit).toBeCloseTo(-100, 2);

  // The manager can no longer change it; a rejected expense does not count
  expect((await api("manager").call("PUT", `/expenses/${expense.id}`, { category: expense.category, amount: 1, currency: "USD", date: expense.date.slice(0, 10) })).status).toBe(403);
  await api("accountant").put(`/expenses/${expense.id}`, { category: expense.category, amount: 404700, currency: "KHR", date: expense.date.slice(0, 10), status: "rejected" });
  expect((await api("owner").get(report)).profit.netProfit).toBeCloseTo(before.profit.netProfit, 2);
});

test("dashboard, reports, exports and API show the same numbers", async ({ page }) => {
  // Other test files sell products at the same time, but a finished month does not change
  await openAs(page, "owner", "/reports");
  await page.getByRole("button", { name: "Date range" }).click();
  await page.getByRole("menuitem", { name: "Last month", exact: true }).click();
  const data = await api("owner").get("/reports/overview?range=lastMonth");
  await expect(card(page, "Revenue")).toHaveText(usd(data.sales.revenue));
  await expect(card(page, "Tax collected")).toHaveText(usd(data.sales.tax));
  await expect(card(page, "Orders")).toHaveText(String(data.sales.orders));

  const exportAs = async (name) => {
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: `Export ${name}` }).click()]);
    return read(file);
  };
  const csv = await exportAs("CSV");
  expect(csv).toContain(`Total,${data.sales.orders},${data.sales.revenue}`);
  expect(await exportAs("Excel")).toContain(`>${data.sales.revenue}<`);

  await page.getByRole("tab", { name: /Profit/ }).click();
  await expect(card(page, "Net profit")).toHaveText(usd(data.profit.netProfit));
  const profit = await exportAs("CSV");
  expect(profit).toContain(`Net profit,,,${data.profit.netProfit}`);
  const sum = data.profit.series.reduce((total, day) => total + day.profit, 0);
  expect(sum).toBeCloseTo(data.profit.grossProfit, 1);

  await page.getByRole("tab", { name: "Expenses" }).click();
  const rows = (await exportAs("CSV")).split("\r\n").slice(1, -1);
  expect(rows).toHaveLength(data.expenses.count);

  await page.goto("/#/");
  await page.getByRole("button", { name: "Date range" }).click();
  await page.getByRole("menuitem", { name: "Last month", exact: true }).click();
  const dashboard = await api("owner").get("/dashboard?range=lastMonth");
  expect(dashboard.kpis.revenue.value).toBeCloseTo(data.sales.revenue, 2);
  await expect(card(page, "Total revenue")).toHaveText(usd(data.sales.revenue));
  // The shares of the categories are real numbers and their sum is the revenue
  expect(dashboard.byCategory.reduce((total, c) => total + c.value, 0)).toBeCloseTo(data.sales.revenue, 1);
  await expect(page.locator("main")).not.toContainText("NaN");
});

test("the branch menu changes every number", async ({ page }) => {
  const branches = await api("owner").get("/branches/options");
  const other = branches.find((b) => /Siem Reap/.test(b.name));
  await openAs(page, "owner", "/");
  await page.getByLabel("Branch").selectOption({ label: other.name });
  const data = await api("owner").get(`/dashboard?range=last30&branch_id=${other.id}`);
  await expect(card(page, "Inventory value")).toHaveText(usd(data.kpis.inventoryValue.value));
  await expect(card(page, "Total revenue")).toHaveText(usd(data.kpis.revenue.value));
});

test("a sale changes the reports by its net price, a refund takes it back", async () => {
  const [, second] = await api("owner").get("/branches/options");
  const report = () => api("owner").get(`/reports/overview?range=today&branch_id=${second.id}`);
  const product = await newProduct("owner");
  await api("owner").post("/inventory/adjust", { product_id: product.id, type: "in", qty: 5, branch_id: second.id, reason: "Recount" });
  const before = await report();
  const sale = await newSale(product, 2, { branch_id: second.id }, "owner"); // 20.00 + 2.00 tax, cost 12.00
  const sold = await report();
  expect(sold.sales.revenue - before.sales.revenue).toBeCloseTo(20, 2);
  expect(sold.sales.tax - before.sales.tax).toBeCloseTo(2, 2);
  expect(sold.profit.grossProfit - before.profit.grossProfit).toBeCloseTo(8, 2);
  const { items } = await api("owner").get(`/orders/${sale.id}/refund-options`);
  await api("owner").post(`/orders/${sale.id}/refunds`, { items: [{ sale_item_id: items[0].sale_item_id, qty: 2, restock: true }], method: "cash", reason: "Returned", idempotency_key: `e2e-report-${sale.id}` });
  const after = await report();
  expect(after.sales.revenue).toBeCloseTo(before.sales.revenue, 2);
  expect(after.profit.grossProfit).toBeCloseTo(before.profit.grossProfit, 2);
});

test("notifications: all are read after one click", async ({ page }) => {
  // Other tests make new notifications at the same time: only those that exist now must be read
  await newSale(await newProduct(), 1);
  const before = (await api("admin").get("/notifications")).map((n) => n.id);
  expect(before.length).toBeGreaterThan(0);
  await openAs(page, "admin", "/");
  await page.getByRole("button", { name: /Notifications/ }).click();
  const saved = page.waitForResponse((r) => r.url().endsWith("/notifications/read"));
  await page.getByRole("button", { name: /Mark all/ }).click();
  expect((await saved).ok()).toBe(true);
  const after = (await api("admin").get("/notifications")).filter((n) => before.includes(n.id));
  expect(after.filter((n) => !n.read)).toEqual([]);
});

test("settings: a wrong exchange rate is refused, a cashier cannot change money settings", async ({ page }) => {
  await openAs(page, "owner", "/settings");
  await page.getByRole("button", { name: "General", exact: true }).click();
  await page.getByLabel(/Exchange rate/i).fill("1");
  await page.getByRole("button", { name: "Save changes" }).first().click();
  await expect(page.getByText(/1,?000/).first()).toBeVisible();
  expect((await api("owner").get("/settings/context")).exchange_rate).toBeGreaterThan(1000);
  expect((await api("cashier").call("PUT", "/settings", { tax_rate: 0 })).status).toBe(403);
});

test("settings: no QR payment form, and the business details can still be saved", async ({ page }) => {
  await openAs(page, "owner", "/settings");
  await page.getByRole("button", { name: "General", exact: true }).click();
  await expect(page.getByLabel(/Business phone/i)).toBeVisible();
  await expect(page.getByText(/bakong|khqr/i)).toHaveCount(0);
  const phone = `012 ${Date.now().toString().slice(-6)}`;
  await page.getByLabel(/Business phone/i).fill(phone);
  await page.getByRole("button", { name: "Save changes" }).first().click();
  await expect.poll(async () => (await api("owner").get("/settings")).business_phone).toBe(phone);
});
