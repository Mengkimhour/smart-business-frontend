import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { api, dialog, newProduct, newSale, openAs, row, rowAction, search, stockOf, toast, unique } from "./helpers.js";

const picture = path.join(path.dirname(fileURLToPath(import.meta.url)), "pixel.png");

test.describe("products", () => {
  test("create with picture and opening stock, edit, duplicate, archive and restore", async ({ page }) => {
    const name = unique("E2E Coffee");
    const sku = name.replace(/\W+/g, "-").toUpperCase();
    await openAs(page, "manager", "/products");
    await page.getByRole("button", { name: "Add product" }).first().click();
    let form = dialog(page);
    await form.getByLabel(/^Name/).fill(name);
    await form.getByLabel(/^SKU/).fill(sku);
    await form.getByLabel(/^Category/).selectOption({ index: 1 });
    await form.getByLabel(/^Cost price/).fill("2");
    await form.getByLabel(/^Selling price/).fill("3.5");
    await form.getByLabel(/^Opening stock/).fill("7");
    await form.locator('input[type="file"]').setInputFiles(picture);
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await expect(row(page, name)).toBeVisible();

    const [saved] = await api("manager").get(`/products?search=${encodeURIComponent(sku)}`);
    expect(saved).toMatchObject({ name, stock: 7 });
    expect(saved.image).toMatch(/\/storage\//);
    await expect.poll(() => row(page, name).locator("img").evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);

    await search(page, name);
    await rowAction(page, name, "Edit");
    form = dialog(page);
    await expect(form.getByLabel(/stock/i)).toHaveCount(0);
    await form.getByLabel(/^Selling price/).fill("4");
    await form.getByRole("button", { name: "Save changes" }).click();
    await toast(page, "updated successfully");
    expect(Number((await api("manager").get(`/products/${saved.id}`)).selling_price)).toBe(4);

    // The same SKU is refused with the reason next to the field
    await rowAction(page, name, "Duplicate");
    form = dialog(page);
    await expect(form.getByLabel(/^Name/)).toHaveValue(`${name} (copy)`);
    await form.getByLabel(/^SKU/).fill(sku);
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await expect(form.getByText(/already (been taken|used)/i)).toBeVisible();
    await form.getByLabel(/^SKU/).fill(`${sku}-2`);
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await expect(row(page, `${name} (copy)`)).toBeVisible();

    await rowAction(page, `${name} (copy)`, "Archive");
    await dialog(page).getByRole("button", { name: "Archive" }).click();
    await expect(row(page, `${name} (copy)`).getByText("Inactive")).toBeVisible();
    await rowAction(page, `${name} (copy)`, "Restore");
    await expect(row(page, `${name} (copy)`).getByText("Active", { exact: true })).toBeVisible();
  });

  test("a sold product stays, also with bulk delete", async ({ page }) => {
    const product = await newProduct();
    await newSale(product, 1);
    await openAs(page, "manager", "/products");
    await search(page, product.name);
    await rowAction(page, product.name, "Delete");
    await dialog(page).getByRole("button", { name: "Delete" }).click();
    await toast(page, "This product has stock movements.");
    await row(page, product.name).getByRole("checkbox").check();
    await page.getByRole("button", { name: /Delete selected/ }).click();
    await dialog(page).getByRole("button", { name: "Delete" }).click();
    await toast(page, "1 not deleted");
    await expect(row(page, product.name)).toBeVisible();
  });

  test("filters and export use the same rows", async ({ page }) => {
    const product = await newProduct("admin", { stock: 1, reorder_level: 5 });
    await openAs(page, "manager", "/products?stock_status=low_stock");
    await search(page, product.name);
    await expect(page.locator("tbody tr")).toHaveCount(1);
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export CSV" }).click()]);
    const text = (await (await file.createReadStream()).toArray()).join("");
    expect(text.split("\r\n")).toHaveLength(2);
    expect(text).toContain(product.sku);
  });
});

test.describe("inventory", () => {
  test("adjust and transfer are visible in the history", async ({ page }) => {
    const product = await newProduct("admin");
    const branches = await api("admin").get("/branches/options");
    const me = await api("admin").get("/auth/me");
    const from = branches.find((b) => b.id === me.branch_id);
    const to = branches.find((b) => b.id !== me.branch_id);

    await openAs(page, "admin", "/inventory");
    await page.getByLabel("Branch").first().selectOption({ label: from.name });
    await search(page, product.name);
    await rowAction(page, product.name, "Adjust stock");
    await dialog(page).getByText("Decrease", { exact: false }).click();
    await dialog(page).getByLabel(/^Qty/).fill("30");
    await dialog(page).getByLabel(/^Reason/).fill("Broken");
    await dialog(page).getByRole("button", { name: "Save" }).click();
    await expect(dialog(page).getByText(/stock/i).last()).toBeVisible();
    expect(await stockOf(product.id)).toBe(20);
    await dialog(page).getByLabel(/^Qty/).fill("5");
    await dialog(page).getByRole("button", { name: "Save" }).click();
    await expect(row(page, product.name).getByText("15").first()).toBeVisible();

    await page.getByRole("button", { name: "Create transfer" }).or(page.getByRole("button", { name: /transfer/i })).first().click();
    const form = dialog(page);
    await form.getByLabel(/Source/).selectOption({ label: from.name });
    await form.getByLabel(/Destination/).selectOption({ label: to.name });
    await form.getByRole("combobox", { name: "Select product" }).fill(product.sku);
    await form.getByRole("option", { name: new RegExp(product.sku) }).click();
    await form.getByLabel("Qty").fill("6");
    await form.getByRole("button", { name: /transfer/i }).last().click();
    await toast(page, /transfer/i);
    expect(await stockOf(product.id, from.id)).toBe(9);
    expect(await stockOf(product.id, to.id)).toBe(6);
    expect(await stockOf(product.id)).toBe(15);

    await page.getByRole("tab", { name: "Stock movements" }).click();
    await page.locator("main").getByRole("searchbox").fill(product.name);
    await expect(row(page, product.name).filter({ hasText: "-5" })).toBeVisible();
    await expect(row(page, product.name).filter({ hasText: "-6" })).toBeVisible();
  });

  test("two sales at the same moment cannot sell the last item twice", async () => {
    const product = await newProduct("admin", { stock: 1 });
    const me = await api("admin").get("/auth/me");
    const sell = (key) => api("admin").call("POST", "/pos/checkout", { items: [{ product_id: product.id, qty: 1 }], branch_id: me.branch_id, payment_method: "card", currency: "USD", mode: "quick", idempotency_key: `${key}-${product.id}-last-item` });
    const results = await Promise.all(["a", "b", "c", "d"].map(sell));
    expect(results.map((r) => r.status).sort()).toEqual([201, 422, 422, 422]);
    expect(await stockOf(product.id)).toBe(0);
  });
});

test.describe("purchases", () => {
  test("create with a first payment, edit, receive, pay the rest", async ({ page }) => {
    const product = await newProduct();
    await openAs(page, "manager", "/purchases");
    await page.getByRole("button", { name: "New purchase" }).first().click();
    let form = dialog(page);
    await form.getByLabel(/^Supplier/).selectOption({ index: 1 });
    await form.getByLabel(/^Product/).fill(product.sku);
    await form.getByRole("option", { name: new RegExp(product.sku) }).click();
    await form.getByLabel(/^Qty/).fill("10");
    await form.getByLabel(/^Unit cost/).fill("4.1234");
    await form.getByLabel(/^Payment status/).selectOption("partial");
    await form.getByLabel(/^Paid/).fill("11.23");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(dialog(page)).toHaveCount(0);

    const find = async () => (await api("manager").get("/purchases?per_page=20")).find((p) => p.items.some((i) => i.product_id === product.id));
    let purchase = await find();
    expect(purchase).toMatchObject({ total: 41.23, amount_paid: 11.23, amount_due: 30, payment_status: "partial", status: "ordered" });

    await search(page, purchase.number);
    await rowAction(page, purchase.number, "Edit");
    form = dialog(page);
    await expect(form.getByLabel(/^Unit cost/)).toHaveValue("4.1234");
    await form.getByLabel(/^Qty/).fill("12");
    await form.getByRole("button", { name: "Save changes" }).click();
    await expect(dialog(page)).toHaveCount(0);
    expect(await find()).toMatchObject({ total: 49.48, amount_due: 38.25 });
    expect(await stockOf(product.id)).toBe(20);

    await rowAction(page, purchase.number, "Mark as received");
    await dialog(page).getByRole("button", { name: "Mark as received" }).click();
    await expect(row(page, purchase.number).getByText("Received")).toBeVisible();
    expect(await stockOf(product.id)).toBe(32);

    await rowAction(page, purchase.number, "Record payment");
    await expect(dialog(page).getByLabel(/^Amount/)).toHaveValue("38.25");
    await dialog(page).getByRole("button", { name: "Save" }).click();
    await expect(row(page, purchase.number).getByText("Paid", { exact: true })).toBeVisible();
    purchase = await find();
    expect(purchase).toMatchObject({ payment_status: "paid", amount_due: 0 });
    expect((await api("manager").call("POST", `/purchases/${purchase.id}/cancel`)).status).toBe(422);
  });

  test("cancel a paid order only when the money came back", async ({ page }) => {
    const product = await newProduct();
    const [supplier] = await api("manager").get("/suppliers?per_page=1");
    const purchase = await api("manager").post("/purchases", { supplier_id: supplier.id, items: [{ product_id: product.id, qty: 2, cost: 5 }], payment_status: "paid", payment_method: "cash" });
    await openAs(page, "manager", "/purchases");
    await search(page, purchase.number);
    await rowAction(page, purchase.number, "Cancel purchase");
    await dialog(page).getByRole("button", { name: "Cancel purchase" }).click();
    await expect(dialog(page).getByText("Confirm that the supplier returned the money.")).toBeVisible();
    await dialog(page).getByLabel("The supplier returned $10.00").check();
    await dialog(page).getByRole("button", { name: "Cancel purchase" }).click();
    await expect(row(page, purchase.number).getByText("Cancelled")).toBeVisible();
    expect(await stockOf(product.id)).toBe(20);
  });
});
