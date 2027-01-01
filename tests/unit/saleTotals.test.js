import { describe, expect, it } from "vitest";
import { cleanQty, refundPreview, saleTotals, unitPrice } from "../../src/services/saleTotals.js";

const product = (selling_price, wholesale_price = null) => ({ id: 1, selling_price, wholesale_price });

describe("saleTotals", () => {
  it("calculates discount first and tax after it", () => {
    const totals = saleTotals([{ product: product(10), qty: 3 }], { discountPercent: 10, taxRate: 10 });
    expect(totals).toMatchObject({ subtotal: 30, discount: 3, tax: 2.7, total: 29.7 });
  });

  it("rounds half up at every step, without floating point errors", () => {
    // 0.35 × 0.5 = 0.175 → 0.18; floating point gives 0.17
    expect(saleTotals([{ product: product(0.35), qty: 0.5 }]).subtotal).toBe(0.18);
    // 1.15 × 10 % = 0.115 → 0.12
    expect(saleTotals([{ product: product(1.15), qty: 1 }], { taxRate: 10 }).tax).toBe(0.12);
    expect(saleTotals([{ product: product(0.1), qty: 3 }]).total).toBe(0.3);
  });

  it("accepts prices that the API sends as text", () => {
    expect(saleTotals([{ product: product("19.99"), qty: 2 }]).total).toBe(39.98);
  });

  it("uses the wholesale price only in a wholesale sale", () => {
    const cart = [{ product: product(10, 7.5), qty: 2 }];
    expect(saleTotals(cart).total).toBe(20);
    expect(saleTotals(cart, { wholesale: true }).total).toBe(15);
  });

  it("keeps the normal price when a product has no wholesale price", () => {
    expect(unitPrice(product(10, null), true)).toBe(10);
    expect(unitPrice(product(10, "0.00"), true)).toBe(10);
  });

  it("keeps the discount between 0 and 100 percent", () => {
    const cart = [{ product: product(10), qty: 1 }];
    expect(saleTotals(cart, { discountPercent: 150 }).total).toBe(0);
    expect(saleTotals(cart, { discountPercent: -5 }).total).toBe(10);
  });
});

describe("cleanQty", () => {
  it("allows 3 decimals and nothing below zero", () => {
    expect(cleanQty("0.5")).toBe(0.5);
    expect(cleanQty(0.1 + 0.2)).toBe(0.3);
    expect(cleanQty(-2)).toBe(0);
    expect(cleanQty("abc")).toBe(0);
  });
});

describe("refundPreview", () => {
  const options = {
    subtotal: 30, discount: 3, tax: 2.7, refunded_total: 0,
    items: [
      { sale_item_id: 1, qty: 2, line_total: 20, refunded_qty: 0 },
      { sale_item_id: 2, qty: 1, line_total: 10, refunded_qty: 0 },
    ],
  };

  it("pays back the discounted price with its tax", () => {
    // 10 of 30 → net 9.00 + tax 0.90
    expect(refundPreview(options, { 2: { qty: 1 } })).toBe(9.9);
  });

  it("pays back exactly the order total when everything is returned", () => {
    expect(refundPreview(options, { 1: { qty: 2 }, 2: { qty: 1 } })).toBe(29.7);
  });

  it("subtracts what was already paid back", () => {
    const second = { ...options, refunded_total: 9.9, items: [options.items[0], { ...options.items[1], refunded_qty: 1 }] };
    expect(refundPreview(second, { 1: { qty: 2 } })).toBe(19.8);
    expect(refundPreview(second, {})).toBe(0);
  });
});
