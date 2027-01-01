import { expect, test } from "@playwright/test";
import { api, dialog, newProduct, newSale, openAs, row, rowAction, search, stockOf, toast } from "./helpers.js";

test("partial refund, then the rest, then nothing more", async ({ page }) => {
  const product = await newProduct();
  const sale = await newSale(product, 3); // 30.00 + 3.00 tax
  await openAs(page, "manager", "/orders");
  await search(page, sale.number);

  await rowAction(page, sale.number, "Return / refund");
  await dialog(page).getByLabel(`Return quantity: ${product.name}`).fill("1");
  await dialog(page).getByLabel("Reason").fill("Damaged");
  await dialog(page).getByRole("button", { name: "Refund $11.00" }).click();
  await toast(page, "Refund saved.");
  await expect(row(page, sale.number).getByText("Partly refunded")).toBeVisible();
  expect(await stockOf(product.id)).toBe(18);

  await rowAction(page, sale.number, "Return / refund");
  const box = dialog(page);
  await box.getByLabel(`Return quantity: ${product.name}`).fill("5");
  await expect(box.getByLabel(`Return quantity: ${product.name}`)).toHaveValue("2");
  await box.getByLabel("Put back in stock").uncheck();
  await box.getByLabel("Reason").fill("Second return");
  await box.getByRole("button", { name: "Refund $22.00" }).click();
  await expect(row(page, sale.number).getByText("Refunded", { exact: true })).toBeVisible();
  expect(await stockOf(product.id)).toBe(18);

  // The page offers no third refund, and the server refuses one
  await row(page, sale.number).getByRole("button", { name: "View" }).click();
  await expect(dialog(page).getByText("−$33.00")).toBeVisible();
  const options = await api("manager").get(`/orders/${sale.id}/refund-options`);
  const again = await api("manager").call("POST", `/orders/${sale.id}/refunds`, { items: [{ sale_item_id: options.items[0].sale_item_id, qty: 1, restock: true }], method: "cash", reason: "Too much", idempotency_key: "e2e-excess-refund" });
  expect(again.status).toBe(422);
});

test("a card refund waits until the transfer is confirmed", async ({ page }) => {
  const product = await newProduct();
  const sale = await newSale(product, 1, { payment_method: "card", received: undefined });
  await openAs(page, "manager", "/orders");
  await search(page, sale.number);
  await rowAction(page, sale.number, "Return / refund");
  await dialog(page).getByRole("button", { name: "Refund everything" }).click();
  await dialog(page).getByLabel("Reason").fill("Returned");
  await dialog(page).getByRole("button", { name: "Refund $11.00" }).click();
  await toast(page, "Confirm it after the bank transfer is sent");
  await row(page, sale.number).getByRole("button", { name: "View" }).click();
  await dialog(page).getByRole("button", { name: /Confirm/ }).click();
  await dialog(page).getByLabel("Bank reference").fill("BANK-123");
  await dialog(page).getByRole("button", { name: "Confirm" }).click();
  await toast(page, "Refund confirmed.");
  expect((await api("manager").get(`/refunds?sale_id=${sale.id}`))[0]).toMatchObject({ status: "confirmed", external_reference: "BANK-123" });
});

test("cancel gives the stock back once", async ({ page }) => {
  const product = await newProduct();
  const sale = await newSale(product, 4);
  expect(await stockOf(product.id)).toBe(16);
  await openAs(page, "manager", "/orders");
  await search(page, sale.number);
  await rowAction(page, sale.number, "Cancel order");
  await dialog(page).getByRole("button", { name: "Cancel order" }).click();
  await expect(row(page, sale.number).getByText("Cancelled")).toBeVisible();
  expect(await stockOf(product.id)).toBe(20);
  await api("manager").call("PATCH", `/orders/${sale.id}`, { status: "cancelled" });
  expect(await stockOf(product.id)).toBe(20);
  // A cancelled sale cannot come back
  expect((await api("manager").call("PATCH", `/orders/${sale.id}`, { status: "completed" })).status).toBe(422);
});

test("a cashier cannot refund, and a completed sale cannot be deleted", async ({ page }) => {
  const product = await newProduct();
  const sale = await newSale(product, 1);
  await openAs(page, "cashier", "/orders");
  await search(page, sale.number);
  await row(page, sale.number).getByRole("button", { name: "More" }).click();
  await expect(page.getByRole("menuitem", { name: "Return / refund" })).toHaveCount(0);
  await openAs(page, "admin", "/orders");
  expect((await api("cashier").call("GET", `/orders/${sale.id}/refund-options`)).status).toBe(403);
  expect((await api("admin").call("DELETE", `/orders/${sale.id}`)).status).toBe(422);
});

test("an unpaid QR order can be cancelled, but never marked as paid by hand", async ({ page }) => {
  const config = await api("cashier").get("/pos/config");
  test.skip(!config.qr.enabled, "QR is not available on this API");
  const product = await newProduct();
  const sale = await newSale(product, 1, { payment_method: "qr", received: undefined });
  expect((await api("admin").call("POST", `/orders/${sale.id}/mark-paid`, { method: "cash" })).status).toBe(422);
  await openAs(page, "admin", "/orders");
  await search(page, sale.number);
  await row(page, sale.number).getByRole("button", { name: "More" }).click();
  await expect(page.getByRole("menuitem", { name: "Mark as paid" })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "Cancel order" }).click();
  await dialog(page).getByRole("button", { name: "Cancel order" }).click();
  await expect(row(page, sale.number).getByText("Cancelled")).toBeVisible();
  expect(await stockOf(product.id)).toBe(20);
});
