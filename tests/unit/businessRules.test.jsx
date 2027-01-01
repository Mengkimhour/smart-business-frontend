import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../../src/App.jsx";
import { api, ApiError, tokenStore } from "../../src/services/api.js";
import { cashRounding } from "../../src/services/saleTotals.js";
import { productPayload } from "../../src/pages/ProductsPage.jsx";
import { reportTable } from "../../src/utils/reportExport.js";
import { fromBase, toBase } from "../../src/services/currency.js";
import en from "../../src/i18n/en.js";

const tea = { id: 1, name: "Green Tea", sku: "TEA-1", barcode: "111", selling_price: 10, wholesale_price: 8, stock: 5, reorder_level: 1, unit: "pcs", status: "active" };
const order = {
  id: 9, number: "INV-9", status: "completed", payment_status: "paid", payment_method: "cash", items: [], items_count: 1, subtotal: 10, discount: 0, tax: 1, total: 11,
  total_in_currency: 11, received: 20, change: 9, currency: "USD", exchange_rate: 4000, created_at: "2027-01-01T03:00:00Z", refunded_total: 0, cancellation_request: null,
};

/** Opens a page as a user with these permissions. */
function open(page, { permissions, user = {}, settings = {}, orders = [order], branches = [{ id: 2, name: "Main" }] }) {
  window.location.hash = `#/${page}`;
  vi.spyOn(api, "me").mockResolvedValue({ id: 5, name: "Dara Sok", branch_id: 2, max_discount_percent: 10, role: { name: "Cashier", slug: "sales" }, permissions, ...user });
  vi.spyOn(api, "getSettingsContext").mockResolvedValue({ business_name: "Test Shop", currency: "USD", exchange_rate: 4000, tax_rate: 10, ...settings });
  vi.spyOn(api, "branchOptions").mockResolvedValue(branches);
  vi.spyOn(api, "list").mockImplementation(async (resource) => ({ products: { data: [tea], total: 1 }, orders: { data: orders, total: orders.length } })[resource] || { data: [], total: 0 });
  render(<App />);
}

beforeEach(() => {
  tokenStore.set("token");
  vi.restoreAllMocks();
  vi.spyOn(api, "getPublicSettings").mockResolvedValue({});
  vi.spyOn(api, "getPreferences").mockResolvedValue({});
  vi.spyOn(api, "notifications").mockResolvedValue([]);
  vi.spyOn(api, "get").mockResolvedValue(tea);
});

const menuOf = async (text) => {
  const row = (await screen.findAllByText(text))[0].closest("tr");
  await userEvent.click(within(row).getByRole("button", { name: en.common.more }));
};

describe("cancelling an order", () => {
  it("lets a cashier only ask for the cancellation of a paid order", async () => {
    const request = vi.spyOn(api, "requestCancellation").mockResolvedValue(order);
    open("orders", { permissions: ["orders.view", "orders.update", "sales.create"] });
    await menuOf("INV-9");
    expect(screen.queryByText(en.orders.cancelOrder)).toBeNull();
    await userEvent.click(screen.getByText(en.orders.requestCancel));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: en.orders.requestCancel }));
    expect(within(dialog).getByText(en.orders.reasonRequired)).toBeTruthy();
    expect(request).not.toHaveBeenCalled();
    await userEvent.type(within(dialog).getByRole("textbox"), "Wrong order");
    await userEvent.click(within(dialog).getByRole("button", { name: en.orders.requestCancel }));
    await waitFor(() => expect(request).toHaveBeenCalledWith(9, { reason: "Wrong order" }));
  });

  it("lets a cashier cancel an unpaid order, without refund fields", async () => {
    const cancel = vi.spyOn(api, "cancelOrder").mockResolvedValue({ ...order, status: "cancelled" });
    open("orders", { permissions: ["orders.view", "orders.update"], orders: [{ ...order, payment_status: "unpaid", status: "pending" }] });
    await menuOf("INV-9");
    await userEvent.click(screen.getByText(en.orders.cancelOrder));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByLabelText(new RegExp(en.refunds.method))).toBeNull();
    await userEvent.type(within(dialog).getByRole("textbox"), "Customer left");
    await userEvent.click(within(dialog).getByRole("button", { name: en.orders.cancelOrder }));
    await waitFor(() => expect(cancel).toHaveBeenCalledWith(9, { reason: "Customer left" }));
  });

  it("asks a manager how the money of a paid order goes back", async () => {
    const cancel = vi.spyOn(api, "cancelOrder").mockResolvedValue({ ...order, status: "cancelled", refund_unconfirmed: true });
    open("orders", { permissions: ["orders.view", "orders.update", "orders.cancel"] });
    await menuOf("INV-9");
    await userEvent.click(screen.getByText(en.orders.cancelOrder));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/^Reason/), "Damaged goods");
    await userEvent.selectOptions(within(dialog).getByLabelText(/^Refund method/), "bank_transfer");
    expect(within(dialog).getByText(en.orders.bankRefundHint)).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("button", { name: en.orders.cancelOrder }));
    await waitFor(() => expect(cancel).toHaveBeenCalledWith(9, { reason: "Damaged goods", refund_method: "bank_transfer", external_reference: null }));
  });

  it("shows a request to managers only, and a rejection needs a note", async () => {
    const waiting = { ...order, cancellation_request: { id: 3, reason: "Wrong size", requested_by: "Srey Neang", requested_at: "2027-01-01T04:00:00Z" } };
    const decide = vi.spyOn(api, "decideCancellation").mockResolvedValue({});
    open("orders", { permissions: ["orders.view", "orders.update", "orders.cancel"], orders: [waiting] });
    expect((await screen.findAllByText(en.status.cancellation_requested)).length).toBeGreaterThan(0);
    await menuOf("INV-9");
    expect(screen.queryByText(en.orders.cancelOrder)).toBeNull();
    await userEvent.click(screen.getByText(en.orders.rejectCancel));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Wrong size")).toBeTruthy();
    const save = within(dialog).getByRole("button", { name: en.orders.rejectCancel });
    await userEvent.click(save);
    expect(decide).not.toHaveBeenCalled();
    await userEvent.type(within(dialog).getByRole("textbox"), "Goods were used");
    await userEvent.click(save);
    await waitFor(() => expect(decide).toHaveBeenCalledWith(3, "reject", { note: "Goods were used" }));
  });

  it("archives a cancelled order instead of deleting it", async () => {
    vi.spyOn(api, "remove").mockResolvedValue(true);
    open("orders", { permissions: ["orders.view", "orders.delete"], orders: [{ ...order, status: "cancelled", payment_status: "refunded" }] });
    const row = (await screen.findAllByText("INV-9"))[0].closest("tr");
    await userEvent.click(within(row).getByRole("button", { name: en.common.archive }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(en.common.archiveHint)).toBeTruthy();
    expect(dialog.textContent).not.toMatch(/delete order|cannot be undone/i);
    await userEvent.click(within(dialog).getByRole("button", { name: en.common.archive }));
    await waitFor(() => expect(api.remove).toHaveBeenCalledWith("orders", 9));
  });
});

describe("discount and wholesale limits", () => {
  const add = async () => userEvent.click(await screen.findByRole("button", { name: /^Green Tea —/ }));
  const charge = () => screen.getAllByRole("button", { name: /^Charge/ })[0];
  const approve = async () => {
    await userEvent.click(screen.getAllByRole("button", { name: en.pos.askApproval })[0]);
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(/^Email of the manager/), "manager@example.com");
    await userEvent.type(within(dialog).getByLabelText(/^Password/), "secret-password");
    await userEvent.type(within(dialog).getByLabelText(/^Reason/), "Regular customer");
    await userEvent.click(within(dialog).getByRole("button", { name: en.common.confirm }));
    return dialog;
  };

  it("needs a manager above the limit of the role, and sends the approval with the sale", async () => {
    const approveSale = vi.spyOn(api, "approveSale").mockResolvedValue({ approval_token: "abc", approved_by: "Vanna Ly", discount_percent: 20, wholesale: false });
    const checkout = vi.spyOn(api, "checkout").mockResolvedValue(order);
    open("sales", { permissions: ["sales.view", "sales.create"] });
    await add();
    const discount = screen.getAllByLabelText(en.pos.discountPercent)[0];
    await userEvent.type(discount, "10");
    expect(charge().disabled).toBe(false);
    await userEvent.clear(discount);
    await userEvent.type(discount, "20");
    expect(charge().disabled).toBe(true);
    await approve();
    await waitFor(() => expect(approveSale).toHaveBeenCalledWith({ email: "manager@example.com", password: "secret-password", reason: "Regular customer", branch_id: 2, discount_percent: 20, wholesale: false }));
    expect((await screen.findAllByText("Approved by Vanna Ly")).length).toBeGreaterThan(0);
    await userEvent.click(charge());
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByRole("spinbutton"), "20");
    await userEvent.click(within(dialog).getByRole("button", { name: en.pos.completeSale }));
    await waitFor(() => expect(checkout).toHaveBeenCalledOnce());
    expect(checkout.mock.calls[0][0]).toMatchObject({ approval_token: "abc", discount_percent: 20 });
  });

  it("does not use an approval for a higher discount than the manager saw", async () => {
    vi.spyOn(api, "approveSale").mockResolvedValue({ approval_token: "abc", approved_by: "Vanna Ly", discount_percent: 20, wholesale: false });
    open("sales", { permissions: ["sales.view", "sales.create"] });
    await add();
    const discount = screen.getAllByLabelText(en.pos.discountPercent)[0];
    await userEvent.type(discount, "20");
    await approve();
    await waitFor(() => expect(charge().disabled).toBe(false));
    await userEvent.clear(discount);
    await userEvent.type(discount, "25");
    expect(charge().disabled).toBe(true);
  });

  it("shows why the manager may not approve", async () => {
    vi.spyOn(api, "approveSale").mockRejectedValue(new ApiError(403, "This manager may not approve such a high discount."));
    open("sales", { permissions: ["sales.view", "sales.create"] });
    await add();
    await userEvent.type(screen.getAllByLabelText(en.pos.discountPercent)[0], "90");
    const dialog = await approve();
    expect(await within(dialog).findByText("This manager may not approve such a high discount.")).toBeTruthy();
    expect(charge().disabled).toBe(true);
  });

  it.each([[["sales.create"], true], [["sales.create", "sales.wholesale"], false]])("wholesale with %j needs approval: %s", async (permissions, blocked) => {
    open("sales", { permissions });
    await add();
    await userEvent.click(screen.getByRole("tab", { name: en.pos.modes.wholesale }));
    expect(charge().disabled).toBe(blocked);
  });
});

describe("branches in the POS", () => {
  it("shows the branch list only to users with more than one branch", async () => {
    open("sales", { permissions: ["sales.create"], branches: [{ id: 2, name: "Main" }, { id: 3, name: "Siem Reap" }] });
    const select = await screen.findByRole("combobox", { name: en.pos.selectBranch });
    await waitFor(() => expect(select.value).toBe("2"));
    await userEvent.selectOptions(select, "3");
    await waitFor(() => expect(api.list).toHaveBeenCalledWith("products", expect.objectContaining({ filters: expect.objectContaining({ branch_id: 3 }) })));
  });
});

describe("cash in riel", () => {
  // The same cases as tests/Unit/CashRoundingTest.php on the server
  it.each([
    [90118, "KHR", 100, "nearest", -18],
    [90150, "KHR", 100, "nearest", 50],
    [90149, "KHR", 100, "nearest", -49],
    [90118, "KHR", 100, "down", -18],
    [90118, "KHR", 100, "up", 82],
    [90100, "KHR", 100, "up", 0],
    [90118, "KHR", 500, undefined, -118],
    [90118, "KHR", 0, "nearest", 0],
    [22.53, "USD", 100, "nearest", 0],
  ])("%s %s, step %s, %s → %s", (amount, currency, step, method, diff) => expect(cashRounding(amount, currency, step, method)).toBe(diff));

  it("rounds only cash, and sends what the customer really gave", async () => {
    const checkout = vi.spyOn(api, "checkout").mockResolvedValue({ ...order, currency: "KHR", total_in_currency: 44512, cash_rounding: -12, payable_in_currency: 44500, received: 44500, change: 0, payment_currency: "KHR" });
    window.localStorage.setItem("sbs.currency", JSON.stringify("KHR"));
    open("sales", { permissions: ["sales.create"], settings: { exchange_rate: 4047, cash_rounding_increment: 100, cash_rounding_method: "nearest" } });
    await userEvent.click(await screen.findByRole("button", { name: /^Green Tea —/ }));
    await userEvent.click(screen.getAllByRole("button", { name: /^Charge/ })[0]);
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("៛44,500");
    expect(dialog.textContent).toContain("-៛17"); // 11 USD × 4047 = 44,517
    await userEvent.click(within(dialog).getByRole("radio", { name: en.common.card }));
    expect(dialog.textContent).toContain("៛44,517");
    expect(dialog.textContent).not.toContain("៛44,500");
    await userEvent.click(within(dialog).getByRole("radio", { name: en.common.cash }));
    await userEvent.type(within(dialog).getByRole("spinbutton"), "44500");
    await userEvent.click(within(dialog).getByRole("button", { name: en.pos.completeSale }));
    await waitFor(() => expect(checkout).toHaveBeenCalledOnce());
    expect(checkout.mock.calls[0][0]).toMatchObject({ received: 44500, currency: "KHR", expected_total: 11 });
    const receipt = (await screen.findByText(en.pos.cashRounding)).closest("#print-area");
    expect(receipt.textContent).toContain("-៛12");
    expect(receipt.textContent).toContain("៛44,500");
  });
});

describe("cost prices", () => {
  const money = { fromBase: (v) => fromBase(v, "USD"), toBase: (v) => toBase(v, "USD") };

  it("does not ask for the cost without the permission", async () => {
    open("products", { permissions: ["products.view", "products.create"] });
    await userEvent.click(await screen.findByRole("button", { name: en.products.add }));
    await screen.findByRole("dialog");
    expect(screen.queryByLabelText(new RegExp(`^${en.products.costPrice}`))).toBeNull();
    expect(screen.getByLabelText(new RegExp(`^${en.products.sellingPrice}`))).toBeTruthy();
  });

  it("sends the cost only when a person changed it", () => {
    const row = { cost_price: "3.4567" };
    expect(productPayload({ name: "Tea", cost_price: 3.46 }, "edit", row, { money })).toEqual({ name: "Tea" });
    expect(productPayload({ name: "Tea", cost_price: 3.5 }, "edit", row, { money })).toEqual({ name: "Tea", cost_price: 3.5 });
    expect(productPayload({ name: "Tea", cost_price: 3.46 }, "create", undefined, { money })).toEqual({ name: "Tea", cost_price: 3.46 });
    expect(productPayload({ name: "Tea" }, "edit", {}, { money })).toEqual({ name: "Tea" });
  });

  it("leaves the stock value out of the export", () => {
    const table = reportTable("inventory", { inventory: { stockValue: null, totalUnits: 7, byCategory: [{ name: "Tea", units: 7 }] } }, { t: (k) => k, money: Number });
    expect(table).toEqual({ headers: ["common.category", "inventory.totalUnits"], rows: [["Tea", 7]], footer: [["common.total", 7]] });
  });
});

describe("limits of the forms", () => {
  it("explains a price that is too high, before the server is asked", async () => {
    const create = vi.spyOn(api, "create").mockResolvedValue({ id: 2 });
    open("products", { permissions: ["products.view", "products.create", "products.cost"] });
    await userEvent.click(await screen.findByRole("button", { name: en.products.add }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(new RegExp(`^${en.products.sellingPrice}`)), "100000000");
    await userEvent.click(within(dialog).getByRole("button", { name: en.common.save }));
    expect(within(dialog).getByText("Must be at most 99,999,999.99.")).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
  });

  it("needs a reason for a stock adjustment", async () => {
    const adjust = vi.spyOn(api, "adjustStock").mockResolvedValue({});
    open("inventory", { permissions: ["inventory.view", "inventory.adjust"] });
    vi.spyOn(api, "inventorySummary").mockResolvedValue({ stockValue: null, retailValue: 50, totalUnits: 5, lowStock: 0, outOfStock: 0, byCategory: [] });
    expect(screen.queryByText(en.inventory.stockValue)).toBeNull();
    await menuOf("Green Tea");
    await userEvent.click(screen.getByText(en.inventory.adjust));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByRole("spinbutton"), "2");
    await userEvent.click(within(dialog).getByRole("button", { name: en.common.save }));
    expect(within(dialog).getByText(en.orders.reasonRequired)).toBeTruthy();
    expect(adjust).not.toHaveBeenCalled();
    await userEvent.type(within(dialog).getByRole("textbox"), "Recount");
    await userEvent.click(within(dialog).getByRole("button", { name: en.common.save }));
    await waitFor(() => expect(adjust).toHaveBeenCalledWith(expect.objectContaining({ reason: "Recount", qty: 2, type: "in" })));
  });
});
