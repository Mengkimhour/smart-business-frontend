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
  await dialog(page).getByLabel(/^Reason/).fill("Wrong order");
  await dialog(page).getByRole("button", { name: "Cancel order" }).click();
  await expect(row(page, sale.number).getByText("Cancelled")).toBeVisible();
  expect(await stockOf(product.id)).toBe(20);
  await api("manager").call("PATCH", `/orders/${sale.id}`, { status: "cancelled", reason: "Wrong order" });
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

test("a cashier asks to cancel a paid order, and a manager approves it", async ({ page }) => {
  const product = await newProduct();
  const sale = await newSale(product, 3, {}, "cashier");
  const report = async () => (await api("owner").get("/reports/overview?range=today")).sales;
  // The server refuses the direct way, whatever the page shows
  expect((await api("cashier").call("POST", `/orders/${sale.id}/cancel`, { reason: "My own decision" })).status).toBe(403);

  await openAs(page, "cashier", "/orders");
  await search(page, sale.number);
  await rowAction(page, sale.number, "Ask to cancel");
  await dialog(page).getByLabel(/^Reason/).fill("Customer changed his mind");
  await dialog(page).getByRole("button", { name: "Ask to cancel" }).click();
  await expect(row(page, sale.number).getByText("Cancellation requested")).toBeVisible();
  expect(await stockOf(product.id)).toBe(17);

  await openAs(page, "manager", "/orders");
  await search(page, sale.number);
  await rowAction(page, sale.number, "Approve cancellation");
  await expect(dialog(page).getByText("Customer changed his mind")).toBeVisible();
  const before = await report();
  await dialog(page).getByRole("button", { name: "Approve cancellation" }).click();
  await expect(row(page, sale.number).getByText("Cancelled")).toBeVisible();
  expect(await stockOf(product.id)).toBe(20);
  // The sale stays in the history, and the money back is its own record
  const order = await api("manager").get(`/orders/${sale.id}`);
  expect(order).toMatchObject({ status: "cancelled", payment_status: "refunded", refunded_total: sale.total, cancel_reason: "Customer changed his mind" });
  expect((await report()).refundCount).toBeGreaterThan(before.refundCount);

  await row(page, sale.number).getByText(sale.number).click();
  await expect(dialog(page).getByText(/^Cancelled by/)).toBeVisible();
});

test("a rejected request leaves the order as it was", async ({ page }) => {
  const product = await newProduct();
  const sale = await newSale(product, 1, {}, "cashier");
  await api("cashier").post(`/orders/${sale.id}/cancellation-requests`, { reason: "Wrong size" });
  await openAs(page, "manager", "/orders");
  await search(page, sale.number);
  await rowAction(page, sale.number, "Reject request");
  await dialog(page).getByLabel(/^Note/).fill("The goods were used");
  await dialog(page).getByRole("button", { name: "Reject request" }).click();
  await expect(row(page, sale.number).getByText("Cancellation requested")).toHaveCount(0);
  expect(await api("manager").get(`/orders/${sale.id}`)).toMatchObject({ status: "completed", payment_status: "paid", cancellation_request: null });
  expect(await stockOf(product.id)).toBe(19);
});

test("a cancelled order is archived, not deleted", async ({ page }) => {
  const product = await newProduct();
  const sale = await newSale(product, 1);
  await api("manager").post(`/orders/${sale.id}/cancel`, { reason: "Test of the archive" });
  await openAs(page, "admin", "/orders");
  await search(page, sale.number);
  await row(page, sale.number).getByRole("button", { name: "Archive" }).click();
  await dialog(page).getByRole("button", { name: "Archive" }).click();
  await expect(row(page, sale.number)).toHaveCount(0);
  await page.goto(`/#/orders?archived=1&q=${sale.number}`);
  await page.reload();
  await expect(row(page, sale.number).getByText("Archived")).toBeVisible();
  expect((await api("admin").get(`/orders/${sale.id}`)).number).toBe(sale.number);
});
