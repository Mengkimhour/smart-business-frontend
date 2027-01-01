import { expect, test } from "@playwright/test";
import { api, dialog, newProduct, openAs, stockOf, toast, unique } from "./helpers.js";

const cart = (page) => page.locator("main").getByRole("button", { name: /^Charge/ });

/** Find a product by its SKU like a scanner does, and put it in the cart. */
async function addToCart(page, product, times = 1) {
  const box = page.locator("main").getByRole("searchbox").first();
  for (let i = 0; i < times; i++) {
    await box.fill(product.sku);
    await box.press("Enter");
    await expect(box).toHaveValue("");
  }
  await expect(page.getByRole("spinbutton", { name: `Qty: ${product.name}` })).toHaveValue(String(times));
}

async function pay(page, method, received) {
  await cart(page).click();
  const box = dialog(page);
  await box.getByRole("radio", { name: method }).click();
  if (received) await box.getByLabel(/Amount received/).fill(String(received));
  await box.getByRole("button", { name: "Complete sale" }).click();
}

const setCurrency = (page, code) => page.addInitScript((c) => localStorage.setItem("sbs.currency", JSON.stringify(c)), code);
const lastOrder = async (product) => {
  const orders = await api("owner").get("/orders?per_page=50");
  return orders.filter((o) => o.items.some((i) => i.product_id === product.id));
};

for (const currency of ["USD", "KHR"]) {
  for (const [method, label] of [["cash", "Cash"], ["card", "Card"], ["bank_transfer", "Bank transfer"]]) {
    test(`${label} in ${currency}: page, receipt and database are equal`, async ({ page }) => {
      const product = await newProduct();
      const { exchange_rate: rate } = await api("cashier").get("/settings/context");
      await setCurrency(page, currency);
      await openAs(page, "cashier", "/sales");
      await addToCart(page, product, 2);
      const total = currency === "USD" ? 22 : Math.round(22 * rate);
      await pay(page, label, method === "cash" ? total + (currency === "USD" ? 8 : 1000) : null);

      const receipt = dialog(page);
      await expect(receipt.getByRole("button", { name: "New sale" })).toBeVisible();
      await expect(receipt.getByText(currency === "USD" ? "$22.00" : `៛${total.toLocaleString("en-US")}`).first()).toBeVisible();
      if (method === "cash") await expect(receipt.getByText(currency === "USD" ? "$8.00" : "៛1,000").first()).toBeVisible();

      const [order] = await lastOrder(product);
      expect(order).toMatchObject({ subtotal: 20, tax: 2, total: 22, currency, total_in_currency: total, payment_method: method, payment_status: "paid", status: "completed" });
      await expect(receipt.getByText(order.number)).toBeVisible();
      expect(await stockOf(product.id)).toBe(18);
    });
  }
}

test("wholesale price with a discount", async ({ page }) => {
  const product = await newProduct();
  await openAs(page, "cashier", "/sales");
  await page.getByRole("tab", { name: "Wholesale" }).click();
  await addToCart(page, product, 1);
  await page.getByRole("spinbutton", { name: `Qty: ${product.name}` }).fill("2.5");
  await page.getByLabel(/Discount/).first().fill("12.5");
  await pay(page, "Card");
  await expect(dialog(page).getByRole("button", { name: "New sale" })).toBeVisible();
  // 2.5 × 8.00 = 20.00 · − 12.5 % = 17.50 · + 10 % tax = 19.25
  expect((await lastOrder(product))[0]).toMatchObject({ mode: "wholesale", subtotal: 20, discount: 2.5, tax: 1.75, total: 19.25 });
});

test("a double click saves one sale", async ({ page }) => {
  const product = await newProduct();
  await openAs(page, "cashier", "/sales");
  await addToCart(page, product);
  await cart(page).click();
  await dialog(page).getByRole("radio", { name: "Card" }).click();
  await dialog(page).getByRole("button", { name: "Complete sale" }).dblclick();
  await expect(dialog(page).getByRole("button", { name: "New sale" })).toBeVisible();
  expect(await lastOrder(product)).toHaveLength(1);
  expect(await stockOf(product.id)).toBe(19);
});

test("the connection breaks after the server saved the sale: the retry does not save it again", async ({ page }) => {
  const product = await newProduct();
  await openAs(page, "cashier", "/sales");
  await addToCart(page, product);
  let first = true;
  await page.route("**/pos/checkout", async (route) => {
    if (!first || route.request().method() !== "POST") return route.continue();
    first = false;
    await route.fetch();
    return route.abort("connectionreset");
  });
  await pay(page, "Card");
  await expect(dialog(page).getByText(/The sale is saved only once/)).toBeVisible();
  await dialog(page).getByRole("button", { name: "Complete sale" }).click();
  await expect(dialog(page).getByRole("button", { name: "New sale" })).toBeVisible();
  expect(await lastOrder(product)).toHaveLength(1);
  expect(await stockOf(product.id)).toBe(19);
});

test("a price change during the sale must be confirmed first", async ({ page }) => {
  const product = await newProduct();
  await openAs(page, "cashier", "/sales");
  await addToCart(page, product);
  await api("admin").put(`/products/${product.id}`, { name: product.name, sku: product.sku, category_id: product.category_id, cost_price: 6, selling_price: 12, status: "active" });
  await pay(page, "Card");
  await expect(dialog(page).getByText("$13.20").first()).toBeVisible();
  expect(await lastOrder(product)).toHaveLength(0);
  await dialog(page).getByRole("button", { name: "Complete sale" }).click();
  await expect(dialog(page).getByRole("button", { name: "New sale" })).toBeVisible();
  expect((await lastOrder(product))[0].total).toBe(13.2);
});

test("not more than the stock of the branch, not less cash than the total", async ({ page }) => {
  const product = await newProduct("admin", { stock: 1 });
  await openAs(page, "cashier", "/sales");
  await addToCart(page, product);
  await page.getByRole("button", { name: `More of ${product.name}` }).click();
  await toast(page, /stock/i);
  await expect(page.getByRole("spinbutton", { name: `Qty: ${product.name}` })).toHaveValue("1");
  await pay(page, "Cash", 5);
  await expect(dialog(page).getByRole("alert").or(dialog(page).getByText(/less than/i)).first()).toBeVisible();
  expect(await lastOrder(product)).toHaveLength(0);
});

test("only cash, card and bank transfer can be chosen, and the server refuses a QR payment", async ({ page }) => {
  const product = await newProduct();
  const requests = [];
  page.on("request", (r) => requests.push(r.url()));
  await openAs(page, "cashier", "/sales");
  await addToCart(page, product);
  await page.getByRole("button", { name: /^Charge/ }).first().click();
  await expect(dialog(page).getByRole("radio")).toHaveText(["Cash", "Card", "Bank transfer"]);
  await expect(dialog(page).getByRole("radio", { name: "Cash" })).toBeChecked();
  await expect(page.getByText(/bakong|khqr/i)).toHaveCount(0);
  expect(requests.filter((url) => /bakong|khqr|pos\/config|payments\/\d+\/check/i.test(url))).toEqual([]);

  const me = await api("cashier").get("/auth/me");
  for (const payment_method of ["qr", "bakong", "khqr"]) {
    const refused = await api("cashier").call("POST", "/pos/checkout", { items: [{ product_id: product.id, qty: 1 }], branch_id: me.branch_id, payment_method, currency: "USD" });
    expect(refused.status).toBe(422);
    expect(refused.errors.payment_method).toBeTruthy();
  }
  expect(await lastOrder(product)).toHaveLength(0);
  expect(await stockOf(product.id)).toBe(20);
});

test("a scanner: early, fast and unknown codes", async ({ page }) => {
  const [first, second] = [await newProduct("admin", { barcode: unique("88").replace(/\W/g, "") }), await newProduct()];
  // The branch arrives late: the first scan has to wait for it
  await page.route("**/branches/options", async (route) => {
    await new Promise((done) => setTimeout(done, 1500));
    await route.continue();
  });
  await openAs(page, "cashier", "/sales");
  const box = page.locator("main").getByRole("searchbox").first();
  for (const code of [first.barcode.toUpperCase(), second.sku]) {
    await box.pressSequentially(code);
    await box.press("Enter");
  }
  await expect(page.getByRole("spinbutton", { name: `Qty: ${first.name}` })).toHaveValue("1");
  await expect(page.getByRole("spinbutton", { name: `Qty: ${second.name}` })).toHaveValue("1");
  await box.pressSequentially(second.sku);
  await box.press("Enter");
  await box.pressSequentially(first.barcode);
  await box.press("Enter");
  await expect(page.getByRole("spinbutton", { name: `Qty: ${first.name}` })).toHaveValue("2");
  await expect(page.getByRole("spinbutton", { name: `Qty: ${second.name}` })).toHaveValue("2");
  await box.fill("NO-SUCH-CODE");
  await box.press("Enter");
  await toast(page, "NO-SUCH-CODE");
  await expect(box).toHaveValue("NO-SUCH-CODE");
});
