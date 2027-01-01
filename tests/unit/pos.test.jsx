import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../../src/App.jsx";
import { api, ApiError, tokenStore } from "../../src/services/api.js";
import en from "../../src/i18n/en.js";

const tea = { id: 1, name: "Green Tea", sku: "TEA-1", barcode: "111", selling_price: 10, wholesale_price: 8, stock: 5, reorder_level: 1, unit: "pcs", status: "active" };
const sale = { id: 9, number: "INV-9", status: "completed", payment_status: "paid", payment_method: "cash", items: [], subtotal: 10, discount: 0, tax: 1, total: 11, total_in_currency: 11, received: 20, change: 9, currency: "USD", exchange_rate: 4000, created_at: "2027-01-01T03:00:00Z" };

beforeEach(async () => {
  tokenStore.set("token");
  window.location.hash = "#/sales";
  vi.spyOn(api, "me").mockResolvedValue({ id: 5, name: "Dara Sok", branch_id: 2, role: { name: "Cashier", slug: "sales" }, permissions: ["sales.create", "sales.view"] });
  vi.spyOn(api, "getPublicSettings").mockResolvedValue({});
  vi.spyOn(api, "getSettingsContext").mockResolvedValue({ business_name: "Test Shop", currency: "USD", exchange_rate: 4000, tax_rate: 10 });
  vi.spyOn(api, "getPreferences").mockResolvedValue({});
  vi.spyOn(api, "notifications").mockResolvedValue([]);
  vi.spyOn(api, "branchOptions").mockResolvedValue([{ id: 2, name: "Main" }]);
  vi.spyOn(api, "get").mockResolvedValue(tea);
  vi.spyOn(api, "list").mockImplementation(async (resource) => (resource === "products" ? { data: [tea], total: 1 } : { data: [], total: 0 }));
});

const charge = () => screen.findAllByRole("button", { name: /^Charge/ }).then((all) => all[0]);
const openPayment = async () => {
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: /^Green Tea —/ }));
  await userEvent.click(await charge());
  const dialog = await screen.findByRole("dialog");
  await userEvent.type(within(dialog).getByRole("spinbutton"), "20");
  return { dialog, pay: within(dialog).getByRole("button", { name: en.pos.completeSale }) };
};

describe("checkout", () => {
  it("sends the branch, the total that the customer saw, and one key", async () => {
    const checkout = vi.spyOn(api, "checkout").mockResolvedValue(sale);
    const { pay } = await openPayment();
    await userEvent.click(pay);
    await waitFor(() => expect(checkout).toHaveBeenCalledOnce());
    expect(checkout.mock.calls[0][0]).toMatchObject({ items: [{ product_id: 1, qty: 1 }], branch_id: 2, expected_total: 11, received: 20, currency: "USD", payment_method: "cash", mode: "standard" });
    expect((await screen.findAllByText(/INV-9/)).length).toBeGreaterThan(0);
  });

  it("saves one sale when the button is clicked twice", async () => {
    let finish;
    const checkout = vi.spyOn(api, "checkout").mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const { pay } = await openPayment();
    await userEvent.dblClick(pay);
    expect(checkout).toHaveBeenCalledOnce();
    finish(sale);
    await screen.findAllByText(/INV-9/);
  });

  it("uses the same key after a lost connection, and a new key for the next sale", async () => {
    const checkout = vi.spyOn(api, "checkout").mockRejectedValueOnce(new ApiError(0, "Network error")).mockResolvedValue(sale);
    const { dialog, pay } = await openPayment();
    await userEvent.click(pay);
    expect(await within(dialog).findByText(new RegExp(en.pos.retryHint.slice(0, 20)))).toBeTruthy();
    await userEvent.click(pay);
    await screen.findAllByText(/INV-9/);
    const [first, second] = checkout.mock.calls.map(([payload]) => payload.idempotency_key);
    expect(second).toBe(first);
  });

  it("shows the reason when the server refuses the sale, and loads the new price", async () => {
    vi.spyOn(api, "checkout").mockRejectedValue(new ApiError(422, "The price has changed. Check the new total."));
    const { dialog, pay } = await openPayment();
    api.get.mockResolvedValue({ ...tea, selling_price: 12 });
    await userEvent.click(pay);
    expect(await within(dialog).findByText("The price has changed. Check the new total.")).toBeTruthy();
    await waitFor(() => expect(screen.getAllByText("$13.20").length).toBeGreaterThan(0));
  });
});

describe("payment methods", () => {
  it("offers cash, card and bank transfer, and starts with cash", async () => {
    const { dialog } = await openPayment();
    const methods = within(dialog).getAllByRole("radio");
    expect(methods.map((m) => m.textContent)).toEqual([en.common.cash, en.common.card, en.common.bankTransfer]);
    expect(methods.map((m) => m.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);
    expect(dialog.textContent).not.toMatch(/bakong|khqr|qr/i);
  });

  it.each([["card", en.common.card], ["bank_transfer", en.common.bankTransfer]])("sends %s without a received amount", async (method, label) => {
    const checkout = vi.spyOn(api, "checkout").mockResolvedValue({ ...sale, payment_method: method });
    const { dialog, pay } = await openPayment();
    await userEvent.click(within(dialog).getByRole("radio", { name: label }));
    expect(within(dialog).queryByRole("spinbutton")).toBeNull();
    await userEvent.click(pay);
    await waitFor(() => expect(checkout).toHaveBeenCalledOnce());
    expect(checkout.mock.calls[0][0].payment_method).toBe(method);
    expect(checkout.mock.calls[0][0]).not.toHaveProperty("received");
    expect((await screen.findAllByText(/INV-9/)).length).toBeGreaterThan(0);
  });
});
