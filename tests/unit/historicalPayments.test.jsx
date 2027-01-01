import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "../../src/App.jsx";
import { api, tokenStore } from "../../src/services/api.js";
import en from "../../src/i18n/en.js";
import km from "../../src/i18n/km.js";

/** Bakong KHQR was removed. Orders that were paid with it stay in the history. */
const order = { id: 7, number: "INV-7", status: "completed", payment_status: "paid", payment_method: "qr", payment_id: 70, payment_record_status: "paid", payment_unresolved: false, items: [], items_count: 1, subtotal: 10, discount: 0, tax: 1, total: 11, total_in_currency: 11, refunded_total: 0, currency: "USD", exchange_rate: 4000, created_at: "2026-10-01T03:00:00Z" };
const open = { ...order, id: 8, number: "INV-8", status: "pending", payment_status: "unpaid", payment_id: 80, payment_record_status: "pending", payment_unresolved: true };

beforeEach(() => {
  tokenStore.set("token");
  window.location.hash = "#/orders";
  vi.spyOn(api, "me").mockResolvedValue({ id: 1, name: "Owner", branch_id: 2, role: { name: "Admin", slug: "admin" }, permissions: ["orders.view", "orders.update", "orders.approve", "payments.approve", "payments.reject", "refunds.create"] });
  vi.spyOn(api, "getPublicSettings").mockResolvedValue({});
  vi.spyOn(api, "getSettingsContext").mockResolvedValue({ business_name: "Test Shop", currency: "USD", exchange_rate: 4000, tax_rate: 10 });
  vi.spyOn(api, "getPreferences").mockResolvedValue({});
  vi.spyOn(api, "notifications").mockResolvedValue([]);
  vi.spyOn(api, "list").mockResolvedValue({ data: [order, open], total: 2 });
});

const menuOf = async (number) => {
  const row = (await screen.findAllByRole("row")).find((r) => within(r).queryByText(number));
  await userEvent.click(within(row).getByRole("button", { name: en.common.more }));
  return screen.findByRole("menu");
};

describe("old Bakong orders", () => {
  it("are shown with their own label, not as cash", async () => {
    render(<App />);
    expect((await screen.findAllByText(en.common.oldQr)).length).toBeGreaterThan(0);
    expect(en.common.oldQr).toMatch(/Bakong KHQR/);
    expect(km.common.oldQr).toMatch(/Bakong KHQR/);
  });

  it("without a result can only be reviewed by a person", async () => {
    const review = vi.spyOn(api, "reviewPayment").mockResolvedValue({});
    render(<App />);
    const menu = await menuOf("INV-8");
    expect(within(menu).queryByText(en.orders.markPaid)).toBeNull();
    expect(within(menu).queryByText(en.orders.cancelOrder)).toBeNull();
    await userEvent.click(within(menu).getByText(en.payments.reviewTitle));
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByLabelText(new RegExp(en.common.note)), "seen");
    await userEvent.click(within(dialog).getByRole("button", { name: en.common.save }));
    expect(await within(dialog).findByText(en.payments.referenceRequired)).toBeTruthy();
    expect(review).not.toHaveBeenCalled();
    await userEvent.type(within(dialog).getByLabelText(new RegExp(en.payments.bankReference)), "BANK-1");
    await userEvent.click(within(dialog).getByRole("button", { name: en.common.save }));
    await waitFor(() => expect(review).toHaveBeenCalledWith(80, { decision: "approve", reference: "BANK-1", note: "seen" }));
  });

  it("are refunded with one of the three methods", async () => {
    vi.spyOn(api, "refundOptions").mockResolvedValue({ refundable: true, items: [{ sale_item_id: 1, name: "Tea", price: 10, qty: 1, refunded_qty: 0 }] });
    render(<App />);
    await userEvent.click(within(await menuOf("INV-7")).getByText(en.refunds.action));
    const method = await screen.findByLabelText(new RegExp(en.refunds.method));
    expect(method.value).toBe("bank_transfer");
    expect([...method.options].map((o) => o.value)).toEqual(["cash", "card", "bank_transfer"]);
  });
});

it("no source file uses a Bakong setting, endpoint or QR library", () => {
  const files = fs.readdirSync("src", { recursive: true }).filter((f) => /\.jsx?$/.test(f));
  expect(files.length).toBeGreaterThan(50);
  for (const file of files) {
    const text = fs.readFileSync(path.join("src", file), "utf8");
    expect(text, file).not.toMatch(/bakong_|bakong\.update|qrcode|mock-confirm|mockConfirm|pos\/config|posConfig|checkPayment|QrPayment/);
  }
  expect(fs.readFileSync("package.json", "utf8")).not.toMatch(/qrcode|bakong/i);
});
