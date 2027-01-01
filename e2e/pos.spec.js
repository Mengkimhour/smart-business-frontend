import { expect, test } from "@playwright/test";
import { api, dialog, newProduct, openAs, password, stockOf, toast, unique, USERS } from "./helpers.js";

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
  await openAs(page, "manager", "/sales");
  await page.getByRole("tab", { name: "Wholesale" }).click();
  await addToCart(page, product, 1);
  await page.getByRole("spinbutton", { name: `Qty: ${product.name}` }).fill("2.5");
  await page.getByLabel(/Discount/).first().fill("12.5");
  await pay(page, "Card");
  await expect(dialog(page).getByRole("button", { name: "New sale" })).toBeVisible();
  // 2.5 × 8.00 = 20.00 · − 12.5 % = 17.50 · + 10 % tax = 19.25
  expect((await lastOrder(product))[0]).toMatchObject({ mode: "wholesale", subtotal: 20, discount: 2.5, tax: 1.75, total: 19.25 });
});

test("a discount above the limit and wholesale need a manager at the till", async ({ page }) => {
  const product = await newProduct();
  await openAs(page, "cashier", "/sales");
  await page.getByRole("tab", { name: "Wholesale" }).click();
  await addToCart(page, product, 1);
  await page.getByLabel(/Discount/).first().fill("15");
  const charge = page.getByRole("button", { name: /^Charge/ }).first();
  await expect(charge).toBeDisabled();
  await page.getByRole("button", { name: "Ask a manager" }).first().click();
  await dialog(page).getByLabel(/^Email of the manager/).fill(USERS.manager);
  await dialog(page).getByLabel(/^Password/).fill("not-the-password");
  await dialog(page).getByLabel(/^Reason/).fill("Regular customer");
  await dialog(page).getByRole("button", { name: "Confirm" }).click();
  await expect(dialog(page).getByText("Invalid email or password.")).toBeVisible();
  await dialog(page).getByLabel(/^Password/).fill(password());
  await dialog(page).getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText(/^Approved by/).first()).toBeVisible();
  await pay(page, "Card");
  await expect(dialog(page).getByRole("button", { name: "New sale" })).toBeVisible();
  const [order] = await lastOrder(product);
  expect(order).toMatchObject({ mode: "wholesale", discount_percent: 15, subtotal: 8, discount: 1.2 });
  expect(order.approved_by).toBeTruthy();
  // The server has the same rule without the page
  const again = await api("cashier").call("POST", "/pos/checkout", { items: [{ product_id: product.id, qty: 1 }], branch_id: order.branch_id, payment_method: "card", currency: "USD", mode: "standard", discount_percent: 15, idempotency_key: `e2e-no-approval-${product.id}` });
  expect(again.status).toBe(422);
});

test("cash in riel is rounded on the page, on the receipt and in the report", async ({ page }) => {
  const email = process.env.E2E_OTHER_EMAIL;
  test.skip(!email, "E2E_OTHER_EMAIL is not set (owner of a second business, same password)");
  // The second business: this setting must not change the other tests
  const { data: { token } } = await api("x").call("POST", "/auth/login", { email, password: password() });
  const shop = api(token);
  const branch = (await shop.get("/branches/options"))[0];
  const settings = await shop.get("/settings");
  await shop.put("/settings", { exchange_rate: 4047, tax_rate: 10, currency: "KHR", cash_rounding_increment: 100, cash_rounding_method: "nearest" });
  const name = unique("E2E Riel");
  const category = await shop.post("/categories", { name, status: "active" });
  const product = await shop.post("/products", { name, sku: name.replace(/\W+/g, "-"), category_id: category.id, cost_price: 6, selling_price: 10, stock: 0, unit: "pcs", status: "active" });
  await shop.post("/inventory/adjust", { product_id: product.id, type: "in", qty: 5, branch_id: branch.id, reason: "Opening stock" });

  await openAs(page, token, "/sales");
  await addToCart(page, product, 1);
  await page.getByRole("button", { name: /^Charge/ }).first().click();
  // $11.00 × 4,047 = ៛44,517 → ៛44,500
  await expect(dialog(page).getByText("៛44,500").first()).toBeVisible();
  await dialog(page).getByRole("spinbutton").fill("45000");
  await dialog(page).getByRole("button", { name: "Complete sale" }).click();
  await expect(page.locator("#print-area")).toContainText("-៛17");
  await expect(page.locator("#print-area")).toContainText("៛500");
  const [order] = await shop.get(`/orders?search=&per_page=1`);
  expect(order).toMatchObject({ total: 11, total_in_currency: 44517, cash_rounding: -17, payable_in_currency: 44500, received: 45000, change: 500 });
  expect((await shop.get("/reports/overview?range=today")).sales.cashRoundingRiel).toBe(-17);
  await shop.post(`/orders/${order.id}/cancel`, { reason: "End of the test" });
  await shop.put("/settings", { cash_rounding_increment: settings.cash_rounding_increment ?? 0, currency: settings.currency });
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
